use aes_gcm::{
    aead::{Aead, AeadCore, KeyInit, OsRng},
    Aes256Gcm, Nonce,
};
use argon2::{Algorithm, Argon2, Params, Version};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use thiserror::Error;

const KEY_BYTES: usize = 32;
const NONCE_BYTES: usize = 12;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SyncKey([u8; KEY_BYTES]);

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct EncryptedPayload {
    pub nonce: String,
    pub ciphertext: String,
    pub password_protected: bool,
}

#[derive(Debug, Error)]
pub enum CryptoError {
    #[error("sync key must be a 43-character base64url encoding of 32 bytes")]
    InvalidKey,
    #[error("password-protected sync requires a non-empty password")]
    EmptyPassword,
    #[error("key derivation failed")]
    KeyDerivation,
    #[error("payload encoding is invalid")]
    InvalidEncoding,
    #[error("authenticated decryption failed; check the sync key and password")]
    DecryptionFailed,
}

impl SyncKey {
    pub fn generate() -> Self {
        let mut bytes = [0; KEY_BYTES];
        let mut rng = rand::rngs::OsRng;
        rng.fill_bytes(&mut bytes);
        Self(bytes)
    }

    pub fn from_encoded(encoded: &str) -> Result<Self, CryptoError> {
        if encoded.len() != 43 {
            return Err(CryptoError::InvalidKey);
        }
        let decoded = URL_SAFE_NO_PAD
            .decode(encoded)
            .map_err(|_| CryptoError::InvalidKey)?;
        let bytes: [u8; KEY_BYTES] = decoded.try_into().map_err(|_| CryptoError::InvalidKey)?;
        Ok(Self(bytes))
    }

    pub fn encode(&self) -> String {
        URL_SAFE_NO_PAD.encode(self.0)
    }

    pub fn as_bytes(&self) -> &[u8; KEY_BYTES] {
        &self.0
    }

    pub fn lookup_hash(&self) -> String {
        let digest = Sha256::digest(self.0);
        digest.iter().map(|byte| format!("{byte:02x}")).collect()
    }

    fn encryption_key(&self, password: Option<&str>) -> Result<[u8; KEY_BYTES], CryptoError> {
        match password {
            None => Ok(self.0),
            Some(password) if password.is_empty() => Err(CryptoError::EmptyPassword),
            Some(password) => {
                let mut key = [0; KEY_BYTES];
                let params = Params::new(65_536, 3, 1, Some(KEY_BYTES))
                    .map_err(|_| CryptoError::KeyDerivation)?;
                Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
                    .hash_password_into(password.as_bytes(), &self.0, &mut key)
                    .map_err(|_| CryptoError::KeyDerivation)?;
                Ok(key)
            }
        }
    }

    pub fn encrypt(
        &self,
        plaintext: &[u8],
        password: Option<&str>,
    ) -> Result<EncryptedPayload, CryptoError> {
        let key = self.encryption_key(password)?;
        let cipher = Aes256Gcm::new_from_slice(&key).map_err(|_| CryptoError::KeyDerivation)?;
        let nonce = Aes256Gcm::generate_nonce(&mut OsRng);
        let ciphertext = cipher
            .encrypt(&nonce, plaintext)
            .map_err(|_| CryptoError::DecryptionFailed)?;
        Ok(EncryptedPayload {
            nonce: URL_SAFE_NO_PAD.encode(nonce),
            ciphertext: URL_SAFE_NO_PAD.encode(ciphertext),
            password_protected: password.is_some(),
        })
    }

    pub fn decrypt(
        &self,
        payload: &EncryptedPayload,
        password: Option<&str>,
    ) -> Result<Vec<u8>, CryptoError> {
        if payload.password_protected != password.is_some() {
            return Err(CryptoError::DecryptionFailed);
        }
        let nonce_bytes = URL_SAFE_NO_PAD
            .decode(&payload.nonce)
            .map_err(|_| CryptoError::InvalidEncoding)?;
        if nonce_bytes.len() != NONCE_BYTES {
            return Err(CryptoError::InvalidEncoding);
        }
        let ciphertext = URL_SAFE_NO_PAD
            .decode(&payload.ciphertext)
            .map_err(|_| CryptoError::InvalidEncoding)?;
        let key = self.encryption_key(password)?;
        let cipher = Aes256Gcm::new_from_slice(&key).map_err(|_| CryptoError::KeyDerivation)?;
        cipher
            .decrypt(Nonce::from_slice(&nonce_bytes), ciphertext.as_ref())
            .map_err(|_| CryptoError::DecryptionFailed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generated_key_is_256_bits_and_43_characters() {
        let key = SyncKey::generate();
        let encoded = key.encode();
        assert_eq!(encoded.len(), 43);
        assert_eq!(URL_SAFE_NO_PAD.decode(&encoded).unwrap().len(), 32);
        assert_eq!(SyncKey::from_encoded(&encoded).unwrap(), key);
    }

    #[test]
    fn lookup_hash_is_sha256_of_raw_sync_key() {
        let key = SyncKey::from_encoded("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA").unwrap();
        let expected = Sha256::digest([0_u8; 32]);
        let expected_hex: String = expected.iter().map(|byte| format!("{byte:02x}")).collect();
        assert_eq!(key.lookup_hash(), expected_hex);
    }

    #[test]
    fn encrypts_and_authenticates_with_and_without_password() {
        let key = SyncKey::generate();
        let plaintext = br#"{"completed_lessons":["Request Lifecycle"]}"#;
        let unprotected = key.encrypt(plaintext, None).unwrap();
        assert_eq!(key.decrypt(&unprotected, None).unwrap(), plaintext);
        let protected = key
            .encrypt(plaintext, Some("a long optional passphrase"))
            .unwrap();
        assert_eq!(
            key.decrypt(&protected, Some("a long optional passphrase"))
                .unwrap(),
            plaintext
        );
        assert!(matches!(
            key.decrypt(&protected, Some("wrong password")),
            Err(CryptoError::DecryptionFailed)
        ));
        assert!(key.decrypt(&protected, None).is_err());
    }

    #[test]
    fn rejects_malformed_keys_and_empty_passwords() {
        assert!(matches!(
            SyncKey::from_encoded("not-a-key"),
            Err(CryptoError::InvalidKey)
        ));
        assert!(matches!(
            SyncKey::generate().encrypt(b"state", Some("")),
            Err(CryptoError::EmptyPassword)
        ));
    }
}

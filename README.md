# System Design Practice Suite

A responsive system-design curriculum with 9 modules, 27 lesson-linked labs, interactive Rust simulations, and encrypted cross-device progress sync.

## Run locally

Requirements: Rust/Cargo and Node.js. The browser UI is served by the Rust app, so there is no separate frontend build step.

```sh
npm run dev
```

Open `http://127.0.0.1:3000`. To use another port, set `PORT`; set `HOST` to change the bind address. Encrypted sync records are stored in `.data/sync-records.json` by default; set `SYNC_STORE_PATH` to choose another location.

## Validate

```sh
npm test
npm run check
```

## Sync privacy

The browser generates and keeps the raw sync key locally. It hashes the key for lookup, encrypts progress with AES-256-GCM before upload, and never sends the key or optional password to the server. Password-protected browser sync loads the Argon2id WASM implementation from `hash-wasm` on jsDelivr; key-only sync uses the browser WebCrypto API without that dependency. The server persists only encrypted payloads indexed by the SHA-256 digest.

The Rust `sync-crypto` crate provides the corresponding key-generation, hash, and authenticated-encryption primitives and is covered by workspace tests. The browser uses native WebCrypto plus the Argon2id WASM package because `wasm-pack` and a configured Wasm target are not required to run the app.# System-Design-Practice-Suite

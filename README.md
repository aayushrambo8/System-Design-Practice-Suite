# System Design Practice Suite

A responsive system-design curriculum with 9 modules, 27 lesson-linked labs, deterministic Rust simulations, and browser-local progress with portable JSON backups.

### Run locally

Requirements: Rust/Cargo and Node.js. The Rust app serves the static browser UI and the curriculum/simulation API.

```sh
cargo run -p practice-server
```

Open `http://127.0.0.1:3000`. Set `PORT` or `HOST` to change the local listener.

### Validate

```sh
cargo test --workspace
node --test web/progress.test.mjs
```

### Deploy to Vercel

The repository includes `vercel.json` and a Rust function at `api/app.rs`. Vercel serves the static frontend from `web/` and rewrites `/api/*` to a stateless Axum function. The function only exposes health, curriculum, and deterministic simulation routes; it keeps no user data or in-memory session state. From the project root, install/log in to the Vercel CLI and deploy a preview or production release:

```sh
vercel deploy
vercel deploy --prod
```

You can also connect the Git repository to Vercel for automatic deployments.

### Progress storage and privacy

Progress is stored in this browser's `localStorage` (not in a cookie and not on the server). Browser-local storage is not automatically shared across devices; use **Progress backup → Export backup** and import that JSON file on another device. Imports are validated and merged with existing progress, and invalid backups do not change it. Clearing browser data can remove the local copy, so retain an exported backup if it matters.

Using `localStorage` keeps progress out of every HTTP request and avoids cookie size limits. A serverless Vercel function can be stateless for the simulation API, but it cannot provide automatic cross-device progress syncing on its own. Automatic sync would require shared durable storage (for example, a database or KV service) in addition to the browser-local copy.

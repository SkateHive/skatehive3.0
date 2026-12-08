# Standalone MagPost editor

Deploy a static directory containing the static files and vendor directory in `public/private-magposts`, `public/images/private-post-noise.png` and this directory’s vercel.json. The separate Vercel project is skatehive-magpost-locker in sopa1. Do not deploy the entire SkateHive repository to this project.

The same editor is served by the main site at /private-magposts/index.html. It accepts author and permlink query parameters. It asks Hive Keychain to wrap a new content key with the author’s memo key, verifies decryption, then requests a single comment edit with posting authority at the original permlink. Historic media remains at its original URLs. The tool requires no server credentials, storage or account keys.

The bulk preview enumerates original account posts across communities. It creates independent content keys and wraps them with the on-chain memo public key using the installed @hiveio/dhive distribution (vendored from dist/dhive.js with its license). Each edit is round-tripped locally, then Keychain proves recipient recovery once and signs one edit per transaction. The queue checks the account edit interval against Hive block time and confirms each revision on chain before advancing. A new scan resumes from current chain state.

# Standalone MagPost editor

Deploy a static directory containing the four files in `public/private-magposts` (index.html, style.css, crypto.mjs, site.mjs), `public/images/private-post-noise.png` and this directory’s vercel.json. The separate Vercel project is skatehive-magpost-locker in sopa1. Do not deploy the entire SkateHive repository to this project.

The same editor is served by the main site at /private-magposts/index.html. It accepts author and permlink query parameters. It asks Hive Keychain to wrap a new content key with the author’s memo key, verifies decryption, then requests a single comment edit with posting authority at the original permlink. Historic media remains at its original URLs. The tool requires no server credentials, storage or account keys.

// Writes public/data/cinema/<slug>.json (description + soundtrack) from
// public/data/cinema.json, so /cinema fetches one film's details instead of
// shipping all 502 in its JavaScript. Runs as predev/prebuild; output is
// gitignored.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const data = JSON.parse(fs.readFileSync(path.join(root, "public/data/cinema.json"), "utf8"));
const outDir = path.join(root, "public/data/cinema");

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
for (const v of data.videos) {
  // Slugs come from our own indexer; refuse anything that could leave outDir.
  if (!/^[a-z0-9-]+$/.test(v.slug)) throw new Error(`bad cinema slug: ${v.slug}`);
  const details = { description: v.description, soundtrack: v.soundtrack };
  fs.writeFileSync(path.join(outDir, `${v.slug}.json`), JSON.stringify(details));
}
console.log(`cinema: wrote ${data.videos.length} detail files`);

import assert from "assert";
import { hiveThumbnail, pickCover, spotPhoto } from "../hiveThumbnail";

const GIF =
  "https://ipfs.skatehive.app/ipfs/bafybeigqcudzkynjpgq4pysntsf54ebdffyb3z2radakknsd5jlr4zhaem?filename=skatehive.gif";
const JPG = "https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg";

// Same path images.hive.blog/160x0/<GIF> redirects to (checked with curl).
assert.strictEqual(
  hiveThumbnail(GIF),
  "https://images.hive.blog/p/7b4bio5hobgtGTiF2cTrbBoyWecWzFpL2sDSXzDe6DpzrdRyM5G5LKjqDDa4Sr598ffuKzuEp3cM5JkLxLktLjaakBMkke4VGcg2jMuYEAyGUHcJLxEvjxj8pYp9UpM2guFupQiSPskfxvPUzpQgFhRRPZXj?format=jpeg&mode=fit&width=160",
  "gif becomes a still jpeg"
);
assert.strictEqual(
  hiveThumbnail(JPG),
  "https://images.hive.blog/p/S5Eokt4BcQdk7EHeT1aYjzebg2hC7hkthT45eGLbn31bJ5Q9ftb8TvgB67rg3Yh1juwgS7G?format=match&mode=fit&width=160",
  "other formats keep their format"
);
const ODY = "https://thumbs.odycdn.com/2dcf63675a525f8db2916e96a76a7b7e.webp";
assert.strictEqual(
  hiveThumbnail(ODY),
  `https://thumbnails.odycdn.com/optimize/s:160:0/quality:85/plain/${ODY}`,
  "odysee covers use odysee's resizer (the hive proxy answers 403)"
);
assert.strictEqual(hiveThumbnail("/ogimage.png"), "/ogimage.png", "local paths pass through");

const HIVE = "https://images.hive.blog/DQmbReJ4vDqg5QgTZ4Hx4n8YPdugPUyc4Wq45T8Keg8EpXK/IMG_3655%202.JPG";
assert.strictEqual(spotPhoto(HIVE), hiveThumbnail(HIVE, 640), "hive spot photos are resized");
const IPFS = "https://ipfs.skatehive.app/ipfs/bafkreigszjhubyhrwokdyjejptkgjrs4otn7omszq74av2qlud7stqkmxi";
assert.strictEqual(spotPhoto(IPFS), IPFS, "other hosts are left alone");

assert.strictEqual(pickCover([GIF, JPG]), JPG, "prefers a still image");
assert.strictEqual(pickCover([GIF]), GIF, "falls back to the gif");
assert.strictEqual(pickCover([]), undefined);

console.log("hiveThumbnail tests passed");

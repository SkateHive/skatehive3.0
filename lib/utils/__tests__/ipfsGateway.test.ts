import assert from "node:assert/strict";
import { toOwnIpfsGateway } from "../ipfsGateway";
import { APP_CONFIG } from "@/config/app.config";

const own = `https://${APP_CONFIG.IPFS_GATEWAY}/ipfs/`;
const cid = "bafybeicm6r2aifigrgu6fhkksfpq6sxydb5wksgfgkwivfjniqdpm6nyme";

assert.equal(toOwnIpfsGateway(`https://gateway.pinata.cloud/ipfs/${cid}`), own + cid);
assert.equal(toOwnIpfsGateway(`https://lime-x.mypinata.cloud/ipfs/${cid}/clip.mp4?pinataGatewayToken=t`), `${own}${cid}/clip.mp4?pinataGatewayToken=t`);
assert.equal(
  toOwnIpfsGateway(`![a](https://GATEWAY.PINATA.CLOUD/ipfs/${cid}) <iframe src="http://foo.mypinata.cloud/ipfs/${cid}"></iframe>`),
  `![a](${own}${cid}) <iframe src="${own}${cid}"></iframe>`
);
// Untouched: our gateway, other gateways, Pinata hosts without /ipfs/, empty values.
assert.equal(toOwnIpfsGateway(`${own}${cid}`), `${own}${cid}`);
assert.equal(toOwnIpfsGateway(`https://ipfs.io/ipfs/${cid}`), `https://ipfs.io/ipfs/${cid}`);
assert.equal(toOwnIpfsGateway("https://api.pinata.cloud/pinning/pinFileToIPFS"), "https://api.pinata.cloud/pinning/pinFileToIPFS");
assert.equal(toOwnIpfsGateway(""), "");
assert.equal(toOwnIpfsGateway(null), null);
assert.equal(toOwnIpfsGateway(undefined), undefined);
console.log("ipfsGateway: ok");

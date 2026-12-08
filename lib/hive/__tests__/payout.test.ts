import assert from "node:assert";
import { getPayoutValue } from "../payout";

const old = "2026-01-01T00:00:00";
// condenser_api.get_content shape
assert.strictEqual(
  getPayoutValue({ created: old, total_payout_value: "1.000 HBD", curator_payout_value: "1.000 HBD" }),
  "2.000"
);
// bridge.get_post shape: no total_payout_value
assert.strictEqual(
  getPayoutValue({ created: old, author_payout_value: "1.000 HBD", curator_payout_value: "1.000 HBD" }),
  "2.000"
);
assert.strictEqual(
  getPayoutValue({ created: new Date().toISOString(), pending_payout_value: "0.500 HBD" }),
  "0.500"
);
console.log("payout: ok");

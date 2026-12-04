/**
 * Run with tsx: npx tsx lib/feed/__tests__/apiItem.test.ts
 */
import assert from "node:assert";
import { apiChildrenCount } from "../apiItem";

assert.strictEqual(apiChildrenCount(2), 2, "v2 API sends a number");
assert.strictEqual(apiChildrenCount(0), 0);
assert.strictEqual(apiChildrenCount("5"), 5);
assert.strictEqual(apiChildrenCount([{}, {}, {}]), 3, "older shape: the replies themselves");
assert.strictEqual(apiChildrenCount(undefined), 0);
assert.strictEqual(apiChildrenCount(null), 0);
assert.strictEqual(apiChildrenCount("x"), 0);
assert.strictEqual(apiChildrenCount(-1), 0);
console.log("apiItem: ok");

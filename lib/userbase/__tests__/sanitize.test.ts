/**
 * Unit tests for sanitizeRedirect / escapeLike
 * Run with tsx: npx tsx lib/userbase/__tests__/sanitize.test.ts
 */
import assert from "node:assert/strict";
import { escapeLike, sanitizeRedirect } from "../sanitize";

const cases: Array<[string | null, string]> = [
  [null, "/"],
  ["", "/"],
  ["/settings", "/settings"],
  ["/user/abc?tab=posts", "/user/abc?tab=posts"],
  ["https://evil.example", "/"],
  ["//evil.example", "/"],
  ["/\\evil.example", "/"],
  ["/\t/evil.example", "/"],
  ["/\n/evil.example", "/"],
  ["/%09/evil.example", "/%09/evil.example"], // stays encoded, so stays a path
  ["/x://y", "/"],
];
for (const [input, expected] of cases) {
  assert.equal(sanitizeRedirect(input), expected, `sanitizeRedirect(${JSON.stringify(input)})`);
}

assert.equal(escapeLike("a_b%c\\d"), "a\\_b\\%c\\\\d");
assert.equal(escapeLike("plain"), "plain");

console.log("✅ sanitize tests passed");

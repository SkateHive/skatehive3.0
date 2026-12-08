import assert from "node:assert";
import { parseUnreadNotifications } from "../unread";
import { parseHiveDate } from "../../utils/hiveDate";

// Real answer for xvlad on 2026-12-04: more unread than the old 100-item cap.
assert.deepStrictEqual(
  parseUnreadNotifications({ unread: 141, lastread: "2026-06-19 14:33:18" }),
  { lastRead: "2026-06-19 14:33:18", unread: 141 }
);
assert.strictEqual(parseUnreadNotifications(null), null, "failed call falls back");
assert.strictEqual(parseUnreadNotifications({ unread: 3 }), null, "no date falls back");
assert.strictEqual(parseUnreadNotifications({ lastread: "x" }), null, "no count falls back");

// The bridge date uses a space and no zone; it is UTC.
assert.strictEqual(
  parseHiveDate("2026-06-19 14:33:18").getTime(),
  Date.UTC(2026, 5, 19, 14, 33, 18)
);

console.log("unread: ok");

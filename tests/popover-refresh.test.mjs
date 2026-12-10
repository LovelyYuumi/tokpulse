import assert from "node:assert/strict";
import { test } from "node:test";
import { shouldRefreshOnPopoverOpen } from "../src/lib/usageSnapshot.ts";

const last = 1_800_000_000_000;

test("reopening several times within a fresh window does not queue a new full scan", () => {
  for (let second = 0; second < 20; second++) {
    assert.equal(shouldRefreshOnPopoverOpen(last, false, last + second * 1_000), false);
  }
  assert.equal(shouldRefreshOnPopoverOpen(last, false, last + 20_000), true);
});

test("the first open or a backwards clock can refresh when idle, but not during active collection", () => {
  assert.equal(shouldRefreshOnPopoverOpen(null, false, last), true);
  assert.equal(shouldRefreshOnPopoverOpen(last, false, last - 1), true);
  assert.equal(shouldRefreshOnPopoverOpen(null, true, last), false);
  assert.equal(shouldRefreshOnPopoverOpen(last, true, last + 60_000), false);
});

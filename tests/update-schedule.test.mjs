import test from "node:test";
import assert from "node:assert/strict";
import { UpdateSchedule } from "../src/lib/updateSchedule.ts";

const minute = 60_000;
const hour = 60 * minute;

function fixture(t) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1_800_000_000_000 });
  const schedule = new UpdateSchedule();
  const calls = [];
  const check = () => {
    if (schedule.begin()) calls.push(Date.now());
  };
  schedule.enable(check);
  return { schedule, calls, check, clock: t.mock.timers };
}

test("a cold start runs once at 3s and the hourly interval starts on completion", (t) => {
  const { schedule, calls, clock } = fixture(t);
  schedule.wake();
  clock.tick(2999);
  assert.equal(calls.length, 0);
  clock.tick(1);
  assert.equal(calls.length, 1);
  assert.equal(schedule.checking, true);
  clock.tick(minute);
  schedule.finish(true);
  clock.tick(hour - 1);
  assert.equal(calls.length, 1);
  clock.tick(1);
  assert.equal(calls.length, 2);
});

test("resume before the deadline only rearms the remaining time, missed hours collapse to one request", (t) => {
  const { schedule, calls, clock } = fixture(t);
  clock.tick(3000);
  schedule.finish(true);
  clock.setTime(Date.now() + 50 * minute);
  schedule.wake();
  clock.tick(10 * minute - 1);
  assert.equal(calls.length, 1);
  clock.tick(1);
  assert.equal(calls.length, 2);
  schedule.finish(true);
  clock.setTime(Date.now() + 8 * hour);
  schedule.wake();
  schedule.wake();
  clock.tick(1);
  assert.equal(calls.length, 3);
  assert.equal(schedule.begin(), false);
  schedule.finish(true);
  schedule.wake();
  assert.equal(calls.length, 3);
});

test("failed checks retry every 15 minutes including after wake and return to hourly on success", (t) => {
  const { schedule, calls, clock } = fixture(t);
  clock.tick(3000);
  schedule.finish(false);
  clock.tick(15 * minute - 1);
  schedule.wake();
  assert.equal(calls.length, 1);
  clock.tick(1);
  assert.equal(calls.length, 2);
  schedule.finish(false);
  clock.setTime(Date.now() + 20 * minute);
  schedule.wake();
  assert.equal(calls.length, 3);
  schedule.finish(true);
  clock.tick(hour - 1);
  assert.equal(calls.length, 3);
  clock.tick(1);
  assert.equal(calls.length, 4);
});

test("manual checks bypass and replace startup and pending retries without overlap", (t) => {
  const { schedule, check, calls, clock } = fixture(t);
  check();
  check();
  clock.tick(3000);
  assert.equal(calls.length, 1);
  schedule.finish(false);
  clock.tick(minute);
  check();
  schedule.finish(true);
  clock.tick(hour - 1);
  assert.equal(calls.length, 2);
  clock.tick(1);
  assert.equal(calls.length, 3);
});

test("disable cancels timers and wake checks, even if the in-flight check fails", (t) => {
  const { schedule, check, calls, clock } = fixture(t);
  schedule.disable();
  clock.tick(hour);
  schedule.wake();
  assert.equal(calls.length, 0);
  check();
  schedule.finish(false);
  clock.tick(hour);
  assert.equal(calls.length, 1);
  schedule.enable(check);
  clock.tick(1);
  assert.equal(calls.length, 2);
  schedule.disable();
  schedule.finish(false);
  schedule.wake();
  clock.tick(hour);
  assert.equal(calls.length, 2);
});

test("a backwards wall clock cannot postpone retry indefinitely", (t) => {
  const { schedule, calls, clock } = fixture(t);
  clock.tick(3000);
  schedule.finish(false);
  clock.setTime(Date.now() - 48 * hour);
  schedule.wake();
  clock.tick(15 * minute);
  assert.equal(calls.length, 2);
});

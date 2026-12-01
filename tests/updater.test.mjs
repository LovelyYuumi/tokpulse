import test from "node:test";
import assert from "node:assert/strict";
import { compareSemver, selectReleaseAssetUrl, shouldRunAutoUpdateCheck } from "../src/lib/semver.ts";

test("compareSemver orders versions and pre-releases accurately", () => {
  assert.equal(compareSemver("v0.2.0", "0.1.0"), 1);
  assert.equal(compareSemver("0.1.10", "0.1.2"), 1);
  assert.equal(compareSemver("0.1.0", "v0.1.0"), 0);
  assert.equal(compareSemver("0.2.0-beta.1", "0.2.0"), -1);
  assert.equal(compareSemver("0.1.0", "0.2.0"), -1);
});

test("selectReleaseAssetUrl chooses matching Windows and macOS installers", () => {
  const assets = [
    { name: "TokPulse_0.2.0_x64-setup.exe", browser_download_url: "https://example.com/win.exe" },
    { name: "TokPulse_0.2.0_aarch64.dmg", browser_download_url: "https://example.com/mac-arm.dmg" },
    { name: "TokPulse_0.2.0_x64.dmg", browser_download_url: "https://example.com/mac-x64.dmg" },
  ];
  assert.equal(selectReleaseAssetUrl(assets, "windows", "x86_64"), "https://example.com/win.exe");
  assert.equal(selectReleaseAssetUrl(assets, "macos", "aarch64"), "https://example.com/mac-arm.dmg");
  assert.equal(selectReleaseAssetUrl(assets, "macos", "x86_64"), "https://example.com/mac-x64.dmg");
});

test("shouldRunAutoUpdateCheck runs unconditionally on startup and respects cooldown for periodic checks", () => {
  const intervalMs = 4 * 60 * 60 * 1000;
  const nowMs = 1_800_000_000_000;

  assert.equal(shouldRunAutoUpdateCheck("startup", nowMs - 60_000, nowMs, intervalMs), true);
  assert.equal(shouldRunAutoUpdateCheck("periodic", nowMs - 60_000, nowMs, intervalMs), false);
  assert.equal(shouldRunAutoUpdateCheck("periodic", 0, nowMs, intervalMs), true);
  assert.equal(shouldRunAutoUpdateCheck("periodic", nowMs - intervalMs, nowMs, intervalMs), true);
});

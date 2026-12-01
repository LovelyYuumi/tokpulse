// Pure semantic version & GitHub Release asset matching helpers.

export interface ReleaseAsset {
  name: string;
  browser_download_url: string;
}

export function normalizeVersion(raw: string): number[] {
  const cleaned = raw.trim().replace(/^v/i, "").split(/[-+]/)[0] ?? "";
  if (!cleaned) return [0, 0, 0];
  const parts = cleaned.split(".").map((segment) => {
    const n = Number.parseInt(segment, 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  });
  while (parts.length < 3) parts.push(0);
  return parts;
}

export function compareSemver(a: string, b: string): number {
  const pa = normalizeVersion(a);
  const pb = normalizeVersion(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  const preA = a.includes("-");
  const preB = b.includes("-");
  if (preA !== preB) return preA ? -1 : 1;
  return 0;
}

export function selectReleaseAssetUrl(
  assets: ReleaseAsset[],
  os: string,
  arch: string,
): string | null {
  const normOs = os.toLowerCase();
  const normArch = arch.toLowerCase();

  if (normOs === "windows") {
    const exe = assets.find((a) => a.name.toLowerCase().endsWith(".exe"));
    return exe?.browser_download_url ?? null;
  }

  if (normOs === "macos" || normOs === "darwin") {
    const dmgs = assets.filter((a) => a.name.toLowerCase().endsWith(".dmg"));
    if (!dmgs.length) return null;
    const wantArm = normArch.includes("aarch64") || normArch.includes("arm64");
    const matched = dmgs.find((a) => {
      const lower = a.name.toLowerCase();
      return wantArm
        ? lower.includes("aarch64") || lower.includes("arm64")
        : lower.includes("x64") || lower.includes("x86_64");
    });
    return (matched ?? dmgs[0]).browser_download_url;
  }

  return null;
}

export function shouldRunAutoUpdateCheck(
  trigger: "startup" | "periodic",
  lastCheckedAt: number,
  nowMs: number,
  intervalMs: number,
): boolean {
  if (trigger === "startup") return true;
  return !(lastCheckedAt > 0 && nowMs - lastCheckedAt < intervalMs);
}

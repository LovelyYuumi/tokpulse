/** Only true zero and full readings should look empty or full. Keep sorting numeric. */
export function quotaPercent(remaining: number | null | undefined): string {
  if (remaining == null || !Number.isFinite(remaining)) return "—";
  if (remaining <= 0) return "0%";
  if (remaining >= 100) return "100%";
  // Subtracting 99.9 from 100 can yield 0.09999999999999432.
  if (remaining < 0.1 - 1e-12) return "<0.1%";
  const tenths = Math.round(remaining * 10);
  return tenths === 1000 ? ">99.9%" : tenths / 10 + "%";
}

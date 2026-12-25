import { Fragment, useContext, useId, useMemo, useState, type ReactNode } from "react";
import * as Fmt from "../lib/fmt";
import { data, L } from "../lib/i18n";
import { modelPerf, type CodexServiceTier, type PerfModelStat, type PerfStat, type TokenModelStat } from "../lib/types";
import { CodexTierInspector, CodexTierLedger } from "./CodexTierLedger";
import { Icon } from "./Icon";
import { CompactCards, Disclosure, HStack, Spacer } from "./kit";
import { fill, fs, rgba, T, type RGB } from "./theme";

const MONO = "var(--mono)";

export interface ModelRow {
  id: string;
  name: string;
  pin: number;
  pout: number;
  pcr: number;
  cost: number;
  costCny?: number | null;
  credits?: number;
  total: number;
  hit: number;
  tokIn: number;
  tokOut: number;
  tokCR: number;
  tokCW: number;
  tokReason?: number;
  webSearches?: number;
  webFetches?: number;
  componentsAreSubtotals?: boolean;
  priceRef?: string | null;
  perf?: PerfModelStat;
  serviceTiers?: CodexServiceTier[];
  hasBreakdown: boolean;
}

export type LazyModelRows = ModelRow[] | { count: number; build: () => ModelRow[] };

function DetailTag({ value, label, tint }: { value: string; label: string; tint: RGB }) {
  return (
    <span className="tag" style={{ background: rgba(tint, 0.08), boxShadow: `inset 0 0 0 0.5px ${rgba(tint, 0.18)}` }}>
      <span style={{ fontSize: fs(9.5), color: T.secondary }}>{label}</span>
      <span style={{ fontSize: fs(10), fontWeight: 600, fontFamily: MONO, color: T.primary }}>{value}</span>
    </span>
  );
}

function TintTag({ tint, children, title, strong = false }: { tint: RGB; children: ReactNode; title?: string; strong?: boolean }) {
  return (
    <span
      className="tag"
      title={title}
      style={{
        background: rgba(tint, strong ? 0.12 : 0.08),
        boxShadow: `inset 0 0 0 0.5px ${rgba(tint, strong ? 0.25 : 0.18)}`,
      }}
    >
      {children}
    </span>
  );
}

function WebToolBadge({ label, count, icon, tint }: { label: string; count: number; icon?: string; tint: RGB }) {
  return (
    <TintTag tint={tint} title={label}>
      {icon ? (
        <span role="img" aria-label={label} style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
          <Icon name={icon} size={fs(9)} />×{count}
        </span>
      ) : label}
    </TintTag>
  );
}

export function ModelDetailRow({ row, tint, showTiers = true }: { row: ModelRow; tint: RGB; showTiers?: boolean }) {
  const tagValue = { fontSize: fs(10), fontWeight: 600, fontFamily: MONO, color: rgba(tint) } as const;
  const tagLabel = { fontSize: fs(9.5), color: T.secondary } as const;
  const sub = row.componentsAreSubtotals;
  const perf = row.perf;
  return (
    <div style={{ display: "flex", paddingTop: 5, paddingBottom: 2 }}>
      <div style={{ width: 20, flex: "none" }} />
      <div style={{ display: "flex", flexWrap: "wrap", gap: 4, minWidth: 0 }}>
        <DetailTag value={`↓ ${Fmt.human(row.tokIn)}`} label={L("输入")} tint={tint} />
        <DetailTag value={`↑ ${Fmt.human(row.tokOut)}`} label={L("输出")} tint={tint} />
        {row.tokCR > 0 && <DetailTag value={`⚡ ${Fmt.human(row.tokCR)}`} label={sub ? L("其中缓存读") : L("缓存读")} tint={tint} />}
        {row.tokCW > 0 && <DetailTag value={`✎ ${Fmt.human(row.tokCW)}`} label={sub ? L("其中缓存写") : L("缓存写")} tint={tint} />}
        {(row.tokReason ?? 0) > 0 && (
          <DetailTag value={`◉ ${Fmt.human(row.tokReason ?? 0)}`} label={sub ? L("其中推理") : L("推理")} tint={tint} />
        )}
        {perf && (
          <TintTag
            tint={tint}
            title={
              (perf.en ?? 0) > 0
                ? L("输出 token 总数 ÷ 记录耗时；%@ 个请求中，%@ 个包含首字等待，无法还原纯生成速度", perf.n, perf.en)
                : perf.ttft == null
                ? L("平均输出速度来自 %@ 个请求", perf.n)
                : L("平均输出速度来自 %@ 个请求，TTFT 中位数来自其中 %@ 个", perf.n, perf.tn ?? perf.n)
            }
          >
            <span style={tagLabel}>{(perf.en ?? 0) > 0 ? L("平均速度（含等待）") : L("平均速度")}</span>
            <span style={tagValue}>{Fmt.tps(perf.tps)}</span>
            {perf.ttft != null && (
              <>
                <span style={{ ...tagValue, opacity: 0.6 }}>·</span>
                <span style={tagLabel}>{L("TTFT 中位数")}</span>
                <span style={tagValue}>{Fmt.seconds(perf.ttft)}</span>
              </>
            )}
          </TintTag>
        )}
        {row.hit > 0 && (
          <TintTag tint={tint}>
            <span style={tagLabel}>{L("命中")}</span>
            <span style={tagValue}>{row.hit.toFixed(0)}%</span>
          </TintTag>
        )}
        {(row.pin > 0 || row.pout > 0) && (
          <TintTag
            tint={tint}
            strong
            title={
              row.priceRef ? L("没有公开价格，按 %@ 的单价估算", data(row.priceRef)) : L("每百万 token 的输入 / 输出单价，读 = 缓存读")
            }
          >
            <span style={tagValue}>{row.priceRef ? "≈$" : "$"}</span>
            <span style={tagValue}>
              {Fmt.g2(row.pin)}/{Fmt.g2(row.pout)}
            </span>
            {row.pcr > 0 && (
              <>
                <span style={{ ...tagValue, opacity: 0.6 }}>·</span>
                <span style={tagLabel}>{L("读")}</span>
                <span style={tagValue}>{Fmt.g2(row.pcr)}</span>
              </>
            )}
          </TintTag>
        )}
        {showTiers && (row.serviceTiers?.length ?? 0) > 0 && (
          <CodexTierLedger model={row} tint={tint} />
        )}
      </div>
    </div>
  );
}

const COMPACT_ROWS = 4;

function CompactModelTable({ rows, tint, label }: { rows: ModelRow[]; tint: RGB; label?: string }) {
  const tableId = useId();
  const [showAll, setShowAll] = useState(false);
  const [detail, setDetail] = useState<string | null>(null);
  const sorted = [...rows].sort((a, b) => b.total - a.total);
  const visibleRows = showAll ? sorted : sorted.slice(0, COMPACT_ROWS);
  const includesWait = visibleRows.some(({ perf }) => (perf?.en ?? 0) > 0);
  return (
    <div className="pop-models">
      <table id={tableId} className="pop-model-table" aria-label={L("按模型 (%@)", rows.length)}>
        {label && <caption>{label}</caption>}
        <thead>
          <tr>
            <th scope="col">{L("模型")}</th>
            <th scope="col" title={L("平均输出速度")}>tok/s</th>
            <th scope="col">{L("缓存命中")}</th>
            <th scope="col">Token</th>
          </tr>
        </thead>
        <tbody>
          {visibleRows.map((row, index) => {
            const name = data(row.name);
            const expanded = detail === row.id;
            const drawerId = `${tableId}-${index}`;
            const speed = row.perf && row.perf.n > 0 && Number.isFinite(row.perf.tps) && row.perf.tps > 0 ? row.perf : null;
            return (
              <Fragment key={row.id}>
                <tr>
                  <th scope="row">
                    {row.hasBreakdown ? (
                      <button type="button" className="plain pop-model-trigger" title={name} aria-expanded={expanded} aria-controls={drawerId} onClick={() => setDetail(expanded ? null : row.id)}>
                        <Icon name={expanded ? "chevron.down" : "chevron.right"} size={9} /><span>{name}</span>
                      </button>
                    ) : <span title={name}>{name}</span>}
                  </th>
                  <td>{speed ? <span title={Fmt.tps(speed.tps)}>{Fmt.tps(speed.tps).replace(/\s+tok\/s$/, "")}{(speed.en ?? 0) > 0 ? "*" : ""}</span> : "—"}</td>
                  <td>{row.hit > 0 ? `${Math.round(row.hit)}%` : "—"}</td>
                  <td>{row.total > 0 ? Fmt.human(row.total) : "—"}</td>
                </tr>
                {row.hasBreakdown && (
                  <tr id={drawerId} className="pop-model-detail" hidden={!expanded}>
                    <td colSpan={4}>{expanded && <ModelDetailRow row={row} tint={tint} showTiers={false} />}</td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      {(includesWait || rows.length > COMPACT_ROWS) && (
        <div className="pop-model-foot">
          {includesWait && <span>{L("* 速度含首字等待")}</span>}
          {rows.length > COMPACT_ROWS && (
            <button type="button" className="plain pop-model-more" aria-controls={tableId} aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
              {showAll ? L("收起其余模型") : L("查看全部 %@ 个模型", rows.length)}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function ModelDisclosure(props: {
  rows: LazyModelRows;
  tint: RGB;
  periodLabel: string;
  defaultOpen?: boolean;
  alwaysShowCost?: boolean;
  compactLabel?: string;
}) {
  const compact = useContext(CompactCards);
  const count = Array.isArray(props.rows) ? props.rows.length : props.rows.count;
  const resolved = useMemo(
    () => (compact && count > 0 ? (Array.isArray(props.rows) ? props.rows : props.rows.build()) : []),
    [compact, count, props.rows],
  );
  return compact && resolved.length > 0
    ? <CompactModelTable rows={resolved} tint={props.tint} label={props.compactLabel} />
    : compact ? null : <FullModelDisclosure {...props} />;
}

function FullModelDisclosure({
  rows: source,
  tint,
  periodLabel,
  defaultOpen = false,
  alwaysShowCost = false,
}: {
  rows: LazyModelRows;
  tint: RGB;
  periodLabel: string;
  defaultOpen?: boolean;
  alwaysShowCost?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const count = Array.isArray(source) ? source.length : source.count;
  const rows = useMemo(
    () => (open ? (Array.isArray(source) ? source : source.build()) : []),
    [open, source],
  );
  const toggle = (id: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return (
    <CodexTierInspector rows={rows} open={open} expanded={expanded}>
      <Disclosure open={open} onToggle={() => setOpen((v) => !v)} label={L("按模型 (%@)", count)} tint={tint} />
      {open && (
        <div style={{ padding: 10, borderRadius: 8, background: fill(0.05), display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={{ fontSize: fs(11), fontWeight: 600, color: T.secondary }}>{L("按模型 · %@", periodLabel)}</span>
          {rows.map((row) => {
            const isExpanded = expanded.has(row.id);
            const webSearches = row.webSearches ?? 0;
            const webFetches = row.webFetches ?? 0;
            const hasWebTools = webSearches > 0 || webFetches > 0;
            const name = data(row.name);
            const compactWebTools = name.length > 18 || (webSearches > 0 && webFetches > 0);
            return (
              <div key={row.id} style={{ display: "flex", flexDirection: "column" }}>
                <button
                  className="plain"
                  onClick={() => row.hasBreakdown && toggle(row.id)}
                  style={{
                    display: "flex", alignItems: hasWebTools ? "center" : "flex-start",
                    gap: 7, width: "100%", cursor: row.hasBreakdown ? "pointer" : "default",
                  }}
                >
                  <span style={{ width: 8, height: 16, display: "grid", placeItems: "center", flex: "none" }}>
                    {row.hasBreakdown && (
                      <Icon name={isExpanded ? "chevron.down" : "chevron.right"} size={fs(8)} color={T.tertiary} strokeWidth={3} />
                    )}
                  </span>
                  <span style={{ width: 5, height: 5, borderRadius: 3, background: rgba(tint, 0.7), marginTop: hasWebTools ? 0 : 6, flex: "none" }} />
                  <span style={{ display: "flex", alignItems: "center", gap: 4, minWidth: 0, flex: hasWebTools ? "1 1 0" : undefined }}>
                    <span
                      title={hasWebTools ? name : undefined}
                      style={{
                        fontSize: fs(11.5), color: T.primary, textAlign: "left", minWidth: 0,
                        ...(hasWebTools ? { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } : { overflowWrap: "anywhere" }),
                      }}
                    >
                      {name}
                    </span>
                    {hasWebTools && (
                      <span style={{ display: "flex", flex: "none", gap: 4, fontSize: fs(9), color: T.secondary, whiteSpace: "nowrap" }}>
                        {webSearches > 0 && (
                          <WebToolBadge label={L("搜索 ×%@", webSearches)} count={webSearches}
                            icon={compactWebTools ? "magnifyingglass" : undefined} tint={tint} />
                        )}
                        {webFetches > 0 && (
                          <WebToolBadge label={L("网页读取 ×%@", webFetches)} count={webFetches}
                            icon={compactWebTools ? "doc.text" : undefined} tint={tint} />
                        )}
                      </span>
                    )}
                  </span>
                  {!hasWebTools && <Spacer />}
                  <HStack gap={6} style={{ flex: "none" }}>
                    {row.total > 0 && <span style={{ fontSize: fs(9.5), fontFamily: MONO, color: T.secondary }}>{Fmt.human(row.total)}</span>}
                    {row.hit > 0 && (
                      <span
                        style={{ fontSize: fs(9.5), fontFamily: MONO, color: T.secondary, padding: "1px 4px", borderRadius: 999, background: fill(0.06) }}
                      >
                        {row.hit.toFixed(0)}%
                      </span>
                    )}
                    {alwaysShowCost ? (
                      <span style={{ fontSize: fs(11.5), fontWeight: 600, fontFamily: MONO, color: T.primary }}>
                        ${row.cost.toFixed(2)}
                      </span>
                    ) : (row.cost > 0 || (row.costCny ?? 0) > 0) && (
                      <span style={{ fontSize: fs(11.5), fontWeight: 600, fontFamily: MONO, color: T.primary }}>
                        {Fmt.nativeMoney(row.cost, row.costCny)}
                      </span>
                    )}
                    {(row.credits ?? 0) > 0 && (
                      <span style={{ fontSize: fs(11.5), fontWeight: 600, fontFamily: MONO, color: T.primary }}>
                        {Fmt.credits(row.credits ?? 0)} C
                      </span>
                    )}
                  </HStack>
                </button>
                {isExpanded && row.hasBreakdown && <ModelDetailRow row={row} tint={tint} />}
              </div>
            );
          })}
        </div>
      )}
    </CodexTierInspector>
  );
}

export function tokenModelHit(m: TokenModelStat): number {
  const denom = (m.cr ?? 0) + (m.cw ?? 0) + m.in;
  return denom > 0 ? ((m.cr ?? 0) / denom) * 100 : 0;
}

export function tokenModelTotal(m: TokenModelStat, reasonIncludedInOutput = false): number {
  if (m.tokens && m.tokens > 0) return m.tokens;
  return m.in + m.out + (m.cr ?? 0) + (m.cw ?? 0) + (reasonIncludedInOutput ? 0 : (m.reason ?? 0));
}

export function tokenModelRows(
  models: TokenModelStat[],
  { reasonIncludedInOutput = false, inclusiveIO = false, perf }: { reasonIncludedInOutput?: boolean; inclusiveIO?: boolean; perf?: PerfStat | null } = {},
): ModelRow[] {
  return models.map((m) => {
    const cr = m.cr ?? 0;
    const cw = m.cw ?? 0;
    const reason = m.reason ?? 0;
    return {
      id: m.model_id ?? m.name,
      name: m.name,
      pin: m.pin ?? 0,
      pout: m.pout ?? 0,
      pcr: m.pcr ?? 0,
      cost: m.cost ?? 0,
      costCny: m.cost_cny,
      credits: m.credits ?? 0,
      total: tokenModelTotal(m, reasonIncludedInOutput),
      hit: tokenModelHit(m),
      tokIn: inclusiveIO ? m.in + cr + cw : m.in,
      tokOut: inclusiveIO ? m.out + reason : m.out,
      tokCR: cr,
      tokCW: cw,
      tokReason: reason,
      componentsAreSubtotals: inclusiveIO,
      priceRef: m.pref,
      perf: modelPerf(perf, m.name),
      serviceTiers: m.service_tiers,
      hasBreakdown:
        m.in + m.out + cr + cw + reason > 0 || (m.cost ?? 0) > 0 || (m.credits ?? 0) > 0 || (m.pin ?? 0) > 0 || (m.pout ?? 0) > 0,
    };
  });
}

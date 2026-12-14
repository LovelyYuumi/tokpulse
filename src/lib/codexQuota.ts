import { L } from "./i18n";
import type { CodexStat } from "./types";

export function codexQuotaHint(stat: CodexStat | undefined, pin?: string) {
  if (!stat) return null;
  switch (stat.quota_failure) {
    case "api_key": return L("当前为 API Key 登录，请切换到 ChatGPT 账号");
    case "custom_provider": return L("当前使用第三方服务，未查询官方额度");
    case "disabled": return L("已关闭 Codex 在线额度查询");
    case "no_auth": return L("未读到登录信息，请检查本机 Codex 登录");
    case "auth_rejected": return L("登录验证失败，请重新登录 Codex");
    case "forbidden": return L("无法访问额度，请检查账号和网络");
    case "rate_limited": return L("额度查询受限，请稍后重试");
    case "tls": return L("证书验证失败，请检查网络和系统时间");
    case "network": return L("连接失败，请检查网络或代理后刷新");
    case "http": return L("额度服务请求失败，请稍后重试");
    case "response": return L("未取得有效额度，请稍后重试");
    case "waiting": return L("上次查询失败，正在等待重试");
  }
  if (pin === "fixed:codex:codex-week" && stat.pw == null && stat.p5 != null) {
    return L("仅检测到 5 小时额度，可切换关注");
  }
  if (pin === "fixed:codex:codex-5h" && stat.p5 == null && stat.pw != null) {
    return L("仅检测到周额度，可切换关注");
  }
  if (pin && (pin.endsWith("-week") ? stat.pw != null : stat.p5 != null)) {
    return L("上次读数已失效，请刷新额度");
  }
  return null;
}

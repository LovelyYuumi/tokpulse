import { call, inTauri } from "./collector";
import { L } from "./i18n";

export async function readTokeiFile(name: string): Promise<string | null> {
  if (!inTauri) {
    const response = await fetch(`/__tokpulse/file?name=${encodeURIComponent(name)}`).catch(() => null);
    return response?.ok ? response.text() : null;
  }
  return (await call<string | null>("read_tokei_file", { name })) ?? null;
}

export async function writeTokeiFile(name: string, content: string): Promise<void> {
  await call("write_tokei_file", { name, content });
}

export async function readTokPulseFile(name: string): Promise<string | null> {
  if (!inTauri) {
    const response = await fetch(`/__tokpulse/file?scope=tokpulse&name=${encodeURIComponent(name)}`).catch(() => null);
    return response?.ok ? response.text() : null;
  }
  return (await call<string | null>("read_tokpulse_file", { name })) ?? null;
}

export async function writeTokPulseFile(name: string, content: string): Promise<void> {
  await call("write_tokpulse_file", { name, content });
}

export async function readTokeiConfig(): Promise<Record<string, unknown>> {
  return (await call<Record<string, unknown>>("read_tokei_config")) ?? {};
}

export async function updateTokeiConfig(patch: Record<string, unknown>): Promise<Record<string, unknown>> {
  return (await call<Record<string, unknown>>("update_tokei_config", { patch })) ?? {};
}

export type SecretProvider = "sub2api" | "zai" | "minimax";

export async function hasSecret(provider: SecretProvider): Promise<boolean> {
  return Boolean(await call<boolean>("has_secret", { provider }));
}

export async function setSecret(provider: SecretProvider, value: string): Promise<void> {
  await call("set_secret", { provider, value });
}

export async function deleteSecret(provider: SecretProvider): Promise<void> {
  await call("delete_secret", { provider });
}

export async function autostartEnabled(): Promise<boolean> {
  if (!inTauri) return false;
  const { isEnabled } = await import("@tauri-apps/plugin-autostart");
  return isEnabled();
}

export async function setAutostart(on: boolean): Promise<void> {
  if (!inTauri) return;
  const { enable, disable } = await import("@tauri-apps/plugin-autostart");
  await (on ? enable() : disable());
  await pushTrayMenu();
}

export async function pushTrayMenu(): Promise<void> {
  await call("set_tray_menu_labels", {
    open: L("打开主面板"),
    hud: L("显示/隐藏悬浮胶囊"),
    refresh: L("立即刷新"),
    settings: L("设置"),
    checkUpdate: L("检查更新"),
    autostart: L("登录时启动"),
    quit: L("退出"),
  });
}

export async function pushTrayTitle(text: string): Promise<void> {
  await call("set_tray_title", { text });
}

export async function pushTrayIcon(pngBytes: number[], isTemplate: boolean): Promise<void> {
  await call("set_tray_icon", { pngBytes, isTemplate });
}

export async function openExternal(url: string): Promise<void> {
  if (!inTauri) {
    window.open(url, "_blank");
    return;
  }
  const { openUrl } = await import("@tauri-apps/plugin-opener");
  await openUrl(url);
}

export interface EngineDiagnostics {
  daemon: {
    warm: boolean;
    pid: number | null;
    calls: number;
    last_elapsed_ms: number | null;
    restarts: number;
  };
  watcher: {
    active: boolean;
    watched_dirs: number;
  };
}

export async function fetchEngineDiagnostics(): Promise<EngineDiagnostics | null> {
  if (!inTauri) return null;
  return (await call<EngineDiagnostics>("get_engine_diagnostics")) ?? null;
}

export async function fetchPlatformInfo(): Promise<[string, string]> {
  if (inTauri) {
    const info = await call<[string, string]>("get_platform_info");
    if (info) return info;
  }
  const ua = typeof navigator !== "undefined" ? navigator.userAgent.toLowerCase() : "";
  if (ua.includes("mac")) return ["macos", ua.includes("arm") ? "aarch64" : "x86_64"];
  return ["windows", "x86_64"];
}

export async function saveAnnualPoster(year: number, pngBytes: Uint8Array): Promise<string | null> {
  if (!inTauri) return null;
  return (await call<string>("save_annual_poster", { year, pngBytes: Array.from(pngBytes) })) ?? null;
}

export interface OnboardingStatus {
  should_show: boolean;
}

export async function fetchOnboardingStatus(): Promise<OnboardingStatus | null> {
  if (!inTauri) return null;
  return (await call<OnboardingStatus>("get_onboarding_status")) ?? null;
}

export async function completeOnboarding(): Promise<void> {
  if (!inTauri) return;
  await call("complete_onboarding");
}

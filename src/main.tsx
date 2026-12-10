import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { HudCapsule } from "./hud/HudCapsule";
import { PopoverApp } from "./popover/PopoverApp";
import { call, inTauri } from "./lib/collector";
import { prepareLanguage, updateDocumentLanguage } from "./lib/i18n";
import { getPref, setPref } from "./lib/prefs";
import { applyPrivacyMaskAttr } from "./lib/privacyMask";
import { UsageProvider } from "./lib/store";
import { isHudSurface, isPopoverSurface, surfaceMode } from "./lib/surface";
import { initThemeListener } from "./lib/themeMode";
import { CARD_CONFIG_KEYS, PRIVACY_CONFIG_KEYS, writeCollectorFlag } from "./pages/settings/collectorConfig";
import { CARDS } from "./cards/registry";
import "./styles/global.css";

document.documentElement.dataset.surface = surfaceMode;
initThemeListener();
applyPrivacyMaskAttr();

async function syncCollectorConfig(): Promise<void> {
  if (!inTauri || isHudSurface || isPopoverSurface) return;
  const patch: Record<string, boolean> = {};
  for (const spec of CARDS) {
    const configKey = CARD_CONFIG_KEYS[spec.visibleKey];
    if (configKey) patch[configKey] = getPref(spec.visibleKey, spec.visibleDefault);
  }
  for (const [prefKey, configKey] of Object.entries(PRIVACY_CONFIG_KEYS)) {
    if (prefKey === "shareBasicActivity") continue;
    patch[configKey] = getPref(prefKey, false);
  }
  if (patch.minimax_quota_enabled) {
    patch.minimax_quota_enabled = await call<boolean>("has_secret", { provider: "minimax" }).catch(() => false) ?? false;
  }
  const saved = await call<Record<string, unknown>>("update_tokei_config", { patch }).catch(() => null);
  if (saved) {
    for (const [prefKey, configKey] of Object.entries(PRIVACY_CONFIG_KEYS)) {
      if (prefKey === "shareBasicActivity") continue;
      if (typeof saved[configKey] === "boolean") setPref(prefKey, saved[configKey]);
    }
  }
  await writeCollectorFlag("qwenwork_quota_enabled", getPref("qwenWorkQuotaEnabled", false)).catch(() => {});
}

const collectorReady = syncCollectorConfig();

void prepareLanguage().then(() => {
  updateDocumentLanguage();
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      {isHudSurface ? (
        <UsageProvider shared>
          <HudCapsule />
        </UsageProvider>
      ) : isPopoverSurface ? (
        <UsageProvider shared>
          <PopoverApp />
        </UsageProvider>
      ) : (
        <App collectorReady={collectorReady} />
      )}
    </StrictMode>,
  );
});

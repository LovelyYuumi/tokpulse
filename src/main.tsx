import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { prepareLanguage, updateDocumentLanguage } from "./lib/i18n";
import { applyPrivacyMaskAttr } from "./lib/privacyMask";
import { UsageProvider } from "./lib/store";
import { isHudSurface, isPopoverSurface, surfaceMode } from "./lib/surface";
import { initThemeListener } from "./lib/themeMode";
import { setSurfaceVisible } from "./themes/appearance";
import "./styles/global.css";
import "./themes/effects.css";

document.documentElement.dataset.surface = surfaceMode;
initThemeListener();
applyPrivacyMaskAttr();

// A hidden native panel can still have a visible WebView. Only suspend graphics, never collection.
async function trackSurfaceVisibility() {
  const [{ listen }, { getCurrentWindow }] = await Promise.all([
    import("@tauri-apps/api/event"), import("@tauri-apps/api/window"),
  ]);
  let receivedEvent = false;
  const update = (visible: boolean) => {
    receivedEvent = true;
    setSurfaceVisible(visible);
  };
  await Promise.all([
    listen(`tokpulse://${surfaceMode}-shown`, () => update(true)),
    listen(`tokpulse://${surfaceMode}-hidden`, () => update(false)),
  ]);
  const visible = await getCurrentWindow().isVisible();
  if (!receivedEvent) setSurfaceVisible(visible);
}

if (!isHudSurface && "__TAURI_INTERNALS__" in window) {
  void trackSurfaceVisibility().catch(() => { /* Use browser visibility events when native APIs are unavailable. */ });
}

async function loadSurface() {
  if (isHudSurface) {
    const { HudCapsule } = await import("./hud/HudCapsule");
    return <UsageProvider shared><HudCapsule /></UsageProvider>;
  }
  if (isPopoverSurface) {
    const { PopoverApp } = await import("./popover/PopoverApp");
    return <UsageProvider shared><PopoverApp /></UsageProvider>;
  }
  const collectorReady = import("./pages/settings/collectorConfig").then(({ syncCollectorConfig }) => syncCollectorConfig());
  const { default: App } = await import("./App");
  return <App collectorReady={collectorReady} />;
}

void Promise.all([prepareLanguage(), loadSurface()]).then(([, surface]) => {
  updateDocumentLanguage();
  createRoot(document.getElementById("root")!).render(<StrictMode>{surface}</StrictMode>);
});

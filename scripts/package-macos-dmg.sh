#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -lt 2 ]; then
  echo "Usage: $0 <path/to/TokPulse.app> <path/to/output.dmg>" >&2
  exit 1
fi

APP_PATH="$1"
OUT_DMG="$2"
VOL_NAME="TokPulse"

if [ ! -d "$APP_PATH" ]; then
  echo "Error: App bundle not found: $APP_PATH" >&2
  exit 1
fi

echo "Verifying input app bundle signature..."
codesign --verify --deep --strict --verbose=2 "$APP_PATH"

WORK_DIR="$(mktemp -d)"
STAGE_DIR="${WORK_DIR}/stage"
TMP_DMG="${WORK_DIR}/TokPulse-rw.dmg"
VERIFY_MOUNT="${WORK_DIR}/verify-mount"
RW_DEVICE=""
VERIFY_MOUNTED=0

cleanup() {
  if [ "$VERIFY_MOUNTED" -eq 1 ] && [ -d "$VERIFY_MOUNT" ]; then
    hdiutil detach "$VERIFY_MOUNT" >/dev/null 2>&1 || hdiutil detach -force "$VERIFY_MOUNT" >/dev/null 2>&1 || true
  fi
  if [ -n "$RW_DEVICE" ]; then
    diskutil eject "$RW_DEVICE" >/dev/null 2>&1 || hdiutil detach -force "$RW_DEVICE" >/dev/null 2>&1 || true
  fi
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT

mkdir -p "$STAGE_DIR"
ditto "$APP_PATH" "${STAGE_DIR}/TokPulse.app"
ln -s /Applications "${STAGE_DIR}/Applications"

cat > "${STAGE_DIR}/安装说明.txt" <<'EOF'
TokPulse (脉刻) macOS 安装说明
================================

1. 将 TokPulse.app 拖入右侧 Applications（应用程序）文件夹。

2. 首次打开如遇 macOS 提示“Apple 无法验证 TokPulse 是否包含可能危害 Mac 安全或泄露隐私的恶意软件”：
   方式 A（终端放行）：打开「终端」运行下面这行命令后再打开应用：

     xattr -dr com.apple.quarantine /Applications/TokPulse.app

   方式 B（系统设置）：打开「系统设置 → 隐私与安全性」，在底部找到 TokPulse 后点击「仍要打开」。

3. 更省事的一行终端零弹窗安装命令（无需手动放行）：

     curl -fsSL https://raw.githubusercontent.com/LovelyYuumi/tokpulse/main/scripts/install-macos.sh | bash

4. 使用提示：
   - 按 ⌘P（Command + P）可随时全局开关状态栏弹层。
   - 后续通过应用内自动更新升级新版本时，不再重复弹出 Gatekeeper 拦截。

------------------------------------------------------------
TokPulse macOS First-Launch Guide
------------------------------------------------------------
1. Drag TokPulse.app into Applications.
2. If macOS Gatekeeper blocks first launch, either run:
     xattr -dr com.apple.quarantine /Applications/TokPulse.app
   or click "Open Anyway" in System Settings → Privacy & Security.
3. Or install directly with zero Gatekeeper prompt:
     curl -fsSL https://raw.githubusercontent.com/LovelyYuumi/tokpulse/main/scripts/install-macos.sh | bash
EOF

mkdir -p "$(dirname "$OUT_DMG")"
rm -f "$OUT_DMG"

hdiutil create -volname "$VOL_NAME" -srcfolder "$STAGE_DIR" -ov -format UDRW "$TMP_DMG" >/dev/null

if [ "${TOKPULSE_SKIP_DMG_STYLE:-0}" != "1" ] && [ "${CI:-}" != "true" ] && pgrep -x Finder >/dev/null 2>&1; then
  ATTACH_OUT="$(hdiutil attach -readwrite -noverify "$TMP_DMG")"
  RW_DEVICE="$(echo "$ATTACH_OUT" | awk '/^\/dev\/disk/ {print $1; exit}')"
  VOL_PATH="$(echo "$ATTACH_OUT" | sed -n 's|^.*\(/Volumes/.*\)$|\1|p' | head -n 1)"
  if [ -n "$RW_DEVICE" ] && [ -n "$VOL_PATH" ] && [ -d "$VOL_PATH" ]; then
    DISK_NAME="$(basename "$VOL_PATH")"
    sleep 1
    osascript <<APPLE >/dev/null 2>&1 || true
tell application "Finder"
  tell disk "$DISK_NAME"
    open
    set current view of container window to icon view
    set toolbar visible of container window to false
    set statusbar visible of container window to false
    set bounds of container window to {200, 120, 840, 520}
    set viewOpts to icon view options of container window
    set arrangement of viewOpts to not arranged
    set icon size of viewOpts to 80
    set position of item "TokPulse.app" of container window to {160, 175}
    set position of item "Applications" of container window to {480, 175}
    set position of item "安装说明.txt" of container window to {320, 315}
    close
    open
    delay 1
    close
  end tell
end tell
APPLE
    sync
    for _attempt in 1 2 3 4 5; do
      sleep 1
      if diskutil eject "$RW_DEVICE" >/dev/null 2>&1 || hdiutil detach "$RW_DEVICE" >/dev/null 2>&1; then
        RW_DEVICE=""
        break
      fi
    done
    if [ -n "$RW_DEVICE" ]; then
      hdiutil detach -force "$RW_DEVICE" >/dev/null 2>&1 || true
      RW_DEVICE=""
    fi
    sleep 1
  fi
fi

hdiutil convert "$TMP_DMG" -format UDZO -imagekey zlib-level=9 -o "$OUT_DMG" >/dev/null

mkdir -p "$VERIFY_MOUNT"
hdiutil attach "$OUT_DMG" -nobrowse -readonly -noverify -mountpoint "$VERIFY_MOUNT" >/dev/null
VERIFY_MOUNTED=1

test -d "${VERIFY_MOUNT}/TokPulse.app"
test -L "${VERIFY_MOUNT}/Applications"
test -f "${VERIFY_MOUNT}/安装说明.txt"
codesign --verify --deep --strict --verbose=2 "${VERIFY_MOUNT}/TokPulse.app"

hdiutil detach "$VERIFY_MOUNT" >/dev/null 2>&1 || hdiutil detach -force "$VERIFY_MOUNT" >/dev/null 2>&1 || true
VERIFY_MOUNTED=0

echo "Packaged and verified DMG: ${OUT_DMG}"

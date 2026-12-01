#!/usr/bin/env bash
set -euo pipefail

REPO="LovelyYuumi/tokpulse"
APP_NAME="TokPulse.app"
DEST_APP="/Applications/${APP_NAME}"

if [ "$(uname -s)" != "Darwin" ]; then
  echo "Error: TokPulse macOS installer only supports macOS (Darwin)." >&2
  exit 1
fi

RAW_ARCH="$(uname -m)"
case "$RAW_ARCH" in
  arm64|aarch64)
    DMG_ARCH="aarch64"
    ;;
  x86_64|amd64)
    DMG_ARCH="x64"
    ;;
  *)
    echo "Error: Unsupported macOS architecture: ${RAW_ARCH}" >&2
    exit 1
    ;;
esac

TARGET_TAG="${1:-${TOKPULSE_VERSION:-}}"
if [ -n "$TARGET_TAG" ]; then
  case "$TARGET_TAG" in
    v*) ;;
    *) TARGET_TAG="v${TARGET_TAG}" ;;
  esac
else
  echo "Resolving latest TokPulse release..."
  EFFECTIVE_URL="$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/${REPO}/releases/latest")"
  TARGET_TAG="${EFFECTIVE_URL##*/}"
  if [ -z "$TARGET_TAG" ] || [ "$TARGET_TAG" = "latest" ]; then
    echo "Error: Could not resolve latest release tag from ${EFFECTIVE_URL}" >&2
    exit 1
  fi
fi

VERSION="${TARGET_TAG#v}"
DMG_NAME="TokPulse_${VERSION}_${DMG_ARCH}.dmg"
DMG_URL="https://github.com/${REPO}/releases/download/${TARGET_TAG}/${DMG_NAME}"

TMP_DIR="$(mktemp -d)"
DMG_PATH="${TMP_DIR}/${DMG_NAME}"
MOUNT_DIR="${TMP_DIR}/mount"
MOUNTED=0

cleanup() {
  if [ "$MOUNTED" -eq 1 ] && [ -d "$MOUNT_DIR" ]; then
    hdiutil detach "$MOUNT_DIR" >/dev/null 2>&1 || hdiutil detach -force "$MOUNT_DIR" >/dev/null 2>&1 || true
  fi
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

echo "Downloading ${DMG_NAME} (${TARGET_TAG})..."
curl -fSL --progress-bar "$DMG_URL" -o "$DMG_PATH"

mkdir -p "$MOUNT_DIR"
hdiutil attach "$DMG_PATH" -nobrowse -readonly -noverify -mountpoint "$MOUNT_DIR" >/dev/null
MOUNTED=1

SRC_APP="${MOUNT_DIR}/${APP_NAME}"
if [ ! -d "$SRC_APP" ]; then
  echo "Error: ${APP_NAME} not found inside downloaded DMG." >&2
  exit 1
fi

echo "Verifying code signature..."
codesign --verify --deep --strict "$SRC_APP"

if pgrep -x tokpulse >/dev/null 2>&1; then
  echo "Stopping running TokPulse instance..."
  pkill -x tokpulse >/dev/null 2>&1 || true
  sleep 0.6
fi

echo "Installing to ${DEST_APP}..."
if [ -w /Applications ]; then
  rm -rf "$DEST_APP"
  ditto "$SRC_APP" "$DEST_APP"
  xattr -dr com.apple.quarantine "$DEST_APP" >/dev/null 2>&1 || true
else
  sudo rm -rf "$DEST_APP"
  sudo ditto "$SRC_APP" "$DEST_APP"
  sudo xattr -dr com.apple.quarantine "$DEST_APP" >/dev/null 2>&1 || true
fi

codesign --verify --deep --strict "$DEST_APP"

hdiutil detach "$MOUNT_DIR" >/dev/null 2>&1 || hdiutil detach -force "$MOUNT_DIR" >/dev/null 2>&1 || true
MOUNTED=0

open -a "$DEST_APP"
echo ""
echo "TokPulse ${TARGET_TAG} installed and launched at ${DEST_APP}."
echo "Press Cmd+P anytime to toggle the status-bar popover (按 ⌘P 随时开关状态栏弹层)."

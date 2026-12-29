#!/bin/sh
# Manta IDE Linux x64 one-line installer
# Usage: curl -fsSL https://raw.githubusercontent.com/givememonkblanc/manta-ide/main/install.sh | sh
set -eu

REPO="givememonkblanc/manta-ide"
TAG="${MANTA_IDE_TAG:-v0.2.0-preview.10}"
OS="$(uname -s)"
ARCH="$(uname -m)"

if [ "$OS" != "Linux" ]; then
  echo "Prebuilt Unix tarball is currently Linux x64 only (detected $OS $ARCH)." >&2
  echo "On macOS, build from source: https://github.com/$REPO#run-from-source" >&2
  exit 1
fi

if [ "$ARCH" != "x86_64" ] && [ "$ARCH" != "amd64" ]; then
  echo "Unsupported Linux architecture: $ARCH (x86_64 required)." >&2
  exit 1
fi

ASSET="Manta-IDE-Linux-x64.tar.gz"
BASE_URL="${MANTA_IDE_BASE_URL:-https://github.com/$REPO/releases/download/$TAG}"
INSTALL_DIR="${MANTA_IDE_INSTALL_DIR:-$HOME/.local/share/manta-ide}"
BIN_DIR="${MANTA_IDE_BIN_DIR:-$HOME/.local/bin}"

if [ -f "$INSTALL_DIR/.manta-ide-version" ]; then
  EXISTING_VERSION="$(cat "$INSTALL_DIR/.manta-ide-version")"
  if [ "$EXISTING_VERSION" = "$TAG" ]; then
    echo "Manta IDE $TAG is already installed at $INSTALL_DIR (reinstalling safely)..."
  else
    echo "Existing Manta IDE detected ($EXISTING_VERSION). Updating safely to $TAG..."
  fi
elif [ -x "$INSTALL_DIR/manta-ide" ]; then
  echo "Existing Manta IDE installation detected at $INSTALL_DIR. Updating safely to $TAG..."
fi

TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/manta-ide-install.XXXXXX")"
trap 'rm -rf "$TMP_DIR"' EXIT

echo "Downloading Manta IDE $TAG ($ASSET)..."
curl -fsSL "$BASE_URL/SHA256SUMS.txt" -o "$TMP_DIR/SHA256SUMS.txt"
curl -fsSL "$BASE_URL/$ASSET" -o "$TMP_DIR/$ASSET"

EXPECTED="$(awk -v f="$ASSET" '$2 == f { print $1; exit }' "$TMP_DIR/SHA256SUMS.txt")"
if [ -z "$EXPECTED" ]; then
  echo "Checksum entry not found for $ASSET" >&2
  exit 1
fi

if command -v sha256sum >/dev/null 2>&1; then
  ACTUAL="$(sha256sum "$TMP_DIR/$ASSET" | awk '{ print $1 }')"
else
  ACTUAL="$(shasum -a 256 "$TMP_DIR/$ASSET" | awk '{ print $1 }')"
fi

if [ "$ACTUAL" != "$EXPECTED" ]; then
  echo "SHA256 mismatch for $ASSET (expected $EXPECTED, got $ACTUAL)" >&2
  exit 1
fi

mkdir -p "$TMP_DIR/stage" "$BIN_DIR" "$(dirname "$INSTALL_DIR")"
tar -xzf "$TMP_DIR/$ASSET" -C "$TMP_DIR/stage"
if [ ! -x "$TMP_DIR/stage/Manta-IDE/manta-ide" ]; then
  echo "Downloaded archive is missing manta-ide binary; existing installation untouched." >&2
  exit 1
fi
printf '%s' "$TAG" > "$TMP_DIR/stage/Manta-IDE/.manta-ide-version"

BACKUP_DIR="${INSTALL_DIR}.bak.$$"
BACKED_UP=0
if [ -e "$INSTALL_DIR" ]; then
  mv "$INSTALL_DIR" "$BACKUP_DIR"
  BACKED_UP=1
fi
if ! mv "$TMP_DIR/stage/Manta-IDE" "$INSTALL_DIR"; then
  if [ "$BACKED_UP" -eq 1 ] && [ -e "$BACKUP_DIR" ] && [ ! -e "$INSTALL_DIR" ]; then
    mv "$BACKUP_DIR" "$INSTALL_DIR" || true
  fi
  echo "Install failed; previous installation restored." >&2
  exit 1
fi
if [ "$BACKED_UP" -eq 1 ]; then
  rm -rf "$BACKUP_DIR"
fi
ln -sf "$INSTALL_DIR/manta-ide" "$BIN_DIR/manta-ide"

echo "Manta IDE $TAG installed to $INSTALL_DIR"
echo "Run: $BIN_DIR/manta-ide"
case ":${PATH:-}:" in
  *":$BIN_DIR:"*) ;;
  *) echo "Tip: add $BIN_DIR to your PATH to run 'manta-ide' directly." ;;
esac

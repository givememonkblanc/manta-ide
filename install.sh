#!/bin/sh
# Manta IDE Linux x64 one-line installer
# Usage: curl -fsSL https://raw.githubusercontent.com/givememonkblanc/manta-ide/main/install.sh | sh
set -eu

REPO="givememonkblanc/manta-ide"
TAG="${MANTA_IDE_TAG:-latest}"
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
if [ "$TAG" = latest ]; then
  URL="https://github.com/$REPO/releases/latest/download"
else
  URL="https://github.com/$REPO/releases/download/$TAG"
fi
BASE_URL="${MANTA_IDE_BASE_URL:-$URL}"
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
STAGE="$TMP_DIR/stage/Manta-IDE"
test -f "$STAGE/resources/bin/manta-cli.lock.json" || {
  echo "This release predates paired installation." >&2
  exit 1
}
"$STAGE/manta-ide" --check-cli
if [ "$TAG" = latest ]; then
  VERSION="$("$STAGE/manta-ide" --version)"
  TAG="v${VERSION#manta-ide }"
fi
printf '%s' "$TAG" > "$STAGE/.manta-ide-version"

# Prepare every link before swapping the application. Preserve unrelated tools.
case "$INSTALL_DIR" in /*) ;; *) echo "Use an absolute install path" >&2; exit 1 ;; esac
LINKS="$(mktemp -d "$BIN_DIR/.manta-ide.XXXXXX")"
trap 'rm -rf "$TMP_DIR" "$LINKS"' EXIT
for tool in manta-ide manta pado; do
  if [ -d "$BIN_DIR/$tool" ]; then echo "$tool is a directory" >&2; exit 1; fi
  target="$INSTALL_DIR/resources/bin/$tool"
  if [ "$tool" = manta-ide ]; then target="$INSTALL_DIR/manta-ide"; fi
  ln -s "$target" "$LINKS/$tool"
  if [ -e "$BIN_DIR/$tool" ] || [ -L "$BIN_DIR/$tool" ]; then
    cp -P "$BIN_DIR/$tool" "$LINKS/$tool.old"
    if [ "$(readlink "$BIN_DIR/$tool" || true)" != "$target" ]; then
      cp -P "$BIN_DIR/$tool" "$BIN_DIR/$tool.pre-manta-ide.$$"
      echo "Kept $BIN_DIR/$tool.pre-manta-ide.$$"
    fi
  fi
done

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
for tool in manta-ide manta pado; do
  if ! mv -Tf "$LINKS/$tool" "$BIN_DIR/$tool"; then
    for name in manta-ide manta pado; do
      if [ -e "$LINKS/$name.old" ] || [ -L "$LINKS/$name.old" ]; then
        mv -Tf "$LINKS/$name.old" "$BIN_DIR/$name"
      elif [ ! -L "$LINKS/$name" ]; then
        rm -f "$BIN_DIR/$name"
      fi
    done
    mv "$INSTALL_DIR" "$TMP_DIR/failed"
    if [ "$BACKED_UP" -eq 1 ]; then mv "$BACKUP_DIR" "$INSTALL_DIR"; fi
    exit 1
  fi
done
if [ "$BACKED_UP" -eq 1 ]; then
  rm -rf "$BACKUP_DIR"
fi

echo "Manta IDE $TAG installed to $INSTALL_DIR"
echo "Run: $BIN_DIR/manta-ide, $BIN_DIR/manta or $BIN_DIR/pado"
case ":${PATH:-}:" in
  *":$BIN_DIR:"*) ;;
  *) echo "Tip: add $BIN_DIR to your PATH to run 'manta-ide' directly." ;;
esac

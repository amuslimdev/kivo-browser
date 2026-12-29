# المسارات والأدوات المشتركة بين سكريبتات الماك (apps/firefox/tools/mac). بيتعمله source:
#   . "$(dirname "$0")/common.sh"
# نفس common.ps1 بتاع Windows: الكود والـ build برا الـ repo، على APFS (الـ repo على exFAT، ومافيهوش symlinks
# والـ build محتاجها). KIVO_SRC و KIVO_FIREFOX_SRC بيغيّروا المكان.
set -euo pipefail

MAC_TOOLS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FIREFOX_APP="$(cd "$MAC_TOOLS/../.." && pwd)"
REPO="$(cd "$FIREFOX_APP/../.." && pwd)"
LOCK="$FIREFOX_APP/firefox.lock"

KIVO_SRC="${KIVO_SRC:-$HOME/kivo-src}"
SOURCE="${KIVO_FIREFOX_SRC:-$KIVO_SRC/firefox}"
OBJDIR="$SOURCE/obj-kivo"
OUT="$KIVO_SRC/out"
# الأدوات اللي bootstrap بينزّلها (node وغيره) جنب الكود، مش في ~/.mozbuild.
MOZBUILD="$KIVO_SRC/mozbuild"

lock() { python3 -c 'import json, sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])' "$LOCK" "$1"; }

die() { echo "error: $*" >&2; exit 1; }

# node اللي bootstrap جابه، و pnpm بنفس النسخة اللي في web/package.json.
node_path() {
  local node
  node="$(ls -d "$MOZBUILD"/node/bin 2>/dev/null | head -1)"
  [ -n "$node" ] || die "no node in $MOZBUILD/node (run sync.sh, it bootstraps)"
  echo "$node"
}

pnpm_cmd() {
  local node pnpm version
  node="$(node_path)"
  pnpm="$KIVO_SRC/pnpm/bin/pnpm"
  if [ ! -x "$pnpm" ]; then
    version="$(python3 -c 'import json, sys; print(json.load(open(sys.argv[1]))["packageManager"].split("@")[1])' "$REPO/web/package.json")"
    PATH="$node:$PATH" "$node/npm" install --global --prefix "$KIVO_SRC/pnpm" "pnpm@$version" >/dev/null
  fi
  PATH="$node:$PATH" "$pnpm" "$@"
}

# mach محتاج Python 3.10 أو أحدث، و python3 بتاع macOS (Xcode) 3.9. الأول اللي mach بيدوّر عليه (3.10 لـ 3.14)،
# وبعدين أي أحدث (python.org بيدّي 3.15). KIVO_PYTHON بيحدد واحد بعينه.
find_python() {
  local candidate
  for candidate in "${KIVO_PYTHON:-}" python3.14 python3.13 python3.12 python3.11 python3.10 python3.15 \
    /usr/local/bin/python3 /opt/homebrew/bin/python3 python3; do
    [ -n "$candidate" ] || continue
    candidate="$(command -v "$candidate" 2>/dev/null)" || continue
    if "$candidate" -c 'import sys; sys.exit(sys.version_info[:2] < (3, 10))' 2>/dev/null; then
      echo "$candidate"
      return
    fi
  done
  die "mach needs Python 3.10 or newer, and this Mac has $(python3 --version 2>&1). Install one from https://www.python.org/downloads/macos/ (or set KIVO_PYTHON)."
}

# ./mach على كود Firefox بتاع Kivo. الـ mozconfig بيتنسخ جنب الكود عشان مسار الـ repo فيه مسافة ("New Volume").
mach() {
  local python
  python="$(find_python)"
  cp "$FIREFOX_APP/mozconfig" "$KIVO_SRC/mozconfig"
  (cd "$SOURCE" && MOZBUILD_STATE_PATH="$MOZBUILD" MOZCONFIG="$KIVO_SRC/mozconfig" "$python" ./mach "$@")
}

# Safe Browsing: النسخة فيها مفتاح Google ولا لأ (من AppConstants جوه omni.ja). المفتاح نفسه مابيطلعش.
safebrowsing_on() {
  local key
  key="$(unzip -p "$1" modules/AppConstants.sys.mjs | sed -n 's/.*MOZ_GOOGLE_SAFEBROWSING_API_KEY: *"\([^"]*\)".*/\1/p' | head -1)"
  [ -n "$key" ] && [ "$key" != "no-google-safebrowsing-api-key" ]
}

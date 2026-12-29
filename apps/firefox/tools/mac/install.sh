#!/bin/bash
# بيحط Kivo.app (package.sh) في /Applications، أو ~/Applications لو مش متاحة. نسخة الماك من install.ps1.
#
#   apps/firefox/tools/mac/install.sh
#   apps/firefox/tools/mac/install.sh --force    # حتى لو المتثبت أحدث (البيانات اتفتحت بنسخة أحدث)
. "$(dirname "$0")/common.sh"

force=0
for arg in "$@"; do
  case "$arg" in
    --force) force=1 ;;
    *) die "unknown option $arg" ;;
  esac
done

app="$OUT/Kivo.app"
[ -d "$app" ] || die "no $app (run package.sh)"
if [ -w /Applications ]; then dest=/Applications/Kivo.app; else mkdir -p "$HOME/Applications"; dest="$HOME/Applications/Kivo.app"; fi

if pgrep -f "/Kivo.app/Contents/MacOS/firefox" >/dev/null; then
  die "Kivo is open: quit it first (Cmd+Q)"
fi

# فاضي لو مفيش Kivo متثبت (أول مرة).
version_of() { sed -n 's/^Version=//p' "$1/Contents/Resources/browser/application.ini" 2>/dev/null | head -1 || true; }
new="$(version_of "$app")"
old="$(version_of "$dest")"
# نسخة أقدم من اللي فتحت الـ profile بتعمل downgrade للبيانات.
if [ -n "$old" ] && [ "$force" = 0 ] && [ "$(printf '%s\n%s\n' "$old" "$new" | sort -V | tail -1)" != "$new" ]; then
  die "installed Kivo is $old and this one is $new (use --force to downgrade)"
fi

rm -rf "$dest.new"
ditto "$app" "$dest.new"
rm -rf "$dest"
mv "$dest.new" "$dest"
# Launch Services يعرف Kivo على طول (Spotlight، و "Open With"، والمتصفح الافتراضي).
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$dest"
echo "Kivo $new installed: $dest"

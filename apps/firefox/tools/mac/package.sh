#!/bin/bash
# Kivo.app: mach package، وبعدين هوية Kivo والـ launcher، من غير البرامج اللي بتكلّم Mozilla. نسخة الماك من
# package.ps1. الناتج في ~/kivo-src/out/Kivo.app، و install.sh بيحطه في Applications.
#
#   apps/firefox/tools/mac/package.sh               # mach package الأول
#   apps/firefox/tools/mac/package.sh --skip-mach   # من آخر package
. "$(dirname "$0")/common.sh"

skip_mach=0
for arg in "$@"; do
  case "$arg" in
    --skip-mach) skip_mach=1 ;;
    *) die "unknown option $arg" ;;
  esac
done

[ "$skip_mach" = 1 ] || mach package

# mach package بيجهّز الـ bundle في dist/firefox قبل ما يعمل الـ dmg.
built="$(ls -d "$OBJDIR"/dist/firefox/*.app 2>/dev/null | head -1)"
[ -n "$built" ] || die "no app in $OBJDIR/dist/firefox (run without --skip-mach)"

mkdir -p "$OUT"
app="$OUT/Kivo.app"
rm -rf "$app"
ditto "$built" "$app"
contents="$app/Contents"
resources="$contents/Resources"
plist="$contents/Info.plist"

# من application.ini بتاع الـ build نفسه: النسخة ونسخ Gecko والـ ID (بيفضل بتاع Firefox عشان الإضافات والمتجر).
ini_value() { sed -n "s/^$1=//p" "$resources/application.ini" | head -1 | tr -d '\r'; }
version="$(ini_value Version)"
# BuildID جديد لكل package (UTC)، عشان Firefox يمسح الـ startup cache بتاع الـ profile (شوف package.ps1).
build_id="$(date -u +%Y%m%d%H%M%S)"
cat > "$resources/browser/application.ini" <<INI
; Kivo's identity (apps/firefox/tools/mac/package.sh). Contents/MacOS/Kivo starts the engine with XUL_APP_FILE = this file.
; Data lives in ~/Library/Application Support/Kivo, and nothing reports to Mozilla.
; UAName keeps the user agent exactly Firefox's, so sites like Google don't fall back to their basic pages.
[App]
Vendor=Kivo
Name=Kivo
UAName=Firefox
RemotingName=kivo
Profile=Kivo
Version=$version
BuildID=$build_id
ID=$(ini_value ID)

[Gecko]
MinVersion=$(ini_value MinVersion)
MaxVersion=$(ini_value MaxVersion)

[XRE]
EnableProfileMigrator=0

[Crash Reporter]
Enabled=0
INI

# الـ launcher (launcher.c) هو الـ executable بتاع الـ bundle، والمحرك firefox جنبه.
clang -O2 -Wall -mmacosx-version-min=10.15 -o "$contents/MacOS/Kivo" "$MAC_TOOLS/launcher.c"
/usr/libexec/PlistBuddy -c "Set :CFBundleExecutable Kivo" "$plist"

# اللي بيبعت لـ Mozilla (crash reports و pings) والتحديثات من Mozilla.
for name in MacOS/crashreporter.app MacOS/updater.app MacOS/pingsender Library/LaunchServices/org.mozilla.updater \
  Resources/updater.ini Resources/update-settings.ini Resources/precomplete Resources/removed-files; do
  if [ -e "$contents/$name" ]; then rm -rf "${contents:?}/$name"; else echo "not in package: $name"; fi
done

# زي Windows من غير DisableDefaultBrowserAgent (Windows بس). الـ Sync اختياري لكل profile.
mkdir -p "$resources/distribution"
cat > "$resources/distribution/policies.json" <<'JSON'
{
  "policies": {
    "DisableAppUpdate": true,
    "DisableTelemetry": true,
    "DisableFirefoxStudies": true,
    "UserMessaging": { "FirefoxLabs": false }
  }
}
JSON

# توقيع محلي (ad-hoc): الـ bundle اتغيّر، والتوقيع ده بيخلي macOS يقبله على الجهاز ده من غير حساب Apple.
codesign --force --deep --sign - "$app"
codesign --verify --deep --strict "$app"

echo "Kivo $version ($build_id): $app ($(du -sh "$app" | cut -f1))"
echo "bundle id: $(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$plist")"
if safebrowsing_on "$resources/omni.ja"; then
  echo "Safe Browsing: on"
else
  echo "warning: Safe Browsing: off, no key at build time (~/.kivo-release/safebrowsing.key, see apps/firefox/mozconfig)" >&2
fi

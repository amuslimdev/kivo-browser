#!/bin/bash
# Firefox الجديد على الماك في أمر واحد: sync --update، و mach build، و package، و install. نسخة الماك من update.ps1.
#   apps/firefox/tools/mac/update.sh
#   apps/firefox/tools/mac/update.sh --no-update   # نفس النسخة اللي في firefox.lock (بعد تعديل في كود Kivo مثلًا)
. "$(dirname "$0")/common.sh"

sync_args=(--update)
[ "${1:-}" = "--no-update" ] && sync_args=()
"$MAC_TOOLS/sync.sh" ${sync_args[@]+"${sync_args[@]}"}
mach build
"$MAC_TOOLS/package.sh"
"$MAC_TOOLS/install.sh"

#!/bin/bash
# ./mach على كود Firefox بتاع Kivo، بالـ mozconfig بتاعنا. نسخة الماك من mach.ps1.
#   apps/firefox/tools/mac/mach.sh build
#   apps/firefox/tools/mac/mach.sh build faster
. "$(dirname "$0")/common.sh"
mach "$@"

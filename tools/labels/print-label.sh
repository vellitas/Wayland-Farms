#!/usr/bin/env bash
# Print a DK-1209 (29 x 62 mm / 1.1" x 2.4") label PNG to a Brother QL-820NWB
# over USB. Export the PNG from Admin → Labels → "Download PNG (brother_ql)".
#
# One-time setup (macOS):
#   brew install libusb
#   pipx install brother_ql        # or: pip install brother_ql
#
# If the default USB id below is wrong, find yours and set BROTHER_QL_USB:
#   system_profiler SPUSBDataType | grep -iA4 brother   # note Vendor/Product ID
#   export BROTHER_QL_USB="usb://0x04f9:0xXXXX"
#
# Usage:
#   tools/labels/print-label.sh label-carolina-reaper-amazon.png [copies]
set -euo pipefail

PNG="${1:?usage: print-label.sh <label.png> [copies]}"
COPIES="${2:-1}"
PRINTER="${BROTHER_QL_USB:-usb://0x04f9:0x209c}"

# --rotate auto turns the 696x306 landscape PNG onto the 29x62 label's 306x696 feed;
# --no-cut stops the printer cutting after every label (cut by hand or at the end).
for ((i = 0; i < COPIES; i++)); do
  brother_ql -b pyusb -m QL-820NWB -p "$PRINTER" print -l 29x62 --rotate auto --no-cut "$PNG"
done
echo "Printed $COPIES label(s) from $PNG"

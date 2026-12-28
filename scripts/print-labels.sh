#!/usr/bin/env bash
#
# print-labels.sh — batch-print a DK-1209 label PNG to the Brother QL-820NWB.
#
# The label studio (/admin/labels) "Download PNG (brother_ql)" button gives you a
# 696x306 PNG that maps 1:1 to the DK-1209 printable area. This script sends it to the
# printer N times in a single job, so "250 labels" is one connection, not 250 prints.
#
# Usage:
#   scripts/print-labels.sh LABEL.png [COUNT] [TARGET]
#
#   LABEL.png   the PNG downloaded from the label studio
#   COUNT       how many labels to print (default: 1)
#   TARGET      tcp://<printer-ip>   network/ethernet (recommended), e.g. tcp://192.168.1.50
#               usb://0x04f9:0x209d  USB (run `brother_ql -b pyusb discover` to find yours)
#
# You can set the target once via env instead of passing it each time:
#   export BROTHER_QL_PRINTER=tcp://192.168.1.50
#
# Finding the printer IP: on the QL-820NWB, Menu -> WLAN/LAN -> TCP/IP, or reserve an
# address for it in your router's DHCP so it never changes.
#
# Requires brother_ql:  pipx install brother_ql   (or: pip install brother_ql)
set -euo pipefail

PNG="${1:-}"
COUNT="${2:-1}"
TARGET="${3:-${BROTHER_QL_PRINTER:-}}"
MODEL="${BROTHER_QL_MODEL:-QL-820NWB}"
LABEL="${BROTHER_QL_LABEL:-29x62}"   # DK-1209 die-cut

if [[ -z "$PNG" || ! -f "$PNG" ]]; then
  echo "error: pass the label PNG as the first argument (file not found: '$PNG')" >&2
  echo "usage: scripts/print-labels.sh LABEL.png [COUNT] [tcp://printer-ip | usb://...]" >&2
  exit 1
fi
if ! [[ "$COUNT" =~ ^[0-9]+$ && "$COUNT" -ge 1 ]]; then
  echo "error: COUNT must be a positive integer (got '$COUNT')" >&2; exit 1
fi
if [[ -z "$TARGET" ]]; then
  echo "error: no printer target. Pass tcp://<printer-ip> (ethernet) or set BROTHER_QL_PRINTER." >&2
  echo "       find the IP on the printer (Menu > WLAN/LAN > TCP/IP) or your router." >&2
  exit 1
fi
if ! command -v brother_ql >/dev/null 2>&1; then
  echo "error: brother_ql not found. Install with: pipx install brother_ql" >&2; exit 1
fi

# Pick the backend from the target scheme.
case "$TARGET" in
  tcp://*) BACKEND=network ;;
  usb://*) BACKEND=pyusb ;;
  *) echo "error: TARGET must start with tcp:// (ethernet) or usb:// (got '$TARGET')" >&2; exit 1 ;;
esac

# Repeat the image COUNT times so the whole batch is one raster job.
IMAGES=()
for ((i = 0; i < COUNT; i++)); do IMAGES+=("$PNG"); done

echo "Printing $COUNT label(s) of $(basename "$PNG") -> $MODEL via $BACKEND ($TARGET)"
brother_ql -b "$BACKEND" -m "$MODEL" -p "$TARGET" print \
  -l "$LABEL" --rotate auto --no-cut "${IMAGES[@]}"
echo "Done."

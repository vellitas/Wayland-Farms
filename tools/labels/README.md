# Seed-packet labels

One DK-1209 (1.1" × 2.4") label per packet, built in the admin at **/admin/labels**.
The label carries the variety name, seed count / origin / year, a planting QR, and
(for Amazon FBA) an FNSKU barcode. The QR points to `/plant/<slug>` — that variety's
planting page — so it replaces the separate planting-instructions sticker.

## Two ways to print

**1. Browser → Brother driver (quickest)**
Click **Print to Brother**. In the dialog pick the QL-820NWB and the DK-1209
(29 mm × 62 mm) label. Needs Brother's macOS driver (or AirPrint) installed.

**2. brother_ql over USB (batch, no dialog)**
Click **Download PNG (brother_ql)**, then:

```
tools/labels/print-label.sh label-<slug>-<mode>.png 10   # 10 copies
```

See the header of `print-label.sh` for one-time setup (libusb + brother_ql) and how
to find your printer's USB id.

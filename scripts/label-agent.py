#!/usr/bin/env python3
"""
label-agent.py - a tiny local print agent for the Wayland Chiles label studio.

The admin label studio (/admin/labels) builds a label on a canvas and POSTs the PNG
plus a quantity to this agent, which runs here on your Mac and prints through the
Brother driver with macOS's built-in `lp`. One click in the browser, N labels out,
no print dialog, and no per-label cut so a batch comes off as one continuous strip
instead of N loose pieces.

Nothing to install: `lp` and `python3` ship with macOS. You only need the Brother
QL-820NWB added as a printer (you already have it as "Brother_QL_820NWB"), which also
supports the DK-1209 (29x62mm) label that brother_ql cannot.

Run it (leave it running in a terminal, or add as a login item):

    python3 scripts/label-agent.py

Options via env:
    LABEL_AGENT_PORT       default 7777
    LABEL_AGENT_PRINTER    CUPS queue name, default Brother_QL_820NWB
                           (list yours with: lpstat -p)
    LABEL_AGENT_PAGESIZE   default 29x62mm  (DK-1209; see `lpoptions -p <printer> -l`)
    LABEL_AGENT_ORIGIN     allowed browser origin(s), comma-separated,
                           default https://waylandfarms.com,http://localhost:3000
"""
import json
import os
import shutil
import subprocess
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = int(os.environ.get("LABEL_AGENT_PORT", "7777"))
PRINTER = os.environ.get("LABEL_AGENT_PRINTER", "Brother_QL_820NWB")
PAGESIZE = os.environ.get("LABEL_AGENT_PAGESIZE", "29x62mm")
ORIGINS = [o.strip() for o in os.environ.get(
    "LABEL_AGENT_ORIGIN", "https://waylandfarms.com,http://localhost:3000").split(",") if o.strip()]
MAX_QTY = 1000

# CutMedia choices on the Brother driver: None (never), EndOfPage (after every label),
# EndOfJob (once at the end of the whole run). Default None = never auto-cut; the batch
# stays on the roll as one strip and you tear/cut it yourself.
CUT_NONE = "None"
CUT_EACH = "EndOfPage"


def printer_ok() -> bool:
    try:
        r = subprocess.run(["lpstat", "-p", PRINTER], capture_output=True, text=True, timeout=10)
        return r.returncode == 0
    except Exception:
        return False


class Handler(BaseHTTPRequestHandler):
    def _cors(self):
        origin = self.headers.get("Origin", "")
        allow = origin if origin in ORIGINS else (ORIGINS[0] if ORIGINS else "*")
        self.send_header("Access-Control-Allow-Origin", allow)
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "content-type")
        # Chrome Private Network Access: a public HTTPS page calling this loopback agent.
        self.send_header("Access-Control-Allow-Private-Network", "true")

    def _json(self, code: int, obj: dict):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self._cors()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):  # quieter console
        pass

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        if self.path.split("?")[0] == "/health":
            return self._json(200, {"ok": True, "printer": PRINTER, "pageSize": PAGESIZE,
                                    "configured": printer_ok()})
        return self._json(404, {"ok": False, "error": "not found"})

    def do_POST(self):
        if self.path.split("?")[0] != "/print":
            return self._json(404, {"ok": False, "error": "not found"})
        if not shutil.which("lp"):
            return self._json(500, {"ok": False, "error": "lp not found (macOS printing tool missing)."})
        if not printer_ok():
            return self._json(400, {"ok": False, "error": f"printer '{PRINTER}' not found. Set LABEL_AGENT_PRINTER (see: lpstat -p)."})
        try:
            length = int(self.headers.get("Content-Length", "0"))
            data = json.loads(self.rfile.read(length) or b"{}")
        except Exception as e:
            return self._json(400, {"ok": False, "error": f"bad request body: {e}"})

        png_b64 = data.get("png", "")
        if "," in png_b64:  # strip a data:image/png;base64, prefix if present
            png_b64 = png_b64.split(",", 1)[1]
        try:
            import base64
            png = base64.b64decode(png_b64)
        except Exception:
            return self._json(400, {"ok": False, "error": "png must be base64"})
        if not png:
            return self._json(400, {"ok": False, "error": "no image provided"})

        try:
            qty = int(data.get("quantity", 1))
        except Exception:
            qty = 1
        qty = max(1, min(MAX_QTY, qty))
        # cut=False (default) -> never cut (one strip on the roll); cut=True -> cut each.
        cut_mode = CUT_EACH if bool(data.get("cut", False)) else CUT_NONE

        tmp = tempfile.NamedTemporaryFile(suffix=".png", delete=False)
        try:
            tmp.write(png)
            tmp.close()
            cmd = ["lp", "-d", PRINTER, "-n", str(qty),
                   "-o", f"PageSize={PAGESIZE}", "-o", f"CutMedia={cut_mode}",
                   "-o", "fit-to-page", tmp.name]
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
            if proc.returncode != 0:
                err = (proc.stderr or proc.stdout or "lp failed").strip()
                return self._json(502, {"ok": False, "error": err[:400]})
            return self._json(200, {"ok": True, "printed": qty, "cut": cut_mode,
                                    "job": (proc.stdout or "").strip()})
        except subprocess.TimeoutExpired:
            return self._json(504, {"ok": False, "error": "printer timed out"})
        except Exception as e:
            return self._json(500, {"ok": False, "error": str(e)[:400]})
        finally:
            try:
                os.unlink(tmp.name)
            except OSError:
                pass


def main():
    print(f"Wayland label agent on http://localhost:{PORT}")
    print(f"  printer  : {PRINTER}  ({'found' if printer_ok() else 'NOT FOUND - check lpstat -p'})")
    print(f"  pageSize : {PAGESIZE}   cut: never (one strip on the roll)")
    print(f"  origins  : {', '.join(ORIGINS)}")
    print("  Ctrl-C to stop.")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()


if __name__ == "__main__":
    main()

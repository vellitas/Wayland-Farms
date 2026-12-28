#!/usr/bin/env python3
"""
label-agent.py - a tiny local print agent for the Wayland Chiles label studio.

The admin label studio (/admin/labels) builds a label on a canvas and POSTs the PNG
plus a quantity to this agent, which runs here on your Mac (next to the printer) and
drives brother_ql. One click in the browser, N labels out, no print dialog, and no
auto-cut so a batch comes off as one continuous strip instead of 250 loose pieces.

Run it (leave it running in a terminal, or install as a login item):

    export BROTHER_QL_PRINTER=tcp://192.168.1.50      # ethernet (recommended); or usb://0x04f9:0x209d
    python3 scripts/label-agent.py

Options via env:
    LABEL_AGENT_PORT     default 7777
    BROTHER_QL_PRINTER   tcp://<printer-ip>  or  usb://<vendor>:<product>   (required)
    BROTHER_QL_MODEL     default QL-820NWB
    BROTHER_QL_LABEL     default 29x62  (DK-1209 die-cut)
    LABEL_AGENT_ORIGIN   allowed browser origin, default https://waylandfarms.com
                         (comma-separate to allow more, e.g. add http://localhost:3000)

Requires brother_ql:  pipx install brother_ql   (or pip install brother_ql)
"""
import base64
import json
import os
import shutil
import subprocess
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = int(os.environ.get("LABEL_AGENT_PORT", "7777"))
PRINTER = os.environ.get("BROTHER_QL_PRINTER", "")
MODEL = os.environ.get("BROTHER_QL_MODEL", "QL-820NWB")
LABEL = os.environ.get("BROTHER_QL_LABEL", "29x62")
ORIGINS = [o.strip() for o in os.environ.get(
    "LABEL_AGENT_ORIGIN", "https://waylandfarms.com,http://localhost:3000").split(",") if o.strip()]
MAX_QTY = 1000


def backend_for(target: str) -> str:
    if target.startswith("tcp://"):
        return "network"
    if target.startswith("usb://"):
        return "pyusb"
    return ""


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
            return self._json(200, {"ok": True, "model": MODEL, "label": LABEL,
                                    "printer": PRINTER or None, "configured": bool(PRINTER)})
        return self._json(404, {"ok": False, "error": "not found"})

    def do_POST(self):
        if self.path.split("?")[0] != "/print":
            return self._json(404, {"ok": False, "error": "not found"})
        if not PRINTER:
            return self._json(400, {"ok": False, "error": "No printer configured. Set BROTHER_QL_PRINTER."})
        backend = backend_for(PRINTER)
        if not backend:
            return self._json(400, {"ok": False, "error": "BROTHER_QL_PRINTER must be tcp://... or usb://..."})
        if not shutil.which("brother_ql"):
            return self._json(500, {"ok": False, "error": "brother_ql not installed (pipx install brother_ql)."})
        try:
            length = int(self.headers.get("Content-Length", "0"))
            data = json.loads(self.rfile.read(length) or b"{}")
        except Exception as e:
            return self._json(400, {"ok": False, "error": f"bad request body: {e}"})

        png_b64 = data.get("png", "")
        if "," in png_b64:  # strip a data:image/png;base64, prefix if present
            png_b64 = png_b64.split(",", 1)[1]
        try:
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
        cut = bool(data.get("cut", False))  # default: NO cut, so a batch is one strip

        tmp = tempfile.NamedTemporaryFile(suffix=".png", delete=False)
        try:
            tmp.write(png)
            tmp.close()
            cmd = ["brother_ql", "-b", backend, "-m", MODEL, "-p", PRINTER,
                   "print", "-l", LABEL, "--rotate", "auto"]
            if not cut:
                cmd.append("--no-cut")
            cmd += [tmp.name] * qty  # repeat the image = one job, N labels
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
            if proc.returncode != 0:
                err = (proc.stderr or proc.stdout or "brother_ql failed").strip()
                return self._json(502, {"ok": False, "error": err[:400]})
            return self._json(200, {"ok": True, "printed": qty, "cut": cut})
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
    print(f"  printer : {PRINTER or '(not set - export BROTHER_QL_PRINTER)'}")
    print(f"  model   : {MODEL}   label: {LABEL}   cut: off by default")
    print(f"  origins : {', '.join(ORIGINS)}")
    print("  Ctrl-C to stop.")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()


if __name__ == "__main__":
    main()

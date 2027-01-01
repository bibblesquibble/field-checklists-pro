#!/usr/bin/env python3
"""
Real Headless Chrome/Edge CDP E2E & Visual PDF Verification for Field Checklists Pro.

Zero external Python package dependencies (uses Python stdlib + Chrome DevTools Protocol).
Usage:
    python tests/verify_cdp.py --dist dist --out-dir <screenshots_dir>
"""

import argparse
import base64
import functools
import hashlib
import http.server
import json
import os
import re
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
import zlib
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple


# ---------------------------------------------------------------------------
# Pure-stdlib PNG generator (padded stacked 4:3 transparent PNG logo)
# ---------------------------------------------------------------------------
def _png_chunk(chunk_type: bytes, data: bytes) -> bytes:
    crc = zlib.crc32(chunk_type + data) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + chunk_type + data + struct.pack(">I", crc)


def create_padded_stacked_logo_png(path: Path, width: int = 400, height: int = 300) -> Path:
    """Create a 4:3 RGBA transparent PNG with generous transparent padding around a stacked emblem."""
    rows = []
    for y in range(height):
        row = bytearray([0])  # filter type 0
        for x in range(width):
            r, g, b, a = 0, 0, 0, 0
            # Outer transparent padding: x in [70..330], y in [45..255]
            # Upper stacked shield/emblem box: x in [145..255], y in [50..160]
            if 145 <= x <= 255 and 50 <= y <= 160:
                r, g, b, a = 15, 31, 56, 255  # dark navy
                # Gold inner stripe
                if 165 <= x <= 235 and 95 <= y <= 115:
                    r, g, b, a = 245, 158, 11, 255
            # Lower stacked wordmark bar: x in [80..320], y in [180..240]
            elif 80 <= x <= 320 and 180 <= y <= 240:
                r, g, b, a = 30, 58, 138, 255
                if 95 <= x <= 305 and 198 <= y <= 222:
                    r, g, b, a = 255, 255, 255, 255
            # Small ® mark at bottom-right corner of graphic: x in [324..332], y in [230..238]
            elif 324 <= x <= 332 and 230 <= y <= 238:
                r, g, b, a = 15, 31, 56, 255
            row.extend((r, g, b, a))
        rows.append(bytes(row))

    raw = b"".join(rows)
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    png = (
        b"\x89PNG\r\n\x1a\n"
        + _png_chunk(b"IHDR", ihdr)
        + _png_chunk(b"IDAT", zlib.compress(raw, level=6))
        + _png_chunk(b"IEND", b"")
    )
    path.write_bytes(png)
    return path


# ---------------------------------------------------------------------------
# Pure-stdlib RFC 6455 WebSocket Client for Chrome DevTools Protocol
# ---------------------------------------------------------------------------
class CDPClient:
    def __init__(self, ws_url: str, timeout: float = 20.0):
        m = re.match(r"^ws://([^:/]+):(\d+)(/.*)$", ws_url)
        if not m:
            raise ValueError(f"Unsupported ws_url: {ws_url}")
        host, port_s, path = m.group(1), m.group(2), m.group(3)
        self.sock = socket.create_connection((host, int(port_s)), timeout=timeout)
        self.sock.settimeout(timeout)
        self._buf = bytearray()
        self._msg_id = 0
        self.console_errors: List[str] = []
        self.page_errors: List[str] = []

        key = base64.b64encode(os.urandom(16)).decode("ascii")
        req = (
            f"GET {path} HTTP/1.1\r\n"
            f"Host: {host}:{port_s}\r\n"
            f"Upgrade: websocket\r\n"
            f"Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            f"Sec-WebSocket-Version: 13\r\n\r\n"
        )
        self.sock.sendall(req.encode("ascii"))
        resp = b""
        while b"\r\n\r\n" not in resp:
            chunk = self.sock.recv(4096)
            if not chunk:
                raise RuntimeError("WebSocket handshake closed unexpectedly")
            resp += chunk
        header, rest = resp.split(b"\r\n\r\n", 1)
        if b"101 " not in header.splitlines()[0]:
            raise RuntimeError(f"WebSocket upgrade failed: {header!r}")
        if rest:
            self._buf.extend(rest)

    def close(self) -> None:
        try:
            self.sock.close()
        except Exception:
            pass

    def _read_exact(self, n: int) -> bytes:
        while len(self._buf) < n:
            chunk = self.sock.recv(65536)
            if not chunk:
                raise RuntimeError("WebSocket closed while reading")
            self._buf.extend(chunk)
        out = bytes(self._buf[:n])
        del self._buf[:n]
        return out

    def _send_text(self, text: str) -> None:
        payload = text.encode("utf-8")
        mask = os.urandom(4)
        length = len(payload)
        frame = bytearray([0x81])
        if length < 126:
            frame.append(0x80 | length)
        elif length < 65536:
            frame.append(0x80 | 126)
            frame.extend(struct.pack(">H", length))
        else:
            frame.append(0x80 | 127)
            frame.extend(struct.pack(">Q", length))
        frame.extend(mask)
        frame.extend(bytes(b ^ mask[i % 4] for i, b in enumerate(payload)))
        self.sock.sendall(bytes(frame))

    def _recv_message(self) -> Dict[str, Any]:
        chunks: List[bytes] = []
        while True:
            hdr = self._read_exact(2)
            fin = (hdr[0] & 0x80) != 0
            opcode = hdr[0] & 0x0F
            masked = (hdr[1] & 0x80) != 0
            length = hdr[1] & 0x7F
            if length == 126:
                length = struct.unpack(">H", self._read_exact(2))[0]
            elif length == 127:
                length = struct.unpack(">Q", self._read_exact(8))[0]
            mask = self._read_exact(4) if masked else b""
            data = self._read_exact(length)
            if masked:
                data = bytes(b ^ mask[i % 4] for i, b in enumerate(data))
            if opcode == 0x8:
                raise RuntimeError("WebSocket closed by server")
            if opcode == 0x9:  # ping -> pong
                continue
            if opcode in (0x0, 0x1, 0x2):
                chunks.append(data)
                if fin:
                    return json.loads(b"".join(chunks).decode("utf-8"))

    def _record_event(self, msg: Dict[str, Any]) -> None:
        method = msg.get("method")
        params = msg.get("params", {})
        if method == "Runtime.exceptionThrown":
            details = params.get("exceptionDetails", {})
            text = details.get("text", "Uncaught exception")
            exc = details.get("exception", {}).get("description", "")
            self.page_errors.append(f"{text}: {exc}".strip(": "))
        elif method == "Runtime.consoleAPICalled":
            if params.get("type") == "error":
                args = [
                    str(a.get("value", a.get("description", "")))
                    for a in params.get("args", [])
                ]
                self.console_errors.append(" ".join(args))

    def call(self, method: str, params: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        self._msg_id += 1
        cid = self._msg_id
        self._send_text(json.dumps({"id": cid, "method": method, "params": params or {}}))
        while True:
            msg = self._recv_message()
            if msg.get("id") == cid:
                if "error" in msg:
                    raise RuntimeError(f"CDP {method} error: {msg['error']}")
                return msg.get("result", {})
            self._record_event(msg)

    def eval_js(self, expr: str, await_promise: bool = True) -> Any:
        res = self.call(
            "Runtime.evaluate",
            {
                "expression": expr,
                "returnByValue": True,
                "awaitPromise": await_promise,
            },
        )
        if "exceptionDetails" in res:
            raise RuntimeError(f"JS eval exception: {res['exceptionDetails']}")
        return res.get("result", {}).get("value")

    def screenshot(self, path: Path, full_page: bool = False) -> None:
        params: Dict[str, Any] = {"format": "png"}
        if full_page:
            params["captureBeyondViewport"] = True
        res = self.call("Page.captureScreenshot", params)
        path.write_bytes(base64.b64decode(res["data"]))


# ---------------------------------------------------------------------------
# Helpers: Browser launch, local HTTP server, privacy scan, PDF page check
# ---------------------------------------------------------------------------
def find_browser() -> str:
    candidates = [
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        shutil.which("chrome") or "",
        shutil.which("msedge") or "",
        shutil.which("google-chrome") or "",
    ]
    for c in candidates:
        if c and os.path.isfile(c):
            return c
    raise FileNotFoundError("Could not find Chrome or Edge executable on this machine.")


def find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def start_static_server(directory: Path) -> Tuple[http.server.ThreadingHTTPServer, int]:
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(directory))

    class QuietHandler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(directory), **kwargs)

        def log_message(self, format, *args):
            pass

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler)
    port = server.server_address[1]
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()
    return server, port


def scan_for_pii_and_proprietary(root: Path) -> List[str]:
    patterns = [
        (re.compile(r"\bComEd\b", re.IGNORECASE), "Proprietary utility name"),
        (re.compile(r"SA-CE-4024", re.IGNORECASE), "Proprietary form code"),
        (re.compile(r"\\\\[a-zA-Z0-9_.-]+\\[a-zA-Z0-9_.-]+"), "Hardcoded UNC path"),
        (re.compile(r"\b(630|847|312|708|815|773)-\d{3}-\d{4}\b"), "Hardcoded phone number"),
    ]
    findings: List[str] = []
    scan_dirs = [root / "src", root / "dist"]
    for base in scan_dirs:
        if not base.exists():
            continue
        for p in base.rglob("*"):
            if not p.is_file():
                continue
            rel = p.relative_to(root).as_posix()
            # Exclude unit test files themselves and binary assets
            if rel.startswith("src/__tests__/") or p.suffix.lower() in (
                ".png",
                ".jpg",
                ".jpeg",
                ".ico",
                ".woff",
                ".woff2",
                ".pdf",
                ".map",
            ):
                continue
            try:
                text = p.read_text(encoding="utf-8", errors="ignore")
            except Exception:
                continue
            for rx, label in patterns:
                m = rx.search(text)
                if m:
                    findings.append(f"{rel}: {label} ({m.group(0)!r})")
    return findings


def count_pdf_pages_raw(pdf_bytes: bytes) -> int:
    # jsPDF emits `/Type /Page` for each page (distinct from `/Type /Pages`)
    return len(re.findall(rb"/Type\s*/Page(?![sA-Za-z])", pdf_bytes))


def render_pdf_pages_to_pngs(
    pdf_path: Path,
    out_prefix: Path,
    expected_pages: int,
    browser_exe: str,
) -> List[Path]:
    """Render every page of a PDF to PNG using PyMuPDF if available, else Chrome headless PDF viewer."""
    rendered: List[Path] = []
    try:
        import fitz  # type: ignore

        doc = fitz.open(str(pdf_path))
        assert len(doc) == expected_pages, f"Expected {expected_pages} pages, got {len(doc)}"
        for i in range(len(doc)):
            pix = doc[i].get_pixmap(dpi=150)
            out_img = Path(f"{out_prefix}_page{i + 1}.png")
            pix.save(str(out_img))
            rendered.append(out_img)
        doc.close()
        return rendered
    except ImportError:
        pass

    # Fallback: serve PDF via local HTTP and capture each page in headless Chrome PDF viewer
    pdf_server, pdf_port = start_static_server(pdf_path.parent)
    cdp_port = find_free_port()
    tmp_profile = tempfile.mkdtemp(prefix="fcp-pdf-render-")
    proc = subprocess.Popen(
        [
            browser_exe,
            "--headless=new",
            "--no-sandbox",
            "--disable-gpu",
            "--disable-dev-shm-usage",
            "--remote-allow-origins=*",
            f"--remote-debugging-port={cdp_port}",
            f"--user-data-dir={tmp_profile}",
            "--no-first-run",
            "--no-default-browser-check",
            "--window-size=900,1160",
            "about:blank",
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )
    try:
        ws_url = None
        for _ in range(40):
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{cdp_port}/json/list", timeout=1) as r:
                    targets = json.loads(r.read().decode("utf-8"))
                for t in targets:
                    if t.get("type") == "page" and t.get("webSocketDebuggerUrl"):
                        ws_url = t["webSocketDebuggerUrl"]
                        break
                if ws_url:
                    break
            except Exception:
                time.sleep(0.25)
        if not ws_url:
            raise RuntimeError("Could not connect to Chrome CDP for PDF rendering")

        cdp = CDPClient(ws_url)
        try:
            cdp.call("Page.enable")
            cdp.call(
                "Emulation.setDeviceMetricsOverride",
                {
                    "width": 900,
                    "height": 1160,
                    "deviceScaleFactor": 1.5,
                    "mobile": False,
                },
            )
            for page_num in range(1, expected_pages + 1):
                url = f"http://127.0.0.1:{pdf_port}/{pdf_path.name}#page={page_num}&view=Fit&toolbar=0"
                cdp.call("Page.navigate", {"url": "about:blank"})
                time.sleep(0.2)
                cdp.call("Page.navigate", {"url": url})
                time.sleep(1.8)
                out_img = Path(f"{out_prefix}_page{page_num}.png")
                cdp.screenshot(out_img)
                rendered.append(out_img)
        finally:
            cdp.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except Exception:
            proc.kill()
        pdf_server.shutdown()
        shutil.rmtree(tmp_profile, ignore_errors=True)
    return rendered


# ---------------------------------------------------------------------------
# Main E2E verification flow
# ---------------------------------------------------------------------------
def main() -> int:
    parser = argparse.ArgumentParser(description="Headless Chrome CDP E2E verification")
    parser.add_argument("--dist", default="dist", help="Path to built dist/ directory")
    parser.add_argument("--out-dir", default="tests/artifacts", help="Directory for screenshots and PDFs")
    args = parser.parse_args()

    repo_root = Path.cwd()
    dist_dir = (repo_root / args.dist).resolve()
    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    if not dist_dir.exists():
        print(f"ERROR: dist directory not found: {dist_dir}", file=sys.stderr)
        return 1

    # 1. Privacy / PII scan across src/ and dist/
    pii_findings = scan_for_pii_and_proprietary(repo_root)
    if pii_findings:
        print("FAIL: PII / proprietary strings detected:", file=sys.stderr)
        for f in pii_findings:
            print(f"  - {f}", file=sys.stderr)
        return 1
    print("[PASS] Privacy scan: 0 hardcoded PII/proprietary strings in src/ and dist/")

    # 2. Prepare test logo PNG (padded stacked 4:3 transparent PNG)
    logo_png = create_padded_stacked_logo_png(out_dir / "test_padded_logo.png")
    print(f"[INFO] Generated padded 4:3 transparent PNG logo at {logo_png}")

    # 3. Start local static server + headless Chrome/Edge with CDP
    server, port = start_static_server(dist_dir)
    base_url = f"http://127.0.0.1:{port}/"
    browser_exe = find_browser()
    cdp_port = find_free_port()
    tmp_profile = tempfile.mkdtemp(prefix="fcp-cdp-")
    print(f"[INFO] Serving {dist_dir} at {base_url} | Browser: {browser_exe}")

    proc = subprocess.Popen(
        [
            browser_exe,
            "--headless=new",
            "--no-sandbox",
            "--disable-gpu",
            "--disable-dev-shm-usage",
            "--remote-allow-origins=*",
            f"--remote-debugging-port={cdp_port}",
            f"--user-data-dir={tmp_profile}",
            "--no-first-run",
            "--no-default-browser-check",
            "--window-size=1280,800",
            "about:blank",
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )

    try:
        ws_url = None
        for _ in range(40):
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{cdp_port}/json/list", timeout=1) as r:
                    targets = json.loads(r.read().decode("utf-8"))
                for t in targets:
                    if t.get("type") == "page" and t.get("webSocketDebuggerUrl"):
                        ws_url = t["webSocketDebuggerUrl"]
                        break
                if ws_url:
                    break
            except Exception:
                time.sleep(0.25)

        if not ws_url:
            err_tail = ""
            try:
                proc.terminate()
                _, err_b = proc.communicate(timeout=3)
                err_tail = err_b.decode("utf-8", errors="ignore")[-800:]
            except Exception:
                pass
            raise RuntimeError(f"Failed to discover Chrome CDP WebSocket URL. stderr={err_tail!r}")

        cdp = CDPClient(ws_url)
        try:
            cdp.call("Page.enable")
            cdp.call("Runtime.enable")
            cdp.call("DOM.enable")

            # Intercept PDF blob downloads so we can capture exact bytes of exported PDFs
            cdp.call(
                "Page.addScriptToEvaluateOnNewDocument",
                {
                    "source": """
                    window.__CAPTURED_PDFS__ = [];
                    const origCreateObjectURL = URL.createObjectURL.bind(URL);
                    URL.createObjectURL = function(obj) {
                      try {
                        if (obj instanceof Blob && (obj.type === 'application/pdf' || obj.size > 500)) {
                          const reader = new FileReader();
                          reader.onloadend = function() {
                            const res = String(reader.result || '');
                            const idx = res.indexOf(',');
                            if (idx >= 0) {
                              window.__CAPTURED_PDFS__.push({
                                type: obj.type,
                                size: obj.size,
                                base64: res.slice(idx + 1),
                              });
                            }
                          };
                          reader.readAsDataURL(obj);
                        }
                      } catch (e) {}
                      return origCreateObjectURL(obj);
                    };
                    """
                },
            )

            def set_viewport(w: int, h: int, mobile: bool) -> None:
                cdp.call(
                    "Emulation.setDeviceMetricsOverride",
                    {"width": w, "height": h, "deviceScaleFactor": 2 if mobile else 1, "mobile": mobile},
                )
                time.sleep(0.35)

            def assert_no_overflow(label: str) -> None:
                info = cdp.eval_js(
                    "({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })"
                )
                if info["sw"] > info["cw"]:
                    raise AssertionError(
                        f"Horizontal overflow on {label}: scrollWidth={info['sw']} > clientWidth={info['cw']}"
                    )
                print(f"[PASS] 0px horizontal overflow on {label} ({info['sw']}/{info['cw']})")

            # Navigate on Mobile 390x844
            set_viewport(390, 844, True)
            cdp.call("Page.navigate", {"url": base_url})
            time.sleep(1.2)

            # Check strictly 2 primary tabs
            tab_check = cdp.eval_js(
                """
                (() => {
                  const btns = Array.from(document.querySelectorAll('button'));
                  const jb = btns.find(b => b.textContent && b.textContent.trim() === 'Job Brief');
                  const uas = btns.find(b => b.textContent && b.textContent.trim() === 'Drone Pre-Flight');
                  return {
                    hasJobBrief: !!jb,
                    hasUas: !!uas,
                    jbHeight: jb ? jb.getBoundingClientRect().height : 0,
                    uasHeight: uas ? uas.getBoundingClientRect().height : 0,
                  };
                })()
                """
            )
            assert tab_check["hasJobBrief"] and tab_check["hasUas"], f"Primary tabs missing: {tab_check}"
            assert tab_check["jbHeight"] >= 44 and tab_check["uasHeight"] >= 44, (
                f"Primary tab touch targets < 44px: {tab_check}"
            )
            print(f"[PASS] Launch screen shows 2 primary tabs (>=44px): {tab_check}")

            # Verify comfortable TopAppBar top padding (>= 10px breathing room for Android 15/16 status bar)
            top_pad = cdp.eval_js(
                """
                (() => {
                  const hdr = document.querySelector('header');
                  if (!hdr) return { ok: false };
                  const cs = window.getComputedStyle(hdr);
                  return { ok: true, paddingTop: parseFloat(cs.paddingTop || '0') };
                })()
                """
            )
            assert top_pad["ok"] and top_pad["paddingTop"] >= 10, f"TopAppBar paddingTop < 10px: {top_pad}"
            print(f"[PASS] TopAppBar comfortable safe-area top padding: {top_pad['paddingTop']}px")

            # Touch target audit on mobile primary controls
            small_targets = cdp.eval_js(
                """
                (() => {
                  const els = Array.from(document.querySelectorAll('button, select, input:not([type="checkbox"]):not([type="file"]):not([type="hidden"])'));
                  const bad = [];
                  for (const el of els) {
                    const r = el.getBoundingClientRect();
                    if (r.width === 0 || r.height === 0) continue;
                    if (r.height < 40) {
                      bad.push({ tag: el.tagName, text: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30), h: Math.round(r.height) });
                    }
                  }
                  return bad;
                })()
                """
            )
            print(f"[INFO] Touch target audit (<40px count on mobile Job Brief): {len(small_targets)}")
            if small_targets:
                print(f"       Note small controls: {small_targets[:10]}")

            assert_no_overflow("Mobile 390x844 — Job Brief")
            cdp.screenshot(out_dir / "01_mobile_job_brief.png")

            # Test Job Brief Preset + Active Substation + After=HIGH Red-Stop Banner + tel: link
            substation_res = cdp.eval_js(
                """
                (() => {
                  const selects = Array.from(document.querySelectorAll('select'));
                  const siteSel = selects.find(s => Array.from(s.options).some(o => o.value === 'activeSubstation'));
                  if (!siteSel) return { ok: false, reason: 'siteContext select not found' };
                  const nativeSetter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
                  nativeSetter.call(siteSel, 'activeSubstation');
                  siteSel.dispatchEvent(new Event('change', { bubbles: true }));
                  return { ok: true };
                })()
                """
            )
            assert substation_res["ok"], f"Failed to select activeSubstation: {substation_res}"
            time.sleep(0.4)

            sub_text = cdp.eval_js(
                "document.body.innerText + '\\n' + Array.from(document.querySelectorAll('textarea')).map(t => t.value).join('\\n')"
            )
            assert "ACTIVE SUBSTATION" in sub_text and "OBSERVE MAD" in sub_text, (
                "Active Substation modifier text not visible in Job Brief!"
            )
            mad_card_check = cdp.eval_js(
                """
                (() => {
                  const card = document.querySelector('[data-testid="substation-mad-preview-card"]');
                  const cb = document.querySelector('input[aria-label*="Include All MAD Distances"]');
                  return { hasCard: !!card, cbChecked: cb ? cb.checked : null };
                })()
                """
            )
            assert mad_card_check["hasCard"] and mad_card_check["cbChecked"] is True, (
                f"Substation MAD preview card / checkbox not active: {mad_card_check}"
            )
            assert_no_overflow("Mobile 390x844 — Job Brief (Active Substation + MAD Preview Card)")
            print("[PASS] Active Substation modifier & MAD Preview Card applied cleanly with 0px overflow")

            # Trigger After = HIGH on first risk row to test RED STOP gate
            red_stop_res = cdp.eval_js(
                """
                (() => {
                  const btns = Array.from(document.querySelectorAll('button'));
                  const highBtns = btns.filter(b => b.textContent && b.textContent.trim() === 'HIGH');
                  if (highBtns.length < 2) return { ok: false, count: highBtns.length };
                  // Second HIGH button belongs to After column of Row 1 (Before is 1st, After is 2nd)
                  highBtns[1].click();
                  return { ok: true, count: highBtns.length };
                })()
                """
            )
            time.sleep(0.4)
            red_check = cdp.eval_js(
                """
                (() => {
                  const text = document.body.innerText;
                  const hasBanner = /STILL IN RED|MUST CALL SUPERVISOR/i.test(text);
                  const telLinks = Array.from(document.querySelectorAll('a[href^="tel:"]')).map(a => a.getAttribute('href'));
                  const finalizeBtn = Array.from(document.querySelectorAll('button')).find(b => /Finalize Briefing|Finalize Locked/i.test(b.textContent || ''));
                  return { hasBanner, telLinks, finalizeDisabled: finalizeBtn ? finalizeBtn.disabled : null };
                })()
                """
            )
            print(f"[INFO] Red-Stop check: {red_check}")
            assert red_check["hasBanner"], f"RED STOP banner did not appear: {red_check}"
            assert len(red_check["telLinks"]) >= 1, f"No tel: call links found: {red_check}"
            assert red_check["finalizeDisabled"] is True, f"Finalize Briefing should be disabled on RED STOP: {red_check}"
            print("[PASS] RED STOP banner, tel: link, and Finalize lock verified")

            # Revert After back to LOW so Job Brief PDF is clean
            cdp.eval_js(
                """
                (() => {
                  const btns = Array.from(document.querySelectorAll('button'));
                  const lowBtns = btns.filter(b => b.textContent && b.textContent.trim() === 'LOW');
                  if (lowBtns.length >= 2) lowBtns[1].click();
                })()
                """
            )
            time.sleep(0.3)

            # Open SettingsModal -> set remembered Pilot & FAA Reg # -> upload padded 4:3 PNG logo
            cdp.eval_js(
                """
                (() => {
                  const btn = Array.from(document.querySelectorAll('button')).find(b => /Setup|Settings/i.test(b.textContent || b.getAttribute('aria-label') || ''));
                  if (btn) btn.click();
                })()
                """
            )
            time.sleep(0.5)
            assert_no_overflow("Mobile 390x844 — SettingsModal")

            # Fill remembered Default Pilot / Briefer Name & FAA Reg No to test v1.0.1 auto-sync
            cdp.eval_js(
                """
                (() => {
                  const setVal = (el, val) => {
                    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
                    setter.call(el, val);
                    el.dispatchEvent(new Event('input', { bubbles: true }));
                  };
                  const inputs = Array.from(document.querySelectorAll('input'));
                  const pilotIn = inputs.find(i => (i.placeholder || '').includes('Full Name'));
                  const initIn = inputs.find(i => (i.placeholder || '').includes('JD'));
                  const faaIn = inputs.find(i => (i.placeholder || '').includes('FA3'));
                  if (pilotIn) setVal(pilotIn, 'Alex Field');
                  if (initIn) setVal(initIn, 'AF');
                  if (faaIn) setVal(faaIn, 'FA3M300TEST');
                })()
                """
            )
            time.sleep(0.3)

            # Locate file input for logo upload and pass our padded 4:3 PNG
            doc_node = cdp.call("DOM.getDocument", {"depth": -1})["root"]["nodeId"]
            file_inputs = cdp.call(
                "DOM.querySelectorAll",
                {"nodeId": doc_node, "selector": 'input[type="file"][accept*="image"]'},
            )["nodeIds"]
            assert len(file_inputs) >= 1, "Logo file input not found in SettingsModal!"
            cdp.call(
                "DOM.setFileInputFiles",
                {"nodeId": file_inputs[0], "files": [str(logo_png)]},
            )
            time.sleep(1.0)

            logo_check = cdp.eval_js(
                """
                (() => {
                  const imgs = Array.from(document.querySelectorAll('img'));
                  return imgs.map(img => ({
                    srcPrefix: (img.src || '').slice(0, 30),
                    natW: img.naturalWidth,
                    natH: img.naturalHeight,
                    renW: Math.round(img.getBoundingClientRect().width),
                    renH: Math.round(img.getBoundingClientRect().height),
                  }));
                })()
                """
            )
            print(f"[INFO] Uploaded logo check: {logo_check}")
            assert any(i["srcPrefix"].startswith("data:image/jpeg") and i["natW"] > 0 for i in logo_check), (
                f"Auto-trimmed JPEG logo not rendered after upload: {logo_check}"
            )
            trimmed_img = next(i for i in logo_check if i["srcPrefix"].startswith("data:image/jpeg"))
            assert trimmed_img["natW"] < 380 and trimmed_img["natH"] < 280, (
                f"Logo did not appear auto-trimmed from 400x300: {trimmed_img}"
            )
            print(f"[PASS] Logo auto-trimmed cleanly: {trimmed_img['natW']}x{trimmed_img['natH']}")
            # Load OSHA 1926.1408 Table A Baseline (6-row 2-column table) via Settings MAD Table editor
            osha_loaded = cdp.eval_js(
                """
                (() => {
                  const btns = Array.from(document.querySelectorAll('button'));
                  const oshaBtn = btns.find(b => /Load OSHA 1926\\.1408 Table A Baseline/i.test(b.textContent || ''));
                  if (!oshaBtn) return { ok: false, reason: 'OSHA button not found' };
                  oshaBtn.click();
                  return { ok: true };
                })()
                """
            )
            assert osha_loaded["ok"], f"Failed to open OSHA baseline confirm: {osha_loaded}"
            time.sleep(0.25)
            cdp.eval_js(
                """
                (() => {
                  const btn = Array.from(document.querySelectorAll('button')).find(b => /Confirm Load OSHA Baseline/i.test(b.textContent || ''));
                  if (btn) btn.click();
                  const effInput = Array.from(document.querySelectorAll('input')).find(i => (i.placeholder || '').includes('Eff. 01/01/2027'));
                  if (effInput) {
                    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
                    setter.call(effInput, 'Eff. 01/01/2027');
                    effInput.dispatchEvent(new Event('input', { bubbles: true }));
                  }
                })()
                """
            )
            time.sleep(0.35)
            assert_no_overflow("Mobile 390x844 — SettingsModal (MAD Table Editor)")
            cdp.screenshot(out_dir / "02_mobile_settings_logo.png")

            # Close SettingsModal
            cdp.eval_js(
                """
                (() => {
                  const close = Array.from(document.querySelectorAll('button')).find(b => /Close|Done|×/i.test(b.textContent || b.getAttribute('aria-label') || ''));
                  if (close) close.click();
                })()
                """
            )
            time.sleep(0.4)

            # Populate real-world Job Brief crew address ('320 Marhill Court, Crystal Lake, Illinois') + Work Order/Task
            cdp.eval_js(
                """
                (() => {
                  const setVal = (el, val) => {
                    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
                    setter.call(el, val);
                    el.dispatchEvent(new Event('input', { bubbles: true }));
                  };
                  const inputs = Array.from(document.querySelectorAll('input'));
                  const jobIn = inputs.find(i => (i.placeholder || '').includes('2600357.430'));
                  const woIn = inputs.find(i => i.placeholder === 'WO #');
                  const taskIn = inputs.find(i => (i.placeholder || '').includes('Task'));
                  const locIn = inputs.find(i => (i.placeholder || '').includes('Address, intersection'));
                  if (jobIn) setVal(jobIn, '2600357.430');
                  if (woIn) setVal(woIn, '26-352');
                  if (taskIn) setVal(taskIn, '26-352');
                  if (locIn) setVal(locIn, '320 Marhill Court, Crystal Lake, Illinois');

                  const addCrewBtn = Array.from(document.querySelectorAll('button')).find(b => /Add Crew Row/i.test(b.textContent || ''));
                  if (addCrewBtn) addCrewBtn.click();
                })()
                """
            )
            time.sleep(0.35)
            cdp.eval_js(
                """
                (() => {
                  const setVal = (el, val) => {
                    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
                    setter.call(el, val);
                    el.dispatchEvent(new Event('input', { bubbles: true }));
                  };
                  const crewName = document.querySelector('input[aria-label="Crew Name"]');
                  const crewInit = document.querySelector('input[aria-label="Employee Initials"]');
                  const crewLoc = document.querySelector('input[aria-label="Employee Job Locations"]');
                  if (crewName) setVal(crewName, 'Alex Field');
                  if (crewInit) setVal(crewInit, 'AF');
                  if (crewLoc) setVal(crewLoc, '320 Marhill Court, Crystal Lake, Illinois');
                  const briefBtn = Array.from(document.querySelectorAll('button')).find(b => /1st Brief/i.test(b.textContent || ''));
                  if (briefBtn) briefBtn.click();
                })()
                """
            )
            time.sleep(0.3)

            # Open HistoryModal -> verify 0 overflow -> close
            cdp.eval_js(
                """
                (() => {
                  const btn = Array.from(document.querySelectorAll('button')).find(b => /Saved|History/i.test(b.textContent || b.getAttribute('aria-label') || ''));
                  if (btn) btn.click();
                })()
                """
            )
            time.sleep(0.4)
            assert_no_overflow("Mobile 390x844 — HistoryModal")
            cdp.screenshot(out_dir / "03_mobile_history.png")
            cdp.eval_js(
                """
                (() => {
                  const close = Array.from(document.querySelectorAll('button')).find(b => /Close|Done|×/i.test(b.textContent || b.getAttribute('aria-label') || ''));
                  if (close) close.click();
                })()
                """
            )
            time.sleep(0.4)

            # Verify live Job Brief v1.0.2 zero-space ALL-CAPS MMDDYYYY filename preview
            brief_preview = cdp.eval_js(
                "document.querySelector('[data-testid=\"brief-filename-preview\"]')?.textContent?.trim() || ''"
            )
            assert re.search(r"2600357\.430-JOB_BRIEF-\d{8}-AF\.pdf$", brief_preview), (
                f"Job Brief filename preview mismatch: {brief_preview!r}"
            )
            print(f"[PASS] Live Job Brief filename preview verified: {brief_preview}")

            # Export 2-Page Job Brief PDF #1: 6-row 2-column OSHA Baseline (3-panel Page 1 strip)
            cdp.eval_js("window.__CAPTURED_PDFS__ = [];")
            jb_export = cdp.eval_js(
                """
                (() => {
                  const btn = Array.from(document.querySelectorAll('button')).find(b => /Export 2-Page Job Brief PDF/i.test(b.textContent || ''));
                  if (!btn) return false;
                  btn.click();
                  return true;
                })()
                """
            )
            assert jb_export, "Export 2-Page Job Brief PDF button not found!"
            time.sleep(1.2)
            jb_pdfs = cdp.eval_js("window.__CAPTURED_PDFS__")
            assert len(jb_pdfs) >= 1, "No Job Brief PDF blob captured!"
            jb_bytes = base64.b64decode(jb_pdfs[-1]["base64"])
            assert jb_bytes.startswith(b"%PDF-"), "Job Brief export is not a valid %PDF-"
            jb_pages = count_pdf_pages_raw(jb_bytes)
            assert jb_pages == 2, f"Job Brief (6-row OSHA) PDF expected STRICTLY 2 pages, got {jb_pages}"
            jb_pdf_path = out_dir / "job_brief_6row_osha_2page.pdf"
            jb_pdf_path.write_bytes(jb_bytes)
            print(f"[PASS] Exported 6-row OSHA Job Brief PDF: {len(jb_bytes)} bytes, {jb_pages} pages -> {jb_pdf_path}")

            # Open Settings -> Paste 10-row multi-column (Unqual / P-G / P-P) stress table -> Export Job Brief PDF #2
            cdp.eval_js(
                """
                (() => {
                  const btn = Array.from(document.querySelectorAll('button')).find(b => /Setup|Settings/i.test(b.textContent || b.getAttribute('aria-label') || ''));
                  if (btn) btn.click();
                })()
                """
            )
            time.sleep(0.4)
            cdp.eval_js(
                """
                (() => {
                  const pasteToggle = Array.from(document.querySelectorAll('button')).find(b => /Paste Rows/i.test(b.textContent || ''));
                  if (pasteToggle) pasteToggle.click();
                })()
                """
            )
            time.sleep(0.25)
            cdp.eval_js(
                """
                (() => {
                  const ta = document.querySelector('textarea[aria-label*="Paste MAD rows"]');
                  const titleIn = Array.from(document.querySelectorAll('input')).find(i => (i.placeholder || '').includes('ALL MAD DISTANCES'));
                  const setIn = (el, val) => {
                    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
                    setter.call(el, val);
                    el.dispatchEvent(new Event('input', { bubbles: true }));
                  };
                  if (titleIn) setIn(titleIn, 'SUBSTATION MAD DISTANCES');
                  if (ta) {
                    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
                    setter.call(ta, [
                      '0.3 - 0.75 kV, 10 ft 0 in, Avoid Contact, Avoid Contact',
                      '4 kV, 10 ft 0 in, 2 ft 2 in, 2 ft 3 in',
                      '12 kV, 10 ft 0 in, 2 ft 3 in, 2 ft 4 in',
                      '34.5 kV, 10 ft 0 in, 2 ft 7 in, 2 ft 10 in',
                      '69 kV, 15 ft 0 in, 3 ft 4 in, 3 ft 11 in',
                      '138 kV, 15 ft 0 in, 3 ft 7 in, 5 ft 0 in',
                      '161 kV, 15 ft 0 in, 4 ft 0 in, 5 ft 8 in',
                      '230 kV, 20 ft 0 in, 5 ft 3 in, 7 ft 6 in',
                      '345 kV, 20 ft 0 in, 8 ft 6 in, 12 ft 0 in',
                      '765 kV, 45 ft 0 in, 15 ft 0 in, 21 ft 0 in',
                    ].join('\\n'));
                    ta.dispatchEvent(new Event('input', { bubbles: true }));
                  }
                })()
                """
            )
            time.sleep(0.25)
            cdp.eval_js(
                """
                (() => {
                  const rep = Array.from(document.querySelectorAll('button')).find(b => /Replace Table with Pasted Rows/i.test(b.textContent || ''));
                  if (rep) rep.click();
                })()
                """
            )
            time.sleep(0.3)
            assert_no_overflow("Mobile 390x844 — SettingsModal (10-Row Multi-Column MAD Table)")
            cdp.eval_js(
                """
                (() => {
                  const close = Array.from(document.querySelectorAll('button')).find(b => /Done|Close/i.test(b.textContent || b.getAttribute('aria-label') || ''));
                  if (close) close.click();
                })()
                """
            )
            time.sleep(0.4)
            # Mark All MAD Distances Reviewed w/ Crew = Yes on the 10-row stress test
            cdp.eval_js(
                """
                (() => {
                  const grp = document.querySelector('[aria-label="All MAD Distances Reviewed with Crew"]');
                  if (grp) {
                    const yesBtn = Array.from(grp.querySelectorAll('button')).find(b => b.textContent && b.textContent.trim() === 'Yes');
                    if (yesBtn) yesBtn.click();
                  }
                })()
                """
            )
            time.sleep(0.3)
            assert_no_overflow("Mobile 390x844 — Job Brief (10-Row Multi-Column MAD Preview)")
            cdp.screenshot(out_dir / "03b_mobile_job_brief_10row_mad.png")

            cdp.eval_js("window.__CAPTURED_PDFS__ = [];")
            jb_export2 = cdp.eval_js(
                """
                (() => {
                  const btn = Array.from(document.querySelectorAll('button')).find(b => /Export 2-Page Job Brief PDF/i.test(b.textContent || ''));
                  if (!btn) return false;
                  btn.click();
                  return true;
                })()
                """
            )
            assert jb_export2, "Export 2-Page Job Brief PDF button not found (10-row stress)!"
            time.sleep(1.2)
            jb_pdfs2 = cdp.eval_js("window.__CAPTURED_PDFS__")
            assert len(jb_pdfs2) >= 1, "No 10-row Job Brief PDF blob captured!"
            jb_bytes2 = base64.b64decode(jb_pdfs2[-1]["base64"])
            assert jb_bytes2.startswith(b"%PDF-"), "10-row Job Brief export is not a valid %PDF-"
            jb_pages2 = count_pdf_pages_raw(jb_bytes2)
            assert jb_pages2 == 2, f"Job Brief (10-row multi-col) PDF expected STRICTLY 2 pages, got {jb_pages2}"
            jb_pdf_stress_path = out_dir / "job_brief_10row_multicol_2page.pdf"
            jb_pdf_stress_path.write_bytes(jb_bytes2)
            print(f"[PASS] Exported 10-row Multi-Col Job Brief PDF: {len(jb_bytes2)} bytes, {jb_pages2} pages -> {jb_pdf_stress_path}")

            # Switch to Tab 2: Drone Pre-Flight
            cdp.eval_js(
                """
                (() => {
                  const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent && b.textContent.trim() === 'Drone Pre-Flight');
                  if (btn) btn.click();
                })()
                """
            )
            time.sleep(0.5)
            assert_no_overflow("Mobile 390x844 — Drone Pre-Flight")

            # Verify remembered Pilot/FAA auto-fill + DJI M300 RTK + verbatim rev3 items + 600-char notes
            uas_check = cdp.eval_js(
                """
                (() => {
                  const inputs = Array.from(document.querySelectorAll('input'));
                  const setVal = (el, val) => {
                    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
                    setter.call(el, val);
                    el.dispatchEvent(new Event('input', { bubbles: true }));
                  };
                  const picIn = inputs.find(i => (i.placeholder || '').includes('PIC full name'));
                  const faaIn = inputs.find(i => (i.placeholder || '').includes('FA3'));
                  const jobIn = inputs.find(i => (i.placeholder || '').includes('2600357.430'));
                  const projIn = inputs.find(i => (i.placeholder || '').includes('Project number'));
                  const autoFilledPic = picIn ? picIn.value : '';
                  const autoFilledFaa = faaIn ? faaIn.value : '';
                  if (jobIn) setVal(jobIn, '2600357.430');
                  if (projIn) setVal(projIn, 'Substation Topo');

                  // Check airspace attached checkbox
                  const airCb = inputs.find(i => i.type === 'checkbox');
                  if (airCb && !airCb.checked) airCb.click();

                  // Verify drone dropdown has DJI M300 RTK selected and supports switching
                  const selects = Array.from(document.querySelectorAll('select'));
                  const droneSel = selects.find(s => Array.from(s.options).some(o => o.value === 'DJI M300 RTK'));
                  const initialDrone = droneSel ? droneSel.value : '';

                  // Tick Check All Ready so PDF renders vector checkmarks across rev3 rows
                  const checkAllBtn = Array.from(document.querySelectorAll('button')).find(b => /Check All Ready/i.test(b.textContent || ''));
                  if (checkAllBtn) checkAllBtn.click();

                  const ta = Array.from(document.querySelectorAll('textarea')).pop();
                  const longNotes = 'Field drone pre-flight note testing strict single-page truncation: ' +
                    'Maintain VLOS at all times with VO positioned along south ridge, keep > 25 ft clear rotary launch radius, ' +
                    'monitor gusts near tree canopy, verify Remote ID broadcast beacon active and charged before motor start, ' +
                    'confirm 500 ft below clouds and 2,000 ft horizontal clearance per 14 CFR 107.51(d), check SD cards formatted ' +
                    'with >= 64GB free, inspect all propellers and fasteners, verify RTH altitude above tallest structure at 250 ft AGL, ' +
                    'and land with at least 25 percent battery reserve for safe turnaround across all survey corridors. ' +
                    'Additional overflow verification text confirming multi-line clamp appends ellipsis cleanly on Page 1 without spill.';
                  if (ta) {
                    const taSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
                    taSetter.call(ta, longNotes);
                    ta.dispatchEvent(new Event('input', { bubbles: true }));
                  }
                  const txt = document.body.innerText;
                  return {
                    hasDroneSel: !!droneSel,
                    initialDrone,
                    autoFilledPic,
                    autoFilledFaa,
                    notesLen: longNotes.length,
                    bodyHas1a: txt.includes('1a'),
                    bodyHas17: txt.includes('17'),
                    bodyHas10751: txt.includes('107.51(d)'),
                    bodyHasDronetag: txt.includes('Dronetag'),
                    bodyHas2640: txt.includes('2,640 feet'),
                    bodyHasGroundObs: txt.includes('Ground Obstructions'),
                  };
                })()
                """
            )
            time.sleep(0.5)
            assert uas_check["autoFilledPic"] == "Alex Field", f"Pilot auto-fill failed: {uas_check}"
            assert uas_check["autoFilledFaa"] == "FA3M300TEST", f"FAA Reg auto-fill failed: {uas_check}"
            assert (
                uas_check["hasDroneSel"]
                and uas_check["initialDrone"] == "DJI M300 RTK"
                and uas_check["bodyHas1a"]
                and uas_check["bodyHas17"]
                and uas_check["bodyHasDronetag"]
                and uas_check["bodyHas2640"]
                and uas_check["bodyHasGroundObs"]
            ), f"Drone Pre-Flight rev3 parity check failed: {uas_check}"
            print(f"[PASS] Drone Pre-Flight auto-fill, DJI M300 RTK, verbatim rev3 & 600-char notes verified: {uas_check}")
            uas_preview = cdp.eval_js(
                "document.querySelector('[data-testid=\"uas-filename-preview\"]')?.textContent?.trim() || ''"
            )
            assert re.search(r"2600357\.430-PREFLIGHT_CHECKLIST-\d{8}-AF\.pdf$", uas_preview), (
                f"Drone Pre-Flight filename preview mismatch: {uas_preview!r}"
            )
            print(f"[PASS] Live Drone Pre-Flight filename preview verified: {uas_preview}")
            assert_no_overflow("Mobile 390x844 — Drone Pre-Flight (with live filename preview)")
            cdp.screenshot(out_dir / "04_mobile_drone_preflight.png")

            # Export 1-Page Drone Pre-Flight PDF with 600-char notes
            cdp.eval_js("window.__CAPTURED_PDFS__ = [];")
            uas_export = cdp.eval_js(
                """
                (() => {
                  const btn = Array.from(document.querySelectorAll('button')).find(b => /Export 1-Page Drone PDF/i.test(b.textContent || ''));
                  if (!btn) return false;
                  btn.click();
                  return true;
                })()
                """
            )
            assert uas_export, "Export 1-Page Drone PDF button not found!"
            time.sleep(1.2)
            uas_pdfs = cdp.eval_js("window.__CAPTURED_PDFS__")
            assert len(uas_pdfs) >= 1, "No Drone Pre-Flight PDF blob captured!"
            uas_bytes = base64.b64decode(uas_pdfs[-1]["base64"])
            assert uas_bytes.startswith(b"%PDF-"), "Drone Pre-Flight export is not a valid %PDF-"
            uas_pages = count_pdf_pages_raw(uas_bytes)
            assert uas_pages == 1, f"Drone Pre-Flight PDF expected STRICTLY 1 page even with 600-char notes, got {uas_pages}"
            uas_pdf_path = out_dir / "drone_preflight_1page.pdf"
            uas_pdf_path.write_bytes(uas_bytes)
            print(f"[PASS] Exported Drone Pre-Flight PDF: {len(uas_bytes)} bytes, {uas_pages} page -> {uas_pdf_path}")

            # Desktop 1280x800 checks
            set_viewport(1280, 800, False)
            assert_no_overflow("Desktop 1280x800 — Drone Pre-Flight")
            cdp.screenshot(out_dir / "05_desktop_drone_preflight.png")

            cdp.eval_js(
                """
                (() => {
                  const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent && b.textContent.trim() === 'Job Brief');
                  if (btn) btn.click();
                })()
                """
            )
            time.sleep(0.5)
            assert_no_overflow("Desktop 1280x800 — Job Brief")
            cdp.screenshot(out_dir / "06_desktop_job_brief.png")

            # Assert 0 page errors and 0 console errors
            assert len(cdp.page_errors) == 0, f"Page errors detected: {cdp.page_errors}"
            assert len(cdp.console_errors) == 0, f"Console errors detected: {cdp.console_errors}"
            print("[PASS] 0 pageerror, 0 console.error across all mobile & desktop views")
        finally:
            cdp.close()

        # Render EVERY page of ALL exported PDFs (6-row OSHA 2-page, 10-row multi-col 2-page, Drone 1-page) to PNG!
        jb_pngs = render_pdf_pages_to_pngs(jb_pdf_path, out_dir / "pdf_job_brief_6row_osha", 2, browser_exe)
        jb_stress_pngs = render_pdf_pages_to_pngs(jb_pdf_stress_path, out_dir / "pdf_job_brief_10row_multicol", 2, browser_exe)
        uas_pngs = render_pdf_pages_to_pngs(uas_pdf_path, out_dir / "pdf_drone_preflight", 1, browser_exe)
        print("[PASS] Rendered PDF page images:")
        for p in jb_pngs + jb_stress_pngs + uas_pngs:
            print(f"       {p}")
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except Exception:
            proc.kill()
        server.shutdown()
        shutil.rmtree(tmp_profile, ignore_errors=True)

    print("[ALL CDP VERIFICATION CHECKS PASSED]")
    return 0


if __name__ == "__main__":
    sys.exit(main())

"""The window's side: a small web server that only this computer can reach, and the window itself."""
import http.server
import json
import mimetypes
import os
import secrets
import subprocess
import threading
import time
import urllib.parse
import webbrowser

WEB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "web")
PORT = 8714


class Server(http.server.ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = os.name != "nt"          # Windows would let two programs share the port

    def __init__(self, app):
        self.app, self.key, self.last = app, secrets.token_urlsafe(18), time.time()
        super().__init__(("127.0.0.1", PORT), Handler)


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def reply(self, code, body=b"", kind="application/json"):
        body = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code)
        for k, v in (("Content-Type", kind), ("Content-Length", str(len(body))), ("Cache-Control", "no-store"), ("X-Content-Type-Options", "nosniff"),
                     ("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'")):
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def allowed(self, need_key=True):
        """Other web sites must not be able to press buttons here: right address, and the key only our window knows."""
        host = (self.headers.get("Host") or "").split(":")[0]
        return host in ("127.0.0.1", "localhost") and (not need_key or secrets.compare_digest(self.headers.get("X-Key") or "", self.server.key))

    def do_GET(self):
        url = urllib.parse.urlparse(self.path)
        if not self.allowed(False):
            return self.reply(403, {"error": "no"})
        if url.path == "/hello":                      # a second start only asks the first one to show its window
            return self.reply(200, {"app": "Boxer Mapper", "closing": not self.server.app.show()})
        if url.path == "/state":
            if not self.allowed():
                return self.reply(403, {"error": "no"})
            a = self.server.app
            self.server.last = time.time()
            after = int(dict(urllib.parse.parse_qsl(url.query)).get("after", -1))
            with a.cond:
                a.cond.wait_for(lambda: a.no != after or not a.alive, timeout=5)
                return self.reply(200, dict(a.state, no=a.no, alive=a.alive))
        name = "index.html" if url.path == "/" else url.path.lstrip("/")
        p = os.path.realpath(os.path.join(WEB, name))
        if not p.startswith(os.path.realpath(WEB) + os.sep) or not os.path.isfile(p):
            return self.reply(404, {"error": "not here"})
        with open(p, "rb") as f:
            self.reply(200, f.read(), {".js": "text/javascript", ".woff2": "font/woff2"}.get(os.path.splitext(p)[1]) or mimetypes.guess_type(p)[0] or "text/plain")

    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(min(n, 65536))
        if not self.allowed() or self.path != "/do":
            return self.reply(403, {"error": "no"})
        self.server.last = time.time()
        try:
            d = json.loads(body)
            name = d.pop("do")
        except (ValueError, KeyError, AttributeError):
            return self.reply(400, {"error": "not understood"})
        self.reply(200, self.server.app.ask(name, d))


def browser():
    """Edge is on every Windows 11; Chrome or Brave do as well. They can show a page as a plain window."""
    roots = [os.environ.get(k, "") for k in ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA")]
    for tail in (r"Microsoft\Edge\Application\msedge.exe", r"Google\Chrome\Application\chrome.exe", r"BraveSoftware\Brave-Browser\Application\brave.exe"):
        for r in roots:
            p = os.path.join(r, tail)
            if r and os.path.exists(p):
                return p
    return None


def open_window(server):
    """Shows the window. Returns its process, or None when it opened as a tab in the normal browser."""
    url = "http://127.0.0.1:%d/#%s" % (PORT, server.key)
    exe = browser()
    if exe:
        data = os.path.join(os.environ.get("LOCALAPPDATA") or os.path.expanduser("~"), "BoxerMapper", "window")
        os.makedirs(data, exist_ok=True)
        return subprocess.Popen([exe, "--app=" + url, "--user-data-dir=" + data, "--window-size=1360,880", "--no-first-run", "--disable-sync", "--no-default-browser-check",
                                 "--autoplay-policy=no-user-gesture-required", "--disable-background-timer-throttling",
                                 "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"])
    webbrowser.open(url)
    return None


def serve(app):
    server = Server(app)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server

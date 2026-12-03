#!/usr/bin/env python3
"""Loopback-only owner-authorized gateway for a separately installed Play provider.

No Google credentials are handled here. The owner's Supabase JWT is validated
against Auth and is_platform_owner on every request and never sent upstream.
"""
import argparse
import json
import re
import threading
import time
from html.parser import HTMLParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, quote, unquote, urlsplit
from urllib.request import Request, build_opener, HTTPRedirectHandler

SUPABASE_URL = "https://jqrznghqwdjbizjehzrm.supabase.co"
PUBLISHABLE_KEY = "sb_publishable_YG9zgjQ5Y56WiBtKdJMQvA_-UBAFv9B"
CONSOLE_ORIGINS = frozenset({"https://yidreamkosher.github.io"})
PROVIDER_URL = "http://127.0.0.1:5001"
MAX_APK_BYTES = 250 * 1024 * 1024
MAX_INFO_BYTES = 2 * 1024 * 1024
MAX_PLAY_HTML_BYTES = 4 * 1024 * 1024
PACKAGE = re.compile(r"[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+\Z")
ARCHITECTURES = {"arm64-v8a", "armeabi-v7a", "x86", "x86_64"}
PLAY_ICON = re.compile(r"https://(?:play-lh|lh3)\.googleusercontent\.com/[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)*(?:=[A-Za-z0-9_-]+)?\Z")
_icon_cache = {}
_icon_cache_lock = threading.Lock()


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


# Neither session checks nor a fixed local provider may redirect to another host.
urlopen = build_opener(NoRedirect()).open


class AccessDenied(Exception):
    def __init__(self, status, message):
        self.status, self.message = status, message


def valid_play_icon(value):
    return isinstance(value, str) and len(value) <= 2048 and PLAY_ICON.fullmatch(value) is not None


class PlayArtwork(HTMLParser):
    """Read only public artwork from a listing whose canonical package matches."""
    def __init__(self, package):
        super().__init__(convert_charrefs=True)
        self.package = package
        self.matches_package = False
        self.conflicting_package = False
        self.artwork = {}

    def handle_starttag(self, tag, attrs):
        attrs = {key.lower(): value for key, value in attrs}
        identity = None
        if tag == "link" and "canonical" in (attrs.get("rel") or "").lower().split():
            identity = attrs.get("href")
        elif tag == "meta":
            field = (attrs.get("property") or attrs.get("name") or "").lower()
            if field == "og:url":
                identity = attrs.get("content")
            elif field in ("og:image", "twitter:image") and valid_play_icon(attrs.get("content")):
                self.artwork.setdefault(field, attrs["content"])
        if identity is not None:
            try:
                parsed = urlsplit(identity)
                matches = (identity.startswith("https://play.google.com/") and
                    parsed.netloc == "play.google.com" and parsed.path == "/store/apps/details" and
                    not parsed.fragment and parse_qs(parsed.query).get("id") == [self.package])
            except (ValueError, TypeError):
                matches = False
            self.matches_package |= matches
            self.conflicting_package |= not matches

    def icon(self):
        if not self.matches_package or self.conflicting_package:
            return None
        return self.artwork.get("og:image") or self.artwork.get("twitter:image")


def read_play_icon(package, opener=urlopen):
    if not isinstance(package, str) or len(package) > 255 or not PACKAGE.fullmatch(package):
        return None
    url = "https://play.google.com/store/apps/details?id=" + quote(package, safe=".") + "&hl=en"
    request = Request(url, headers={"Accept": "text/html", "User-Agent": "YiDream-App-Artwork/1"})
    try:
        # NoRedirect also applies here; a listing may not forward this request elsewhere.
        with opener(request, timeout=12) as response:
            size = response.headers.get("Content-Length")
            if size and (not size.isdecimal() or int(size) > MAX_PLAY_HTML_BYTES):
                return None
            if response.headers.get("Content-Type", "").split(";", 1)[0].lower() != "text/html":
                return None
            if hasattr(response, "geturl") and response.geturl() != url:
                return None
            body = response.read(MAX_PLAY_HTML_BYTES + 1)
            if not body or len(body) > MAX_PLAY_HTML_BYTES:
                return None
        parser = PlayArtwork(package)
        parser.feed(body.decode("utf-8", errors="replace"))
        return parser.icon()
    except (HTTPError, URLError, OSError, ValueError, TypeError):
        # A missing picture never turns public metadata into a failed APK import.
        return None


def cached_play_icon(package):
    now = time.monotonic()
    with _icon_cache_lock:
        previous = _icon_cache.get(package)
        if previous and now - previous[0] < (86400 if previous[1] else 300):
            return previous[1]
    icon = read_play_icon(package)
    with _icon_cache_lock:
        if package not in _icon_cache and len(_icon_cache) >= 128:
            oldest = min(_icon_cache, key=lambda key: _icon_cache[key][0])
            del _icon_cache[oldest]
        _icon_cache[package] = (now, icon)
    return icon


def require_owner(authorization, opener=urlopen):
    """Supabase verifies the token; SQL checks the current active owner role."""
    if not authorization or not authorization.startswith("Bearer "):
        raise AccessDenied(401, "Connexion YiDream requise.")
    token = authorization[7:].strip()
    if not token or len(token) > 16384 or any(char.isspace() for char in token):
        raise AccessDenied(401, "Session YiDream invalide.")
    headers = {"apikey": PUBLISHABLE_KEY, "Authorization": "Bearer " + token}
    try:
        with opener(Request(SUPABASE_URL + "/auth/v1/user", headers=headers), timeout=12) as response:
            user = json.loads(response.read(65536))
        if not isinstance(user, dict) or not user.get("id"):
            raise AccessDenied(401, "Session YiDream invalide.")
        request = Request(SUPABASE_URL + "/rest/v1/rpc/is_platform_owner", data=b"{}",
                          headers={**headers, "Content-Type": "application/json"}, method="POST")
        with opener(request, timeout=12) as response:
            owner = json.loads(response.read(1024))
        if owner is not True:
            raise AccessDenied(403, "Cet import est réservé au propriétaire YiDream.")
    except AccessDenied:
        raise
    except HTTPError as error:
        if error.code in (401, 403):
            raise AccessDenied(401, "Session YiDream expirée ou non autorisée.") from None
        raise AccessDenied(503, "La vérification des droits YiDream est indisponible.") from None
    except (URLError, OSError, ValueError, TypeError):
        raise AccessDenied(503, "La vérification des droits YiDream est indisponible.") from None


def provider_request_path(path):
    """Only these two public-data provider operations can be reached."""
    parsed = urlsplit(path)
    match = re.fullmatch(r"/api/(info|download-merged)/([^/]+)", parsed.path)
    if not match or parsed.fragment:
        raise AccessDenied(404, "Opération introuvable.")
    operation, package = match.groups()
    package = unquote(package)
    if len(package) > 255 or not PACKAGE.fullmatch(package):
        raise AccessDenied(400, "Paquet Android invalide.")
    query = parse_qs(parsed.query, keep_blank_values=True)
    if operation == "info":
        if query:
            raise AccessDenied(400, "Paramètres non autorisés.")
        return "/api/info/" + quote(package, safe="."), package, MAX_INFO_BYTES
    if set(query) - {"arch"} or len(query.get("arch", [])) > 1:
        raise AccessDenied(400, "Paramètres non autorisés.")
    architecture = query.get("arch", ["arm64-v8a"])[0]
    if architecture not in ARCHITECTURES:
        raise AccessDenied(400, "Architecture Android non autorisée.")
    return "/api/download-merged/" + quote(package, safe=".") + "?arch=" + architecture, package, MAX_APK_BYTES


class OwnerImportHandler(BaseHTTPRequestHandler):
    server_version = "YiDreamOwnerImport/1"
    owner_authorizer = staticmethod(require_owner)
    provider_opener = staticmethod(urlopen)
    play_icon_lookup = staticmethod(cached_play_icon)

    def log_message(self, format, *args):
        # Request URLs, headers and provider error bodies are never logged.
        return

    def cors_headers(self):
        origin = self.headers.get("Origin")
        if origin in CONSOLE_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Private-Network", "true")

    def json_response(self, status, body):
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.cors_headers()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        if self.headers.get("Origin") not in CONSOLE_ORIGINS:
            return self.json_response(403, {"error": "Origine non autorisée."})
        requested = {h.strip().lower() for h in self.headers.get("Access-Control-Request-Headers", "").split(",") if h.strip()}
        if self.headers.get("Access-Control-Request-Method") != "GET" or requested - {"authorization", "content-type"}:
            return self.json_response(403, {"error": "Requête non autorisée."})
        try:
            provider_request_path(self.path)
        except AccessDenied as error:
            return self.json_response(error.status, {"error": error.message})
        self.send_response(204)
        self.cors_headers()
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
        self.send_header("Access-Control-Max-Age", "600")
        self.end_headers()

    def do_GET(self):
        if self.path in ("/", "/health"):
            return self.json_response(200, {"status": "ok", "access": "YiDream owner session required"})
        try:
            if self.headers.get("Origin") not in CONSOLE_ORIGINS:
                raise AccessDenied(403, "Origine non autorisée.")
            path, package, limit = provider_request_path(self.path)
            self.owner_authorizer(self.headers.get("Authorization"))
            # Deliberately no Authorization, API key or cookies go to the provider.
            upstream_request = Request(PROVIDER_URL + path, headers={"Accept": "application/json" if path.startswith("/api/info/") else "application/vnd.android.package-archive"})
            with self.provider_opener(upstream_request, timeout=300) as response:
                size = response.headers.get("Content-Length")
                if size and (not size.isdecimal() or int(size) > limit):
                    raise AccessDenied(502, "Le service a renvoyé un fichier trop volumineux.")
                media = response.headers.get("Content-Type", "application/octet-stream").split(";", 1)[0].lower()
                allowed = {"application/json"} if path.startswith("/api/info/") else {"application/vnd.android.package-archive", "application/octet-stream", "application/zip"}
                if media not in allowed:
                    raise AccessDenied(502, "Le service a renvoyé un fichier inattendu.")
                # Spool before replying, so a size or stream failure never appears as a valid APK.
                import tempfile
                with tempfile.SpooledTemporaryFile(max_size=4 * 1024 * 1024) as output:
                    total = 0
                    while True:
                        chunk = response.read(65536)
                        if not chunk:
                            break
                        total += len(chunk)
                        if total > limit:
                            raise AccessDenied(502, "Le service a renvoyé un fichier trop volumineux.")
                        output.write(chunk)
                    if not total:
                        raise AccessDenied(502, "Le service a renvoyé un fichier vide.")
                    output.seek(0)
                    if path.startswith("/api/info/"):
                        info = json.loads(output.read().decode("utf-8"))
                        if not isinstance(info, dict) or any(
                            info.get(key) is not None and info[key] != package
                            for key in ("package", "package_name", "packageName", "appId")
                        ):
                            raise AccessDenied(502, "La fiche reçue ne correspond pas à cette application.")
                        icon = self.play_icon_lookup(package)
                        info["icon_url"] = icon
                        info["icon"] = icon  # Compatibility with providers that already expose this name.
                        if len(json.dumps(info, ensure_ascii=False).encode("utf-8")) > MAX_INFO_BYTES:
                            raise AccessDenied(502, "La fiche reçue est trop volumineuse.")
                        return self.json_response(200, info)
                    self.send_response(200)
                    self.cors_headers()
                    self.send_header("Content-Type", media)
                    self.send_header("Content-Length", str(total))
                    self.send_header("Cache-Control", "no-store")
                    self.send_header("X-Content-Type-Options", "nosniff")
                    if path.startswith("/api/download-merged/"):
                        self.send_header("Content-Disposition", 'attachment; filename="' + package + '.apk"')
                    self.end_headers()
                    while True:
                        chunk = output.read(65536)
                        if not chunk:
                            break
                        self.wfile.write(chunk)
        except AccessDenied as error:
            self.json_response(error.status, {"error": error.message})
        except (HTTPError, URLError, OSError, ValueError, TypeError):
            self.json_response(502, {"error": "Le service Google Play local est indisponible ou a refusé la demande."})


def main():
    parser = argparse.ArgumentParser(description="YiDream owner-only local Play import gateway")
    parser.add_argument("--port", type=int, default=5000)
    options = parser.parse_args()
    if not 1024 <= options.port <= 65535:
        parser.error("Le port doit être compris entre 1024 et 65535.")
    server = ThreadingHTTPServer(("127.0.0.1", options.port), OwnerImportHandler)
    print("Passerelle YiDream active sur http://127.0.0.1:" + str(options.port) + ". Connexion propriétaire vérifiée à chaque import.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()

"""Website Legitimacy Checker.

Looks up public facts about a website so people can judge whether it is a
scam: domain age and registrar (RDAP, with a WHOIS fallback for TLDs such as
.nz that have no RDAP), DNS and email records, the SSL certificate, the
redirect chain, and simple lookalike signals. No paid APIs are used.

Every outbound HTTP(S) connection goes only to public IP addresses on ports
80 or 443, so the endpoint cannot be used to reach internal services.
"""

from __future__ import annotations

import html
import ipaddress
import json
import os
import re
import socket
import ssl
import threading
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from urllib.parse import urljoin, urlsplit

from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

try:  # Optional at import time so tests and local runs fail softly.
    import dns.resolver
except ImportError:  # pragma: no cover
    dns = None

try:
    import tldextract

    _EXTRACT = tldextract.TLDExtract(suffix_list_urls=(), cache_dir=None)
except ImportError:  # pragma: no cover
    _EXTRACT = None

USER_AGENT = "Mozilla/5.0 (compatible; TorensaWebsiteChecker/1.0; +https://torensa.com/website-checker)"
NET_TIMEOUT = 6
MAX_REDIRECTS = 6
MAX_URL_LENGTH = 2000

ERROR_URL_REQUIRED = "Enter a website address."
ERROR_URL_INVALID = "That does not look like a website address."
ERROR_RATE_LIMITED = "Too many checks from your connection. Please wait a minute and try again."

# Brands often impersonated in NZ and worldwide, with their official registrable domains.
BRANDS: dict[str, set[str]] = {
    "anz": {"anz.co.nz", "anz.com", "anz.com.au"},
    "asb": {"asb.co.nz"},
    "bnz": {"bnz.co.nz"},
    "westpac": {"westpac.co.nz", "westpac.com.au", "westpac.com"},
    "kiwibank": {"kiwibank.co.nz"},
    "ird": {"ird.govt.nz"},
    "nzpost": {"nzpost.co.nz"},
    "nzta": {"nzta.govt.nz"},
    "spark": {"spark.co.nz"},
    "onenz": {"one.nz"},
    "paypal": {"paypal.com", "paypal.me"},
    "apple": {"apple.com", "icloud.com"},
    "icloud": {"icloud.com", "apple.com"},
    "microsoft": {"microsoft.com", "live.com", "office.com", "microsoftonline.com"},
    "office365": {"office.com", "microsoft.com"},
    "amazon": {"amazon.com", "amazon.com.au", "amazon.co.uk", "amazon.in", "amazon.de"},
    "netflix": {"netflix.com"},
    "facebook": {"facebook.com", "fb.com"},
    "instagram": {"instagram.com"},
    "whatsapp": {"whatsapp.com"},
    "google": {"google.com", "google.co.nz"},
    "dhl": {"dhl.com", "dhl.co.nz"},
    "fedex": {"fedex.com"},
    "usps": {"usps.com"},
    "auspost": {"auspost.com.au"},
    "binance": {"binance.com"},
    "coinbase": {"coinbase.com"},
    "trademe": {"trademe.co.nz"},
}

AFFIXES = {
    "", "bank", "banking", "login", "logon", "signin", "secure", "security", "verify", "verification",
    "account", "accounts", "online", "support", "help", "service", "services", "app", "pay", "payment",
    "payments", "nz", "au", "us", "uk", "update", "refund", "refunds", "tax", "id", "auth", "my", "web",
    "mail", "delivery", "track", "tracking", "parcel", "customer", "care", "portal", "official",
}


def mentions_brand(host_without_suffix: str, brand: str) -> bool:
    for token in re.split(r"[.\-_]", host_without_suffix):
        if not token or brand not in token:
            continue
        if token == brand:
            return True
        if token.startswith(brand) and token[len(brand):] in AFFIXES:
            return True
        if token.endswith(brand) and token[: -len(brand)] in AFFIXES:
            return True
    return False


SHORTENERS = {
    "bit.ly", "tinyurl.com", "t.co", "goo.gl", "ow.ly", "is.gd", "buff.ly", "cutt.ly",
    "rebrand.ly", "shorturl.at", "rb.gy", "t.ly", "s.id", "tiny.cc",
}

# TLDs that appear far more often in phishing reports than average.
RISKY_TLDS = {
    "top", "xyz", "shop", "click", "icu", "buzz", "cfd", "sbs", "rest", "monster", "cyou",
    "quest", "lol", "bond", "zip", "mov", "work", "support", "live", "online", "site", "store",
}

# Fallback WHOIS servers for TLDs without RDAP.
WHOIS_SERVERS = {
    "nz": "whois.irs.net.nz",
    "io": "whois.nic.io",
    "co": "whois.nic.co",
    "me": "whois.nic.me",
}

_rdap_bootstrap: dict[str, str] = {}
_rdap_loaded_at = 0.0
_rdap_lock = threading.Lock()

_rate: dict[str, list[float]] = {}
_rate_lock = threading.Lock()
RATE_LIMIT = 20  # checks per IP per minute, per Lambda container


# --------------------------------------------------------------------------- helpers


def _client_ip(request) -> str:
    forwarded = request.META.get("HTTP_X_FORWARDED_FOR")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.META.get("REMOTE_ADDR", "") or "unknown"


def _rate_limited(ip: str) -> bool:
    now = time.time()
    with _rate_lock:
        hits = [t for t in _rate.get(ip, []) if now - t < 60]
        if len(hits) >= RATE_LIMIT:
            _rate[ip] = hits
            return True
        hits.append(now)
        _rate[ip] = hits
        if len(_rate) > 5000:
            _rate.clear()
    return False


def normalise_url(raw: str) -> str | None:
    text = (raw or "").strip()
    if not text or len(text) > MAX_URL_LENGTH or any(c.isspace() for c in text):
        return None
    if "://" not in text:
        text = "https://" + text
    parts = urlsplit(text)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        return None
    host = parts.hostname.rstrip(".").lower()
    if "." not in host:
        return None
    return text


def _is_public_ip(ip: str) -> bool:
    try:
        addr = ipaddress.ip_address(ip)
    except ValueError:
        return False
    return addr.is_global and not addr.is_multicast


def _resolve_public(host: str, port: int) -> list[str]:
    infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    ips = []
    for info in infos:
        ip = info[4][0]
        if ip not in ips:
            ips.append(ip)
    if not ips or not all(_is_public_ip(ip) for ip in ips):
        raise PermissionError("This address points to a private or local network.")
    return ips


def _is_ip(host: str) -> bool:
    try:
        ipaddress.ip_address(host)
        return True
    except ValueError:
        return False


def _registrable(host: str) -> tuple[str, str]:
    """Return (registrable domain, public suffix)."""
    if _EXTRACT is not None:
        ext = _EXTRACT(host)
        if ext.domain and ext.suffix:
            return f"{ext.domain}.{ext.suffix}", ext.suffix
    parts = host.split(".")
    return ".".join(parts[-2:]), parts[-1]


def _parse_date(value: str | None) -> datetime | None:
    if not value:
        return None
    text = value.strip()
    for fmt in (
        "%Y-%m-%dT%H:%M:%SZ",
        "%Y-%m-%dT%H:%M:%S.%fZ",
        "%Y-%m-%dT%H:%M:%S%z",
        "%Y-%m-%dT%H:%M:%S.%f%z",
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%d",
        "%d-%b-%Y",
        "%d.%m.%Y",
        "%Y.%m.%d",
        "%d/%m/%Y",
    ):
        try:
            dt = datetime.strptime(text, fmt)
            return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        except ValueError:
            continue
    try:
        dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        pass
    match = re.search(r"\d{4}-\d{2}-\d{2}", text)
    if match:
        return _parse_date(match.group(0))
    return None


def _iso(dt: datetime | None) -> str | None:
    return dt.date().isoformat() if dt else None


def _http_json(url: str, timeout: int = NET_TIMEOUT):
    req = urllib.request.Request(url, headers={"Accept": "application/rdap+json, application/json", "User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:  # noqa: S310 (fixed https hosts)
        return json.loads(resp.read(2_000_000).decode("utf-8", "replace"))


# --------------------------------------------------------------------------- domain registration


def _rdap_base(tld: str) -> str | None:
    global _rdap_loaded_at
    with _rdap_lock:
        if not _rdap_bootstrap or time.time() - _rdap_loaded_at > 86400:
            try:
                data = _http_json("https://data.iana.org/rdap/dns.json")
                _rdap_bootstrap.clear()
                for tlds, urls in data.get("services", []):
                    base = next((u for u in urls if u.startswith("https://")), urls[0] if urls else None)
                    for t in tlds:
                        if base:
                            _rdap_bootstrap[t.lower()] = base
                _rdap_loaded_at = time.time()
            except Exception:
                pass
        return _rdap_bootstrap.get(tld)


def _rdap_lookup(domain: str) -> dict | None:
    tld = domain.rsplit(".", 1)[-1]
    base = _rdap_base(tld)
    if not base:
        return None
    data = _http_json(base.rstrip("/") + "/domain/" + domain)
    events = {e.get("eventAction"): e.get("eventDate") for e in data.get("events", []) if isinstance(e, dict)}
    registrar = None
    for ent in data.get("entities", []) or []:
        if "registrar" in (ent.get("roles") or []):
            vcard = ent.get("vcardArray") or []
            if len(vcard) > 1:
                for item in vcard[1]:
                    if item and item[0] == "fn":
                        registrar = item[3]
            registrar = registrar or ent.get("handle")
    return {
        "source": "RDAP",
        "created": _parse_date(events.get("registration")),
        "expires": _parse_date(events.get("expiration")),
        "updated": _parse_date(events.get("last changed")),
        "registrar": registrar,
        "status": data.get("status") or [],
    }


def _whois_query(server: str, query: str) -> str:
    _resolve_public(server, 43)
    with socket.create_connection((server, 43), timeout=NET_TIMEOUT) as sock:
        sock.sendall((query + "\r\n").encode())
        chunks = []
        total = 0
        while total < 200_000:
            data = sock.recv(4096)
            if not data:
                break
            chunks.append(data)
            total += len(data)
    return b"".join(chunks).decode("utf-8", "replace")


WHOIS_KEYS = {
    "created": ["domain_datecreated", "domain_dateregistered", "creation date", "created", "registered on", "registered", "registration time", "domain registered"],
    "expires": ["domain_datebilleduntil", "registry expiry date", "expiry date", "expiration date", "expires", "paid-till"],
    "updated": ["domain_datelastmodified", "updated date", "last modified", "changed"],
    "registrar": ["registrar_name", "registrar", "sponsoring registrar"],
}


def parse_whois(text: str) -> dict:
    found: dict[str, str] = {}
    for line in text.splitlines():
        if ":" not in line:
            continue
        key, _, value = line.partition(":")
        key = key.strip().lower()
        value = value.strip()
        if not value:
            continue
        for field, names in WHOIS_KEYS.items():
            if field not in found and key in names:
                found[field] = value
    return {
        "source": "WHOIS",
        "created": _parse_date(found.get("created")),
        "expires": _parse_date(found.get("expires")),
        "updated": _parse_date(found.get("updated")),
        "registrar": found.get("registrar"),
        "status": [],
    }


def _whois_lookup(domain: str) -> dict | None:
    tld = domain.rsplit(".", 1)[-1]
    servers = []
    try:
        referral = _whois_query("whois.iana.org", tld)
        match = re.search(r"^whois:\s*(\S+)", referral, re.M | re.I)
        if match:
            servers.append(match.group(1))
    except OSError:
        pass
    if WHOIS_SERVERS.get(tld) and WHOIS_SERVERS[tld] not in servers:
        servers.append(WHOIS_SERVERS[tld])
    for server in servers:
        try:
            parsed = parse_whois(_whois_query(server, domain))
        except OSError:
            continue
        if parsed.get("created") or parsed.get("registrar"):
            return parsed
    return None


def domain_info(domain: str) -> dict:
    info = None
    error = None
    try:
        info = _rdap_lookup(domain)
    except Exception as exc:  # noqa: BLE001
        error = str(exc)
    if not info or not info.get("created"):
        try:
            whois_info = _whois_lookup(domain)
            if whois_info and (whois_info.get("created") or not info):
                info = whois_info
        except Exception as exc:  # noqa: BLE001
            error = error or str(exc)
    if not info:
        return {"found": False, "error": "Registration details are not public for this domain."}
    created = info.get("created")
    age_days = (datetime.now(timezone.utc) - created).days if created else None
    return {
        "found": True,
        "source": info["source"],
        "created": _iso(created),
        "expires": _iso(info.get("expires")),
        "updated": _iso(info.get("updated")),
        "ageDays": age_days,
        "registrar": info.get("registrar"),
        "status": info.get("status", [])[:6],
    }


# --------------------------------------------------------------------------- DNS


def dns_info(domain: str) -> dict:
    if dns is None:
        return {"error": "DNS lookups are not available."}
    resolver = dns.resolver.Resolver()
    resolver.lifetime = 4
    resolver.timeout = 2

    def get(name: str, rtype: str) -> list[str]:
        try:
            return [r.to_text().strip('"') for r in resolver.resolve(name, rtype)]
        except Exception:  # noqa: BLE001
            return []

    txt = get(domain, "TXT")
    dmarc = [t for t in get("_dmarc." + domain, "TXT") if t.lower().startswith("v=dmarc1")]
    return {
        "a": get(domain, "A")[:6],
        "ns": get(domain, "NS")[:6],
        "mx": get(domain, "MX")[:6],
        "spf": next((t for t in txt if t.lower().startswith("v=spf1")), None),
        "dmarc": dmarc[0] if dmarc else None,
    }


# --------------------------------------------------------------------------- HTTP / SSL


def _name_str(name) -> str | None:
    parts = {}
    for rdn in name or ():
        for key, value in rdn:
            parts[key] = value
    return parts.get("organizationName") or parts.get("commonName")


def _open(host: str, port: int, use_tls: bool, verify: bool = True):
    ips = _resolve_public(host, port)
    last_exc = None
    for ip in ips[:3]:
        try:
            sock = socket.create_connection((ip, port), timeout=NET_TIMEOUT)
        except OSError as exc:
            last_exc = exc
            continue
        if not use_tls:
            return sock, None
        ctx = ssl.create_default_context()
        if not verify:
            ctx.check_hostname = False
            ctx.verify_mode = ssl.CERT_NONE
        try:
            tls = ctx.wrap_socket(sock, server_hostname=host)
        except Exception:
            sock.close()
            raise
        return tls, tls.getpeercert() if verify else None
    raise last_exc or OSError("Could not connect.")


def _request_head(url: str) -> dict:
    """GET the URL and return its status and Location, without following redirects."""
    parts = urlsplit(url)
    host = parts.hostname
    use_tls = parts.scheme == "https"
    port = parts.port or (443 if use_tls else 80)
    if port not in (80, 443):
        raise PermissionError("Only standard web ports (80 and 443) are checked.")
    sock, cert = _open(host, port, use_tls)
    try:
        path = parts.path or "/"
        if parts.query:
            path += "?" + parts.query
        host_header = host if parts.port in (None, 80, 443) else f"{host}:{parts.port}"
        sock.sendall(
            (
                f"GET {path} HTTP/1.1\r\nHost: {host_header}\r\nUser-Agent: {USER_AGENT}\r\n"
                "Accept: text/html,*/*\r\nConnection: close\r\n\r\n"
            ).encode("latin-1", "ignore")
        )
        data = b""
        while b"\r\n\r\n" not in data and len(data) < 65536:
            chunk = sock.recv(4096)
            if not chunk:
                break
            data += chunk
        head, _, body = data.partition(b"\r\n\r\n")
        lines = head.decode("latin-1", "replace").split("\r\n")
        match = re.match(r"HTTP/\d(?:\.\d)?\s+(\d{3})", lines[0] if lines else "")
        code = int(match.group(1)) if match else 0
        location = None
        for line in lines[1:]:
            if line.lower().startswith("location:"):
                location = line.split(":", 1)[1].strip()
        title = None
        if 200 <= code < 300:
            while len(body) < 60000 and b"</title>" not in body.lower():
                chunk = sock.recv(8192)
                if not chunk:
                    break
                body += chunk
            tm = re.search(rb"<title[^>]*>(.*?)</title>", body, re.I | re.S)
            if tm:
                title = html.unescape(re.sub(r"\s+", " ", tm.group(1).decode("utf-8", "replace"))).strip()[:160]
        return {"status": code, "location": location, "cert": cert, "title": title}
    finally:
        sock.close()


def ssl_info(host: str) -> dict:
    try:
        sock, cert = _open(host, 443, True, verify=True)
        sock.close()
    except ssl.SSLCertVerificationError as exc:
        return {"valid": False, "error": exc.verify_message or "The certificate is not trusted."}
    except PermissionError as exc:
        return {"valid": False, "error": str(exc)}
    except (OSError, ssl.SSLError):
        return {"valid": False, "error": "The site does not offer a secure (HTTPS) connection."}
    not_before = _parse_cert_date(cert.get("notBefore"))
    not_after = _parse_cert_date(cert.get("notAfter"))
    return {
        "valid": True,
        "issuer": _name_str(cert.get("issuer")),
        "subject": _name_str(cert.get("subject")),
        "validFrom": _iso(not_before),
        "validTo": _iso(not_after),
        "issuedDaysAgo": (datetime.now(timezone.utc) - not_before).days if not_before else None,
        "names": [v for k, v in cert.get("subjectAltName", ()) if k == "DNS"][:8],
    }


def _parse_cert_date(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.strptime(value, "%b %d %H:%M:%S %Y %Z").replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def redirect_chain(url: str) -> dict:
    hops = []
    current = url
    error = None
    title = None
    for _ in range(MAX_REDIRECTS + 1):
        try:
            res = _request_head(current)
        except PermissionError as exc:
            error = str(exc)
            break
        except ssl.SSLCertVerificationError:
            error = "Stopped: the certificate for this address is not trusted."
            break
        except (OSError, ssl.SSLError, socket.timeout):
            error = "The site did not respond."
            break
        hops.append({"url": current, "status": res["status"]})
        if res["status"] in (301, 302, 303, 307, 308) and res["location"]:
            nxt = urljoin(current, res["location"])
            if urlsplit(nxt).scheme not in ("http", "https"):
                break
            current = nxt
            continue
        title = res.get("title")
        break
    return {"hops": hops, "finalUrl": hops[-1]["url"] if hops else url, "title": title, "error": error}


# --------------------------------------------------------------------------- domain authority (Ahrefs)
#
# Ahrefs' free Domain Rating endpoint (no API units used; a free account's API
# key in AHREFS_API_KEY). Its licence requires the attribution "Domain Rating
# by Ahrefs", with Ahrefs linked to https://ahrefs.com/, next to the number
# wherever it is shown, so the frontend renders that beside every DR figure.
# Without a key, or if Ahrefs fails or rate limits us, the check is skipped.

AHREFS_DR_URL = "https://api.ahrefs.com/v3/public/domain-rating-free"
AHREFS_CACHE_SECONDS = 24 * 3600
_dr_cache: dict[str, tuple[float, float | None]] = {}
_dr_lock = threading.Lock()


def domain_rating(domain: str) -> float | None:
    key = os.getenv("AHREFS_API_KEY", "").strip()
    if not key or not domain:
        return None
    now = time.time()
    with _dr_lock:
        cached = _dr_cache.get(domain)
        if cached and now - cached[0] < AHREFS_CACHE_SECONDS:
            return cached[1]
    value = None
    try:
        req = urllib.request.Request(
            AHREFS_DR_URL,
            data=json.dumps({"targets": [domain]}).encode(),
            headers={
                "Authorization": f"Bearer {key}",
                "Accept": "application/json",
                "Content-Type": "application/json",
                "User-Agent": USER_AGENT,
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=5) as resp:  # noqa: S310 (fixed https host)
            data = json.loads(resp.read(200_000).decode("utf-8", "replace"))
        targets = (data.get("domain_rating") or {}).get("targets") or []
        if targets and isinstance(targets[0].get("domain_rating"), (int, float)):
            value = float(targets[0]["domain_rating"])
    except Exception:  # noqa: BLE001
        return None  # not cached, so a temporary failure is retried next time
    with _dr_lock:
        if len(_dr_cache) > 5000:
            _dr_cache.clear()
        _dr_cache[domain] = (now, value)
    return value


def authority(domain: str) -> dict | None:
    dr = domain_rating(domain)
    if dr is None:
        return None
    return {"domain": domain, "domainRating": round(dr), "source": "Ahrefs", "sourceUrl": "https://ahrefs.com/"}


# --------------------------------------------------------------------------- signals


def build_signals(host: str, domain: str, suffix: str, reg: dict, ssl_data: dict, dns_data: dict, chain: dict, scheme: str, final_reg: dict | None = None, auth: dict | None = None, final_auth: dict | None = None) -> list[dict]:
    signals: list[dict] = []

    def add(level: str, text: str, points: int = 0):
        signals.append({"level": level, "text": text, "points": points})

    try:
        ipaddress.ip_address(host)
        add("high", "The link uses a bare IP address instead of a name. Real businesses almost never do this.", -40)
    except ValueError:
        pass

    def age_signals(info: dict, subject: str):
        age = info.get("ageDays")
        if age is not None:
            if age < 30:
                add("high", f"{subject} was registered only {age} days ago. Most scam sites are brand new.", -30)
            elif age < 180:
                add("medium", f"{subject} is young: registered {age} days ago.", -15)
            elif age >= 365 * 2:
                add("good", f"{subject} has existed for about {age // 365} years.", 20 if age >= 365 * 5 else 15)
            else:
                add("info", f"{subject} is about {age // 30} months old.", 5)
        elif not info.get("found"):
            add("info", f"Registration details for {subject.lower()} are hidden or unavailable, so its age is unknown.", -5)

    age = reg.get("ageDays")
    if domain not in SHORTENERS and not _is_ip(host):
        age_signals(reg, "The domain")
    if final_reg is not None:
        age_signals(final_reg, f"The destination site ({final_reg.get('domain')})")

    def authority_signal(info: dict | None, subject: str):
        if not info:
            return
        dr = info["domainRating"]
        if dr >= 30:
            signals.append({"level": "good", "text": f"{subject} is linked from many established websites: Domain Rating {dr} of 100.", "attribution": "ahrefs", "points": 15 if dr >= 50 else 10})
        elif dr >= 10:
            signals.append({"level": "info", "text": f"{subject} has some links from other websites: Domain Rating {dr} of 100.", "attribution": "ahrefs", "points": 3})
        else:
            signals.append({"level": "info", "text": f"Few or no other websites link to {subject.lower()}: Domain Rating {dr} of 100. That is normal for a small or new site, but unusual for a big shop, bank or brand.", "attribution": "ahrefs", "points": -5})

    if domain not in SHORTENERS:
        authority_signal(auth, "The domain")
    if final_auth is not None:
        authority_signal(final_auth, f"The destination site ({final_auth.get('domain')})")

    labels = domain.split(".")[0]
    host_wo_suffix = host[: -len(suffix) - 1] if host.endswith("." + suffix) else host
    for brand, official in BRANDS.items():
        if domain not in official and mentions_brand(host_wo_suffix, brand):
            add("high", f"The address mentions \"{brand}\" but is not one of its official sites ({', '.join(sorted(official))}). This is a common phishing trick.", -40)
            break

    if "xn--" in host:
        add("high", "The address uses special characters that can imitate another site's name (punycode).", -30)
    if labels.count("-") >= 3 or len(host) > 50:
        add("medium", "The address is unusually long or has many hyphens.", -10)
    if suffix.split(".")[-1] in RISKY_TLDS:
        add("medium", f"The .{suffix} ending is cheap and often used by short-lived scam sites.", -10)
    if domain in SHORTENERS:
        add("medium", "This is a link shortener, which hides the real destination. Check the final address below.", -5)

    if ssl_data.get("valid"):
        issued = ssl_data.get("issuedDaysAgo")
        add("info", f"The connection is encrypted (HTTPS). This protects data in transit but does not prove the site is honest.", 5)
        if issued is not None and issued < 7 and (age is None or age < 90):
            add("medium", "The security certificate was issued in the last week.", -10)
    else:
        add("high" if scheme == "https" else "medium", f"No valid HTTPS certificate: {str(ssl_data.get('error', 'not available')).rstrip('.')}.", -25 if scheme == "https" else -15)

    final_host = urlsplit(chain.get("finalUrl") or "").hostname or host
    final_domain, _ = _registrable(final_host)
    if final_domain != domain and chain.get("hops") and len(chain["hops"]) > 1:
        add("medium" if domain not in SHORTENERS else "info", f"The link sends you to a different site: {final_domain}.", 0 if domain in SHORTENERS else -10)

    if not dns_data.get("mx"):
        add("info", "The domain has no email (MX) records, so it cannot receive email.", -3)
    elif dns_data.get("dmarc"):
        add("good", "The domain publishes email anti-spoofing records (SPF/DMARC).", 5)

    return signals


def verdict(signals: list[dict]) -> str:
    highs = sum(1 for s in signals if s["level"] == "high")
    mediums = sum(1 for s in signals if s["level"] == "medium")
    goods = sum(1 for s in signals if s["level"] == "good")
    if highs:
        return "high"
    if mediums >= 2 or (mediums and not goods):
        return "caution"
    return "low"


def trust_score(signals: list[dict], level: str) -> int:
    """0 to 100, starting from 50 and adding each signal's points.

    Capped by the verdict so the number never contradicts it: any high-risk
    signal keeps the score at 35 or below, a "be careful" verdict at 65.
    """
    score = 50 + sum(int(s.get("points", 0)) for s in signals)
    score = max(0, min(100, score))
    if level == "high":
        score = min(score, 35)
    elif level == "caution":
        score = min(score, 65)
    return score


# --------------------------------------------------------------------------- view


@api_view(["POST"])
@permission_classes([AllowAny])
def website_check_view(request):
    raw = request.data.get("url") if hasattr(request, "data") else None
    if not raw or not str(raw).strip():
        return Response({"error": ERROR_URL_REQUIRED}, status=status.HTTP_400_BAD_REQUEST)
    url = normalise_url(str(raw))
    if not url:
        return Response({"error": ERROR_URL_INVALID}, status=status.HTTP_400_BAD_REQUEST)
    if _rate_limited(_client_ip(request)):
        return Response({"error": ERROR_RATE_LIMITED}, status=status.HTTP_429_TOO_MANY_REQUESTS)

    parts = urlsplit(url)
    host = parts.hostname.rstrip(".").lower()
    domain, suffix = _registrable(host)

    with ThreadPoolExecutor(max_workers=5) as pool:
        f_auth = pool.submit(authority, domain) if not _is_ip(host) else None
        f_reg = pool.submit(domain_info, domain)
        f_dns = pool.submit(dns_info, domain)
        f_ssl = pool.submit(ssl_info, host)
        f_chain = pool.submit(redirect_chain, url)
        reg = f_reg.result()
        dns_data = f_dns.result()
        ssl_data = f_ssl.result()
        chain = f_chain.result()
        auth = f_auth.result() if f_auth else None

    final_host = (urlsplit(chain.get("finalUrl") or "").hostname or host).lower()
    final_domain, _ = _registrable(final_host)
    final_reg = None
    final_auth = None
    if final_domain != domain and not _is_ip(final_host):
        with ThreadPoolExecutor(max_workers=2) as pool:
            f_final_reg = pool.submit(domain_info, final_domain)
            f_final_auth = pool.submit(authority, final_domain)
            final_reg = {**f_final_reg.result(), "domain": final_domain}
            final_auth = f_final_auth.result()

    if _is_ip(host):
        reg = {"found": False, "error": "This link is a bare IP address, so there is no domain registration."}
    signals = build_signals(host, domain, suffix, reg, ssl_data, dns_data, chain, parts.scheme, final_reg, auth, final_auth)
    level = verdict(signals)
    return Response(
        {
            "url": url,
            "host": host,
            "domain": domain,
            "verdict": level,
            "score": trust_score(signals, level),
            "signals": signals,
            "registration": reg,
            "finalRegistration": final_reg,
            "authority": auth,
            "finalAuthority": final_auth,
            "ssl": ssl_data,
            "dns": dns_data,
            "redirects": chain,
            "checkedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        }
    )

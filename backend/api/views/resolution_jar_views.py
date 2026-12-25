"""New Year's Resolution Jar.

One person creates a jar and shares its link. Everyone with the link adds a
resolution anonymously. From the jar's reveal time (by default midnight on
1 January in the organiser's time zone), each person draws a random
resolution that isn't their own, to cheer that person on through the year.

Nothing identifies the authors: the browser keeps a random token, and only
its SHA-256 is stored, to stop people drawing their own resolution. Jars and
their resolutions are deleted 60 days after the reveal.
"""

from __future__ import annotations

import hashlib
import random
import re
import secrets
from datetime import datetime, timedelta, timezone

from django.db import IntegrityError
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from ..models import JarResolution, ResolutionJar
from .text_share_views import _get_client_ip

MAX_TITLE = 80
MAX_TEXT = 200
MAX_RESOLUTIONS = 200
MAX_PER_PERSON = 5
MAX_JARS_PER_IP_PER_DAY = 20
KEEP_AFTER_REVEAL = timedelta(days=60)
MAX_REVEAL_AHEAD = timedelta(days=400)
CODE_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789"
_CONTROL = re.compile(r"[\x00-\x08\x0b-\x1f\x7f]")
_TOKEN = re.compile(r"^[A-Za-z0-9_-]{16,128}$")


def _clean(value, limit):
    text = _CONTROL.sub("", str(value or "")).strip()
    return re.sub(r"\s+", " ", text)[:limit]


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _now():
    return datetime.now(timezone.utc)


def _cleanup(now):
    ResolutionJar.objects.filter(expires_at__lt=now).delete()


def _jar(code):
    code = re.sub(r"[^a-z0-9]", "", str(code or "").lower())[:16]
    return ResolutionJar.objects.filter(code=code, expires_at__gte=_now()).first()


def _summary(jar: ResolutionJar, owner_hash: str | None = None):
    now = _now()
    data = {
        "code": jar.code,
        "title": jar.title,
        "revealAt": jar.reveal_at.isoformat(),
        "revealed": now >= jar.reveal_at,
        "count": jar.resolutions.count(),
        "serverNow": now.isoformat(),
    }
    if owner_hash:
        data["mine"] = [
            {"id": r.id, "text": r.text}
            for r in jar.resolutions.filter(owner_hash=owner_hash).order_by("id")
        ]
    return data


def _owner_hash(payload):
    token = str(payload.get("ownerToken") or "")
    return _hash(token) if _TOKEN.match(token) else None


@api_view(["POST"])
@permission_classes([AllowAny])
def create_jar(request):
    payload = request.data if isinstance(request.data, dict) else {}
    now = _now()
    _cleanup(now)
    title = _clean(payload.get("title"), MAX_TITLE)
    if not title:
        return Response({"error": "title"}, status=status.HTTP_400_BAD_REQUEST)
    try:
        reveal_at = datetime.fromisoformat(str(payload.get("revealAt")).replace("Z", "+00:00"))
    except ValueError:
        return Response({"error": "revealAt"}, status=status.HTTP_400_BAD_REQUEST)
    if reveal_at.tzinfo is None:
        reveal_at = reveal_at.replace(tzinfo=timezone.utc)
    if reveal_at > now + MAX_REVEAL_AHEAD:
        return Response({"error": "revealAt"}, status=status.HTTP_400_BAD_REQUEST)

    ip = _get_client_ip(request) or None
    if ip and ResolutionJar.objects.filter(client_ip=ip, created_at__gte=now - timedelta(days=1)).count() >= MAX_JARS_PER_IP_PER_DAY:
        return Response({"error": "rate"}, status=status.HTTP_429_TOO_MANY_REQUESTS)

    organiser_token = secrets.token_urlsafe(24)
    for _ in range(5):
        code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(10))
        try:
            jar = ResolutionJar.objects.create(
                code=code,
                title=title,
                reveal_at=reveal_at,
                organiser_hash=_hash(organiser_token),
                client_ip=ip,
                expires_at=max(reveal_at, now) + KEEP_AFTER_REVEAL,
            )
            break
        except IntegrityError:
            continue
    else:
        return Response({"error": "busy"}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    return Response({**_summary(jar), "organiserToken": organiser_token}, status=status.HTTP_201_CREATED)


@api_view(["POST"])
@permission_classes([AllowAny])
def open_jar_now(request, code: str):
    """The organiser opens the jar early, for everyone."""
    jar = _jar(code)
    if not jar:
        return Response({"error": "notFound"}, status=status.HTTP_404_NOT_FOUND)
    payload = request.data if isinstance(request.data, dict) else {}
    token = str(payload.get("organiserToken") or "")
    if not jar.organiser_hash or not _TOKEN.match(token) or not secrets.compare_digest(_hash(token), jar.organiser_hash):
        return Response({"error": "notOrganiser"}, status=status.HTTP_403_FORBIDDEN)
    now = _now()
    if jar.reveal_at > now:
        jar.reveal_at = now
        jar.expires_at = now + KEEP_AFTER_REVEAL
        jar.save(update_fields=["reveal_at", "expires_at"])
    return Response(_summary(jar, _owner_hash(payload)))


@api_view(["POST"])
@permission_classes([AllowAny])
def get_jar(request, code: str):
    # POST so the owner token stays out of URLs and logs.
    jar = _jar(code)
    if not jar:
        return Response({"error": "notFound"}, status=status.HTTP_404_NOT_FOUND)
    payload = request.data if isinstance(request.data, dict) else {}
    return Response(_summary(jar, _owner_hash(payload)))


@api_view(["POST"])
@permission_classes([AllowAny])
def add_resolution(request, code: str):
    jar = _jar(code)
    if not jar:
        return Response({"error": "notFound"}, status=status.HTTP_404_NOT_FOUND)
    payload = request.data if isinstance(request.data, dict) else {}
    owner = _owner_hash(payload)
    text = _clean(payload.get("text"), MAX_TEXT)
    if not owner or not text:
        return Response({"error": "text"}, status=status.HTTP_400_BAD_REQUEST)
    if jar.resolutions.count() >= MAX_RESOLUTIONS:
        return Response({"error": "full"}, status=status.HTTP_409_CONFLICT)
    if jar.resolutions.filter(owner_hash=owner).count() >= MAX_PER_PERSON:
        return Response({"error": "perPerson"}, status=status.HTTP_429_TOO_MANY_REQUESTS)
    JarResolution.objects.create(jar=jar, text=text, owner_hash=owner, client_ip=_get_client_ip(request) or None)
    return Response(_summary(jar, owner), status=status.HTTP_201_CREATED)


@api_view(["POST"])
@permission_classes([AllowAny])
def remove_resolution(request, code: str):
    jar = _jar(code)
    if not jar:
        return Response({"error": "notFound"}, status=status.HTTP_404_NOT_FOUND)
    payload = request.data if isinstance(request.data, dict) else {}
    owner = _owner_hash(payload)
    if owner:
        jar.resolutions.filter(owner_hash=owner, id=payload.get("id")).delete()
    return Response(_summary(jar, owner))


@api_view(["POST"])
@permission_classes([AllowAny])
def draw_resolution(request, code: str):
    jar = _jar(code)
    if not jar:
        return Response({"error": "notFound"}, status=status.HTTP_404_NOT_FOUND)
    if _now() < jar.reveal_at:
        return Response({"error": "notYet", "revealAt": jar.reveal_at.isoformat()}, status=status.HTTP_403_FORBIDDEN)
    payload = request.data if isinstance(request.data, dict) else {}
    owner = _owner_hash(payload) or ""
    exclude = [int(i) for i in (payload.get("exclude") or []) if str(i).isdigit()][:50]
    pool = list(
        jar.resolutions.exclude(owner_hash=owner).exclude(id__in=exclude).values("id", "text")
    )
    if not pool:
        return Response({"error": "empty"}, status=status.HTTP_404_NOT_FOUND)
    return Response(random.choice(pool))

"""Admin dashboard: Microsoft Clarity data stored by api.clarity."""

from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone

from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .. import clarity
from ..models import ClaritySnapshot


def is_site_admin(user) -> bool:
    """Staff accounts, or emails listed in TORENSA_ADMIN_EMAILS (comma separated)."""
    if not user or not user.is_authenticated:
        return False
    if user.is_staff or user.is_superuser:
        return True
    allowed = {
        e.strip().lower()
        for e in os.getenv("TORENSA_ADMIN_EMAILS", "").split(",")
        if e.strip()
    }
    return bool(user.email) and user.email.strip().lower() in allowed


def _forbidden():
    return Response({"error": "Admins only."}, status=status.HTTP_403_FORBIDDEN)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def clarity_dashboard(request):
    if not is_site_admin(request.user):
        return _forbidden()
    try:
        days = max(1, min(int(request.GET.get("days", 30)), 365))
    except ValueError:
        days = 30
    since = datetime.now(timezone.utc).date() - timedelta(days=days - 1)
    rows = ClaritySnapshot.objects.filter(day__gte=since).order_by("day", "dimension")
    allowed_at = clarity.manual_refresh_allowed_at()
    return Response(
        {
            "configured": clarity.is_configured(),
            "lastFetchedAt": clarity.last_fetched_at(),
            "manualRefreshAllowedAt": allowed_at,
            "snapshots": [
                {"day": r.day.isoformat(), "dimension": r.dimension, "payload": r.payload}
                for r in rows
            ],
        }
    )


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def clarity_refresh(request):
    if not is_site_admin(request.user):
        return _forbidden()
    allowed_at = clarity.manual_refresh_allowed_at()
    if allowed_at and datetime.now(timezone.utc) < allowed_at:
        return Response(
            {"error": "Clarity allows 10 requests a day, so a refresh is limited to one every 6 hours.",
             "manualRefreshAllowedAt": allowed_at},
            status=status.HTTP_429_TOO_MANY_REQUESTS,
        )
    try:
        result = clarity.refresh()
    except clarity.ClarityError as exc:
        return Response({"error": str(exc)}, status=status.HTTP_502_BAD_GATEWAY)
    return Response(result)

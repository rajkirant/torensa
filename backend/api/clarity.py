"""Microsoft Clarity Data Export, stored for the admin dashboard.

Clarity's API returns only the last 1 to 3 days and allows 10 requests a
project a day (shared with anything else using the same token). So a daily
task fetches the last 24 hours once per breakdown and stores each response;
the dashboard reads the stored rows and never calls Clarity itself, except
for an admin's manual refresh, which is limited to one every few hours.

The token (Clarity: Settings > Data Export > Generate new API token) is read
from the SSM Parameter Store SecureString /torensa/clarity-api-token, or the
CLARITY_API_TOKEN environment variable locally. It is never returned to the
browser.
"""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

API_URL = "https://www.clarity.ms/export-data/api/v1/project-live-insights"

# "" = site-wide totals, which already list countries, browsers, OS, page
# titles, referrers and popular pages. Clarity ignores "Country/Region" as a
# breakdown, so it isn't requested. Four requests a day, leaving six spare.
DIMENSIONS = ["", "URL", "Source", "Device"]

# A manual refresh spends four of the ten daily requests.
MANUAL_REFRESH_GAP = timedelta(hours=4)


class ClarityError(Exception):
    pass


# Lambda allows only 4 KB of environment variables in total and the token is
# about 1 KB, so it lives in SSM Parameter Store (a SecureString) instead.
# CLARITY_API_TOKEN still works for local development.
SSM_PARAMETER = "/torensa/clarity-api-token"
_ssm_cache: dict[str, str] = {}


def token() -> str:
    value = os.getenv("CLARITY_API_TOKEN", "").strip()
    if value:
        return value
    name = os.getenv("CLARITY_TOKEN_SSM_PARAMETER", SSM_PARAMETER)
    if name in _ssm_cache:
        return _ssm_cache[name]
    try:
        import boto3

        response = boto3.client("ssm").get_parameter(Name=name, WithDecryption=True)
        value = (response.get("Parameter", {}).get("Value") or "").strip()
    except Exception:
        # Not created yet, or the Lambda role can't read it: treated as not
        # configured. Not cached, so it works as soon as it's fixed.
        return ""
    _ssm_cache[name] = value
    return value


def is_configured() -> bool:
    return bool(token())


def fetch(dimension: str = "", num_of_days: int = 1) -> list:
    params = {"numOfDays": str(num_of_days)}
    if dimension:
        params["dimension1"] = dimension
    req = urllib.request.Request(
        f"{API_URL}?{urllib.parse.urlencode(params)}",
        headers={
            "Authorization": f"Bearer {token()}",
            "Content-Type": "application/json",
            "User-Agent": "torensa-admin-dashboard",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        reasons = {
            401: "Clarity rejected the API token (missing, invalid or expired).",
            403: "The Clarity API token is not allowed to export data.",
            429: "Clarity's daily limit of 10 requests is used up. Try again tomorrow.",
        }
        raise ClarityError(reasons.get(exc.code, f"Clarity returned HTTP {exc.code}.")) from exc
    except (urllib.error.URLError, TimeoutError) as exc:
        raise ClarityError(f"Could not reach Clarity: {exc}") from exc
    if not isinstance(data, list):
        raise ClarityError("Clarity returned an unexpected response.")
    return data


def refresh(dimensions: list[str] | None = None) -> dict:
    """Fetch the last 24 hours for each breakdown and store it."""
    from .models import ClaritySnapshot

    if not is_configured():
        raise ClarityError("The Clarity API token is not set up on the backend yet.")
    day = datetime.now(timezone.utc).date()
    saved, errors = [], {}
    for dimension in dimensions or DIMENSIONS:
        try:
            payload = fetch(dimension)
        except ClarityError as exc:
            errors[dimension or "totals"] = str(exc)
            if "daily limit" in str(exc):
                break
            continue
        ClaritySnapshot.objects.update_or_create(
            day=day, dimension=dimension, defaults={"payload": payload}
        )
        saved.append(dimension or "totals")
    return {"ok": bool(saved) and not errors, "day": day.isoformat(), "saved": saved, "errors": errors}


def last_fetched_at():
    from .models import ClaritySnapshot

    row = ClaritySnapshot.objects.order_by("-fetched_at").first()
    return row.fetched_at if row else None


def manual_refresh_allowed_at():
    last = last_fetched_at()
    return last + MANUAL_REFRESH_GAP if last else None

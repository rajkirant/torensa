import os
import re
import subprocess
import sys

from mangum import Mangum

_PUBLIC_CHATBOT_RE = re.compile(r"^/api/chatbots/[^/]+/public/")


BASE_DIR = os.path.dirname(os.path.dirname(__file__))
BACKEND_DIR = os.path.join(BASE_DIR, "backend")
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "settings")

_handler = None


def _is_health_check(event):
    path = event.get("rawPath") or event.get("path") or ""
    return path == "/health"


def _health_response():
    return {
        "statusCode": 200,
        "headers": {"Content-Type": "application/json"},
        "body": "{\"ok\": true}",
    }


def _is_migrate_task(event):
    # Sent only by the deploy workflow with `aws lambda invoke`. HTTP requests
    # arrive through API Gateway with a requestContext, so a web request can
    # never trigger this.
    return event.get("torensa_task") == "migrate" and "requestContext" not in event


def _run_migrations():
    import io

    import django
    from django.core.management import call_command

    django.setup()
    output = io.StringIO()
    try:
        call_command("migrate", interactive=False, stdout=output, stderr=output)
    except Exception as exc:
        return {"ok": False, "error": repr(exc), "output": output.getvalue()[-4000:]}
    return {"ok": True, "output": output.getvalue()[-4000:]}


def _is_refresh_trends_task(event):
    # Sent by the API itself when a visitor opens an out-of-date tracker, or by
    # the "Refresh Scam Trends" workflow when run by hand. Never reachable from
    # a web request.
    return event.get("torensa_task") == "refresh_scam_trends" and "requestContext" not in event


def _refresh_scam_trends(event):
    import django

    django.setup()
    from api.views.scam_trends_views import edition_from, refresh_scam_trends

    edition = edition_from(event.get("edition"))
    if edition is None:
        return {"ok": False, "error": f"Unknown edition: {event.get('edition')!r}"}
    try:
        result = refresh_scam_trends(edition)
    except Exception as exc:
        return {"ok": False, "edition": edition, "error": repr(exc)}
    trends = len(result.get("trends") or [])
    return {
        "ok": trends > 0,
        "edition": edition,
        "trends": trends,
        "sources_considered": result.get("sources_considered"),
        "elapsed_seconds": result.get("elapsed_seconds"),
        "error": result.get("extraction_error") or (None if trends else "No trends found; the previous run was kept."),
    }


def _is_trend_weeks_task(event):
    # Sent by the frontend deploy workflows, which write a static page for
    # every finished week of the Scam Trend Tracker. Read-only.
    return event.get("torensa_task") == "scam_trend_weeks" and "requestContext" not in event


def _scam_trend_weeks():
    import django

    django.setup()
    from api.views.scam_trends_views import EDITIONS, scam_trend_weeks

    try:
        editions = {edition: scam_trend_weeks(edition) for edition in EDITIONS}
    except Exception as exc:
        return {"ok": False, "error": repr(exc)}
    return {"ok": True, "editions": editions}


def _get_handler():
    global _handler
    if _handler is None:
        from django.core.asgi import get_asgi_application

        app = get_asgi_application()
        _handler = Mangum(app, lifespan="off")
    return _handler


def _prewarm_libreoffice():
    """Start and immediately exit LibreOffice during container init so the
    first real conversion request doesn't pay the cold-start penalty."""
    try:
        from pathlib import Path
        import shutil

        candidates = [
            "/usr/local/bin/soffice",
            "/usr/bin/soffice",
            "/usr/bin/libreoffice",
            "/opt/libreoffice/program/soffice",
        ]
        soffice = next(
            (c for c in candidates if shutil.which(c) or Path(c).exists()), None
        )
        if soffice:
            subprocess.run(
                [soffice, "--headless", "--norestore", "--nofirststartwizard", "--version"],
                capture_output=True,
                timeout=30,
                env={**os.environ, "HOME": "/tmp", "SAL_USE_VCLPLUGIN": "svp"},
            )
    except Exception:
        pass  # prewarm is best-effort, never block startup


# Run once at container init (outside the handler)
_prewarm_libreoffice()


def _public_cors_headers(event):
    """Return CORS headers for public chatbot paths, or empty dict otherwise."""
    path = event.get("rawPath") or event.get("path") or ""
    if not _PUBLIC_CHATBOT_RE.match(path):
        return {}
    origin = (event.get("headers") or {}).get("origin") or (event.get("headers") or {}).get("Origin") or "*"
    return {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Allow-Credentials": "false",
        "Vary": "Origin",
    }


def _is_refresh_clarity_task(event):
    # Sent by the "Refresh Clarity" workflow once a day. Never reachable from
    # a web request.
    return event.get("torensa_task") == "refresh_clarity" and "requestContext" not in event


def _refresh_clarity():
    import django

    django.setup()
    from api import clarity

    if not clarity.is_configured():
        return {"ok": True, "skipped": "The Clarity API token is not in SSM Parameter Store (/torensa/clarity-api-token) yet."}
    try:
        return clarity.refresh()
    except Exception as exc:
        return {"ok": False, "error": repr(exc)}


def lambda_handler(event, context):
    if _is_health_check(event):
        return _health_response()

    if _is_migrate_task(event):
        return _run_migrations()

    if _is_refresh_trends_task(event):
        return _refresh_scam_trends(event)

    if _is_trend_weeks_task(event):
        return _scam_trend_weeks()

    if _is_refresh_clarity_task(event):
        return _refresh_clarity()

    path = event.get("rawPath") or event.get("path") or ""
    if _PUBLIC_CHATBOT_RE.match(path) and event.get("requestContext", {}).get("http", {}).get("method") == "OPTIONS":
        return {
            "statusCode": 200,
            "headers": _public_cors_headers(event),
            "body": "",
        }

    response = _get_handler()(event, context)
    cors = _public_cors_headers(event)
    if cors:
        if isinstance(response.get("headers"), dict):
            response["headers"].update(cors)
        else:
            response["headers"] = cors
    return response

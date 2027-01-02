import logging
import os
import re
import tempfile
from pathlib import Path

from django.http import HttpResponse
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from ..youtube_captions import (
    CaptionsError,
    api_key,
    fetch_captions,
    is_youtube_url,
    segments_to_srt,
)

logger = logging.getLogger(__name__)

ERROR_URL_REQUIRED = "Video URL is required."
ERROR_INVALID_URL = "Please provide a valid http(s) URL."
ERROR_SUBTITLES_NOT_FOUND = "No subtitles were found for this video."
ERROR_YTDLP_MISSING = "yt-dlp is not installed on the server."
ERROR_DOWNLOAD_FAILED = "Subtitle download failed."
ERROR_BLOCKED = (
    "The video site refused our server's request, which it sometimes does "
    "to servers in data centres. Please try again later."
)
ERROR_VIDEO_UNAVAILABLE = (
    "This video is private, removed, age-restricted or otherwise unavailable."
)

# How a yt-dlp failure is reported: (reason, HTTP status, message).
FAILURES = {
    "blocked": (503, ERROR_BLOCKED),
    "unavailable": (404, ERROR_VIDEO_UNAVAILABLE),
    "failed": (502, ERROR_DOWNLOAD_FAILED),
}


def _failure_reason(exc: Exception) -> str:
    """Sort a yt-dlp error into blocked, unavailable or failed."""
    message = str(exc).lower()
    if any(
        text in message
        for text in (
            "confirm your age",
            "age-restricted",
            "video unavailable",
            "video is unavailable",
            "video isn't available",
            "private video",
            "has been removed",
            "members-only",
            "join this channel",
        )
    ):
        return "unavailable"
    if any(
        text in message
        for text in (
            "not a bot",
            "sign in to confirm",
            "http error 429",
            "too many requests",
            "http error 403",
        )
    ):
        return "blocked"
    return "failed"

# Installed by lambda/Dockerfile; elsewhere let yt-dlp find deno on PATH.
DENO_PATH = "/usr/local/bin/deno"


def _safe_filename(name: str) -> str:
    if not name:
        return "subtitles"
    name = re.sub(r"[\\/:*?\"<>|]+", "_", name)
    name = re.sub(r"\s+", " ", name).strip()
    return name or "subtitles"


def _find_subtitle_file(tmpdir: str, language: str | None) -> Path | None:
    candidates = sorted(Path(tmpdir).glob("*.vtt"))
    if language:
        lang = language.lower()
        for candidate in candidates:
            if f".{lang}." in candidate.name.lower():
                return candidate
    if candidates:
        return candidates[0]
    return None


def _vtt_to_srt(contents: str) -> str:
    """Convert WebVTT cues to the SRT format exposed by this endpoint."""
    srt_cues = []
    cue_lines = []
    cue_number = 1

    def flush_cue():
        nonlocal cue_number, cue_lines
        if not cue_lines:
            return
        timestamp_index = next(
            (index for index, line in enumerate(cue_lines) if "-->" in line),
            None,
        )
        if timestamp_index is None:
            cue_lines = []
            return
        timestamp = cue_lines[timestamp_index].split(" --> ", 2)
        if len(timestamp) != 2:
            cue_lines = []
            return
        timestamp = " --> ".join(part.split()[0].replace(".", ",") for part in timestamp)
        text = cue_lines[timestamp_index + 1 :]
        if text:
            srt_cues.append(f"{cue_number}\n{timestamp}\n" + "\n".join(text))
            cue_number += 1
        cue_lines = []

    for line in contents.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        if line.strip():
            if not cue_lines and (line.startswith("WEBVTT") or line.startswith("NOTE")):
                continue
            cue_lines.append(line)
        else:
            flush_cue()
    flush_cue()
    return "\n\n".join(srt_cues) + ("\n" if srt_cues else "")


class _YtDlpMessages:
    """yt-dlp logger that keeps warnings and errors, which say why a video
    gave no subtitles (YouTube's bot check is only a warning once
    ignore_no_formats_error is set)."""

    def __init__(self):
        self.messages: list[str] = []

    def debug(self, msg):
        pass

    def info(self, msg):
        pass

    def warning(self, msg):
        self.messages.append(str(msg))

    def error(self, msg):
        self.messages.append(str(msg))


def _download_subtitles(url: str, tmpdir: str, language: str, auto: bool, log):
    import yt_dlp

    opts = {
        "skip_download": True,
        "writesubtitles": True,
        "writeautomaticsub": auto,
        # Providers commonly expose VTT only; convert it after download.
        "subtitlesformat": "vtt",
        "outtmpl": os.path.join(tmpdir, "subs.%(id)s.%(ext)s"),
        "noplaylist": True,
        "quiet": True,
        "no_warnings": False,
        "logger": log,
        "retries": 3,
        # Subtitles are listed even when no video format can be resolved
        # (YouTube often hides formats from servers); don't fail on that.
        "ignore_no_formats_error": True,
        # yt-dlp expects {runtime: {config}}, not {runtime: path}.
        "js_runtimes": {"deno": {"path": DENO_PATH} if os.path.isfile(DENO_PATH) else {}},
    }
    if language:
        opts["subtitleslangs"] = [language]

    with yt_dlp.YoutubeDL(opts) as ydl:
        return ydl.extract_info(url, download=True)


def _srt_response(srt: str, title: str | None, language: str) -> HttpResponse:
    subtitle_bytes = srt.encode("utf-8")
    output_name = _safe_filename(f"{title or 'subtitles'}.{language or 'sub'}.srt")
    response = HttpResponse(subtitle_bytes, content_type="application/x-subrip")
    response["Content-Disposition"] = f'attachment; filename="{output_name}"'
    response["Content-Length"] = str(len(subtitle_bytes))
    return response


def _youtube_subtitle_response(url: str, language: str):
    """Answer for a YouTube link, from the API instead of yt-dlp."""
    try:
        data = fetch_captions(url, language)
    except CaptionsError as exc:
        logger.warning("YouTube captions failed (%s) for %s: %s", exc.reason, url, exc)
        if exc.reason == "no_captions":
            return Response({"error": ERROR_SUBTITLES_NOT_FOUND}, status=404)
        if exc.reason == "invalid_url":
            return Response({"error": ERROR_INVALID_URL}, status=400)
        status, message = FAILURES[exc.reason]
        return Response({"error": message, "reason": exc.reason}, status=status)
    srt = segments_to_srt(data.get("segments") or [])
    if not srt:
        return Response({"error": ERROR_SUBTITLES_NOT_FOUND}, status=404)
    return _srt_response(srt, data.get("title"), language)


@api_view(["POST"])
@permission_classes([AllowAny])
def subtitle_download_view(request):
    url = (request.data.get("url") or "").strip()
    language = (request.data.get("language") or "").strip() or "en"

    if not url:
        return Response({"error": ERROR_URL_REQUIRED}, status=400)
    if not (url.startswith("http://") or url.startswith("https://")):
        return Response({"error": ERROR_INVALID_URL}, status=400)

    if api_key() and is_youtube_url(url):
        return _youtube_subtitle_response(url, language)

    try:
        import yt_dlp  # noqa: F401
    except Exception:
        return Response({"error": ERROR_YTDLP_MISSING}, status=503)

    with tempfile.TemporaryDirectory(prefix="torensa_subs_") as tmpdir:
        try:
            info = None
            subtitle_path = None
            download_errors = []
            log = _YtDlpMessages()
            try:
                info = _download_subtitles(url, tmpdir, language, auto=False, log=log)
                subtitle_path = _find_subtitle_file(tmpdir, language)
            except Exception as exc:
                download_errors.append(exc)
                logger.warning("Subtitle download: existing captions failed", exc_info=True)

            if not subtitle_path:
                try:
                    info = _download_subtitles(url, tmpdir, language, auto=True, log=log)
                except Exception as exc:
                    download_errors.append(exc)
                    logger.warning("Subtitle download: auto-generated captions failed", exc_info=True)
                subtitle_path = _find_subtitle_file(tmpdir, language)

            if not subtitle_path:
                if download_errors:
                    raise download_errors[-1]
                reason = _failure_reason(Exception(" ".join(log.messages)))
                if reason != "failed":
                    logger.warning(
                        "Subtitle download got no subtitles (%s) for %s: %s",
                        reason,
                        url,
                        " | ".join(log.messages),
                    )
                    status, message = FAILURES[reason]
                    return Response({"error": message, "reason": reason}, status=status)
                return Response({"error": ERROR_SUBTITLES_NOT_FOUND}, status=404)

            with open(subtitle_path, "r", encoding="utf-8-sig") as fh:
                subtitle_text = fh.read()
            return _srt_response(_vtt_to_srt(subtitle_text), (info or {}).get("title"), language)
        except Exception as exc:
            reason = _failure_reason(exc)
            logger.warning(
                "Subtitle download failed (%s) for %s: %s", reason, url, exc, exc_info=True
            )
            status, message = FAILURES[reason]
            return Response({"error": message, "reason": reason}, status=status)

"""YouTube captions from the GetYouTubeTranscript API.

YouTube often refuses requests from data centres, so the subtitle downloader
asks this API for YouTube videos and keeps yt-dlp for every other site.
API reference: https://getyoutubetranscript.com/docs
"""

import os
from urllib.parse import urlparse

import requests

API_URL = "https://getyoutubetranscript.com/api/v1/transcript"
TIMEOUT_SECONDS = 25
YOUTUBE_DOMAINS = ("youtube.com", "youtu.be", "youtube-nocookie.com")

# API error codes that say something about the video or the link. Anything
# else (wrong key, no credits left, API down) is a failed download.
REASONS = {
    "TRANSCRIPT_DISABLED": "no_captions",
    "TRANSCRIPT_NOT_FOUND": "no_captions",
    "LANGUAGE_NOT_AVAILABLE": "no_captions",
    "BAD_REQUEST": "no_captions",  # a language it cannot translate into
    "VIDEO_UNAVAILABLE": "unavailable",
    "INVALID_URL": "invalid_url",
}


class CaptionsError(Exception):
    """reason is no_captions, unavailable, invalid_url or failed."""

    def __init__(self, reason: str, detail: str):
        super().__init__(detail)
        self.reason = reason


def api_key() -> str:
    return os.getenv("GETYOUTUBETRANSCRIPT_API_KEY", "").strip()


def is_youtube_url(url: str) -> bool:
    try:
        host = (urlparse(url).hostname or "").lower()
    except ValueError:
        return False
    return any(host == domain or host.endswith("." + domain) for domain in YOUTUBE_DOMAINS)


def _request(params: dict) -> dict:
    try:
        response = requests.get(
            API_URL,
            params={**params, "timestamps": "true"},
            headers={"Authorization": f"Bearer {api_key()}"},
            timeout=TIMEOUT_SECONDS,
        )
        body = response.json()
    except (requests.RequestException, ValueError) as exc:
        raise CaptionsError("failed", f"No usable answer from the API: {exc}") from exc
    if response.status_code == 200 and body.get("success"):
        return body["data"]
    code = body.get("code") or "no code"
    raise CaptionsError(
        REASONS.get(code, "failed"), f"HTTP {response.status_code} {code}: {body.get('message')}"
    )


def _base_language(code: str) -> str:
    return code.replace("_", "-").split("-")[0].lower()


def fetch_captions(url: str, language: str) -> dict:
    """Return the API's data for a video: title, language_code and segments.

    A video without a track in the requested language comes back in the
    language it has. That one is then asked for again as a translation, like
    the auto-translated captions yt-dlp fetches.
    """
    data = _request({"url": url, "language": language})
    found = data.get("language_code") or language
    if _base_language(found) != _base_language(language):
        try:
            data = _request({"url": url, "translate": language})
        except CaptionsError as exc:
            if exc.reason == "failed":
                raise
            raise CaptionsError("no_captions", str(exc)) from exc
    return data


def _srt_time(seconds: float) -> str:
    total_ms = max(0, round(seconds * 1000))
    hours, rest = divmod(total_ms, 3_600_000)
    minutes, rest = divmod(rest, 60_000)
    secs, ms = divmod(rest, 1000)
    return f"{hours:02}:{minutes:02}:{secs:02},{ms:03}"


def segments_to_srt(segments: list[dict]) -> str:
    """Write segments as SRT, ending each cue before the next one starts."""
    cues = [segment for segment in segments if segment["text"].strip()]
    blocks = []
    for index, cue in enumerate(cues):
        end = cue["start"] + cue["duration"]
        if index + 1 < len(cues) and cues[index + 1]["start"] > cue["start"]:
            end = min(end, cues[index + 1]["start"])
        # A blank line inside a cue would end it early.
        text = "\n".join(line.strip() for line in cue["text"].splitlines() if line.strip())
        blocks.append(f"{index + 1}\n{_srt_time(cue['start'])} --> {_srt_time(end)}\n{text}")
    return "\n\n".join(blocks) + ("\n" if blocks else "")

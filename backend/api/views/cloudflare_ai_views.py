"""Free AI tools that run on Cloudflare Workers AI.

Subtitle Generator (Whisper), AI Translator (m2m100 and IndicTrans2) and
Image Describer (Moondream). They share the account's free daily allowance
with the image tools, so a used-up allowance gets a clear "come back
tomorrow" message instead of a generic error.
"""

import base64
import json
import logging
import os
import re
import urllib.error
import urllib.request

from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

logger = logging.getLogger(__name__)

RUN_URL = "https://api.cloudflare.com/client/v4/accounts/{account}/ai/run/{model}"

WHISPER_MODEL = "@cf/openai/whisper-large-v3-turbo"
M2M100_MODEL = "@cf/meta/m2m100-1.2b"
INDICTRANS_MODEL = "@cf/ai4bharat/indictrans2-en-indic-1B"
MOONDREAM_MODEL = "@cf/moondream/moondream3.1-9B-A2B"
VISION_FALLBACK_MODEL = "@cf/meta/llama-4-scout-17b-16e-instruct"
CAPTION_PROMPTS = {
    "short": "Write alt text for this image: one short sentence, no preamble.",
    "normal": "Describe this image in a short paragraph.",
    "long": "Describe this image in detail: the subject, setting, colours, any text and anything notable.",
}

# One request carries 30 seconds of 16 kHz mono WAV (about 1.3 MB as base64),
# under Django's 2.5 MB request body limit.
MAX_AUDIO_BASE64_CHARS = 2_000_000
MAX_TRANSLATE_CHARS = 5000
MAX_IMAGE_DATA_URI_CHARS = 2_000_000
MAX_QUESTION_CHARS = 500

ERROR_NOT_CONFIGURED = "This AI tool is not configured yet."
ERROR_QUOTA = "Today's free AI allowance has been used up. Please try again tomorrow."
ERROR_FAILED = "The AI service could not finish the request. Please try again."

# English to Indian languages go to IndicTrans2, which handles them far better.
INDIC_CODES = {
    "as": "asm_Beng", "bn": "ben_Beng", "gu": "guj_Gujr", "hi": "hin_Deva",
    "kn": "kan_Knda", "ks": "kas_Arab", "mai": "mai_Deva", "ml": "mal_Mlym",
    "mr": "mar_Deva", "mni": "mni_Beng", "ne": "npi_Deva", "or": "ory_Orya",
    "pa": "pan_Guru", "sa": "san_Deva", "sat": "sat_Olck", "sd": "snd_Arab",
    "ta": "tam_Taml", "te": "tel_Telu", "ur": "urd_Arab", "kok": "gom_Deva",
    "doi": "doi_Deva", "brx": "brx_Deva", "bho": "bho_Deva",
}

# Languages m2m100 translates between (ISO 639-1 codes).
M2M100_CODES = {
    "af", "am", "ar", "ast", "az", "ba", "be", "bg", "bn", "br", "bs", "ca", "ceb", "cs", "cy",
    "da", "de", "el", "en", "es", "et", "fa", "ff", "fi", "fr", "fy", "ga", "gd", "gl", "gu",
    "ha", "he", "hi", "hr", "ht", "hu", "hy", "id", "ig", "ilo", "is", "it", "ja", "jv", "ka",
    "kk", "km", "kn", "ko", "lb", "lg", "ln", "lo", "lt", "lv", "mg", "mk", "ml", "mn", "mr",
    "ms", "my", "ne", "nl", "no", "ns", "oc", "or", "pa", "pl", "ps", "pt", "ro", "ru", "sd",
    "si", "sk", "sl", "so", "sq", "sr", "ss", "su", "sv", "sw", "ta", "th", "tl", "tn", "tr",
    "uk", "ur", "uz", "vi", "wo", "xh", "yi", "yo", "zh", "zu",
}


class CloudflareAIError(Exception):
    def __init__(self, message: str, code: str, status_code: int = 502):
        super().__init__(message)
        self.message = message
        self.code = code
        self.status_code = status_code


def run_model(model: str, payload: dict, timeout: int = 90) -> dict:
    """Runs a Workers AI model and returns its `result` object."""
    account = os.getenv("CLOUDFLARE_ACCOUNT_ID", "").strip()
    token = os.getenv("CLOUDFLARE_API_TOKEN", "").strip()
    if not account or not token:
        raise CloudflareAIError(ERROR_NOT_CONFIGURED, "cloudflare_not_configured", 503)
    req = urllib.request.Request(
        RUN_URL.format(account=account, model=model),
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {token}"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read()
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="ignore")
        logger.warning("Cloudflare %s failed: HTTP %s %s", model, exc.code, body[:400])
        if exc.code == 429 or "allocation" in body.lower():
            raise CloudflareAIError(ERROR_QUOTA, "cloudflare_quota", 429) from exc
        code = f"cloudflare_http_{exc.code}"
        try:
            first = (json.loads(body).get("errors") or [{}])[0]
            if first.get("code"):
                code += f"_{first['code']}:{str(first.get('message', ''))[:120]}"
        except (ValueError, AttributeError, IndexError):
            pass
        raise CloudflareAIError(ERROR_FAILED, code) from exc
    except Exception as exc:
        logger.warning("Cloudflare %s failed: %s", model, exc)
        raise CloudflareAIError(ERROR_FAILED, f"cloudflare_{type(exc).__name__}") from exc
    try:
        result = json.loads(raw.decode("utf-8")).get("result")
    except ValueError as exc:
        raise CloudflareAIError(ERROR_FAILED, "cloudflare_bad_json") from exc
    if result is None:
        raise CloudflareAIError(ERROR_FAILED, "cloudflare_no_result")
    return result


def _error_response(error: CloudflareAIError) -> Response:
    return Response({"error": error.message, "code": error.code}, status=error.status_code)


def _bad_request(message: str) -> Response:
    return Response({"error": message}, status=status.HTTP_400_BAD_REQUEST)


# ───────────────────────── Subtitle Generator ─────────────────────────


@api_view(["POST"])
@permission_classes([AllowAny])
def subtitles_view(request):
    """Transcribes one chunk of audio with timings.

    Body: {"audio": base64 WAV, "offset": seconds into the file, "language": optional
    ISO code, "translate": true to get English subtitles}. The page splits long files
    into chunks and joins the segments.
    """
    payload = request.data if isinstance(request.data, dict) else {}
    audio = payload.get("audio")
    if not isinstance(audio, str) or not audio.strip():
        return _bad_request("audio is required")
    if "," in audio[:100] and audio.startswith("data:"):
        audio = audio.split(",", 1)[1]
    if len(audio) > MAX_AUDIO_BASE64_CHARS:
        return Response({"error": "This piece of audio is too large."}, status=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE)
    try:
        base64.b64decode(audio[:4000] + "=" * (-len(audio[:4000]) % 4), validate=False)
    except Exception:
        return _bad_request("audio must be base64")
    try:
        offset = max(0.0, float(payload.get("offset") or 0))
    except (TypeError, ValueError):
        offset = 0.0

    body = {"audio": audio, "task": "translate" if payload.get("translate") else "transcribe", "vad_filter": True}
    language = str(payload.get("language") or "").strip().lower()
    if re.fullmatch(r"[a-z]{2,3}", language):
        body["language"] = language

    try:
        result = run_model(WHISPER_MODEL, body, timeout=120)
    except CloudflareAIError as exc:
        return _error_response(exc)

    segments = []
    for seg in result.get("segments") or []:
        text = str(seg.get("text") or "").strip()
        if not text:
            continue
        try:
            start = float(seg.get("start") or 0) + offset
            end = float(seg.get("end") or 0) + offset
        except (TypeError, ValueError):
            continue
        words = []
        for w in seg.get("words") or []:
            try:
                words.append({
                    "word": str(w.get("word") or ""),
                    "start": round(float(w.get("start") or 0) + offset, 3),
                    "end": round(float(w.get("end") or 0) + offset, 3),
                })
            except (TypeError, ValueError, AttributeError):
                continue
        segments.append({"start": round(start, 3), "end": round(max(end, start), 3), "text": text, "words": words})
    info = result.get("transcription_info") or {}
    return Response(
        {
            "segments": segments,
            "text": str(result.get("text") or "").strip(),
            "language": info.get("language") or "",
        }
    )


# ───────────────────────── AI Translator ─────────────────────────


def translate_text(text: str, source: str, target: str) -> tuple[str, str]:
    """Returns (translation, model id)."""
    if source == "en" and target in INDIC_CODES:
        result = run_model(INDICTRANS_MODEL, {"text": text, "target_language": INDIC_CODES[target]})
        translations = result.get("translations") if isinstance(result, dict) else None
        if isinstance(translations, list) and translations:
            return str(translations[0]), INDICTRANS_MODEL
        raise CloudflareAIError(ERROR_FAILED, "indictrans_no_text")
    result = run_model(M2M100_MODEL, {"text": text, "source_lang": source, "target_lang": target})
    translated = result.get("translated_text") if isinstance(result, dict) else None
    if not translated:
        raise CloudflareAIError(ERROR_FAILED, "m2m100_no_text")
    return str(translated), M2M100_MODEL


@api_view(["POST"])
@permission_classes([AllowAny])
def translate_view(request):
    payload = request.data if isinstance(request.data, dict) else {}
    text = str(payload.get("text") or "").strip()
    source = str(payload.get("source") or "en").strip().lower()
    target = str(payload.get("target") or "").strip().lower()
    if not text:
        return _bad_request("text is required")
    if len(text) > MAX_TRANSLATE_CHARS:
        return _bad_request(f"Text can be up to {MAX_TRANSLATE_CHARS} characters.")
    supported = M2M100_CODES | set(INDIC_CODES)
    if source not in M2M100_CODES:
        return _bad_request("Unsupported source language.")
    if target not in supported:
        return _bad_request("Unsupported target language.")
    if source == target:
        return Response({"translation": text, "model": ""})
    if target not in M2M100_CODES and source != "en":
        return _bad_request("This language can only be translated from English.")

    # Translate paragraph by paragraph so long texts keep their layout.
    paragraphs = text.split("\n")
    try:
        out = []
        model = ""
        for paragraph in paragraphs:
            if not paragraph.strip():
                out.append(paragraph)
                continue
            translated, model = translate_text(paragraph.strip(), source, target)
            out.append(translated)
    except CloudflareAIError as exc:
        return _error_response(exc)
    return Response({"translation": "\n".join(out), "model": model})


# ───────────────────────── Image Describer ─────────────────────────


def _moondream_text(result) -> str:
    """The answer or caption, wherever this model version puts it."""
    if isinstance(result, str):
        return result
    if not isinstance(result, dict):
        return ""
    for key in ("answer", "caption", "response", "text", "output"):
        value = result.get(key)
        if isinstance(value, str) and value.strip():
            return value
        if isinstance(value, dict):
            nested = _moondream_text(value)
            if nested:
                return nested
    inner = result.get("result")
    if inner is not None and inner is not result:
        return _moondream_text(inner)
    return ""


@api_view(["POST"])
@permission_classes([AllowAny])
def describe_image_view(request):
    """Body: {"image": data URI, "mode": "caption" | "question", "length": short|normal|long,
    "question": text}."""
    payload = request.data if isinstance(request.data, dict) else {}
    image = payload.get("image")
    if not isinstance(image, str) or not re.match(r"^data:image/(png|jpe?g|webp|gif);base64,", image):
        return _bad_request("image must be a PNG, JPEG, WebP or GIF data URI")
    if len(image) > MAX_IMAGE_DATA_URI_CHARS:
        return Response({"error": "The image is too large."}, status=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE)

    mode = str(payload.get("mode") or "caption").strip().lower()
    if mode == "question":
        question = str(payload.get("question") or "").strip()[:MAX_QUESTION_CHARS]
        if not question:
            return _bad_request("question is required")
        body = {"task": "query", "image": image, "question": question, "reasoning": False, "stream": False}
        prompt = question
    else:
        length = str(payload.get("length") or "normal").strip().lower()
        if length not in CAPTION_PROMPTS:
            length = "normal"
        body = {"task": "caption", "image": image, "caption_length": length, "stream": False}
        prompt = CAPTION_PROMPTS[length]

    text = ""
    try:
        result = run_model(MOONDREAM_MODEL, body, timeout=90)
        text = str(_moondream_text(result)).strip()
        if not text:
            logger.warning("Moondream returned no text: %s", str(result)[:300])
    except CloudflareAIError as exc:
        if exc.code == "cloudflare_quota":
            return _error_response(exc)
    if not text:
        # Llama 4 Scout also reads images; use it when Moondream gives nothing back.
        try:
            result = run_model(
                VISION_FALLBACK_MODEL,
                {
                    "messages": [
                        {
                            "role": "user",
                            "content": [
                                {"type": "text", "text": prompt},
                                {"type": "image_url", "image_url": {"url": image}},
                            ],
                        }
                    ],
                    "max_tokens": 700,
                },
                timeout=90,
            )
        except CloudflareAIError as exc:
            return _error_response(exc)
        text = str(_moondream_text(result)).strip()
    if not text:
        return Response({"error": ERROR_FAILED, "code": "vision_no_text"}, status=status.HTTP_502_BAD_GATEWAY)
    return Response({"text": text})

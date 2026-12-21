import base64
import io
import json
import logging
import os
import urllib.error
import urllib.request

from django.conf import settings
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .image_generate_views import ImageGenerationError, generate_image

logger = logging.getLogger(__name__)

ENV_HF_TOKEN = "HUGGINGFACE_API_TOKEN"
ENV_HF_MODEL = "HUGGINGFACE_CAKE_MODEL"
DEFAULT_HF_MODEL = "black-forest-labs/FLUX.1-schnell"
HF_INFERENCE_URL = "https://router.huggingface.co/hf-inference/models/{model}"
# Partner providers on the Hugging Face router (same token), OpenAI-style images API.
# Tried in order when the hf-inference route no longer serves the model (e.g. HTTP 410).
HF_PROVIDER_ROUTES = (
    # (provider, url, request body maker)
    ("together", "https://router.huggingface.co/together/v1/images/generations",
     lambda prompt: {"model": "black-forest-labs/FLUX.1-schnell", "prompt": prompt, "response_format": "base64", "steps": 4}),
    ("fal", "https://router.huggingface.co/fal-ai/fal-ai/flux/schnell",
     lambda prompt: {"prompt": prompt, "sync_mode": True}),
    ("nebius", "https://router.huggingface.co/nebius/v1/images/generations",
     lambda prompt: {"model": "black-forest-labs/flux-schnell", "prompt": prompt, "response_format": "b64_json"}),
)

ERROR_GENERATION_FAILED = "Image generation failed. Please try again."

MAX_NAME_LENGTH = 60
MAX_AGE = 150


def _build_prompt(name: str, age: int | None, theme: str) -> str:
    cake_text_parts = []
    if name:
        cake_text_parts.append(f'the word "{name}"')
    if age is not None:
        cake_text_parts.append(f'the number "{age}"')

    if cake_text_parts:
        text_desc = " and ".join(cake_text_parts)
        writing = f"with {text_desc} written in decorative frosting lettering on top of the cake"
    else:
        writing = ""

    parts = [
        "a beautiful realistic birthday cake",
        *([ writing ] if writing else []),
        *([f"{theme} theme"] if theme else []),
        "lit candles",
        "professional food photography",
        "soft warm lighting",
        "shallow depth of field",
        "4k ultra detailed",
        "bokeh background",
        "clear legible text on cake",
    ]

    return ", ".join(parts)


def _add_name_overlay(image_bytes: bytes, name: str) -> bytes:
    try:
        from PIL import Image, ImageDraw, ImageFont

        img = Image.open(io.BytesIO(image_bytes)).convert("RGBA")
        width, height = img.size

        overlay = Image.new("RGBA", img.size, (0, 0, 0, 0))
        draw = ImageDraw.Draw(overlay)

        font_size = max(36, width // 12)
        try:
            font = ImageFont.truetype("arial.ttf", font_size)
        except Exception:
            try:
                font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", font_size)
            except Exception:
                font = ImageFont.load_default()

        text = f"Happy Birthday {name}!"
        bbox = draw.textbbox((0, 0), text, font=font)
        text_w = bbox[2] - bbox[0]
        text_h = bbox[3] - bbox[1]

        x = (width - text_w) // 2
        # Place text near the bottom with some padding
        y = height - text_h - int(height * 0.08)

        # Shadow
        draw.text((x + 2, y + 2), text, font=font, fill=(0, 0, 0, 180))
        # Main text in warm gold
        draw.text((x, y), text, font=font, fill=(255, 223, 80, 240))

        combined = Image.alpha_composite(img, overlay).convert("RGB")
        out = io.BytesIO()
        combined.save(out, format="PNG")
        return out.getvalue()
    except Exception:
        return image_bytes


@api_view(["POST"])
@permission_classes([AllowAny])
def birthday_cake_view(request):
    payload = request.data if isinstance(request.data, dict) else {}

    name = (payload.get("name") or "").strip()[:MAX_NAME_LENGTH]
    theme = (payload.get("theme") or "").strip()[:100]
    raw_age = payload.get("age")

    age: int | None = None
    if raw_age is not None:
        try:
            age = int(raw_age)
            if age < 1 or age > MAX_AGE:
                age = None
        except (ValueError, TypeError):
            age = None

    prompt = _build_prompt(name, age, theme)

    # AWS Bedrock is the image provider. Hugging Face is only tried when
    # CAKE_IMAGE_PROVIDER=huggingface (its free routes no longer serve the model).
    if os.getenv("CAKE_IMAGE_PROVIDER", "bedrock").strip().lower() == "huggingface":
        image_b64, hf_error = _generate_with_huggingface(prompt)
    else:
        image_b64, hf_error = None, "huggingface_disabled"
    if image_b64:
        return Response(
            {"image": image_b64, "prompt": prompt, "provider": "huggingface"},
            status=status.HTTP_200_OK,
        )

    try:
        image_b64, model_id = generate_image(prompt)
    except ImageGenerationError as exc:
        logger.error(
            "Birthday cake generation failed: Hugging Face %s, fallback %s %s",
            hf_error,
            exc.code,
            exc.details[:500],
        )
        error_payload = {
            "error": ERROR_GENERATION_FAILED,
            "code": hf_error,
            "fallbackCode": exc.code,
        }
        if settings.DEBUG:
            error_payload["details"] = exc.details
        return Response(error_payload, status=status.HTTP_502_BAD_GATEWAY)

    return Response(
        {"image": image_b64, "prompt": prompt, "provider": "fallback", "model": model_id},
        status=status.HTTP_200_OK,
    )


def _generate_with_huggingface(prompt: str) -> tuple[str | None, str]:
    """Returns (base64 image, "") or (None, the reasons each route failed)."""
    hf_token = os.getenv(ENV_HF_TOKEN, "").strip()
    if not hf_token:
        return None, "huggingface_not_configured"
    image_b64, error = _hf_inference(prompt, hf_token)
    if image_b64:
        return image_b64, ""
    errors = [error]
    for provider, url, make_body in HF_PROVIDER_ROUTES:
        image_b64, error = _hf_provider(prompt, hf_token, provider, url, make_body(prompt))
        if image_b64:
            return image_b64, ""
        errors.append(error)
    return None, ",".join(errors)


def _hf_inference(prompt: str, hf_token: str) -> tuple[str | None, str]:
    model = os.getenv(ENV_HF_MODEL, DEFAULT_HF_MODEL).strip() or DEFAULT_HF_MODEL
    req = urllib.request.Request(
        HF_INFERENCE_URL.format(model=model),
        data=json.dumps({"inputs": prompt}).encode("utf-8"),
        headers={"Authorization": f"Bearer {hf_token}", "Content-Type": "application/json", "Accept": "image/png"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            content_type = resp.headers.get_content_type()
            image_bytes = resp.read()
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="ignore")
        logger.warning("Hugging Face cake model %s failed: HTTP %s %s", model, exc.code, body[:300])
        return None, f"huggingface_http_{exc.code}"
    except Exception as exc:
        logger.warning("Hugging Face cake model %s failed: %s", model, exc)
        return None, type(exc).__name__
    if not image_bytes or not content_type.startswith("image/"):
        return None, "huggingface_no_image"
    return base64.b64encode(image_bytes).decode("utf-8"), ""


def _hf_provider(prompt: str, hf_token: str, provider: str, url: str, body: dict) -> tuple[str | None, str]:
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers={"Authorization": f"Bearer {hf_token}", "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="ignore")
        logger.warning("Hugging Face provider %s failed: HTTP %s %s", provider, exc.code, body[:300])
        return None, f"{provider}_http_{exc.code}"
    except Exception as exc:
        logger.warning("Hugging Face provider %s failed: %s", provider, exc)
        return None, f"{provider}_{type(exc).__name__}"
    # OpenAI style: {"data": [{"b64_json"}]}; fal: {"images": [{"url": "data:image/...;base64,..."}]}
    items = data.get("data") or data.get("images") or []
    first = items[0] if items and isinstance(items[0], dict) else {}
    image_b64 = first.get("b64_json")
    if not image_b64 and str(first.get("url", "")).startswith("data:image"):
        image_b64 = first["url"].split(",", 1)[1]
    if not image_b64:
        return None, f"{provider}_no_image"
    return image_b64, ""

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

from .tool_chat_static import (
    DEFAULT_AWS_REGION,
    ENV_AWS_REGION,
    ERROR_BEDROCK_SDK_MISSING,
    ERROR_CHAT_NOT_CONFIGURED,
    ERROR_ASSISTANT_REQUEST_FAILED,
)

ENV_IMAGE_MODEL_ID = "BEDROCK_IMAGE_MODEL_ID"
DEFAULT_IMAGE_MODEL_ID = "stability.stable-image-core-v1:1"
ENV_IMAGE_REGION = "BEDROCK_IMAGE_REGION"
DEFAULT_IMAGE_REGION = "us-west-2"
ENV_IMAGE_PROVIDER = "IMAGE_PROVIDER"
DEFAULT_IMAGE_PROVIDER = "cloudflare"

ENV_CLOUDFLARE_ACCOUNT_ID = "CLOUDFLARE_ACCOUNT_ID"
ENV_CLOUDFLARE_API_TOKEN = "CLOUDFLARE_API_TOKEN"
ENV_CLOUDFLARE_IMAGE_MODEL = "CLOUDFLARE_IMAGE_MODEL"
DEFAULT_CLOUDFLARE_IMAGE_MODEL = "@cf/black-forest-labs/flux-1-schnell"
CLOUDFLARE_RUN_URL = "https://api.cloudflare.com/client/v4/accounts/{account}/ai/run/{model}"

ENV_OPENAI_API_KEY = "OPENAI_API_KEY"
ENV_OPENAI_IMAGE_MODEL = "OPENAI_IMAGE_MODEL"
DEFAULT_OPENAI_IMAGE_MODEL = "gpt-image-1.5"
ENV_OPENAI_BASE_URL = "OPENAI_BASE_URL"
DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1/images/generations"
ENV_OPENAI_IMAGE_QUALITY = "OPENAI_IMAGE_QUALITY"
DEFAULT_OPENAI_IMAGE_QUALITY = "low"

ERROR_PROMPT_REQUIRED = "prompt is required"
ERROR_NO_IMAGE = "Image generation returned no image."
ERROR_OPENAI_NOT_CONFIGURED = "OpenAI API key is not configured."
ERROR_OPENAI_REQUEST_FAILED = "OpenAI image generation failed."

MAX_PROMPT_LENGTH = 512
TARGET_IMAGE_SIZE = 512
# Sizes a caller may ask for; 1024 is the models' native square size.
ALLOWED_IMAGE_SIZES = {512, 1024}


def resize_base64_png(image_b64: str, size: int) -> str:
    if not image_b64:
        return image_b64
    try:
        from PIL import Image

        image_bytes = base64.b64decode(image_b64)
        with Image.open(io.BytesIO(image_bytes)) as image:
            resized = image.resize((size, size), Image.LANCZOS)
            output = io.BytesIO()
            resized.save(output, format="PNG")
        return base64.b64encode(output.getvalue()).decode("utf-8")
    except Exception:
        return image_b64


class ImageGenerationError(Exception):
    """An image could not be generated. `code` says why, briefly and safely."""

    def __init__(self, message: str, code: str, status_code: int = 502, details: str = ""):
        super().__init__(message)
        self.message = message
        self.code = code
        self.status_code = status_code
        self.details = details


def _generate_with_openai(prompt: str, size: int = TARGET_IMAGE_SIZE) -> tuple[str, str]:
    api_key = os.getenv(ENV_OPENAI_API_KEY, "").strip()
    if not api_key:
        raise ImageGenerationError(ERROR_OPENAI_NOT_CONFIGURED, "openai_not_configured")

    model_id = os.getenv(ENV_OPENAI_IMAGE_MODEL, DEFAULT_OPENAI_IMAGE_MODEL).strip() or DEFAULT_OPENAI_IMAGE_MODEL
    base_url = os.getenv(ENV_OPENAI_BASE_URL, DEFAULT_OPENAI_BASE_URL).strip() or DEFAULT_OPENAI_BASE_URL
    quality = os.getenv(ENV_OPENAI_IMAGE_QUALITY, DEFAULT_OPENAI_IMAGE_QUALITY).strip().lower() or DEFAULT_OPENAI_IMAGE_QUALITY

    request_body = {
        "model": model_id,
        "prompt": prompt,
        "n": 1,
        "size": f"{size}x{size}",
        "quality": quality,
    }
    req = urllib.request.Request(
        base_url,
        data=json.dumps(request_body).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            raw = resp.read()
    except urllib.error.HTTPError as exc:
        raise ImageGenerationError(
            ERROR_OPENAI_REQUEST_FAILED,
            f"openai_http_{exc.code}",
            details=exc.read().decode("utf-8", errors="ignore"),
        ) from exc
    except Exception as exc:
        raise ImageGenerationError(ERROR_OPENAI_REQUEST_FAILED, type(exc).__name__, details=str(exc)) from exc

    images = json.loads(raw.decode("utf-8")).get("data", [])
    if not images or not images[0].get("b64_json"):
        raise ImageGenerationError(ERROR_NO_IMAGE, "no_image")
    return resize_base64_png(images[0]["b64_json"], size), model_id


def _generate_with_cloudflare(prompt: str, size: int = TARGET_IMAGE_SIZE) -> tuple[str, str]:
    """Cloudflare Workers AI (free daily allowance). Returns (base64 PNG, model id)."""
    account = os.getenv(ENV_CLOUDFLARE_ACCOUNT_ID, "").strip()
    token = os.getenv(ENV_CLOUDFLARE_API_TOKEN, "").strip()
    if not account or not token:
        raise ImageGenerationError("Cloudflare Workers AI is not configured.", "cloudflare_not_configured")
    model_id = os.getenv(ENV_CLOUDFLARE_IMAGE_MODEL, "").strip() or DEFAULT_CLOUDFLARE_IMAGE_MODEL
    req = urllib.request.Request(
        CLOUDFLARE_RUN_URL.format(account=account, model=model_id),
        data=json.dumps({"prompt": prompt}).encode("utf-8"),
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {token}"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            raw = resp.read()
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="ignore")
        # 429 or a "daily free allocation" error means today's free quota is used up.
        code = "cloudflare_quota" if exc.code == 429 or "allocation" in body.lower() else f"cloudflare_http_{exc.code}"
        try:
            # Cloudflare explains a refusal as errors: [{"code": 7003, "message": "..."}].
            first = (json.loads(body).get("errors") or [{}])[0]
            if first.get("code"):
                code += f"_{first['code']}:{str(first.get('message', ''))[:80]}"
        except (ValueError, AttributeError, IndexError):
            pass
        logger.warning("Cloudflare image generation failed: HTTP %s %s", exc.code, body[:300])
        raise ImageGenerationError("Cloudflare image generation failed.", code, details=body) from exc
    except Exception as exc:
        raise ImageGenerationError("Cloudflare image generation failed.", f"cloudflare_{type(exc).__name__}", details=str(exc)) from exc

    try:
        image_b64 = (json.loads(raw.decode("utf-8")).get("result") or {}).get("image")
    except ValueError:
        image_b64 = None
    if not image_b64:
        raise ImageGenerationError(ERROR_NO_IMAGE, "cloudflare_no_image")
    return resize_base64_png(image_b64, size), model_id


# Active Stability text-to-image models on Bedrock in us-west-2, tried in this order
# when the configured model is gone (end of life, or not offered in the region).
logger = logging.getLogger(__name__)

FALLBACK_IMAGE_MODELS = (
    ("stability.stable-image-core-v1:1", "us-west-2"),
    ("stability.sd3-5-large-v1:0", "us-west-2"),
    ("stability.stable-image-ultra-v1:1", "us-west-2"),
)
# Errors that mean "this model can't be used here", so the next model is worth trying.
MODEL_UNAVAILABLE_CODES = {"ResourceNotFoundException", "ValidationException", "AccessDeniedException"}


def _invoke_bedrock_image(boto3, model_id: str, region: str, prompt: str) -> str:
    bedrock = boto3.client("bedrock-runtime", region_name=region)
    response = bedrock.invoke_model(
        modelId=model_id,
        body=json.dumps({"prompt": prompt, "output_format": "png"}),
    )
    images = json.loads(response["body"].read()).get("images", [])
    if not images:
        raise ImageGenerationError(ERROR_NO_IMAGE, "no_image")
    return images[0]


def _generate_with_bedrock(prompt: str, size: int = TARGET_IMAGE_SIZE) -> tuple[str, str]:
    image_region = os.getenv(ENV_IMAGE_REGION, "").strip() or DEFAULT_IMAGE_REGION
    model_id = os.getenv(ENV_IMAGE_MODEL_ID, DEFAULT_IMAGE_MODEL_ID).strip() or DEFAULT_IMAGE_MODEL_ID
    try:
        import boto3
    except Exception:
        raise ImageGenerationError(ERROR_BEDROCK_SDK_MISSING, "sdk_missing", status_code=503)

    candidates = [(model_id, image_region)]
    candidates += [c for c in FALLBACK_IMAGE_MODELS if c not in candidates]
    last_error = None
    tried = []
    for candidate_model, region in candidates:
        try:
            image = _invoke_bedrock_image(boto3, candidate_model, region, prompt)
        except ImageGenerationError:
            raise
        except Exception as exc:
            error_msg = str(exc)
            if "Could not connect to the endpoint URL" in error_msg or "UnrecognizedClientException" in error_msg:
                raise ImageGenerationError(ERROR_CHAT_NOT_CONFIGURED, "bedrock_not_configured") from exc
            error = getattr(exc, "response", None)
            code = error.get("Error", {}).get("Code") if isinstance(error, dict) else None
            last_error = ImageGenerationError(
                ERROR_ASSISTANT_REQUEST_FAILED, code or type(exc).__name__, details=error_msg
            )
            tried.append(f"{candidate_model.split('.', 1)[-1]}@{region}:{code or type(exc).__name__}")
            if code in MODEL_UNAVAILABLE_CODES:
                logger.warning("Bedrock image model %s in %s unavailable (%s); trying the next one", candidate_model, region, code)
                continue
            raise last_error from exc
        return resize_base64_png(image, size), candidate_model
    # Every model failed: report each one, so the cause is visible in the response code.
    last_error.code = ",".join(tried)
    raise last_error


def generate_image(prompt: str, size: int = TARGET_IMAGE_SIZE) -> tuple[str, str]:
    """Generates a square PNG of `size` pixels (512 or 1024) with the
    configured provider (IMAGE_PROVIDER).

    Returns (base64 PNG, model id). Raises ImageGenerationError.
    """
    prompt = prompt[:MAX_PROMPT_LENGTH]
    if size not in ALLOWED_IMAGE_SIZES:
        size = TARGET_IMAGE_SIZE
    provider = (os.getenv(ENV_IMAGE_PROVIDER, DEFAULT_IMAGE_PROVIDER) or DEFAULT_IMAGE_PROVIDER).strip().lower()
    if provider == "openai":
        return _generate_with_openai(prompt, size)
    if provider == "bedrock":
        return _generate_with_bedrock(prompt, size)
    # Cloudflare first; Bedrock is kept as a fallback in case AWS restores access.
    try:
        return _generate_with_cloudflare(prompt, size)
    except ImageGenerationError as cf_error:
        try:
            return _generate_with_bedrock(prompt, size)
        except ImageGenerationError as bedrock_error:
            bedrock_error.code = f"{cf_error.code};{bedrock_error.code}"
            raise bedrock_error


@api_view(["POST"])
@permission_classes([AllowAny])
def image_generate_view(request):
    payload = request.data if isinstance(request.data, dict) else {}
    prompt = (payload.get("prompt") or "").strip()

    if not prompt:
        return Response(
            {"error": ERROR_PROMPT_REQUIRED},
            status=status.HTTP_400_BAD_REQUEST,
        )

    # Optional "size": 512 (default) or 1024, the models' native size.
    try:
        size = int(payload.get("size") or TARGET_IMAGE_SIZE)
    except (TypeError, ValueError):
        size = TARGET_IMAGE_SIZE

    try:
        image_b64, model_id = generate_image(prompt, size)
    except ImageGenerationError as exc:
        error_payload = {"error": exc.message}
        if settings.DEBUG and exc.details:
            error_payload["details"] = exc.details
            error_payload["exceptionType"] = exc.code
        return Response(error_payload, status=exc.status_code)

    return Response(
        {"image": image_b64, "model": model_id},
        status=status.HTTP_200_OK,
    )

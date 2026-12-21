"""Calls to Claude on Amazon Bedrock, with a fallback when a model is gone.

Bedrock retires older models: calls to them fail with
ResourceNotFoundException (or a ValidationException about the model), as
happened to Claude 3 Haiku. The configured model may also not be enabled in
the account. In those cases the call is retried with current models, so the
AI features keep working until BEDROCK_MODEL_ID is updated.
"""

import logging

logger = logging.getLogger(__name__)

# Tried in order after the configured model. Cross-region inference profiles,
# which current Claude models on Bedrock require. Sonnet 4.5 is Legacy (end of
# life 8 April 2027) and stays last only as a safety net until then.
FALLBACK_MODEL_IDS = (
    "us.anthropic.claude-haiku-4-5-20251001-v1:0",
    "global.anthropic.claude-sonnet-5-5",
    "us.anthropic.claude-sonnet-5",
    "us.anthropic.claude-sonnet-4-5-20250929-v1:0",
)

_UNAVAILABLE_CODES = {"ResourceNotFoundException", "AccessDeniedException"}
_UNAVAILABLE_MESSAGES = (
    "end of its life",
    "end of life",
    "legacy",
    "inference profile",
    "on-demand throughput",
    "model identifier is invalid",
)


def _error_code(exc: Exception):
    error = getattr(exc, "response", None)
    if not isinstance(error, dict):
        return None, ""
    details = error.get("Error", {})
    return details.get("Code"), str(details.get("Message", ""))


def model_unavailable(exc: Exception) -> bool:
    """True when the error means this model cannot be used, so another may work."""
    code, message = _error_code(exc)
    if code in _UNAVAILABLE_CODES:
        return True
    if code == "ValidationException":
        lowered = message.lower()
        return any(phrase in lowered for phrase in _UNAVAILABLE_MESSAGES)
    return False


def invoke_claude(bedrock, model_id: str, body: str):
    """invoke_model with model_id, falling back to current models if it is unavailable."""
    candidates = [model_id] + [m for m in FALLBACK_MODEL_IDS if m != model_id]
    last_error = None
    for candidate in candidates:
        try:
            response = bedrock.invoke_model(modelId=candidate, body=body)
        except Exception as exc:
            if not model_unavailable(exc):
                raise
            code, _ = _error_code(exc)
            logger.warning("Bedrock model %s unavailable (%s); trying the next model", candidate, code)
            last_error = exc
            continue
        if candidate != model_id:
            logger.warning(
                "Bedrock model %s is unavailable; answered with %s. Update BEDROCK_MODEL_ID.",
                model_id,
                candidate,
            )
        return response
    raise last_error

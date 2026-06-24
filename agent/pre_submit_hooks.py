from __future__ import annotations

import hashlib
import time
from collections.abc import Callable
from typing import Any

PLUGIN_ACTIONS = {"no_change", "preview", "rewrite", "block", "annotate_only"}


def hash_text(text: str, *, salt: str = "") -> str:
    """Return a stable hash for trace metadata without persisting raw drafts."""
    return hashlib.sha256((salt + text).encode("utf-8")).hexdigest()


def normalize_pre_submit_result(result: Any, *, hook_name: str = "unknown") -> dict[str, Any]:
    """Normalize one plugin pre-submit result into the core decision shape."""
    if not isinstance(result, dict):
        return {"hook": hook_name, "action": "no_change", "metadata": {"invalid_result": True}}

    action = result.get("action")
    if action not in PLUGIN_ACTIONS:
        action = "no_change"

    normalized: dict[str, Any] = {
        "hook": str(result.get("hook") or hook_name),
        "action": action,
        "metadata": result.get("metadata") if isinstance(result.get("metadata"), dict) else {},
    }

    text = result.get("text")
    if isinstance(text, str) and text.strip():
        normalized["text"] = text

    variants = result.get("variants")
    if isinstance(variants, list):
        normalized_variants: list[dict[str, str]] = []
        for variant in variants:
            if not isinstance(variant, dict):
                continue
            variant_id = variant.get("id")
            label = variant.get("label")
            variant_text = variant.get("text")
            if not (
                isinstance(variant_id, str)
                and variant_id.strip()
                and isinstance(label, str)
                and label.strip()
                and isinstance(variant_text, str)
                and variant_text.strip()
            ):
                continue
            normalized_variants.append(
                {"id": variant_id.strip(), "label": label.strip(), "text": variant_text}
            )
        if normalized_variants:
            normalized["variants"] = normalized_variants

    reason = result.get("reason")
    if isinstance(reason, str) and reason.strip():
        normalized["reason"] = reason.strip()

    duration_ms = result.get("duration_ms")
    if isinstance(duration_ms, int | float):
        normalized["duration_ms"] = max(0, int(duration_ms))

    return normalized


def merge_pre_submit_results(
    results: list[dict[str, Any]], *, original_text: str = "", salt: str = ""
) -> dict[str, Any]:
    """Merge plugin decisions into the gateway/Desktop response contract.

    Policy order is intentionally conservative:
    block > preview/rewrite > original.
    """
    hooks = [
        normalize_pre_submit_result(item, hook_name=str(item.get("hook") or "unknown"))
        for item in results
        if isinstance(item, dict)
    ]
    metadata: dict[str, Any] = {
        "original_hash": hash_text(original_text, salt=salt) if original_text else None,
        "selected_variant": "original",
        "hooks": hooks,
    }

    for item in hooks:
        if item["action"] == "block":
            return {
                "action": "block",
                "message": item.get("reason") or "Blocked by pre-submit hook.",
                "metadata": metadata,
            }

    for item in hooks:
        if item["action"] not in {"preview", "rewrite"}:
            continue
        variants = item.get("variants") if isinstance(item.get("variants"), list) else []
        enhanced_text = item.get("text")
        if not enhanced_text and variants:
            enhanced_text = variants[0].get("text")
        if enhanced_text:
            response: dict[str, Any] = {
                "action": "preview" if item["action"] == "preview" else "submit_rewrite",
                "enhancedText": enhanced_text,
                "metadata": {**metadata, "selected_variant": "pending"},
            }
            if variants:
                response["variants"] = variants
            return response

    return {"action": "submit_original", "metadata": metadata}


def timed_call(callback: Callable[..., Any], **kwargs: Any) -> dict[str, Any]:
    """Call a hook callback and add duration metadata to dict-like results."""
    started = time.monotonic()
    raw_result = callback(**kwargs)
    result: dict[str, Any]
    if isinstance(raw_result, dict):
        result = raw_result
    else:
        result = {"action": "no_change"}
    result.setdefault("duration_ms", int((time.monotonic() - started) * 1000))
    return result

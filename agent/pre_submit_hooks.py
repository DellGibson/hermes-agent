"""Normalize and merge generic plugin decisions made before prompt submission.

The module is deliberately pure: it neither logs nor persists plugin payloads.
Callers pass results in plugin registration order, and the first valid review
wins. Later results are inspected only to produce content-free trace counts.
"""

from __future__ import annotations

import re
from typing import Any

_SAFE_IDENTIFIER = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}\Z")
_MAX_PLUGIN_RESULTS = 64
_MAX_REVIEW_VARIANTS = 8
_MAX_KIND_CHARS = 64
_MAX_TITLE_CHARS = 160
_MAX_TEXT_CHARS = 100_000


def _safe_identifier(value: Any) -> str | None:
    if isinstance(value, str) and _SAFE_IDENTIFIER.fullmatch(value):
        return value
    return None


def _safe_trace_identity(result: dict[str, Any]) -> dict[str, str]:
    identity: dict[str, str] = {}
    for key in ("hook", "plugin"):
        value = _safe_identifier(result.get(key))
        if value is not None:
            identity[key] = value
    return identity


def _valid_variants(raw_variants: Any) -> tuple[list[dict[str, str]], int]:
    if not isinstance(raw_variants, list):
        return [], 0

    variants: list[dict[str, str]] = []
    seen_kinds: set[str] = set()
    for raw_variant in raw_variants[:_MAX_REVIEW_VARIANTS]:
        if not isinstance(raw_variant, dict):
            continue
        kind = raw_variant.get("kind")
        title = raw_variant.get("title")
        text = raw_variant.get("text")
        if not isinstance(kind, str) or not kind.strip() or len(kind.strip()) > _MAX_KIND_CHARS:
            continue
        if not isinstance(title, str) or not title.strip() or len(title.strip()) > _MAX_TITLE_CHARS:
            continue
        if not isinstance(text, str) or not text.strip() or len(text) > _MAX_TEXT_CHARS:
            continue
        normalized_kind = kind.strip()
        if normalized_kind in seen_kinds:
            continue
        seen_kinds.add(normalized_kind)
        variants.append(
            {
                "kind": normalized_kind,
                "title": title.strip(),
                "text": text,
            }
        )
    return variants, len(raw_variants)


def _normalize_result(
    result: Any,
    *,
    registration_index: int,
) -> tuple[list[dict[str, str]], dict[str, Any]]:
    trace: dict[str, Any] = {"index": registration_index}

    if result is None:
        trace["status"] = "none"
        return [], trace
    if isinstance(result, BaseException):
        trace["status"] = "exception"
        return [], trace
    if not isinstance(result, dict):
        trace["status"] = "invalid_result"
        return [], trace

    try:
        trace.update(_safe_trace_identity(result))
        decision = result.get("decision")
        if decision == "no_change":
            trace["status"] = "no_change"
            return [], trace
        if decision != "review":
            trace["status"] = "invalid_decision"
            return [], trace

        variants, variant_count = _valid_variants(result.get("variants"))
        trace.update(
            {
                "status": "review" if variants else "empty_review",
                "variant_count": variant_count,
                "valid_variant_count": len(variants),
            }
        )
        return variants, trace
    except Exception:
        # A malformed dict subclass must fail open without exposing its payload.
        return [], {"index": registration_index, "status": "invalid_result"}


def _result_list(results: Any) -> list[Any]:
    if results is None:
        return []
    if isinstance(results, (dict, str, bytes, BaseException)):
        return [results]
    try:
        iterator = iter(results)
    except TypeError:
        return [results]
    bounded: list[Any] = []
    try:
        for _, result in zip(range(_MAX_PLUGIN_RESULTS), iterator):
            bounded.append(result)
    except Exception as exc:
        bounded.append(exc)
    return bounded


def merge_pre_submit_results(
    results: Any,
    *,
    original_text: str,
) -> dict[str, Any]:
    """Merge results in registration order, choosing the first valid review.

    Invalid results and exceptions fail open. The original text always comes
    from ``original_text``; plugin-supplied copies are ignored. Metadata is
    generated locally and contains only statuses, identifiers, counts, lengths,
    and registration indexes.
    """

    candidates = _result_list(results)
    selected_variants: list[dict[str, str]] | None = None
    selected_result_index: int | None = None
    valid_review_count = 0
    trace: list[dict[str, Any]] = []

    for index, result in enumerate(candidates):
        variants, result_trace = _normalize_result(
            result,
            registration_index=index,
        )
        trace.append(result_trace)
        if variants:
            valid_review_count += 1
            if selected_variants is None:
                selected_variants = variants
                selected_result_index = index

    metadata: dict[str, Any] = {
        "original_length": len(original_text),
        "result_count": len(candidates),
        "valid_review_count": valid_review_count,
        "selected_result_index": selected_result_index,
        "trace": trace,
    }
    decision: dict[str, Any] = {
        "decision": "review" if selected_variants is not None else "no_change",
        "original": original_text,
    }
    if selected_variants is not None:
        decision["variants"] = selected_variants
    decision["metadata"] = metadata
    return decision


def normalize_pre_submit_result(
    result: Any,
    *,
    original_text: str,
) -> dict[str, Any]:
    """Normalize one plugin result into the merged decision contract."""

    return merge_pre_submit_results([result], original_text=original_text)


__all__ = ["merge_pre_submit_results", "normalize_pre_submit_result"]

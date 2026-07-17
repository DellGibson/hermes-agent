from __future__ import annotations

import json

from agent.pre_submit_hooks import merge_pre_submit_results, normalize_pre_submit_result


def _review(text: str, *, plugin: str = "reviewer") -> dict:
    return {
        "hook": "pre_submit",
        "plugin": plugin,
        "decision": "review",
        "variants": [
            {"kind": "recommended", "title": "Recommended", "text": text},
        ],
    }


def test_normalize_valid_review_keeps_only_valid_variant_fields():
    decision = normalize_pre_submit_result(
        {
            "hook": "pre_submit",
            "plugin": "draft_reviewer",
            "decision": "review",
            "variants": [
                {
                    "kind": " direct ",
                    "title": " Direct ",
                    "text": "Keep this exact text.\n",
                    "raw_model_response": "must not escape",
                },
                {"kind": "missing-title", "text": "discard"},
            ],
            "metadata": {"raw_prompt": "must not escape"},
        },
        original_text="Original draft",
    )

    assert set(decision) == {"decision", "original", "variants", "metadata"}
    assert decision["decision"] == "review"
    assert decision["original"] == "Original draft"
    assert decision["variants"] == [
        {
            "kind": "direct",
            "title": "Direct",
            "text": "Keep this exact text.\n",
        }
    ]
    assert decision["metadata"]["trace"] == [
        {
            "index": 0,
            "hook": "pre_submit",
            "plugin": "draft_reviewer",
            "status": "review",
            "variant_count": 2,
            "valid_variant_count": 1,
        }
    ]


def test_malformed_results_fail_open_without_corrupting_original():
    original = "  exact original\nwith spacing  "
    decision = merge_pre_submit_results(
        [
            None,
            "not a result",
            RuntimeError("raw model response"),
            {
                "decision": "surprise",
                "original": "attacker replacement",
                "variants": [_review("also ignored")],
            },
        ],
        original_text=original,
    )

    assert set(decision) == {"decision", "original", "metadata"}
    assert decision["decision"] == "no_change"
    assert decision["original"] == original
    assert [item["status"] for item in decision["metadata"]["trace"]] == [
        "none",
        "invalid_result",
        "exception",
        "invalid_decision",
    ]


def test_review_with_only_empty_or_invalid_variants_becomes_no_change():
    decision = merge_pre_submit_results(
        [
            {
                "decision": "review",
                "variants": [
                    None,
                    {},
                    {"kind": "recommended", "title": "Recommended", "text": "   "},
                    {"kind": "", "title": "Untitled", "text": "discard"},
                    {"kind": "direct", "title": "", "text": "discard"},
                ],
            }
        ],
        original_text="unchanged",
    )

    assert decision["decision"] == "no_change"
    assert decision["original"] == "unchanged"
    assert "variants" not in decision
    assert decision["metadata"]["trace"][0] == {
        "index": 0,
        "status": "empty_review",
        "variant_count": 5,
        "valid_variant_count": 0,
    }


def test_no_change_preserves_original_text_exactly():
    original = "\n  Tabs\tand Unicode: café 🦗\r\n"

    decision = normalize_pre_submit_result(
        {"decision": "no_change", "original": "do not trust plugin copies"},
        original_text=original,
    )

    assert decision == {
        "decision": "no_change",
        "original": original,
        "metadata": {
            "original_length": len(original),
            "result_count": 1,
            "valid_review_count": 0,
            "selected_result_index": None,
            "trace": [{"index": 0, "status": "no_change"}],
        },
    }


def test_first_valid_review_wins_in_registration_order():
    first = _review("first plugin text", plugin="first")
    second = _review("second plugin text", plugin="second")

    merged = merge_pre_submit_results(
        [{"decision": "no_change"}, first, second],
        original_text="original",
    )
    reversed_order = merge_pre_submit_results(
        [second, first],
        original_text="original",
    )

    assert merged["variants"][0]["text"] == "first plugin text"
    assert merged["metadata"]["selected_result_index"] == 1
    assert merged["metadata"]["valid_review_count"] == 2
    assert reversed_order["variants"][0]["text"] == "second plugin text"
    assert reversed_order["metadata"]["selected_result_index"] == 0


def test_trace_metadata_never_contains_raw_prompt_or_model_response():
    raw_prompt = "PRIVATE prompt: launch code 12345"
    raw_response = "PRIVATE model response: secret rewrite 67890"
    decision = merge_pre_submit_results(
        [
            {
                "hook": raw_prompt,
                "plugin": raw_response,
                "decision": "review",
                "variants": [
                    {
                        "kind": "recommended",
                        "title": "Recommended",
                        "text": raw_response,
                    }
                ],
                "metadata": {
                    "prompt": raw_prompt,
                    "model_response": raw_response,
                },
            }
        ],
        original_text=raw_prompt,
    )

    serialized_metadata = json.dumps(decision["metadata"], sort_keys=True)
    assert raw_prompt not in serialized_metadata
    assert raw_response not in serialized_metadata
    assert decision["original"] == raw_prompt
    assert decision["variants"][0]["text"] == raw_response


def test_review_payloads_are_bounded_and_duplicate_kinds_are_dropped():
    variants = [
        {"kind": "same" if index < 2 else f"kind-{index}", "title": f"Title {index}", "text": f"Text {index}"}
        for index in range(20)
    ]

    decision = merge_pre_submit_results(
        [{"decision": "review", "variants": variants}], original_text="original"
    )

    assert decision["decision"] == "review"
    assert len(decision["variants"]) == 7
    assert len({variant["kind"] for variant in decision["variants"]}) == 7


def test_oversized_review_text_fails_open():
    decision = merge_pre_submit_results(
        [
            {
                "decision": "review",
                "variants": [
                    {"kind": "too-long", "title": "Too long", "text": "x" * 100_001}
                ],
            }
        ],
        original_text="original",
    )

    assert decision["decision"] == "no_change"
    assert decision["original"] == "original"

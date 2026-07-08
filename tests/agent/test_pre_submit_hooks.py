from __future__ import annotations

from agent.pre_submit_hooks import merge_pre_submit_results, normalize_pre_submit_result


def test_preview_preserves_valid_variants_for_desktop_choice():
    standard_text = "Review the Prompt Assist status. Include verified condition, concerns, and next action."
    technical_text = (
        "Perform a technical gap review of the Prompt Assist / pre-submit hook implementation. "
        "Inspect the resolver, plugin output, Desktop review modal, selected-variant submission path, "
        "config gates, tests, and packaged Desktop state. Return verified evidence, technical gaps, "
        "risks, and the recommended next action."
    )

    merged = merge_pre_submit_results(
        [
            {
                "hook": "prompt_assist",
                "action": "preview",
                "text": standard_text,
                "variants": [
                    {"id": "standard", "label": "Standard enhancement", "text": standard_text},
                    {"id": "technical_gaps", "label": "Technical details + gaps", "text": technical_text},
                    {"id": "bad", "label": "Missing text"},
                ],
            }
        ],
        original_text="rough draft",
    )

    assert merged["action"] == "preview"
    assert merged["enhancedText"] == standard_text
    assert merged["variants"] == [
        {"id": "standard", "label": "Standard enhancement", "text": standard_text},
        {"id": "technical_gaps", "label": "Technical details + gaps", "text": technical_text},
    ]
    assert merged["variants"][1]["text"] != merged["enhancedText"]
    assert "selected-variant submission path" in merged["variants"][1]["text"]
    assert merged["metadata"]["selected_variant"] == "pending"


def test_rewrite_maps_to_submit_rewrite():
    merged = merge_pre_submit_results(
        [{"hook": "prompt_assist", "action": "rewrite", "text": "clearer prompt"}],
        original_text="rough draft",
    )

    assert merged["action"] == "submit_rewrite"
    assert merged["enhancedText"] == "clearer prompt"


def test_invalid_plugin_result_fails_open_to_original():
    normalized = normalize_pre_submit_result({"hook": "x", "action": "surprise"})
    merged = merge_pre_submit_results([normalized], original_text="rough draft")

    assert normalized["action"] == "no_change"
    assert merged["action"] == "submit_original"

from agent.pre_submit_hooks import merge_pre_submit_results, normalize_pre_submit_result


def test_normalize_unknown_result_becomes_no_change():
    decision = normalize_pre_submit_result({"nonsense": True}, hook_name="bad")

    assert decision["action"] == "no_change"
    assert decision["hook"] == "bad"


def test_block_beats_preview():
    merged = merge_pre_submit_results(
        [
            {"hook": "prompt_assist", "action": "preview", "text": "better"},
            {"hook": "pii_guard", "action": "block", "reason": "contains private token"},
        ]
    )

    assert merged["action"] == "block"
    assert merged["message"] == "contains private token"


def test_preview_beats_no_change():
    merged = merge_pre_submit_results(
        [
            {"hook": "noop", "action": "no_change"},
            {"hook": "prompt_assist", "action": "preview", "text": "cleaner"},
        ]
    )

    assert merged["action"] == "preview"
    assert merged["enhancedText"] == "cleaner"


def test_no_change_maps_to_submit_original():
    merged = merge_pre_submit_results([{"hook": "noop", "action": "no_change"}])

    assert merged["action"] == "submit_original"
    assert "enhancedText" not in merged


def test_hash_omitted_when_original_text_empty():
    merged = merge_pre_submit_results([])

    assert merged["metadata"]["original_hash"] is None


def test_rewrite_maps_to_submit_rewrite():
    merged = merge_pre_submit_results(
        [{"hook": "trusted_normalizer", "action": "rewrite", "text": "normalized"}]
    )

    assert merged["action"] == "submit_rewrite"
    assert merged["enhancedText"] == "normalized"
    assert merged["metadata"]["selected_variant"] == "pending"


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
        original_text="rough",
    )

    assert merged["action"] == "preview"
    assert merged["enhancedText"] == standard_text
    assert merged["variants"] == [
        {"id": "standard", "label": "Standard enhancement", "text": standard_text},
        {"id": "technical_gaps", "label": "Technical details + gaps", "text": technical_text},
    ]
    assert merged["variants"][1]["text"] != merged["enhancedText"]
    assert "technical gap review" in merged["variants"][1]["text"]
    assert "selected-variant submission path" in merged["variants"][1]["text"]
    assert merged["metadata"]["selected_variant"] == "pending"

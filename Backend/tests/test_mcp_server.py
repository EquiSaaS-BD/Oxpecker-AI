"""
Unit tests for the production-wired Oxpecker MCP Server Suite.
"""
from __future__ import annotations

import pytest

from app.mcp.server import oxpecker_mcp


def test_query_dghs_clinical_guidelines_real_match():
    """Verify Dengue-like Bangla & English symptoms resolve through ClinicalAIEngine."""
    res = oxpecker_mcp.query_dghs_clinical_guidelines(
        ["তীব্র জ্বর", "মাথা ব্যথা", "চোখের পেছনে ব্যথা", "joint pain"]
    )
    assert res["has_clinical_match"] is True
    assert res["matched_condition"] is not None
    assert res["confidence_score"] > 0.0
    assert len(res["primary_symptoms_matched"]) >= 2


def test_query_dghs_clinical_guidelines_no_match():
    """Verify empty or non-symptom inputs never fabricate a condition."""
    empty_res = oxpecker_mcp.query_dghs_clinical_guidelines([])
    assert empty_res["has_clinical_match"] is False
    assert empty_res["matched_condition"] is None

    non_sym = oxpecker_mcp.query_dghs_clinical_guidelines(["hello how are you"])
    assert non_sym["has_clinical_match"] is False
    assert non_sym["matched_condition"] is None


def test_allocate_hospital_bed_news2_thresholds():
    """Verify Royal College of Physicians NEWS2 clinical escalation thresholds."""
    routine = oxpecker_mcp.allocate_hospital_bed("dhaka-central", "General Ward", 0)
    assert routine["clinical_risk"] == "LOW"
    assert routine["triage_urgency"] == "ROUTINE"
    assert routine["recommended_ward"] == "General Ward"

    low_med = oxpecker_mcp.allocate_hospital_bed("dhaka-central", "Cardiology Ward", 3)
    assert low_med["clinical_risk"] == "LOW"
    assert low_med["triage_urgency"] == "LOW_MEDIUM"
    assert low_med["recommended_ward"] == "Cardiology Ward"

    urgent = oxpecker_mcp.allocate_hospital_bed("dhaka-central", "General Ward", 5)
    assert urgent["clinical_risk"] == "MEDIUM"
    assert urgent["triage_urgency"] == "URGENT"
    assert urgent["recommended_ward"] == "HDU / High-Dependency"

    emergency = oxpecker_mcp.allocate_hospital_bed("dhaka-central", "General Ward", 8)
    assert emergency["clinical_risk"] == "HIGH"
    assert emergency["triage_urgency"] == "EMERGENCY"
    assert emergency["recommended_ward"] == "ICU / Resuscitation"


def test_allocate_hospital_bed_invalid_inputs():
    """Verify invalid NEWS2 scores and blank hospital IDs raise ValueError."""
    with pytest.raises(ValueError):
        oxpecker_mcp.allocate_hospital_bed("dhaka-central", "General Ward", -1)
    with pytest.raises(ValueError):
        oxpecker_mcp.allocate_hospital_bed("dhaka-central", "General Ward", 21)
    with pytest.raises(ValueError):
        oxpecker_mcp.allocate_hospital_bed("", "General Ward", 2)


def test_verify_health_pass_validation_and_lookup():
    """Verify HealthPass ID validation and honest DB-session behavior without fabrication."""
    invalid = oxpecker_mcp.verify_health_pass("bad-id")
    assert invalid["status"] == "invalid_format"
    assert invalid["format_valid"] is False

    valid_no_db = oxpecker_mcp.verify_health_pass("hp-2026-8841")
    assert valid_no_db["status"] == "lookup_requires_db_session"
    assert valid_no_db["health_id"] == "HP-2026-8841"
    assert valid_no_db["format_valid"] is True
    assert "blood_group" not in valid_no_db

    valid_with_db = oxpecker_mcp.verify_health_pass(
        "HP-2026-8841",
        db_records={"HP-2026-8841": {"blood_group": "O+", "patient_name": "Rahim Uddin"}},
    )
    assert valid_with_db["status"] == "verified"
    assert valid_with_db["blood_group"] == "O+"


def test_analyze_prescription_image_modes():
    """Verify OCR text extraction, vision delegation, and input validation."""
    ocr_res = oxpecker_mcp.analyze_prescription_image(
        "https://oxpecker.equisaas-bd.com/rx.png",
        ocr_text="Rx\nTab Napa Extra 500mg 1+0+1\nCap Seclo 20mg 1+0+1\nFollow up in 7 days",
    )
    assert ocr_res["status"] == "parsed_from_ocr_text"
    assert ocr_res["line_count"] == 2
    assert ocr_res["requires_manual_verification"] is True

    delegated = oxpecker_mcp.analyze_prescription_image("https://oxpecker.equisaas-bd.com/rx.png")
    assert delegated["status"] == "delegated_to_vision_pipeline"
    assert delegated["requires_vision_inference"] is True

    with pytest.raises(ValueError):
        oxpecker_mcp.analyze_prescription_image("", ocr_text="")


def test_sync_offline_edge_device_real_counts():
    """Verify edge sync reports true loaded clinical corpus counts."""
    status = oxpecker_mcp.sync_offline_edge_device("rural-clinic-sylhet-01")
    assert status["clinic_id"] == "rural-clinic-sylhet-01"
    assert status["verified_cases_loaded"] == 9600
    assert status["unique_diseases_loaded"] == 150
    assert status["deterministic_matcher_ready"] is True
    assert status["sync_status"] in {"ready_neural_and_deterministic", "ready_deterministic_rag"}

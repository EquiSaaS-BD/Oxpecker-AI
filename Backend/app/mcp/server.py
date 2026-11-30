"""
Oxpecker AI - Model Context Protocol (MCP) Server Suite
Production MCP Server wired to real ClinicalAIEngine, NEWS2 clinical triage rules,
HealthPass format/DB validation, prescription OCR delegation, and edge asset inspection.
"""

from __future__ import annotations

import re
from typing import Any, Dict, List, Optional

from app.ai.clinical_engine import DEFAULT_MODEL_PATH, clinical_engine

HEALTH_ID_PATTERN = re.compile(r"^((HP-\d{4}-\d{4,6})|(OX-[A-Z0-9\-]{4,20}))$")
DOSAGE_LINE_PATTERN = re.compile(r"(\b[01]\+[01]\+[01]\b|\b\d+(?:\.\d+)?\s*(?:mg|ml|mcg|g)\b)", re.IGNORECASE)


class OxpeckerMCPSuite:
    """
    Unified MCP Server Suite for Oxpecker AI on Microsoft Azure:
    1. verify_health_pass — Health ID format check & optional DB-backed HealthPass resolution
    2. allocate_hospital_bed — Royal College of Physicians NEWS2 clinical bed/monitoring triage
    3. query_dghs_clinical_guidelines — Real ClinicalAIEngine (150 diseases / 9,600 cases) evaluation
    4. analyze_prescription_image — Real OCR text extraction or delegation to vision pipeline
    5. sync_offline_edge_device — Real inspection of local DGHS corpus & GGUF model state
    """

    def __init__(self) -> None:
        self.version = "1.3.0"
        self.host = "azure-app-service"

    def verify_health_pass(
        self,
        health_id: str,
        db_records: Optional[Dict[str, Dict[str, Any]]] = None,
    ) -> Dict[str, Any]:
        """Validate Health ID format and resolve from supplied database records without fabrication."""
        norm_id = (health_id or "").strip().upper()
        if not HEALTH_ID_PATTERN.match(norm_id):
            return {
                "status": "invalid_format",
                "health_id": norm_id,
                "format_valid": False,
            }

        if db_records is not None and norm_id in db_records:
            return {
                "status": "verified",
                "health_id": norm_id,
                "format_valid": True,
                **db_records[norm_id],
            }

        return {
            "status": "lookup_requires_db_session",
            "health_id": norm_id,
            "format_valid": True,
            "lookup_endpoint": f"/api/v1/healthpass/lookup/{norm_id}",
        }

    def allocate_hospital_bed(
        self,
        hospital_id: str,
        ward_type: str,
        news2_score: int,
    ) -> Dict[str, Any]:
        """Apply Royal College of Physicians NEWS2 clinical triage rules for bed & monitoring level."""
        clean_hospital_id = (hospital_id or "").strip()
        if not clean_hospital_id:
            raise ValueError("hospital_id must be a non-empty string")
        if not isinstance(news2_score, int) or isinstance(news2_score, bool) or not (0 <= news2_score <= 20):
            raise ValueError("news2_score must be an integer between 0 and 20")

        default_ward = (ward_type or "").strip() or "General Ward"

        if news2_score >= 7:
            clinical_risk = "HIGH"
            triage_urgency = "EMERGENCY"
            recommended_ward = "ICU / Resuscitation"
            monitoring_frequency = "Continuous vital signs + immediate senior clinical assessment"
        elif news2_score >= 5:
            clinical_risk = "MEDIUM"
            triage_urgency = "URGENT"
            recommended_ward = "HDU / High-Dependency"
            monitoring_frequency = "Minimum 1-hourly vital signs + urgent clinician review"
        elif news2_score >= 1:
            clinical_risk = "LOW"
            triage_urgency = "LOW_MEDIUM"
            recommended_ward = default_ward
            monitoring_frequency = "Minimum 4-6 hourly vital signs"
        else:
            clinical_risk = "LOW"
            triage_urgency = "ROUTINE"
            recommended_ward = (ward_type or "").strip() or "OPD / General Ward"
            monitoring_frequency = "Minimum 12-hourly routine observation"

        sanitized_hosp = re.sub(r"[^A-Z0-9]", "", clean_hospital_id.upper())[:8] or "HOSP"
        return {
            "hospital_id": clean_hospital_id,
            "news2_score": news2_score,
            "clinical_risk": clinical_risk,
            "triage_urgency": triage_urgency,
            "recommended_ward": recommended_ward,
            "monitoring_frequency": monitoring_frequency,
            "reference_code": f"NEWS2-{sanitized_hosp}-S{news2_score}",
        }

    def query_dghs_clinical_guidelines(
        self,
        symptoms: List[str],
        category: Optional[str] = "symptoms",
    ) -> Dict[str, Any]:
        """Evaluate reported symptoms against the live ClinicalAIEngine DGHS 150-disease dataset."""
        query = ", ".join(s.strip() for s in (symptoms or []) if isinstance(s, str) and s.strip())
        diag = clinical_engine.diagnose(query, category=category)
        return {
            "engine": diag.get("engine", "Oxpecker-Clinical-DGHS-150"),
            "has_clinical_match": bool(diag.get("has_clinical_match", False)),
            "matched_condition": diag.get("condition"),
            "category": diag.get("category"),
            "triage_urgency": diag.get("triage_urgency", "ROUTINE"),
            "confidence_score": diag.get("confidence_score", 0.0),
            "clinical_protocol_ref": diag.get("clinical_protocol"),
            "primary_symptoms_matched": diag.get("primary_symptoms_matched", []),
            "advice": diag.get("advice"),
            "red_flags": diag.get("red_flags", []),
        }

    def analyze_prescription_image(
        self,
        image_url: str,
        ocr_text: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Parse dosage lines from provided OCR text or delegate cleanly to the vision pipeline."""
        clean_url = (image_url or "").strip()
        clean_ocr = (ocr_text or "").strip()

        if clean_ocr:
            extracted_lines = [
                line.strip()
                for line in clean_ocr.splitlines()
                if line.strip() and DOSAGE_LINE_PATTERN.search(line)
            ]
            return {
                "status": "parsed_from_ocr_text",
                "extracted_lines": extracted_lines,
                "line_count": len(extracted_lines),
                "requires_manual_verification": True,
                "pipeline_endpoint": "/api/ai/analyze-prescription",
            }

        if not clean_url or not (
            clean_url.startswith("http://")
            or clean_url.startswith("https://")
            or clean_url.startswith("data:image/")
        ):
            raise ValueError("A valid http(s) or data:image/ URL, or non-empty ocr_text, is required")

        return {
            "status": "delegated_to_vision_pipeline",
            "image_url": clean_url,
            "pipeline_endpoint": "/api/ai/analyze-prescription",
            "requires_vision_inference": True,
        }

    def sync_offline_edge_device(
        self,
        clinic_id: str,
        model_quant: str = "4bit-gguf",
    ) -> Dict[str, Any]:
        """Report genuine local ClinicalAIEngine corpus counts and GGUF model availability."""
        clean_clinic = (clinic_id or "").strip()
        if not clean_clinic:
            raise ValueError("clinic_id must be a non-empty string")

        verified_cases = len(clinical_engine.diseases_data)
        unique_diseases = len(clinical_engine.unique_diseases)
        otc_entries = len(clinical_engine.otc_medicines)
        gguf_present = DEFAULT_MODEL_PATH.exists()
        neural_loaded = bool(clinical_engine.model_loaded)
        matcher_ready = unique_diseases > 0

        return {
            "sync_status": "ready_neural_and_deterministic" if neural_loaded else "ready_deterministic_rag",
            "clinic_id": clean_clinic,
            "requested_quant": model_quant,
            "verified_cases_loaded": verified_cases,
            "unique_diseases_loaded": unique_diseases,
            "otc_entries_loaded": otc_entries,
            "gguf_file_present": gguf_present,
            "neural_model_loaded": neural_loaded,
            "deterministic_matcher_ready": matcher_ready,
        }


# Global Instance
oxpecker_mcp = OxpeckerMCPSuite()

if __name__ == "__main__":
    print(f"Oxpecker AI MCP Suite v{oxpecker_mcp.version} initialized on Microsoft Azure.")

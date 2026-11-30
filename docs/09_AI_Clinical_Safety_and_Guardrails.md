# 09. AI Clinical Safety & Guardrails — Oxpecker AI

---

## 1. Clinical Decision Support (CDS) Architecture

All prescription safety checks run deterministically in `Frontend/src/lib/clinical-safety.ts` via `checkPrescriptionSafety(medicines, knownAllergies, chronicConditions, patientProfile)` and return bilingual (`En` / `Bn`) alerts classified into `SAFE`, `CAUTION`, `HIGH_RISK`, or `CRITICAL`.

### 1.1 Five-Layer Deterministic Safety Pipeline
1. **Duplicate Therapy Detection (`DUPLICATE_THERAPY`):** Groups prescribed brands by `generic_name` to prevent accidental cumulative overdosing (e.g., two Paracetamol brands).
2. **Pairwise Drug-Drug Interactions (`CLINICAL_DDI_RULES`):** Checks active generics against high-severity interaction pairs (`CONTRAINDICATED`, `MAJOR`, `MODERATE`).
3. **Allergy Cross-Reactivity (`ALLERGY_CROSS_REACTIVITY` -> `ALLERGY_WARNING`):** Cross-checks documented patient allergies (e.g., Penicillin, Sulfa, NSAIDs) against structural drug triggers.
4. **Special Population & Organ Contraindications (`PatientSafetyProfile` + `chronicConditions`):**
   - **Pregnancy / Lactation (`isPregnant` / `isLactating`):** Flags Statins (`atorvastatin`, `rosuvastatin`, `simvastatin`, `pitavastatin`), ARBs/ACEi (`losartan`, `valsartan`, `enalapril`, `ramipril`, etc.), `valproate`, `isotretinoin`, `warfarin`, `methotrexate`, fluoroquinolones, and tetracyclines as `CONTRAINDICATED`.
   - **Pediatric (`ageYears < 16`):** Flags `aspirin` (Reye's syndrome hazard) and fluoroquinolones/tetracyclines (cartilage/dental hazard) as `CONTRAINDICATED`.
   - **Renal Impairment / CKD (`egfr < 45`):** Flags systemic NSAIDs (`ketorolac`, `diclofenac`, `ibuprofen`, `naproxen`, `aceclofenac`, `indomethacin`, `etoricoxib`) as `CONTRAINDICATED` and `metformin` as `MAJOR` (lactic acidosis hazard).
   - **Hepatic Impairment (`hepaticImpairment`):** Flags hepatotoxic statins/antifungals/valproate and high-dose `paracetamol` as `MAJOR` with `<= 2g/day` ceiling guidance.
5. **Verified Medicine Matching (`prescription-intelligence.ts`):** Uses strict brand/strength/dosage-form matching and returns `NOT_FOUND` or `PRICE_UNAVAILABLE` instead of fabricating medicines or prices.

---

## 2. Conversational AI Guardrails (`Frontend/src/app/api/ai/chat/route.ts`)

| Guardrail | Enforcement Mechanism |
| :--- | :--- |
| **Strict Medical Boundary** | System prompt Rule 6 restricts answers strictly to health, medicine, pharmacology, symptoms, lab reports, nutrition, first-aid, doctors, and hospitals; refuses coding/politics/general off-topic prompts. |
| **Controlled-Substance & Autonomous Prescribing Ban** | System prompt Rule 7 forbids autonomous prescribing of narcotics/opioids (`morphine`, `pethidine`, `fentanyl`, `tramadol`), benzodiazepines (`clonazepam`, `diazepam`, `alprazolam`), systemic corticosteroids, or restricted antibiotics without stating that a registered BMDC physician's in-person prescription is mandatory under DGDA rules. |
| **Red-Flag Emergency Escalation** | Both `clinical-engine.ts` and System Prompt Rule 7 instruct immediate escalation to **National Emergency 999** or **Shastho Batayon 16263** at the top of the response for chest pain, stroke signs, severe dyspnea, anaphylaxis, hemorrhage, or suicidal crisis. |
| **RAG Grounding** | Grounded against 21,714+ local DGDA medicines, 1,711 monographs, clinical corpus, and FastAPI clinical engine (`/api/v1/clinical-ai/diagnose`). |
| **Rate Limiting** | `30 requests/minute/IP` enforced on both `/api/ai/chat` and `/api/ai/diagnose`. |

---

## 3. Input → Processing → Output Workflow & Model Selection Rationale

Oxpecker AI uses a **Deterministic-First, LLM-Second** architecture: mathematical thresholds, legal safety boundaries, and drug pricing lookups execute in verified TypeScript/Python code, while generative models are strictly scoped to bilingual communication, contextual synthesis, and OCR extraction.

```text
[Patient / Clinician Input] (Bangla / Banglish / English text, Voice Audio, Rx/Lab Image or PDF)
        │
        ▼
[Stage 1: Deterministic Ingestion & Safety Gates]
  • File Signature & Size Guard (15 MB cap, JPEG/PNG/WEBP/PDF magic bytes)
  • Sliding-Window Rate Limiter (rate-limit.ts)
  • Immediate Red-Flag Override (ai-safety-guard.ts + emergency-detector.ts -> 999 / 16263)
        │
        ▼
[Stage 2: Grounded Computation & Retrieval]
  • Lab Flagging: lab-report-engine.ts (Bengali digit norm, mmol/L↔mg/dL, CKD-EPI eGFR, printed-range priority)
  • Clinical CDS: clinical-safety.ts (Duplicate, DDI, Allergy cross-reactivity, Pregnancy/Pediatric/Renal/Hepatic)
  • Drug Pricing: prescription-intelligence.ts (Exact integer paisa math on 21,714+ DGDA SKUs)
  • Clinical RAG: Backend ClinicalAIEngine (150 Bangladesh diseases, 9,600 verified cases, WHO/DGHS guidelines)
        │
        ▼
[Stage 3: 6-Tier Resilient AI Synthesis & Post-Output Sanitization]
  • Multi-provider SSE stream + validateAndSanitizeAiOutput() stripping diagnostic overreach & unmeasured % claims
  • Clinician HITL Loop ("ডাক্তার যাচাই করেছেন") + mandatory Bengali disclaimer
```

### Model & Engine Selection Logic (`Frontend/src/app/api/ai/chat/route.ts` & `Backend/app/ai/clinical_engine.py`)

| Tier / Component | Model / Engine | Selection Rationale | Failure / Uncertainty Behavior |
| :--- | :--- | :--- | :--- |
| **Deterministic Core** | Pure TypeScript (`lab-report-engine.ts`, `clinical-safety.ts`, `prescription-intelligence.ts`) | Eliminates LLM arithmetic, unit-conversion, and contraindication hallucinations (`0%` stochastic variance) | Never guesses unprinted values; returns explicit `NOT_FOUND` or `PRICE_UNAVAILABLE` |
| **Local Clinical Engine** | `ClinicalAIEngine` (`Backend/app/ai/clinical_engine.py` + optional 4-bit GGUF) | Bilingual `SYMPTOM_MAP` + 9,600 verified Bangladesh clinical cases grounded in DGHS/WHO protocols | Returns `has_clinical_match: false` rather than diagnosing on non-symptom chat |
| **Tier 1 (Primary Cloud)** | Nebius (`nvidia/Llama-3.1-Nemotron-70B-Instruct-HF`) | Strong instruction-following and contextual clinical reasoning resistance to prompt drift | Automatic millisecond failover to Tier 2 on timeout/error |
| **Tier 2 (Enterprise Cloud)** | Microsoft Azure OpenAI (`gpt-5-mini`, `reasoning_effort: low`) | Enterprise Azure region co-location, low latency, and reliable bilingual Bengali medical explanation | Automatic failover to Tier 3 |
| **Tiers 3–5 (Resilience)** | OpenAI (`gpt-4o-mini`) → Groq (`llama-3.3-70b-versatile`) → Google Gemini (`gemini-2.0-flash`) | Multi-vendor redundancy across independent AI clouds prevents single-provider outages | Automatic sequential failover |
| **Tier 6 (Offline-Safe)** | Deterministic Medical RAG Synthesizer (`medical-rag.ts`) + `Oxpecker-Offline-Safe-Fallback` | Guarantees continued triage & medicine guidance without external LLM availability; vision pipeline refuses image fabrication when offline (`422` safety gate) | Advises clear retake / manual entry / licensed doctor review |

---

## 4. AI Explainability & Human-in-the-Loop (HITL) Verification

Every automated health output in Oxpecker AI exposes auditable evidence rather than a black-box verdict:

1. **Parameter-Level Reasoning (`"কেন এই ফলাফল"`):** In `/reports` and `/demo`, every flagged biomarker displays the patient's extracted numeric value alongside the exact reference interval (prioritizing lab-printed ranges over catalog defaults), unit normalization formula (`mmol/L` vs `mg/dL`), and CKD-EPI eGFR annotation.
2. **Evidence-Linked Drug & Condition Grounding:** Chat and prescription outputs link directly to verified DGDA brand/generic records (`/medicines/[id]`), display exact paisa-level price comparisons, and label uncertain OCR extractions as `manualReviewRequired: true` or `NEEDS_MANUAL_VERIFICATION`.
3. **Clinician Verification Loop (`"ডাক্তার যাচাই করেছেন"`):** Registered BMDC physicians review AI-generated lab summaries in the review queue, stamp a visible `"ডাক্তার যাচাই করেছেন"` verification badge, and preserve the immutable AI-vs-doctor edit audit trail.
4. **Automated Post-Generation Sanitization (`validateAndSanitizeAiOutput`):** Every generated summary passes through regex/semantic guardrails that strip definitive diagnostic claims (`"আপনার রোগ X হয়েছে"`) and unmeasured confidence percentages, recording any violation to `FlaggedAiOutputRecord` for engineering audit.

---

## 5. Bias Mitigation & Clinical Fairness Safeguards

Clinical AI models trained predominantly on high-income English datasets systematically underperform on South Asian populations, low-literacy patients, and non-standard regional presentations. Oxpecker AI addresses five concrete bias vectors:

| Bias Vector | Potential Harm | Mitigation Implemented in Codebase |
| :--- | :--- | :--- |
| **Linguistic & Literacy Bias** | Patients describing symptoms in rural Bengali dialects, colloquial Banglish, or speech being misclassified or excluded | Bilingual `SYMPTOM_MAP` (Bangla + English symptom tokens in `clinical_engine.py`), Bengali numeral normalization (`০–৯` in `lab-report-engine.ts`), and voice-to-text input (`AssemblyAI` / `/api/ai/transcribe`) enabling hands-free access for elderly and low-literacy citizens |
| **Sex, Maternal & Age Bias** | Adult male lab cutoffs misflagging women, pregnant patients, or children | Sex-stratified hemoglobin ranges (`male` vs `female` in `lab-report-engine.ts`), dedicated `isPregnant` / `isLactating` teratogen blocks (Statins, ARBs, ACEi, Valproate, Isotretinoin, Warfarin, Methotrexate), and pediatric `< 16 yrs` rules (Aspirin Reye's hazard, Fluoroquinolones) |
| **Comorbidity & Organ Bias** | Standard dosing guidelines harming CKD or liver-disease patients | Explicit renal threshold checks (`eGFR < 45` flagging systemic NSAIDs as `CONTRAINDICATED` and Metformin as `MAJOR`) and hepatic impairment rules (`paracetamol <= 2g/day` ceiling) in `clinical-safety.ts` |
| **Socioeconomic & Rural Infrastructure Bias** | Systems requiring fiber internet, latest iPhones, or expensive branded drugs excluding rural citizens | Air-gapped `YUNET1:` offline ER QR (`< 50 ms`, zero internet), compressed `< 400 KB` UI assets for 3G networks, and DGDA generic alternative comparator surfacing affordable bioequivalent medicines |
| **Hallucination & Tone Overreach Bias** | Overconfident AI prose causing delayed emergency care or unsafe self-medication | Mandatory `999` red-flag override banner (`checkRedFlagOverride`), non-diagnostic disclaimer (`MANDATORY_BENGALI_DISCLAIMER`), and strict `422` vision rejection (`Oxpecker-Offline-Safe-Fallback`) on unreadable/non-medical images |

---

## 6. Ethical AI Compliance, Data Privacy & Measurable Impact KPIs

### 6.1 Responsible Data Governance
- **Consent-Gated Data Flows:** Medical document uploads reject explicit non-consent (`consent=false` → HTTP `400`), specialist directory routing records `patientConsent: true` + `consentTimestamp`, and patient report share links expire automatically after **24 hours**.
- **Zero-PHI Foundation Model Training Policy:** Oxpecker AI uses inference-only API calls and local deterministic matching; patient health records and encrypted `MedicalDocument` uploads are never exported to train third-party public foundation models.
- **Encryption, Isolation & Auditability:** Uploaded PHI images/PDFs and OCR analyses are encrypted at rest with **AES-256-GCM** (`medical-document-server.ts`), tenant-isolated via indexed `organizationId` columns, and tracked in immutable `AuditLog` rows (`EMERGENCY_LOOKUP`, `QR_SCAN`, `BMDC_VERIFY`).
- **Right to Data Portability:** Patients and clinics can export records as standard **HL7 FHIR R4 Bundles** (`Patient` + `MedicationStatement` with WHO ATC codes) via `Frontend/src/lib/dghs-fhir.ts`.

### 6.2 Measurable Real-World Impact Framework
To maintain full engineering integrity, Oxpecker AI strictly distinguishes **Verified System Benchmarks** (measured in repository tests/builds) from **Target Clinical Pilot KPIs** (instrumentation metrics designed for hospital pilot evaluation):

| Category | Metric | Measured / Target Value | Evidence / Measurement Mechanism |
| :--- | :--- | :--- | :--- |
| **Verified Benchmark** | Air-Gapped ER QR Decode & HMAC Verify | `< 50 ms` (zero internet) | Synchronous `decodeOfflineQRPayload()` in `healthpass-offline-qr.ts` |
| **Verified Benchmark** | Clinical Safety Rule Coverage | 5 deterministic layers (DDI, Duplicate, Allergy, Pregnancy/Pediatric, Renal/Hepatic) | `clinical-safety.ts` + `production-hardening.test.ts` |
| **Verified Benchmark** | Prescription Price Catalog Grounding | `21,714+` DGDA medicines, integer paisa arithmetic | `prescription-intelligence.ts` (`10-medicine Rx priced in < 100 ms`) |
| **Verified Benchmark** | Clinical Corpus & Language Coverage | `150` diseases / `9,600` cases + `1,711` monographs (`Bn`/`En`) | `oxpecker_150_diseases_verified_dataset.json` + `clinical_engine.py` |
| **Target Pilot KPI** | Out-of-Pocket Generic Savings per Rx | Measurable BDT savings surfaced per scanned prescription | Computed live via `savingsBdt` field on `POST /api/prescriptions` |
| **Target Pilot KPI** | Emergency Critical History Retrieval Time | `< 5 sec` via `YUNET1:` QR / Health ID vs manual paper intake | Timed via `AuditLog` (`EMERGENCY_LOOKUP`, `QR_SCAN`) timestamps |
| **Target Pilot KPI** | Prescription Contraindication Intercept Rate | High-severity DDI/organ alerts caught prior to finalization | Tracked live via `ddiAlertsCount` on `Prescription` records |

# 🏥 Oxpecker AI — National Digital Healthcare & Clinical Intelligence Platform

> A centralized, bilingual (**Bengali + Banglish + English**) digital healthcare infrastructure connecting **Patients**, **Doctors**, **Diagnostic Labs**, **Hospitals**, **Clinical Assistants**, and **Emergency Responders** across Bangladesh and global diaspora communities.

Oxpecker AI solves fragmented medical records, illegible handwritten prescriptions, unchecked drug-drug interactions, opaque medicine pricing, and zero-connectivity emergency blind spots. By combining a **deterministic-first clinical safety engine**, **air-gapped cryptographic HealthPass QR (`YUNET1:`)**, **HL7 FHIR R4 interoperability**, and a **6-tier AI inference failover pipeline** on **Microsoft Azure**, Oxpecker AI delivers reliable clinical guidance rather than unguarded LLM guesswork.

---

## ⚡ CloudCamp Judge Quick-Start (Zero Setup Required)

| Access Channel | URL / Command | What Judges Can Verify Immediately |
| :--- | :--- | :--- |
| **Live Production Portal** | https://oxpecker.equisaas-bd.com/ | Full multi-role portal hosted on Microsoft Azure (`oxpecker-web` + `oxpecker-api`) |
| **60-Second Zero-Login Demo** | https://oxpecker.equisaas-bd.com/demo | Seeded Health ID **`HP-2026-8841`**, 1-click deterministic Lab Report Analyzer, `"কেন এই ফলাফল"` reasoning, `"ডাক্তার যাচাই করেছেন"` HITL badge, longitudinal HbA1c chart, and specialist routing |
| **Air-Gapped Emergency QR Reader** | https://oxpecker.equisaas-bd.com/emergency-reader | Zero-internet client-side FIPS 180-4 SHA-256 + HMAC-SHA256 verification (`< 50 ms`) with tamper rejection |
| **Unified Business Model (Public)** | https://oxpecker.equisaas-bd.com/business-model | Patients `৳0` Free Forever • 10% Partner Commission (+ Software, AI & White-Label) • Verified Blue Badge • Visit/Click Ads • Worldwide Readiness |
| **Enterprise Docs & Governance** | [docs/README.md](./docs/README.md) | 15 engineering, business model, clinical safety, ethical AI, FHIR compliance, and NRB scalability documents (`01`–`15`) |
| **Global & NRB Contributor Guide** | [CONTRIBUTING.md](./CONTRIBUTING.md) | Onboarding guide for NRB clinicians, AI safety researchers, and global open-source builders |

### Judge Login Credentials (`https://oxpecker.equisaas-bd.com/login`)
All 5 role portals can be tested directly using the seeded accounts below (universal judge password: **`Oxpecker@2026`** or each role's dedicated password):

| Role | Email | Role Password | Universal Password | Portal Destination |
| :--- | :--- | :--- | :--- | :--- |
| **Patient** | `patient@oxpecker.ai` | `patient123` | `Oxpecker@2026` | `/dashboard`, `/health-card`, `/reports`, `/chat` |
| **Doctor** | `doctor@oxpecker.ai` | `doctor123` | `Oxpecker@2026` | `/doctor/dashboard`, Smart Rx Pad |
| **Hospital** | `hospital@oxpecker.ai` | `hospital123` | `Oxpecker@2026` | `/hospital/dashboard` (HMS, Beds, LIS Diagnostics) |
| **Assistant** | `assistant@oxpecker.ai` | `assistant123` | `Oxpecker@2026` | `/assistant` (Front-desk queue & TV monitor) |
| **Admin** | `admin@oxpecker.ai` | `admin123` | `Oxpecker@2026` | `/admin/dashboard` (Telemetry & approvals) |

---

## 🏗️ Production System Architecture (Microsoft Azure)

Oxpecker AI runs as a dual-service full-stack architecture on **Microsoft Azure Web Apps** (`oxpecker-web` + `oxpecker-api`), guarded by Edge RBAC and deterministic clinical pipelines:

```mermaid
flowchart TD
    Client["Client Web App & Mobile Browser (Bn / En / Voice)"] --> AzureWeb["Microsoft Azure Web App: oxpecker-web<br/>(Next.js 15 Standalone + Edge Middleware RBAC)"]

    AzureWeb -->|Session Verify: HMAC-SHA256 Cookie| Routes["Next.js App Router & /api/* Route Handlers"]
    Routes -->|Prisma ORM (organizationId Multi-Tenant)| PG[("PostgreSQL (Supabase Managed)")]
    Routes -->|AES-256-GCM Encrypted PHI| Vault["Medical Document Vault + Supabase Storage"]
    Routes -->|Zero-Internet Signature Verify| QR["YUNET1: Offline Emergency QR (FIPS 180-4 SHA-256)"]
    Routes -->|Standards Export| FHIR["HL7 FHIR R4 + WHO ATC Bundle Engine"]

    Routes -->|Deterministic Pre/Post Safety| Safety["Deterministic Core:<br/>lab-report-engine.ts | clinical-safety.ts | ai-safety-guard.ts"]
    Routes -->|Clinical ML & Biometrics /api/v1/*| AzureAPI["Microsoft Azure Web App: oxpecker-api<br/>(Python FastAPI + ClinicalAIEngine 150 Diseases / 9,600 Cases)"]
    AzureAPI -->|Optional Edge Neural| GGUF["Local 4-bit GGUF Model / MCP Suite"]
    AzureAPI -->|ER Face Match| Bio["Biometric Cosine Similarity Engine"]

    Routes -->|6-Tier AI Inference Failover| AI["Tier 1: Nebius (Llama-3.1-Nemotron-70B)<br/>Tier 2: Azure OpenAI (gpt-5-mini)<br/>Tier 3: OpenAI (gpt-4o-mini)<br/>Tier 4: Groq (llama-3.3-70b-versatile)<br/>Tier 5: Google Gemini (gemini-2.0-flash)<br/>Tier 6: Deterministic Medical RAG Fallback"]
```

---

## 🧠 Input → Processing → Output & Deterministic-First Clinical Safety

Unlike generic LLM wrappers that ask a language model to guess lab flags or drug interactions, Oxpecker AI separates **deterministic clinical computation** from **probabilistic language synthesis**:

1. **Input Layer (`Frontend/src/lib/medical-document-server.ts`, `/api/ai/chat`, `/api/reports/analyze`):**
   - Accepts multilingual symptom text (Bangla, Banglish, English), voice transcripts (`AssemblyAI`), lab report uploads (`JPG`/`PNG`/`WEBP`/`PDF`, 15 MB cap with magic-byte verification), and prescription images.
2. **Deterministic Safety & Extraction Core (`Frontend/src/lib/`):**
   - **Lab Reference Engine (`lab-report-engine.ts`):** Normalizes Bengali digits (`১, ২, ৩`) and dual units (`mg/dL` & `mmol/L`), computes CKD-EPI eGFR, prioritizes lab-printed ranges, and assigns `স্বাভাবিক` / `কম` / `বেশি` flags in pure TypeScript.
   - **5-Layer Clinical Safety (`clinical-safety.ts`):** Checks duplicate generics, pairwise Drug-Drug Interactions (`CLINICAL_DDI_RULES`), allergy cross-reactivity, and population/organ contraindications (`isPregnant`/`isLactating`, pediatric `<16 yrs`, renal `eGFR < 45`, hepatic impairment).
   - **Verified Drug Catalog (`prescription-intelligence.ts`):** Matches 21,714+ DGDA medicines and returns `NOT_FOUND` or `PRICE_UNAVAILABLE` rather than fabricating brands or prices.
   - **Emergency Red-Flag Override (`ai-safety-guard.ts`):** Critical vitals/values (e.g., `Hb < 7.0`, `Glucose < 54 or > 400 mg/dL`, chest pain, stroke signs) trigger an immediate **National Emergency `999`** / **Shastho Batayon `16263`** banner before AI prose.
3. **Explainable Output & Human-in-the-Loop Review:**
   - Every lab parameter exposes **"কেন এই ফলাফল"** (numeric value vs. exact reference interval), mandatory non-diagnostic Bengali disclaimers (`validateAndSanitizeAiOutput`), and clinician verification (**"ডাক্তার যাচাই করেছেন"** badge with preserved AI edit history).

For deep dives into model selection rationale, AI explainability, 5-vector bias mitigation, ethical governance, and NRB scalability, see:
- [09. AI Clinical Safety, Explainability, Bias Mitigation & Ethical AI](./docs/09_AI_Clinical_Safety_and_Guardrails.md)
- [15. Scalability Architecture & NRB / Global Builder Collaboration](./docs/15_Scalability_and_NRB_Collaboration.md)

---

## 🔄 User Registration & RBAC Flow

```mermaid
sequenceDiagram
    actor U as User
    participant F as Frontend
    participant A as Edge Auth Guard (middleware.ts)
    participant DB as PostgreSQL (Prisma + Supabase)
    participant SA as Super Admin

    U->>F: Submits Registration Form
    F->>DB: Creates Profile + HMAC-SHA256 HttpOnly Cookie

    alt is Patient
        DB-->>F: status: 'active'
        F->>A: Redirect to /chat or /dashboard
        A-->>U: Grants Access
    else is Doctor/Hospital/Assistant
        DB-->>F: status: 'pending'
        F->>A: Redirect to Role Dashboard
        A-->>U: Shows 'Pending Approval Modal'

        SA->>DB: Reviews BMDC / Facility & Updates status to 'active'
        U->>F: Refreshes Page
        A-->>U: Grants Full Portal Access
    end
```

## 🚨 Emergency Lookup Flow (Hospital & ER Responders)

```mermaid
sequenceDiagram
    actor H as Hospital Admin / ER Clinician
    participant M as Emergency Reader / Modal
    participant API as POST or GET /api/emergency/patient
    participant DB as PostgreSQL + AuditLog

    H->>M: Scans YUNET1: QR or Enters Health ID / NID
    Note over M: If offline, decodes YUNET1: QR locally in <50ms via HMAC-SHA256
    M->>API: Requests online clinical profile (sanitized allowlist query)
    API->>API: Validates Requestor Role (Blocks unauthorized Patient tokens)

    alt Unauthorized Role
        API-->>M: 403 Forbidden
        M-->>H: Access Denied Error
    else Authorized Hospital / Doctor / Break-Glass Emergency Card
        API->>DB: Fetch Vitals, Blood Group, Allergies + Write AuditLog
        DB-->>API: Returns Critical Emergency Profile
        API-->>M: 200 OK + Emergency Profile
        M-->>H: Displays Allergies, Medications & Contacts
    end
```

## 🗄️ Entity Relationship Diagram (Core Multi-Tenant Schema)

```mermaid
erDiagram
    ORGANIZATION ||--o{ PROFILE : scopes
    PROFILE ||--o{ PRESCRIPTION : writes
    PROFILE ||--o{ APPOINTMENT : manages
    PROFILE ||--o{ HOSPITAL_BED : owns

    PATIENT ||--o{ PRESCRIPTION : receives
    PATIENT ||--o{ APPOINTMENT : books
    PATIENT ||--o| HOSPITAL_BED : occupies

    ORGANIZATION {
        string id PK
        string slug
        string type "hospital | clinic | chamber"
    }

    PROFILE {
        uuid id PK
        string role "patient | doctor | hospital | assistant | admin"
        string organizationId FK
        string status "active | pending"
        string email
    }

    PATIENT {
        uuid id PK
        string mrn "Health ID (e.g. HP-2026-8841)"
        string blood_group
        jsonb allergies
    }

    PRESCRIPTION {
        uuid id PK
        uuid patient_id FK
        uuid doctor_id FK
        jsonb medicines
    }

    HOSPITAL_BED {
        uuid id PK
        uuid hospital_id FK
        uuid patient_id FK
        string status "available | occupied"
    }
```

---

## 🔬 Lab Report Analyzer (Bengali-First) & Multi-Tenant B2B Healthcare SaaS

- **Deterministic Reference-Range Engine:** Code assigns flags (`স্বাভাবিক` / `কম` / `বেশি`) across CBC, HbA1c, FBS/RBS (`mg/dL` & `mmol/L`), Lipid Profile, Creatinine + CKD-EPI eGFR, LFT, TSH, Vitamin D, and Urine R/E—never delegated to LLMs. Lab-printed reference ranges take precedence when available.
- **Hard AI Safety Guardrails:** Critical values/symptoms trigger an emergency `999` override banner first; definitive diagnosis phrases or unmeasured accuracy percentages are rejected/sanitized and logged.
- **Longitudinal Trends & Doctor Review Loop:** Compare repeated tests (e.g., `HbA1c` across dates), generate 24-hour expiring share links, and let registered doctors verify summaries with `"ডাক্তার যাচাই করেছেন"` badges while keeping full edit history.
- **Multi-Tenant Partner Ecosystem & Unified Business Model ([`/business-model`](https://oxpecker.equisaas-bd.com/business-model) | [docs/14](./docs/14_Business_Model_and_Global_Readiness.md)):**
  - **Patients:** Always **`৳0` Free** (Digital Health ID, Bengali AI, Prescription Scanner, Doctor Directory; zero patient surcharges).
  - **Primary Partner Revenue — 10% Commission:** Hospitals, diagnostic labs, and doctors pay `10%` on Oxpecker-referred payments and receive **Patient Flow + Management Software + Platform AI + White-Label License** (plus assistive Doctor Report Analyzer).
  - **Optional Verified Blue Badge Subscription:** Proposed `৳499–999/month` for doctors (higher custom tier for clinics/hospitals); strict rule: **Subscription + BMDC Verification = Blue Badge** (never sold unverified).
  - **Optional Visit & Click-Based Ads (CPC / CPV):** Geo (District/Upazila) + specialty targeting (Boost `৳500–1,000/week` proposed -> PPC/CPV at scale); mandatory `"Sponsored / বিজ্ঞাপন"` label & verified partners only.
  - **Worldwide Readiness & Honesty Notice:** Country-agnostic core ready for global localization; current revenue = `৳0`; 90-day free pilot (`20 clinics, 100 professionals`) is a rollout plan, not claimed traction.

---

## 🩺 MedGemma Report Intelligence — Dual-AI Architecture (Azure + Kaggle GPU)

![MedGemma 1.5 4B](https://img.shields.io/badge/MedGemma_1.5-4B-4285F4?style=flat-square&logo=google&logoColor=white)
![Kaggle GPU](https://img.shields.io/badge/GPU-Kaggle_T4_x2-20BEFF?style=flat-square&logo=kaggle&logoColor=white)
![Azure](https://img.shields.io/badge/Platform-Microsoft_Azure-0078D4?style=flat-square&logo=microsoftazure&logoColor=white)
![Chat](https://img.shields.io/badge/Chat-Azure_OpenAI_GPT--5_mini-412991?style=flat-square&logo=openai&logoColor=white)
![Status](https://img.shields.io/badge/Status-Integration_in_Progress-F2A93B?style=flat-square)

The Lab Report Analyzer runs on a **dual-AI architecture**. Day-to-day Bengali conversation stays on **Azure OpenAI GPT-5-mini** — always on, fluent in Bengali. Medical report understanding is delegated to **Google MedGemma 1.5 (4B)**, an open medical vision-language model, served as a separate inference service on a **free Kaggle GPU (T4 x2)**. The Oxpecker backend on Microsoft Azure calls the MedGemma service over a secure HTTPS tunnel — so the platform needs **no GPU on Azure**, and each model does the job it is best at.

```mermaid
flowchart LR
    A[Patient uploads lab report photo] --> B[Oxpecker Backend - Microsoft Azure]
    B -->|HTTPS - Cloudflare Tunnel| C[MedGemma 1.5 4B - Kaggle GPU T4 x2]
    C -->|Structured JSON - values, flags, urgency| B
    B --> D[Deterministic Safety Layer - reference ranges, 999 override]
    D --> E[Saved to Digital Health ID]
    E --> F[Patient view in simple Bengali + Doctor Directory referral]
```

| Layer | Runs On | Responsibility |
|---|---|---|
| Bengali Chat Assistant | Azure OpenAI GPT-5-mini (Azure for Students) | Patient conversation, health questions, follow-ups in natural Bengali |
| Report Understanding | MedGemma 1.5 4B (Kaggle GPU, FP16) | Reads the report image, extracts every test value with its printed reference range, flags abnormality, urgency and the suggested specialist |
| Deterministic Safety Layer | Oxpecker Backend (Azure) | Code-verified reference-range flags, critical-value `999` emergency override, rejection of diagnosis claims — this layer always has the final word over raw model output |
| Platform | Oxpecker App + API (Azure) | Health ID storage, longitudinal history, doctor directory referral, partner workflows |

**What the MedGemma service returns** (`POST /analyze` → JSON):

```json
{
  "tests": [
    { "name": "Haemoglobin", "value": "9.2", "unit": "g/dL", "reference_range": "13-17", "flag": "low" }
  ],
  "explanation_bn": "সহজ বাংলায় সামগ্রিক ব্যাখ্যা (রোগ নির্ণয় নয়)",
  "urgency": "soon",
  "suggested_specialist": "Medicine"
}
```

**Deployment facts:**

- **Model:** `google/medgemma-1.5-4b-it` (Hugging Face, Health AI Developer Foundations terms), loaded in **FP16** — Kaggle T4 GPUs do not support BF16.
- **Serving:** FastAPI (`POST /analyze`, `GET /health`) inside a Kaggle notebook, exposed through a **Cloudflare Tunnel**; the Azure backend reads the base URL from `MEDGEMMA_API_URL`.
- **Session model:** Kaggle sessions run up to 12 hours on a ~30 GPU-hours/week free quota; the tunnel URL is per-session and is refreshed in the backend config when a session starts.
- **Failure isolation:** If the MedGemma service is offline, chat and every other Oxpecker feature keep working — only report analysis shows an honest unavailable state.
- **Assistive only:** MedGemma output is preliminary decision support, **never a diagnosis**; the deterministic guardrails above validate every result before a patient sees it.

> **Status:** Integration in progress — the MedGemma Kaggle service (notebook, API, tunnel) is built and being connected to the Azure backend; the live end-to-end demo is scheduled for the **International AI Builders Congress 2026 (26 Dec 2026)**. This badge will flip to **Live** once the production session is running.

---

## 🧪 Run Automated Tests & Verification Gates

### Frontend (`Frontend/`)
```powershell
cd Frontend
npx prisma generate
npx tsc --noEmit
npm test
npm run lint
npm run build
```

### Backend (`Backend/`)
```powershell
cd Backend
python -m pytest -v
```

*(Both test suites run automatically as mandatory CI gates in [`.github/workflows/azure-deploy.yml`](./.github/workflows/azure-deploy.yml) before deploying to Microsoft Azure.)*

### ⚡ 60-Second Judge Demo Route
Open **`https://oxpecker.equisaas-bd.com/demo`** (publicly accessible without login gates) or navigate from `/reports`:
1. Inspect the seeded Health ID **`HP-2026-8841`** and click **"১-ক্লিক ডেমো ল্যাব রিপোর্ট বিশ্লেষণ"**.
2. Review deterministic green/amber/red flags, **"কেন এই ফলাফল"**, Bengali explanations, and multi-visit HbA1c trend charts.
3. Toggle **"ডাক্তার যাচাই করুন"** to stamp `"ডাক্তার যাচাই করেছেন"` with preserved AI edit history.
4. Click **"কোন ডাক্তার দেখাবেন"** to open filtered Bangladesh specialists (`/doctors?specialty=Endocrinology`) and submit a consent-gated consultation request.

---
*Built securely for citizens in Bangladesh and NRB families worldwide.*

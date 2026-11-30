# 15. Scalability Architecture & NRB / Global Builder Collaboration — Oxpecker AI

---

## 1. Cloud-Native Production Topology (Microsoft Azure)

Oxpecker AI is deployed as a modular, decoupled full-stack system on **Microsoft Azure App Service**, backed by automated CI/CD quality gates in [`.github/workflows/azure-deploy.yml`](../.github/workflows/azure-deploy.yml):

| Service | Runtime & Hosting | Responsibilities | Scaling Characteristic |
| :--- | :--- | :--- | :--- |
| **`oxpecker-web`** | Next.js 15 (`output: 'standalone'`) on Azure Web App (Node 22.x) | SSR/CSR App Router portals, Edge RBAC (`middleware.ts`), authenticated `/api/*` gateway, AES-256-GCM vault, deterministic clinical/lab engines | Stateless HTTP runtime; scales horizontally behind Azure load balancer |
| **`oxpecker-api`** | Python FastAPI (`uvicorn`/`gunicorn`) on Azure Web App (Python 3.11+) | `ClinicalAIEngine` (`150` diseases / `9,600` cases + optional GGUF), Biometric cosine face-match (`face_recognition.py`), Oxpecker MCP tool suite | Stateless worker pool; CPU/memory scalable per clinical workload |
| **Data & Auth Layer** | Managed PostgreSQL (Prisma ORM) + Supabase Auth & Storage | Shared-schema multi-tenant persistence (`organizationId`), `AuditLog`, encrypted `MedicalDocument` store | Connection-pooled relational store + S3-compatible object storage |
| **6-Tier AI Mesh** | Nebius (`Nemotron-70B`) → Azure OpenAI (`gpt-5-mini`) → OpenAI → Groq → Gemini → Deterministic RAG | High-availability streaming inference with sub-second cross-provider failover | Zero single-provider quota or outage bottleneck |

---

## 2. Modularity, Multi-Tenancy & Horizontal Scaling Roadmap

### 2.1 Implemented Multi-Tenancy & Resilience
- **Indexed Shared-Schema Multi-Tenancy:** Every core clinical and operational model (`User`, `HealthPassCard`, `AuditLog`, `AutomationEvent`, `HmsBooking`, `HmsAdmission`, `HmsBill`, `Patient`, `Prescription`, `MedicalDocument`, `Doctor`, `Hospital`, `Appointment`) carries an indexed `organizationId` bound to the signed `oxpecker_session` cookie.
- **Database Timeout Guards (`withDbTimeout`):** API handlers enforce bounded DB wait times and degrade cleanly to baseline/catalog responses rather than cascading 504 timeouts across hospital portals.
- **3G Rural Bandwidth Optimization:** Compressed static media (`< 400 KB`), `compress: true`, aggressive immutable static caching in `next.config.ts`, and synchronous client-side `YUNET1:` QR verification (`< 50 ms`, zero network dependency).

### 2.2 Honest Infrastructure Roadmap (`10K → 1M+ Users`)
In single-instance or pilot deployments, sliding-window rate limiting (`Frontend/src/lib/rate-limit.ts`) and sandbox SaaS workspace telemetry (`Frontend/src/lib/saas-platform.ts`) use process-local `globalThis` memory maps. Scaling to multi-instance Azure autoscale follows four concrete steps:
1. **Distributed State Migration:** Move `rate-limit.ts` counters and shared tenant cache to **Azure Cache for Redis** (wiring into the existing `Backend/app/core/redis.py` module) so rate-limit state is consistent across all `oxpecker-web` replicas.
2. **PostgreSQL Read Replicas & PgBouncer:** Route read-heavy directory queries (`/api/doctors/search`, `/api/medicines/search`, `/api/hospitals/search`) to regional read replicas while reserving primary connections for clinical writes (`Prescription`, `HmsAdmission`, `AuditLog`).
3. **Edge Caching & CDN:** Place **Azure Front Door** in front of static bundles, `public/images/*`, and OpenAPI specs with WAF protection.
4. **Automated Load & Soak Verification:** Run `k6` / `Locust` synthetic soak tests targeting `p95 < 300 ms` on deterministic endpoints (`/api/reports/analyze`, `/api/emergency/patient`) before hospital network rollouts.

---

## 3. International Standards Alignment

| Standard | Implementation in Codebase | Global Portability Benefit |
| :--- | :--- | :--- |
| **HL7 FHIR R4 (`Patient`, `MedicationStatement`)** | `Frontend/src/lib/dghs-fhir.ts` (`generateDGHSFHIRBundle()`) | Enables immediate EHR exchange with NHS, US, EU, and South Asian hospital systems alongside DGHS SHR compliance |
| **WHO ATC Drug Classification** | `Frontend/src/lib/dghs-atc-data.ts` (`http://www.whocc.no/atc`) | Maps local Bangladeshi brands (`Napa`, `Seclo`, etc.) to globally recognized Anatomical Therapeutic Chemical codes |
| **OpenAPI 3.1** | `GET /api/saas/workspace?openapi=1` | Machine-readable partner & LIS/HIS integration contract |
| **FIPS 180-4 SHA-256 & RFC 2104 HMAC-SHA256** | `Frontend/src/lib/healthpass-offline-qr.ts` | Zero-dependency, standards-compliant offline cryptographic emergency records (`YUNET1:`) |
| **AES-256-GCM Authenticated Encryption** | `Frontend/src/lib/medical-document-server.ts` | Industry-standard PHI encryption at rest (`iv || authTag || ciphertext`) |

---

## 4. NRB (Non-Resident Bangladeshi) & Global Builder Collaboration Framework

More than **10 million Non-Resident Bangladeshis (NRBs)** live across the UK, North America, Europe, Australia, and the Middle East—many acting as the primary financial and healthcare caregivers for aging parents in Bangladesh—while thousands of Bangladeshi diaspora physicians, cloud architects, and AI researchers work globally. Oxpecker AI turns this diaspora network into an active force multiplier across **three structured pillars**:

### Pillar 1: NRB Family Care & Cross-Border Clinical Bridge
- **Problem:** NRB children abroad struggle to interpret photographed Bengali/English prescriptions or blurred diagnostic lab sheets sent via messaging apps by elderly parents in Dhaka or rural districts.
- **Solution Built into Oxpecker AI:**
  - **24-Hour Consent-Gated Share Links & Longitudinal Timelines (`/reports`, `/patient/profile?mrn=HP-2026-8841`):** Parents or local caregivers generate expiring, consent-verified lab summaries showing deterministic flags (`Normal / Low / High`) and multi-visit `HbA1c` / lipid / creatinine trends in both **English** (for NRB family members or overseas doctors) and **Bengali** (for the patient).
  - **HL7 FHIR R4 Portability (`dghs-fhir.ts`):** When an NRB patient or parent seeks a second opinion abroad or brings records to an overseas clinic, medication history exports in standard WHO ATC + HL7 FHIR R4 JSON format.

### Pillar 2: NRB Physician & Clinical Advisory Network
- **Problem:** Local primary care doctors face heavy OPD volume, while NRB specialists in the NHS (UK), US medical centers, and global institutions want structured ways to mentor, validate clinical guidelines, and audit AI safety without relocating full-time.
- **Solution Built into Oxpecker AI:**
  - **Doctor Verification & Review Loop (`"ডাক্তার যাচাই করেছেন"`):** Accredited clinicians can audit AI-generated Bengali lab explanations, verify clinical appropriateness, and maintain transparent edit histories.
  - **Clinical Corpus Peer Review (`Backend/app/ai/data/oxpecker_150_diseases_verified_dataset.json` & `Frontend/src/lib/clinical-safety.ts`):** NRB clinicians collaborate via GitHub pull requests (governed by [CONTRIBUTING.md](../CONTRIBUTING.md)) to expand DDI pairs, maternal/renal dosing rules, and specialty routing mappings.

### Pillar 3: Global Builder & Open-Source Integration Ecosystem
- **Modular Architecture for Global Contributors:**
  - **Plug-in Drug Catalogs:** `prescription-intelligence.ts` separates generic/brand schema matching from the DGDA dataset, allowing global builders to plug in regional formularies (India CDSCO, UK BNF/dm+d mappings, WHO Essential Medicines List).
  - **Multi-Language RAG & Reference Ranges:** `lab-report-engine.ts` and `clinical_engine.py`'s `SYMPTOM_MAP` are structured as declarative tables, enabling rapid community localization into Hindi, Urdu, Arabic, or Bahasa without rewriting safety logic.
  - **MCP Tool Compatibility (`Backend/app/mcp/server.py`):** Exposes standardized Model Context Protocol workflows (`verify_health_pass`, `allocate_hospital_bed`, `query_dghs_clinical_guidelines`) for interoperable agentic healthcare tooling.

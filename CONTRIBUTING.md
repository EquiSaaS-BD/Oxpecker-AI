# Contributing to Oxpecker AI (NRB Clinicians, AI Safety Researchers & Global Builders)

Welcome! **Oxpecker AI** is built as an open, safety-first digital healthcare infrastructure for Bangladesh and emerging markets worldwide. We actively welcome **Non-Resident Bangladeshi (NRB)** clinicians, diaspora engineers, AI safety researchers, and global open-source builders.

---

## 1. Ways Global & NRB Contributors Can Help

| Contributor Track | What You Can Contribute | Key Repository Files |
| :--- | :--- | :--- |
| **Clinical & NRB Physicians** | Peer-review DDI rules, pregnancy/pediatric/CKD contraindications, symptom-to-specialty routing, and Bangla medical explanations | `Frontend/src/lib/clinical-safety.ts`, `Frontend/src/lib/lab-report-engine.ts`, `Backend/app/ai/clinical_engine.py` |
| **Regional & Global Localization** | Add regional symptom maps (e.g., regional Bangla dialects, South Asian / MENA languages), WHO ATC codes, or national drug formularies | `Backend/app/ai/clinical_engine.py` (`SYMPTOM_MAP`), `Frontend/src/lib/dghs-atc-data.ts`, `Frontend/src/lib/dghs-fhir.ts` |
| **AI Safety & Evaluation** | Improve anti-hallucination guardrails, red-flag emergency triggers, prompt-injection resilience, and bias auditing tests | `Frontend/src/lib/ai-safety-guard.ts`, `Frontend/src/lib/vision-engine.ts`, `Frontend/src/lib/__tests__/` |
| **Cloud & Scalability Engineers** | Advance Redis distributed rate limiting (`Backend/app/core/redis.py`), PostgreSQL indexing, load testing, and accessibility (`a11y`) | `Frontend/src/lib/rate-limit.ts`, `Backend/app/mcp/server.py`, `.github/workflows/azure-deploy.yml` |

---

## 2. Local Development Setup

### Prerequisites
- **Node.js 22.x** & `npm`
- **Python 3.11+** & `pip`

### Frontend (`Frontend/`)
```powershell
cd Frontend
npm install --legacy-peer-deps
npx prisma generate
npm run dev
```

### Backend (`Backend/`)
```powershell
cd Backend
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

---

## 3. Mandatory Clinical Safety & Quality Gates (PR Checklist)

Because Oxpecker AI handles health guidance and emergency workflows, **every pull request** must satisfy these engineering rules:

1. **Deterministic Safety First:** Never delegate reference-range flagging (`normal`/`low`/`high`), eGFR calculations, drug-drug interactions, or `999` emergency overrides to non-deterministic LLM prompts. Implement rules deterministically in TypeScript or Python with unit tests.
2. **Never Fabricate Medical Data:** When OCR confidence is low, cloud vision is unavailable, or a medicine is unpriced, return explicit structured fallback states (`NEEDS_MANUAL_VERIFICATION`, `PRICE_UNAVAILABLE`, `422` non-medical rejection)—never synthetic guesses.
3. **Preserve Multi-Tenant & RBAC Boundaries:** Ensure API handlers enforce `requireSessionUser()` and scope queries by `organizationId`.
4. **Run All Automated Checks Locally Before Opening a PR:**
   ```powershell
   # Frontend
   cd Frontend
   npx prisma generate
   npx tsc --noEmit
   npm test
   npm run lint

   # Backend
   cd ..\Backend
   python -m pytest -v
   ```

---

## 4. Submitting Changes
1. Fork or branch from `main` using a descriptive branch name (e.g., `feat/ckd-renal-dosing-rules` or `fix/bn-dialect-symptom-map`).
2. Add corresponding tests under `Frontend/src/lib/__tests__/` or `Backend/tests/`.
3. Reference the relevant specification in [`docs/README.md`](./docs/README.md) in your PR description.

Thank you for helping build safe, accessible digital health infrastructure with global builders and the NRB community!

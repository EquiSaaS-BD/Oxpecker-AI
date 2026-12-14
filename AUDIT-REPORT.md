# Oxpecker AI — Full Project Audit Report

Audit branch: `audit/full-fix` (based on local `main`, commit `a4c0c138`)
Audit date: 2026-12-15 (Asia/Dhaka)
Status: Follow-up fixes are on `audit/full-fix`; important owner actions and production acceptance checks remain open and are listed below. This is not a complete end-to-end production sign-off.

## System snapshot

- Repository: Next.js 15.5.20 in `Frontend/`, FastAPI in `Backend/`, Prisma/PostgreSQL plus a separate SQLAlchemy backend.
- Source inventory: 108 frontend `page.tsx` files, 61 Next route handlers, 13 backend API Python modules.
- Azure resources (read only): `oxpecker-web` and `oxpecker-api` are Running in `rg-oxpecker-prod`.
- Azure app-setting presence was queried by name only; values were not read or printed. Web: `DATABASE_URL`, `MEDICAL_DOCUMENT_ENCRYPTION_KEY`, `GEMINI_API_KEY`, Azure Speech key/region, voice flags, API URL, and Supabase variables are set; `AUTH_SESSION_SECRET` and `SECRET_KEY` are not set. API: `DATABASE_URL`, `SECRET_KEY`, and `ENVIRONMENT` are set after this audit's security setting update. No values were inspected.
- Local audit worktree has no `.env`/`.env.local` and no `DATABASE_URL`; therefore local DB-backed end-to-end flows cannot be run.
- Live checks: web `/` 200; web `/api/health` 200 and reported DB `connected`; API `/health` 200 after the app setting update. `/api/v1/health/ready` returned 404 because the new readiness endpoint is only on the unmerged branch. Unauthenticated `/api/appointments` returned 401. Unauthenticated `/api/patient/360` on the previously served build returned 200; response body was not read. API App Service state is Running.
- Served build commit is not exposed by either health endpoint, so the deployed commit could not be confirmed.

## Phase 0 verification results

### Follow-up verification on 2026-12-15

- `npx tsc --noEmit`: passed after the DB-only HealthPass, signed QR, biometric honesty, and real doctor-directory changes.
- `npm run lint`: passed with no warnings/errors after the follow-up changes.
- `npm test`: all nine configured suites passed (RBAC 69, prescription 22, production hardening 10, hub integration 7, Neurapex/SaaS 7, pairing 3, enterprise 11, Google OAuth 3, session sync 4). Expected Prisma errors are printed by tests that explicitly exercise missing-DB behavior; the local worktree has no `DATABASE_URL`, so these runs are not proof of live DB writes.
- `npm run build`: passed; Prisma Client generated and Next.js compiled all routes, generated 141 static pages, and emitted the route table. The existing edge-runtime static-generation warning remains.
- No frontend/browser capture or authenticated DB transaction was run. Do not interpret a green build as proof of a real HealthPass, QR scan, biometric verification, or appointment row.

- Initial `npm ci --legacy-peer-deps` reported 34 advisories (14 moderate, 17 high, 3 critical). After dependency overrides and lockfile updates, `npm audit --audit-level=moderate` reports **0 vulnerabilities**.
- `npx tsc --noEmit`: **passed** after the voice metadata Prisma JSON type fix (`44eb5fd`).
- `npm run lint`: **passed with 0 warnings and 0 errors** after fixing the profile effect dependency (`d0af947`).
- `npm test`: **all nine configured suites passed** (RBAC 69, prescription 22, production hardening 10, hub integration 7, Neurapex/SaaS 7, pairing 3, enterprise 11, Google OAuth 3, session sync 4). Some tests log expected Prisma failures because `DATABASE_URL` is absent; this is not proof of database writes.
- Backend `python -m pytest -q`: **21 passed**, with two dependency deprecation warnings (Starlette multipart import and Pydantic class-based Config).
- `npm run build`: **passed**, all 143 static pages generated and route table emitted. Explicit workspace tracing root removed the prior parent-lockfile warning. Next still notes edge runtime disables static generation for affected pages.
- Production UI screenshots, all 108-route browser clickthrough, 360/390 mobile+dark-mode checks, signup/login, real booking, and voice/TTS round-trip were not completed: no test account was supplied, local DB is unset, and a full test booking would write to production data. Do not treat these as passes.

## Findings

### Critical

1. **Credential committed in reachable history (validity unverified). OWNER ACTION: verify rotation and provider usage.** Confirmed key-shaped material was found in historical `Backend/Api Key Stacker/Api key.txt:16`, `Backend/app/api/chat.py:10`, and an earlier `Frontend/src/app/api/ai/chat/route.ts:660` (commits `8020750`, `e414746`, `e481cc6`). The key file is absent at current `main` HEAD, but the history remains reachable from `main` and the already-pushed voice branch. Values are deliberately omitted. The owner previously reported rotating the exposed key; this could not be independently verified. Check provider usage and ensure the rotated key is configured in Azure. History cleanup requires coordinated history rewrite; no rewrite has been done.

2. **Unauthenticated role escalation through session sync. FIXED in `7e91486`.** Session sync now requires a signed cookie or verified Supabase bearer identity, checks the requested email against it, and takes clinical roles only from the Prisma user record. Client-provided role/name/IDs are ignored and the sync response no longer exposes the signed bearer token in JSON. Evidence: `Frontend/src/lib/__tests__/server-auth-session-sync.test.ts` 4/4 passed; full typecheck and lint pass.

3. **Known seeded demo credentials are accepted by production login code. FIXED in `a40c5d3` (wiring follow-up `6c5de95`).** Seeded identity/password sign-in is now gated behind `ENABLE_DEMO_ACCOUNTS=true` outside production; production always rejects seeded logins and seeded users are not auto-provisioned. The login UI no longer sends a profile/hash from browser localStorage; the API rejects legacy `localProfile` payloads. Evidence: `phase1-phase2-enterprise.test.ts` 11/11 passed; targeted ESLint passed. Test output still includes Prisma missing-DATABASE_URL errors in unrelated test cases; no DB-backed login was run.

4. **Patient 360 permitted unauthenticated identifier lookup and demo fallback. FIXED in `d516f5e`.** `patient/360` now returns 401 without session, 403 for patient cross-record selectors, 404 for no DB record, and 503 for DB errors. `getPatient360Timeline` no longer selects the first seeded patient, merges seeded appointment/prescription/lab data, or falls back to memory after DB failure. Evidence: production-hardening checks include anonymous 401 + cross-record 403; hub integration expects honest DB unavailability when not configured (`b04d617`). No authenticated live DB access was tested.

5. **Emergency patient lookup had anonymous identity and demo-record fallback. FIXED in `7990100`.** Endpoint now requires doctor/hospital/admin session, a specific 10–500 character access reason, writes the database audit row before disclosure, and queries only organization-scoped Prisma `HealthPassCard` records. All seeded-card and Supabase-failure fallbacks are removed. Evidence: `phase1-phase2-enterprise.test.ts` 11/11 passed, including anonymous 401 and patient 403. DB-backed clinician lookup was not tested because the audit worktree has no DB URL.

6. **Azure backend ran with development environment mode. CONFIG FIXED; deploy verification pending.** Azure was missing `ENVIRONMENT`; `Backend/app/core/config.py:15-18` defaults to `development`, and `Backend/app/api/v1/auth.py` uses it to decide whether auth cookies get `Secure`. Set it with `az webapp config appsettings set --resource-group rg-oxpecker-prod --name oxpecker-api --settings ENVIRONMENT=production`. Evidence: Azure CLI returns only the setting name `ENVIRONMENT`, App Service state is Running, and `/health` returns 200 after the change. Verify auth-cookie `Secure` attributes after the updated backend is deployed; the new readiness endpoint currently returns 404 on the old live build.

**Additional critical findings (confirmed):**

- **Google OAuth check was an unauthenticated account-takeover endpoint. FIXED in `d95c587`.** The API now verifies the Google bearer token and verified email through Google userinfo before account lookup, rate-limits attempts, removes the JSON bearer token, and does not cache the response. Evidence: `google-oauth.test.ts` 3/3 passed; targeted ESLint passed. Live provider sign-in remains unverified without a test account.
- **Password login accepted a caller-supplied local profile and seeded shared passwords. FIXED in `a40c5d3` and `6c5de95`.** Login no longer sends browser profile hashes; the API rejects local-profile sign-in. Seeded identities are reserved and demo login is available only with explicit non-production `ENABLE_DEMO_ACCOUNTS=true`. Evidence: `phase1-phase2-enterprise.test.ts` 11/11 passed; DB-backed login was not run.
- **HealthPass presented seed records as real patient data. FIXED IN CODE in `65f88ee`; legacy DB review remains OWNER ACTION.** HealthPass GET no longer creates/returns seeded cards or mock visits; card create/update is per authenticated patient and pending until trusted verification; patient UI has no local mock fallback. QR scan now requires clinician role, an active DB row, server-side secret, and successful audit log before disclosure. The HMAC key no longer has a hardcoded default or `NEXT_PUBLIC_` path. Evidence: typecheck, lint, all configured test suites, and build pending at report time. Existing production rows still need an owner-reviewed query to identify any historical demo records before cleanup. `HEALTHPASS_QR_SECRET` must be configured server-side; absent configuration returns 503. No real DB card/scan was exercised.

- **Biometric endpoints reported fabricated face/NID identity success. FIXED IN CODE in `d52459f`.** Removed the mock NID registry, OCR fallback person, byte-histogram “face match,” fake liveness score, fingerprint timeout success, quick-verify, and skip bypass. OCR is now authenticated, bounded, and labeled unverified; face/visual match endpoints return an explicit provider-unavailable response rather than a false match. Evidence: typecheck, lint, and the configured tests pass. A trusted government NID/biometric provider is not configured, so those verification features remain unavailable by design until an owner-approved provider integration is supplied.

- **Emergency record search exposed cross-user/tenant data without a clinician session and could fall back to sample registry data. FIXED IN CODE in `5db790d`.** Lookup is role-protected, organization-scoped to PostgreSQL, audited before results return, and fails 503 on DB/audit failure. Evidence: lint/typecheck and current production-hardening authorization tests pass. No authenticated live DB lookup was performed.

### Major

7. **Appointments and doctor search APIs returned fake data / false booking success. FIXED in `314def7` plus database-only doctor search and walk-in wiring.** Replaced static queue API/random defaults with DB-only appointment reads/writes, org-scoped active doctor selection, required field/date validation, transactional patient+appointment persistence, honest 400/404/503 failures, and database-only doctor search. Walk-in UI loads actual doctor IDs/fees and only shows success after confirmed 201+appointment ID; removed second unverified patients POST. Evidence: production-hardening checks verify anonymous GET/POST return 401 and no-DB doctor search returns 503/no-store. A real DB booking could not run with no local DATABASE_URL. Hardcoded mock records remain in some dashboard/report UI; see finding 15.

8. **Prisma schema is ahead of checked-in migrations, and deploy does not apply migrations. OWNER ACTION.** `Frontend/prisma/schema.prisma` defines 29 models; checked-in SQL migrations create 12 tables, leaving 17 model tables without a matching `CREATE TABLE` migration. `.github/workflows/azure-deploy.yml` runs `prisma generate` but not `prisma migrate deploy`. **Impact:** databases can lack tables expected by application code. With a staging `DATABASE_URL`, inspect the proposed difference using `cd Frontend; npx prisma migrate diff --from-url "$env:DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --script`; review and validate generated SQL against a staging clone before creating/committing a migration or applying anything to production. No production migration was generated or applied.

9. **Production build was blocked by a TypeScript error. FIXED in `44eb5fd`.** `Frontend/src/app/api/ai/voice/turn/route.ts` now serializes each usage counter into a Prisma `InputJsonObject`. Evidence: `npx tsc --noEmit` and complete `npm run build` pass; all 143 static pages generated.

10. **Deploy workflow published feature branches to production. FIXED in `9d12b8a`.** `.github/workflows/azure-deploy.yml` triggers on `main` pushes and both production jobs require `github.ref == refs/heads/main`, so feature/audit branches and manual dispatches from them cannot deploy. Branch protection remains a GitHub-hosted setting and was not changed.

11. **Dependency tree contained critical/high npm advisories. FIXED in `0015b8e`.** Compatible patched transitive versions are pinned with npm overrides and lockfile updates. Evidence: `npm audit --audit-level=moderate` reports 0 vulnerabilities; typecheck, lint, tests, and build pass.

12. **Environment documentation omitted variables used by code. FIXED in `8a271cd`.** Frontend and Backend `.env.example` now document the environment variable names consumed by code. No secret values were added.

13. **Backend PostgreSQL driver was omitted from requirements. PARTIALLY FIXED in `9ede849`; URL compatibility remains owner action.** `asyncpg` is declared, the invalid Pydantic extra was removed, and CI no longer installs the driver separately. The SQLAlchemy engine is synchronous (`Backend/app/core/database.py`); deployment URL/dialect compatibility cannot be checked without DB URL configuration. Verify the URL scheme (for example `postgresql+psycopg2://` for the synchronous engine) against staging credentials and confirm readiness before production rollout.

14. **Frontend health endpoint reported healthy during DB fallback. FIXED in `e9222fe`.** Frontend `/api/health` now reports degraded/503 when DB is missing or unreachable; backend exposes `/api/v1/health/ready` with `SELECT 1` and a 503 on DB failure, while `/health` remains liveness. Evidence: frontend hardening test checks unconfigured DB returns degraded/503; backend readiness tests are included in the 21 passing tests. The live Azure DB returned connected during read-only audit.

15. **Default app UI contains realistic mock records. PARTIALLY FIXED; OPEN MAJOR.** Assistant queue, appointments, schedule, and reports had earlier fixes (`835ad84`, `a27e6f8`, `9f57ae8`). This follow-up replaces the patient doctor directory, profile, and booking pages' static `mockDoctors` source with the DB doctor API and removes invented ratings, BMDC, patient totals, satisfaction, clinic times, and hotline claims (`7fe133c`). HealthPass mock fallbacks are addressed above. Remaining confirmed sample-data UI paths include assistant patients/patient-list/payments/prescriptions/reports/dashboard, doctor settings and prescription history, and patient appointment UI; these still require a scoped pass. This finding is not complete.

16. **Patient Hub returned in-memory “success” after DB write failures and initialized fabricated records. FIXED IN CODE in `5e25f80`.** The memory initializer is now empty, test memory mode is explicit, and production persistence errors are logged and returned as errors. Evidence: hub integration suite 7/7 passed with the test adapter, typecheck/lint pass. Tests deliberately log missing-DB behavior; no real DB write was checked.

### Minor

16. **Lint warning in profile page. FIXED in `d0af947`.** Added the auth user state to the effect dependency list. Evidence: lint reports 0 warnings and 0 errors.

17. **Build workspace-root warning and image optimization disabled. FIXED in `e00b9f2`.** Next config sets explicit `outputFileTracingRoot`, removes `images.unoptimized: true`, and sharp is installed. Evidence: production build passes without the parent-root warning.

18. **Backend liveness health did not reflect DB readiness. FIXED in `e9222fe`.** Added `/api/v1/health/ready` which performs `SELECT 1`, returns 503 on DB failure, and does not expose exception details. Evidence: backend readiness tests; 21/21 backend tests pass. `/health` intentionally remains a liveness probe.

## Fix summary and commit map

- Authentication/security: `d95c587`, `7e91486`, `a40c5d3`, `6c5de95`, `d516f5e`, `7990100`, `d52459f`, `5db790d`, `65f88ee`.
- Database-only appointments and build typing: `314def7`, `44eb5fd`.
- Deployment guard: `9d12b8a`.
- Dependency, health, requirements, env docs, lint, build config, tests: `0015b8e`, `e9222fe`, `9ede849`, `8a271cd`, `d0af947`, `e00b9f2`, `b04d617`.
- Mock-data remediation: `835ad84`, `a27e6f8`, `9f57ae8`, `7fe133c`, `5e25f80` (partial; see findings 15–16).
- Open findings: remaining mock-data UI paths, existing HealthPass DB row review, trusted biometric provider, production `HEALTHPASS_QR_SECRET` configuration, live schema/migration reconciliation and DB-backed booking/scan tests, backend URL/driver verification, and historical credential rotation verification.

## Not yet verified

- Browser screenshots/clickthrough for all routes, 360/390 widths, light/dark theme.
- Live signup/login with a provided test account; cross-user IDOR tests; DB row/slip verification; prescription upload; authenticated voice/TTS A/B audio.
- Azure production app setting values (only names/presence were inspected), deployed commit, database schema/migration state, auth-cookie attribute on the new backend build, and provider key validity.
- These are not claimed as passes. Fixes are on the audit branch but are not merged or deployed to production.

# Oxpecker AI — Full Project Audit Report

Audit branch: `audit/full-fix` (based on local `main`, commit `a4c0c138`)
Audit date: 2026-12-14 (Asia/Dhaka)
Status: Phase 0 completed; Critical auth fixes are in progress on `audit/full-fix`.

## System snapshot

- Repository: Next.js 15.5.20 in `Frontend/`, FastAPI in `Backend/`, Prisma/PostgreSQL plus a separate SQLAlchemy backend.
- Source inventory: 108 frontend `page.tsx` files, 61 Next route handlers, 13 backend API Python modules.
- Azure resources (read only): `oxpecker-web` and `oxpecker-api` are Running in `rg-oxpecker-prod`.
- Azure app-setting presence was queried by name only; values were not read or printed. Web: `DATABASE_URL`, `MEDICAL_DOCUMENT_ENCRYPTION_KEY`, `GEMINI_API_KEY`, Azure Speech key/region, voice flags, API URL, and Supabase variables are set; `AUTH_SESSION_SECRET`, `SECRET_KEY`, and `ENVIRONMENT` are not set. API: `DATABASE_URL` and `SECRET_KEY` are set; `ENVIRONMENT` is not set.
- Local audit worktree has no `.env`/`.env.local` and no `DATABASE_URL`; therefore local DB-backed end-to-end flows cannot be run.
- Live read-only checks: web `/` 200; web `/api/health` 200 and reported DB `connected`; API `/health` and `/api/v1/health` 200. Unauthenticated `/api/appointments` returned 401. Unauthenticated `/api/patient/360` returned 200; response body was not read.
- Served build commit is not exposed by either health endpoint, so the deployed commit could not be confirmed.

## Phase 0 verification results

- `npm ci --legacy-peer-deps`: completed; npm reported 34 advisories (14 moderate, 17 high, 3 critical).
- `npx tsc --noEmit`: failed at `Frontend/src/app/api/ai/voice/turn/route.ts:55` (`VoiceUsage` is not assignable to Prisma `InputJsonObject`).
- `npm run lint`: 0 errors, 1 warning at `Frontend/src/app/profile/page.tsx:29` (missing `user` dependency in `useEffect`).
- `npm test`: all configured suites passed (126 assertions reported across the seven scripts). Tests also emitted Prisma errors because local `DATABASE_URL` is unset; several cases deliberately exercise resilient fallbacks, so passing tests do not prove production DB writes.
- Backend requirements install warned that `pydantic[email-validator]` is not a valid Pydantic extra. First `pytest -v` collection failed because `asyncpg` is omitted from `Backend/requirements.txt`; after installing the same extra dependency CI installs separately, backend suite passed `20/20`.
- `npm run build`: Next compiled the application, then failed on the same TypeScript error above. It also warned that workspace root was inferred as `C:\Users\Rafin` due a parent lockfile, and reported the profile hook warning.
- Production UI screenshots, all 108-route browser clickthrough, 360/390 mobile+dark-mode checks, signup/login, real booking, and voice/TTS round-trip were not completed: no test account was supplied, local DB is unset, and a full test booking would write to production data. Do not treat these as passes.

## Findings

### Critical

1. **Credential committed in reachable history (validity unverified).** Confirmed key-shaped material was found in historical `Backend/Api Key Stacker/Api key.txt:16`, `Backend/app/api/chat.py:10`, and an earlier `Frontend/src/app/api/ai/chat/route.ts:660` (commits `8020750`, `e414746`, `e481cc6`). The key file is absent at current `main` HEAD, but the history remains reachable from `main` and the already-pushed voice branch. Values are deliberately omitted. **Impact:** historical clones/remote refs may retain usable credentials. **Fix:** rotate the affected Google credential; audit provider usage; prevent reintroduction with secret scanning. History cleanup requires an owner-approved coordinated history rewrite; no rewrite has been done.

2. **Unauthenticated role escalation through session sync. FIXED in `7e91486`.** Session sync now requires a signed cookie or verified Supabase bearer identity, checks the requested email against it, and takes clinical roles only from the Prisma user record. Client-provided role/name/IDs are ignored and the sync response no longer exposes the signed bearer token in JSON. Evidence: `Frontend/src/lib/__tests__/server-auth-session-sync.test.ts` 4/4 passed; targeted ESLint passed. `npx tsc --noEmit` still reports the separately audited voice `VoiceUsage` JSON type error.

3. **Known seeded demo credentials are accepted by production login code. FIXED in `a40c5d3` (wiring follow-up `6c5de95`).** Seeded identity/password sign-in is now gated behind `ENABLE_DEMO_ACCOUNTS=true` outside production; production always rejects seeded logins and seeded users are not auto-provisioned. The login UI no longer sends a profile/hash from browser localStorage; the API rejects legacy `localProfile` payloads. Evidence: `phase1-phase2-enterprise.test.ts` 11/11 passed; targeted ESLint passed. Test output still includes Prisma missing-DATABASE_URL errors in unrelated test cases; no DB-backed login was run.

4. **Patient 360 permitted unauthenticated identifier lookup and demo fallback. FIXED locally (uncommitted).** `patient/360` now returns 401 without session, 403 for patient cross-record selectors, 404 for no DB record, and 503 for DB errors. `getPatient360Timeline` no longer selects the first seeded patient, merges seeded appointment/prescription/lab data, or falls back to memory after DB failure. Evidence: `production-hardening.test.ts` 8/8 passed including anonymous 401 + cross-record 403; targeted ESLint passed; typecheck reports only the pre-existing voice JSON error. Live read-only endpoint previously returned 200 without auth; no real authenticated DB access was tested.

5. **Emergency patient lookup had anonymous identity and demo-record fallback. FIXED locally (uncommitted).** Endpoint now requires doctor/hospital/admin session, a specific 10–500 character access reason, writes the database audit row before disclosure, and queries only organization-scoped Prisma `HealthPassCard` records. All seeded-card and Supabase-failure fallbacks are removed. Evidence: `phase1-phase2-enterprise.test.ts` 11/11 passed, including anonymous 401 and patient 403; targeted ESLint passed. DB-backed clinician lookup was not tested because the audit worktree has no DB URL.

6. **Azure backend runs with development environment mode.** Azure app-setting names show `ENVIRONMENT` is absent for `oxpecker-api`; `Backend/app/core/config.py:15-18` defaults to `development`, and `Backend/app/api/v1/auth.py` uses that value to decide whether auth cookies get `Secure`. **Impact:** production auth cookies may be emitted without the Secure attribute. **Fix:** set `ENVIRONMENT=production` in Azure and make production defaults fail closed. This Azure setting needs owner/deployment approval; it was not changed.

**Additional critical findings (confirmed):**

- **Google OAuth check was an unauthenticated account-takeover endpoint. FIXED in `d95c587`.** The API now verifies the Google bearer token and verified email through Google userinfo before account lookup, rate-limits attempts, removes the JSON bearer token, and does not cache the response. Evidence: `google-oauth.test.ts` 3/3 passed; targeted ESLint passed. Live provider sign-in remains unverified without a test account.
- **Password login accepted a caller-supplied local profile and seeded shared passwords. FIX IN PROGRESS.** See commit after session sync. Login no longer sends browser profile hashes; the API rejects local-profile sign-in. Seeded identities are reserved (not registrable over), but the identity and shared passwords are returned only with explicit local `ENABLE_DEMO_ACCOUNTS=true`; provisioning never auto-creates seeded users unless that non-production flag is set. Evidence: `phase1-phase2-enterprise.test.ts` 11/11 passed; targeted ESLint passed. The test process logs Prisma missing-DATABASE_URL errors in unrelated emergency and document-upload cases; no DB-backed login was run.

### Major

7. **Appointments and doctor search returned fake data / false booking success. FIXED locally (uncommitted).** Replaced static queue and random defaults with DB-only appointment reads/writes, org-scoped active doctor selection, required field/date validation, transactional patient+appointment persistence, honest 400/404/503 failures, and database-only doctor search. Walk-in UI loads actual doctor IDs/fees and only shows success after confirmed 201+appointment ID; removed second unverified patients POST. Evidence: `production-hardening.test.ts` 9/9 passed (anonymous GET/POST return 401, no-DB doctor search returns 503/no-store); targeted ESLint passed; typecheck has only the prior voice error. A real DB booking could not run with no local DATABASE_URL.

8. **Prisma schema is ahead of checked-in migrations, and deploy does not apply migrations.** `Frontend/prisma/schema.prisma` defines 29 models; checked-in SQL migrations create 12 tables, leaving 17 model tables without a matching `CREATE TABLE` migration. `.github/workflows/azure-deploy.yml` runs `prisma generate` but not `prisma migrate deploy`. **Impact:** fresh/older production databases can lack tables even while application code expects them. **Fix:** generate/review migrations for the schema and apply them in a controlled deployment job.

9. **Production build is blocked by a TypeScript error.** `Frontend/src/app/api/ai/voice/turn/route.ts:55-60` assigns typed `VoiceUsage` directly into Prisma JSON metadata. Evidence: `npx tsc --noEmit` and `npm run build` fail with TS2322. **Impact:** current source cannot complete the production build. **Fix:** convert metadata to a Prisma-compatible JSON value without discarding fields; rerun build.

10. **Deploy workflow publishes feature branches to production.** `.github/workflows/azure-deploy.yml:3-7` triggers on `main`, `master`, and every `feature/**` branch; deploy jobs target the production apps `oxpecker-api` and `oxpecker-web`. **Impact:** an ordinary feature push can replace production before review. **Fix:** deploy production only from protected `main`/manual approval; run CI-only checks on branches.

11. **Dependency tree contains 3 critical and 17 high npm advisories.** Evidence: `npm ci --legacy-peer-deps` audit summary; direct affected packages include Next.js and shadcn, with transitive issues including `cross-spawn`, `proxy-addr`, and others. **Impact:** known vulnerable code ships in production/developer tooling. **Fix:** apply compatible patched versions, review unavoidable major upgrades, rerun tests/build/audit.

12. **Environment documentation omits variables used by code.** `Frontend/.env.example` omits `GEMINI_API_KEY`, `AUTH_SESSION_SECRET`, `NEXT_PUBLIC_API_URL`, Supabase variables, and several optional provider keys. `Backend/.env.example` documents `POSTGRES_*` while `Backend/app/core/config.py:40` reads `DATABASE_URL`; it also omits `ENVIRONMENT`. **Impact:** local/deploy configuration is easy to misconfigure and health/auth behavior differs by environment. **Fix:** align examples with actual settings and mark required/optional/provider-specific variables.

13. **Backend dependency manifest omits runtime/test PostgreSQL driver.** `Backend/requirements.txt` has `aiomysql` but not `asyncpg`; CI manually installs `asyncpg` before tests (`.github/workflows/azure-deploy.yml:33-38`). The SQLAlchemy engine is synchronous (`Backend/app/core/database.py`) while deployment driver/URL compatibility is not validated. **Impact:** installed environments can fail PostgreSQL connections despite a successful requirements install. **Fix:** choose the actual SQLAlchemy sync/async driver, declare it in requirements, and test the configured URL dialect.

14. **Frontend health endpoint can report overall healthy during DB fallback.** `Frontend/src/app/api/health/route.ts` initializes DB state to `resilient_memory_fallback`, catches DB query errors, yet always returns `status: "healthy"`. **Impact:** probes can route traffic to an instance that cannot persist data. Live Azure DB query currently returned connected, so this is a failure-mode defect, not evidence of current outage. **Fix:** report degraded/unhealthy distinctly and include DB status in readiness checks.

15. **Default app UI contains realistic mock records.** Confirmed in `Frontend/src/app/(app)/assistant/queue/page.tsx`, `/assistant/schedule/page.tsx`, `/assistant/appointments/page.tsx`, `/reports/page.tsx`, and doctor listing/booking pages importing `mockDoctors`. **Impact:** users may mistake sample people/appointments/doctors for real clinical data. **Fix:** replace these views with API-backed data and honest empty/error states, or visibly label a strictly isolated demo environment.

### Minor

16. **Lint warning in profile page.** `Frontend/src/app/profile/page.tsx:29` has an effect missing dependency `user`; lint exits 0 with one warning. **Impact:** profile can become stale when user state changes. **Fix:** correct dependency/use stable derived values.

17. **Build workspace-root warning and image optimization disabled.** Next inferred the root from `C:\Users\Rafin\package-lock.json`; `Frontend/next.config.ts` sets `images.unoptimized: true`. **Impact:** builds can trace from the wrong root and images do not use Next image optimization. **Fix:** set explicit tracing root and enable image optimization where hosting supports it.

18. **Backend liveness health does not reflect DB readiness.** `Backend/main.py` `/health` returns `healthy` without checking DB/Redis; startup table initialization catches and logs DB errors then continues (around lines 27-49). **Impact:** Azure can see HTTP healthy while core persistence is down. **Fix:** separate liveness/readiness and report dependency state without leaking internals.

## Phase 1 proposed order

1. Close account takeover/session role-escalation and unauthenticated clinical record paths (additional findings, 2, 4, 5).
2. Remove production seeded/shared demo login; fix fake appointment success (3, 7).
3. Fix the TypeScript build blocker, migration/deploy safety, and dependency vulnerabilities (8-11).
4. Align environment/cookie security and health/readiness (6, 12-14, 18).
5. Replace/label mock-data product paths, fix lint and build configuration/performance items (15-17).

## Not yet verified

- Browser screenshots/clickthrough for all routes, 360/390 widths, light/dark theme.
- Live signup/login with a provided test account; cross-user IDOR tests; DB row/slip verification; prescription upload; authenticated voice/TTS A/B audio.
- Azure production app settings values (only setting names/presence were queried), deployed commit, database schema/migration state, and provider key validity.
- These are not claimed as passes. No source fixes have been made yet.

# Oxpecker AI — Full Project Audit Report

Audit branch: `audit/full-fix` (based on local `main`, commit `a4c0c138`)
Audit date: 2026-12-14 (Asia/Dhaka)
Status: Phase 0 completed; fixes not started yet.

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

2. **Unauthenticated role escalation through session sync.** `Frontend/src/app/api/auth/session/route.ts:73-102` accepts a client-provided `sessionSync` user and signs a session with the requested `doctor`, `hospital`, or `assistant` role if DB provisioning returns no user. Only `admin` is blocked. `Frontend/src/context/AuthContext.tsx:233-239,340-346` sends cached client profile data through this path. **Impact:** forged signed sessions can reach role-protected APIs. **Fix:** only issue sessions from server-verified credentials and server-stored roles; reject client-selected roles and local profile authentication in production.

3. **Known seeded demo credentials are accepted by production login code.** `Frontend/src/app/api/auth/session/route.ts:121-140` checks seeded demo accounts; `Frontend/src/lib/auth-registry.ts:186-192` accepts fixed shared passwords, with no production-only guard. The existing enterprise test explicitly passes these credentials (`Frontend/src/lib/__tests__/phase1-phase2-enterprise.test.ts`, demo-auth test). **Impact:** public/default credentials can authenticate as seeded roles. **Fix:** disable seeded accounts and shared passwords in production; keep only isolated test fixtures.

4. **Patient 360 permits unauthenticated identifier-based lookup.** `Frontend/src/app/api/patient/360/route.ts:18-43` obtains a nullable session, then allows caller-provided patient ID/MRN/phone when unauthenticated; it returns `authenticated: false` in a success response at line 63. Live GET without credentials returned HTTP 200. **Impact:** private demographic/clinical records may be enumerable by identifier. **Fix:** require a valid session for self access and a verified clinical role plus authorization/audit for another patient.

5. **Emergency patient lookup has an anonymous break-glass identity and demo-record fallback.** `Frontend/src/app/api/emergency/patient/route.ts:26-35` creates a doctor identity for an anonymous caller; lines 127-147 search `INITIAL_HEALTH_CARDS` and return the matching record. Audit-log failures are swallowed at lines 52-64. **Impact:** health data can be queried without verified clinician identity or reliable audit trail. **Fix:** require authenticated clinician, enforce a real break-glass reason/authorization, log durably before disclosure, and use only real records.

6. **Azure backend runs with development environment mode.** Azure app-setting names show `ENVIRONMENT` is absent for `oxpecker-api`; `Backend/app/core/config.py:15-18` defaults to `development`, and `Backend/app/api/v1/auth.py` uses that value to decide whether auth cookies get `Secure`. **Impact:** production auth cookies may be emitted without the Secure attribute. **Fix:** set `ENVIRONMENT=production` in Azure and make production defaults fail closed. This Azure setting needs owner/deployment approval; it was not changed.

**Additional critical findings (confirmed):**

- **Google OAuth check is an unauthenticated account-takeover endpoint.** `Frontend/src/app/api/auth/oauth-check/route.ts:7-42` accepts only an email, looks up the account, and signs/sets a session without receiving or verifying a Google/Supabase token. The caller can request a session for an existing account by knowing its email. **Fix:** verify a provider access/id token on the server and require its verified email to match before looking up/signing a session. Do not return a bearer session token in JSON.
- **Password login accepts a caller-supplied local profile.** `Frontend/src/app/(auth)/login/page.tsx` sends a profile from browser local storage; `Frontend/src/app/api/auth/session/route.ts` accepts `localProfile`, verifies only the client-provided hash, then signs a server session and trusts the supplied non-admin role when DB provisioning is unavailable. **Impact:** caller-controlled profile data can bypass server-owned password verification and request a clinical role. **Fix:** disable this fallback in production and authenticate only against server-owned credentials/verified identity.

### Major

7. **Appointments return fabricated data and can claim a DB write that did not happen.** `Frontend/src/app/api/appointments/route.ts:24-80` defines a realistic in-memory queue; lines 123-126 return it for token queries; lines 183-277 generate random IDs/default patient/doctor details, swallow DB failures, and unconditionally say it was registered in the database. **Impact:** users may rely on invented appointment or patient details and false booking success. **Fix:** return only DB-backed records; validate required input; report write failure honestly; move demo fixtures behind an explicit non-production test mode.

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

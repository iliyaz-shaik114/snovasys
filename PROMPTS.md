# PROMPTS.md — TrustVault AI-Assisted Development Log

This document tracks the actual AI-assisted development workflow used to build **TrustVault**, including prompts, generated architecture/code, security mistakes caught during review, manual fixes, and test verification outcomes.

---

## Phase 0: Environment Inspection & Architecture Design

### Prompt Used
Initial full-stack project specification for **TrustVault** (React + Vite + Tailwind CSS + Express + Prisma + Neon PostgreSQL + private storage + G1–G5 security guarantees).

### What Was Generated
- Inspected the workspace (`Snovasys`) and confirmed it started empty, with Node.js and Git missing from the local environment.
- Designed a monorepo architecture (`client/`, `server/`, `storage/`) featuring:
  - Server-side PostgreSQL sessions (`sessions` table storing `SHA-256` token hashes) delivered via `HttpOnly`, `SameSite`, `Secure` cookies — avoiding `localStorage` or stateless JWT permission claims.
  - Double-submit/synchronizer CSRF protection for state-changing requests.
  - Private local storage adapter (`LocalPrivateStorage`) with unpredictable `storage_key`s and no static exposure, plus pluggable S3/Cloudinary interface.
  - Centralized `authorizeDocumentAccess(userId, documentId, action)` middleware querying PostgreSQL on every request.
  - Immediate revocation via `revoked_at` timestamp in `document_permissions`.
  - Append-only, hash-chained `audit_logs` protected by PostgreSQL triggers (`BEFORE UPDATE OR DELETE`).

### Initial Security Considerations & Pitfalls Avoided Early
1. **Avoiding JWT Permission Claims**: Storing document permissions or roles inside a stateless JWT makes immediate revocation impossible until token expiry. Chosen design: store only a random session token in an `HttpOnly` cookie and resolve user + role + document permissions directly from PostgreSQL on every request.
2. **Avoiding Public/Signed Storage URLs for Protected Downloads**: Pre-signed object URLs remain valid until expiry even after a share is revoked. Chosen design: stream files exclusively through authenticated Express routes (`/api/documents/:id/view` and `/api/documents/:id/download`) after fresh DB authorization.
3. **Database-Level Audit Immutability**: Application-level omission of `UPDATE`/`DELETE` endpoints is not enough if code paths accidentally mutate logs. Added explicit PostgreSQL `BEFORE UPDATE OR DELETE` trigger design to enforce append-only behavior at the DB engine level.

### Status
- Root workspace scaffolding (`.gitignore`, `.env.example`, `.env`, `package.json`, `storage/.gitkeep`) created.
- Installing Node.js LTS and Git before Phase 1 package installation and Neon database migration.

---

## Phases 1–5: Core Architecture Pivot, Backend Security, and 12-Page Frontend

### Key Pivot (User Requirement)
- User explicitly requested: *"Dont use prisma just use normal"*.
- Replaced Prisma ORM with native `node-postgres` (`pg` pool + `withTransaction` helper), parameterized SQL queries (`$1, $2, ...`), and a raw SQL migration runner (`server/db/migrate.js`) executing `server/db/migrations/001_init.sql`.
- Upgraded `multer` from `1.4.5-lts.2` to `2.0.0` after `npm install` flagged known 1.x vulnerabilities.

### What Was Implemented
1. **Database & Migrations (`server/db/migrations/001_init.sql`, `server/db/migrate.js`, `server/db/seed.js`)**:
   - Normalized tables: `users`, `documents`, `document_permissions`, `audit_logs`, `sessions`, `schema_migrations`.
   - Enforced partial unique index `uq_active_document_permission` on `document_permissions (document_id, user_id) WHERE revoked_at IS NULL` so revoked records are retained historically while guaranteeing at most one active permission per user/document.
   - Added PostgreSQL triggers (`trg_audit_logs_no_update`, `trg_audit_logs_no_delete`, `trg_audit_logs_no_truncate`) preventing any mutation of `audit_logs`.
2. **Authentication & CSRF (`server/src/controllers/authController.ts`, `server/src/middleware/authMiddleware.ts`)**:
   - Argon2id password hashing, `HttpOnly` + `SameSite` + `Secure` (prod) cookies, HMAC-SHA256 hashed server sessions, session fixation prevention (prior cookie sessions destroyed on login/register), and timing-safe `X-CSRF-Token` verification.
3. **Private Storage & File Validation (`server/src/services/storageService.ts`, `server/src/utils/fileValidation.ts`)**:
   - Pluggable `LocalPrivateStorage` and `S3PrivateStorage`, 64-char hex `storage_key`s, magic-byte inspection via `file-type`, filename sanitization, and rejection of executables/spoofed MIME types.
4. **Centralized Authorization & Immediate Revocation (`server/src/middleware/authorizationMiddleware.ts`, `server/src/controllers/shareController.ts`, `server/src/controllers/documentController.ts`)**:
   - Implemented `authorizeDocumentAccess(userId, documentId, action)` querying PostgreSQL directly on every request.
   - Row-locked share/revoke transactions (`SELECT ... FOR UPDATE`) to prevent race conditions under concurrent requests.
   - Authenticated streaming proxy (`/view` inline, `/download` attachment) with `nosniff`, `no-store`, and `sandbox` CSP headers.
5. **Tamper-Evident Audit Logging (`server/src/services/auditService.ts`, `server/src/utils/auditCanonical.ts`)**:
   - Serialized hash-chain appends using `pg_advisory_xact_lock(987654321)` to prevent concurrent chain forks, plus `verifyAuditChain()`.
6. **Frontend (`client/src/`)**:
   - Built all 12 pages (`LandingPage`, `SignUpPage`, `LoginPage`, `DashboardPage`, `MyDocumentsPage`, `SharedWithMePage`, `UploadDocumentPage`, `DocumentDetailsPage`, `ManageSharingPage`, `AuditLogsPage`, `ProfilePage`, `AdminDashboardPage`) connected to real REST endpoints, holding CSRF tokens only in memory (`client/src/services/api.ts`).

### Mistakes / Issues Caught & Fixed During Build
1. **Rate Limiter Interference in Multi-User Tests**: Using `express-rate-limit` on `/api/auth/*` with default shared `127.0.0.1` across all test files would trip the auth rate limiter during normal G1–G5 suites. Fixed test harness (`server/tests/helpers/testClient.ts`) to assign distinct `X-Forwarded-For` synthetic client IPs per suite while keeping real rate limiting active and dedicating an isolated IP for the brute-force `HTTP 429` test.
2. **Audit Chain Ordering Tie-Breaking**: UUID primary keys and millisecond timestamps cannot deterministically order simultaneous audit events. Added `sequence INTEGER GENERATED ALWAYS AS IDENTITY UNIQUE` on `audit_logs` and advisory transaction locking.
3. **OneDrive File Locking & Multer 1.x Deprecation**: Initial `npm install` hit an `ENOTEMPTY` lock and warned on `multer@1.x`; cleaned partial `node_modules` and upgraded to `multer@^2.0.0`.

---

## Phases 6–7: Security Verification, Deployment Readiness & 5-Day Git Workflow

### Test Verification Results
- `npm run test:security` executed against Neon PostgreSQL (`6/6` test files, `13/13` tests passed):
  - `g1_unauthorized_access.test.ts` (`1/1` passed): Unauthenticated and unauthorized User B blocked across all endpoints (`401`/`403`/`404`).
  - `g2_immediate_revocation.test.ts` (`2/2` passed): Immediate revocation blocks view/download/metadata/old URLs; concurrent share grants serialized safely without duplicate active permissions.
  - `g3_permission_enforcement.test.ts` (`1/1` passed): `VIEW` previews inline and blocks download (`403`); `DOWNLOAD` permits download; self-elevation refused (`403`).
  - `g4_owner_only_management.test.ts` (`1/1` passed): Non-owner collaborators refused on share, revoke, and delete (`403`).
  - `g5_audit_integrity.test.ts` (`1/1` passed): Security events and access denials logged; SQL `UPDATE`/`DELETE` rejected by PostgreSQL triggers; hash-chain verification passes on intact logs and detects tampering.
  - `attack_vectors.test.ts` (`7/7` passed): CSRF token checks, mass-assignment role escalation prevention, SQL injection rejection, executable/MIME-spoofed/path-traversal upload blocking, sandbox CSP + `nosniff` XSS defense, expired/logged-out session rejection, and brute-force login rate-limiting (`429`).

### Issues Found & Fixed During Test Run
1. **Remote Neon Test Timeout**: Sequential multi-request integration tests exceeded the initial `30000ms` Vitest timeout due to cross-region TLS latency to Neon (`us-east-2`). Updated `server/vitest.config.ts` (`testTimeout: 120000`) and batched the brute-force login requests cleanly.
2. **Express v5 `clearCookie` Warning**: Removed `maxAge` from `clearCookie` calls via `getClearCookieOptions()` in `server/src/middleware/authMiddleware.ts` and `server/src/controllers/authController.ts`.
3. **Production Deployment Hardening**:
   - Normalized trailing slashes on `CLIENT_URL` in `server/src/app.ts` CORS configuration.
   - Added `STORAGE_ENDPOINT` support in `server/src/services/storageService.ts` for S3-compatible object stores (AWS S3, Cloudflare R2, etc.).
   - Upgraded frontend document download buttons (`DocumentDetailsPage.tsx`, `SharedWithMePage.tsx`) to use authenticated `fetch(..., { credentials: 'include' })` blob streaming with inline error handling.
   - Added `client/vercel.json`, `client/.env.example`, `render.yaml`, and `railway.json`.

# PROMPTS.md — TrustVault AI-Assisted Development Log

This document records the actual AI-assisted engineering workflow used to build **TrustVault** across development and deployment, including dated entries, what was requested, what the AI generated, security or implementation mistakes found, what was changed instead, and links to the corresponding commits.

---

## Entry 1 — 2026-12-04: Database Schema, Audit Trail Immutability & SQL Pivot (Auth / Audit Trail)
- **Commit**: [`86dafaf`](https://github.com/iliyaz-shaik114/snovasys/commit/86dafaf) (`day1`, merged via PR #1)
- **What was asked**: Set up the PostgreSQL database schema for users, documents, permissions, sessions, and tamper-evident hash-chained audit logs, plus Argon2id authentication and CSRF protection.
- **What the AI produced**: Generated a Prisma ORM setup (`schema.prisma`, `@prisma/client`) and designed `audit_logs` with UUID primary keys and `timestamp` ordering.
- **What was wrong with it**:
  1. Prisma abstracted away native PostgreSQL features needed for strict security invariants (partial unique indexes `WHERE revoked_at IS NULL`, transaction advisory locks, and DB-engine triggers) and added unnecessary engine overhead.
  2. Ordering `audit_logs` by UUID + millisecond `timestamp` cannot deterministically break ties when two events occur within the same millisecond, which would cause false hash-chain verification failures.
- **What I did instead**:
  1. Rejected Prisma (`"Dont use prisma just use normal"`) and replaced it with native `node-postgres` (`pg` pool + explicit `BEGIN`/`COMMIT`/`ROLLBACK` transactions) and a raw SQL migration runner (`server/db/migrate.js` + `server/db/migrations/001_init.sql`).
  2. Added `sequence INTEGER GENERATED ALWAYS AS IDENTITY UNIQUE` on `audit_logs`, `SELECT pg_advisory_xact_lock(987654321)` inside `auditService.ts` to serialize hash-chain appends, a partial unique index `uq_active_document_permission` on `document_permissions (document_id, user_id) WHERE revoked_at IS NULL`, and PostgreSQL `BEFORE UPDATE OR DELETE OR TRUNCATE` triggers (`prevent_audit_log_mutation()`).

---

## Entry 2 — 2026-12-06: Centralized Document Authorization & Private Storage (Access Control)
- **Commit**: [`dad7b97`](https://github.com/iliyaz-shaik114/snovasys/commit/dad7b97) (`day2`, merged via PR #2)
- **What was asked**: Implement private document uploads, storage, metadata, viewing, downloading, and centralized authorization (`authorizeDocumentAccess`) enforcing immediate revocation and `VIEW` vs `DOWNLOAD` separation.
- **What the AI produced**: Initial scaffolding used `multer@1.4.5-lts.2` (which triggered vulnerability deprecation warnings during `npm install`), and needed strict enforcement so uploaded documents could never be served statically or via pre-signed URLs.
- **What was wrong with it**:
  1. Pre-signed cloud URLs or JWT permission claims cannot be revoked immediately once issued, violating Guarantee G2.
  2. Relying on client-supplied `mimetype` or `originalname` allows MIME spoofing and path-traversal attacks, and `multer@1.x` has known security advisories.
- **What I did instead**:
  1. Upgraded `multer` to `^2.0.0` in `server/package.json`.
  2. Enforced `authorizeDocumentAccess(userId, documentId, action)` against live PostgreSQL rows on every single request (zero caching, zero JWT permission claims), streaming files exclusively through Express `/view` (`inline`) and `/download` (`attachment`) with `X-Content-Type-Options: nosniff`, `Cache-Control: no-store`, and `Content-Security-Policy: default-src 'none'; sandbox`.
  3. Added magic-byte signature validation (`file-type`) in `server/src/utils/fileValidation.ts` and random 64-char hex `storage_key`s in `server/src/services/storageService.ts`.

---

## Entry 3 — 2026-12-07: Concurrent Share/Revoke Race Conditions & Admin Auditing (Authorisation / Audit Trail)
- **Commit**: [`bbcf96b`](https://github.com/iliyaz-shaik114/snovasys/commit/bbcf96b) (`day3`, merged via PR #3)
- **What was asked**: Implement collaborator sharing, immediate revocation, audit log listing/verification, and admin console APIs.
- **What the AI produced**: Initial share/revoke logic checked existing permissions and updated/inserted rows without locking the parent document row, and admin document access needed explicit separate audit logging.
- **What was wrong with it**: Under concurrent share/revoke requests for the same `(document_id, user_id)`, two transactions could race, causing unique-index failures or inconsistent permission/audit ordering. Also, admin overrides on non-owned documents must leave an explicit audit trail.
- **What I did instead**: Added `SELECT id FROM documents WHERE id = $1 FOR UPDATE` inside `shareDocument` and `revokeDocumentShare` transactions in `server/src/controllers/shareController.ts`, ensured `ADMIN_ACCESS` events are recorded alongside document actions when `isAdminOverride` is true, and scoped `GET /api/audit` so regular users only see records for their own documents or actions.

---

## Entry 4 — 2026-12-08: Authenticated Download Streaming & In-Memory CSRF UI (Access Control)
- **Commit**: [`7c48f36`](https://github.com/iliyaz-shaik114/snovasys/commit/7c48f36) (`day4`, merged via PR #4)
- **What was asked**: Build the 12-page React + Vite + Tailwind CSS frontend connected to all real backend endpoints.
- **What the AI produced**: Initial download buttons in `DocumentDetailsPage.tsx` and `SharedWithMePage.tsx` used plain `<a href="/api/documents/:id/download">` links.
- **What was wrong with it**: Plain anchor navigation fails to surface structured `403` error messages cleanly inside the React UI when a user is `VIEW`-only or recently revoked (instead navigating the browser tab to raw JSON error text), and cross-origin anchor requests can behave inconsistently across browsers.
- **What I did instead**: Replaced the download links with authenticated `fetch(url, { credentials: 'include' })` blob downloads with inline error handling, while keeping `csrfToken` strictly in JS module memory (`client/src/services/api.ts`) and session IDs strictly in `HttpOnly` cookies (never `localStorage`).

---

## Entry 5 — 2026-12-09: G1–G5 Security Test Suite, Rate-Limiter Isolation & Neon Timeouts
- **Commit**: [`bd39d62`](https://github.com/iliyaz-shaik114/snovasys/commit/bd39d62) (`day5`, merged via PR #5)
- **What was asked**: Implement and run automated G1–G5, attack-vector, unit, and E2E security tests against real Neon PostgreSQL.
- **What the AI produced**: Initial Vitest configuration used a `30000ms` timeout, sequential brute-force login loops, shared `127.0.0.1` IPs across test files, and `res.clearCookie` calls passing `maxAge`.
- **What was wrong with it**:
  1. Multi-step tests exceeded 30s against remote Neon PostgreSQL TLS latency (`us-east-2`) and hit `afterAll` `pool.end()` race errors.
  2. Shared `127.0.0.1` triggered `express-rate-limit` in unrelated test suites, and Express v5 logged deprecation warnings for `maxAge` in `clearCookie`.
- **What I did instead**: Raised `testTimeout` to `120000` in `server/vitest.config.ts`, batched the brute-force `429` test, assigned distinct synthetic `X-Forwarded-For` client IPs per test file in `server/tests/helpers/testClient.ts`, and added `getClearCookieOptions()` without `maxAge`. All `6/6` security suites (`13/13` tests) and `3/3` unit tests passed.

---

## Entry 6 — 2026-12-12: Production Deployment Fixes & Cross-Origin HTTPS Cookie `401` (Authorisation / Sessions)
- **Commits**: [`6ce1113`](https://github.com/iliyaz-shaik114/snovasys/commit/6ce1113), [`cf7d292`](https://github.com/iliyaz-shaik114/snovasys/commit/cf7d292), [`6641414`](https://github.com/iliyaz-shaik114/snovasys/commit/6641414) (`main`)
- **What was asked**: Deploy backend to Render and frontend to Vercel and verify authentication end-to-end.
- **What the AI produced**:
  1. `client/package.json` omitted `vite` from `devDependencies` and `client/vercel.json` lacked `framework: "vite"`, causing Vercel to fail with `No entrypoint found`.
  2. `render.yaml` omitted `--include=dev`, risking skipped `tsc` builds when `NODE_ENV=production`.
  3. `authMiddleware.ts` only set `Secure; SameSite=None` when `NODE_ENV === 'production'`. When Render ran without `NODE_ENV=production`, `/api/auth/login` returned `200` with `SameSite=Lax`, browsers dropped the cookie cross-origin, and `/api/documents/dashboard` returned `401 Unauthorized`.
- **What I did instead**:
  1. Declared `"vite": "^7.3.8"` in `client/package.json`, set `"framework": "vite"` + added a `/api/:path*` → Render rewrite proxy in `client/vercel.json`, and added `--include=dev` in `render.yaml` and `railway.json`.
  2. Updated `getSessionCookieOptions(req)` and `getClearCookieOptions(req)` in `server/src/middleware/authMiddleware.ts` to inspect `x-forwarded-proto === 'https'` and `CLIENT_URL` so HTTPS requests always enforce `Secure; SameSite=None`.

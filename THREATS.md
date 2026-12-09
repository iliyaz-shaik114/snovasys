# TrustVault Threat Model & Security Architecture (`THREATS.md`)

## 1. Threat Model Overview

**TrustVault** is an enterprise-oriented confidential document sharing system designed around zero-trust server-side enforcement. Every document access decision is evaluated synchronously on the server against authoritative PostgreSQL state.

### 1.1 Assets
1. **Confidential Document Contents**: Raw bytes stored in private object/filesystem storage (`storage/` locally or private S3 bucket in production).
2. **Document Metadata**: Filenames, MIME types, sizes, ownership, and sharing relationships in PostgreSQL.
3. **Authentication Credentials & Sessions**: Argon2id password hashes (`users.password_hash`), server-side session token HMAC-SHA256 digests (`sessions.session_token_hash`), and session-bound CSRF tokens (`sessions.csrf_token`).
4. **Tamper-Evident Audit Ledger**: Append-only `audit_logs` records chained with SHA-256 hashes.

### 1.2 Trust Boundaries
- **Untrusted Client Boundary**: Browser UI, React state, HTTP headers, filenames, MIME headers, URL parameters, and cookies arriving from the Internet are all untrusted.
- **API & AuthZ Boundary (Express Middleware)**: `requireAuth`, `requireCsrf`, `requireAdmin`, and `authorizeDocumentAccess()` enforce identity, CSRF validity, and live PostgreSQL permissions before any controller or storage read runs.
- **Database Boundary (Neon PostgreSQL)**: Enforces relational integrity, partial unique constraints (`uq_active_document_permission`), `ON DELETE RESTRICT` audit preservation, and `BEFORE UPDATE OR DELETE OR TRUNCATE` triggers on `audit_logs`.
- **Storage Boundary**: Private storage directory/bucket unreachable via HTTP static routes; accessed only through `storageAdapter` using 64-char random hex `storage_key`s.

### 1.3 Attack Surfaces & Attacker Capabilities
- Unauthenticated internet attackers attempting brute-force logins, SQL injection, or direct document URL enumeration.
- Authenticated malicious insiders (`USER` role) attempting IDOR, permission escalation (`VIEW` → `DOWNLOAD`), unauthorized sharing/revocation/deletion, malicious file uploads, or reuse of previously accessible document URLs after revocation.
- Cross-site attackers attempting CSRF or stored/reflected XSS via uploaded document previews.
- Privileged insiders or compromised DB accounts attempting to erase or alter audit history.

---

## 2. Guarantees Matrix (G1–G5)

| Guarantee | Security Property | Primary Enforcement | Automated Proof |
|---|---|---|---|
| **G1** | No unauthorized access | `requireAuth` + `authorizeDocumentAccess()` queries PostgreSQL on every request; private storage never served statically | `server/tests/security/g1_unauthorized_access.test.ts` |
| **G2** | Immediate revocation | `revoked_at` set transactionally; zero caching, zero JWT permission claims, zero signed/public URLs | `server/tests/security/g2_immediate_revocation.test.ts` |
| **G3** | Permission enforcement | `VIEW` permits `/view` (`inline`) and blocks `/download` (`403`); `DOWNLOAD` permits both; self-grant blocked | `server/tests/security/g3_permission_enforcement.test.ts` |
| **G4** | Owner-only management | `share`, `revoke`, and `delete` actions restricted to `OWNER` (and audited `ADMIN`); collaborators refused with `403` | `server/tests/security/g4_owner_only_management.test.ts` |
| **G5** | Audit integrity | Transactional `pg_advisory_xact_lock` + SHA-256 hash chain + DB `UPDATE/DELETE/TRUNCATE` triggers + `verifyAuditChain()` | `server/tests/security/g5_audit_integrity.test.ts` |

---

## 3. Detailed Threat Analysis

### 3.1 Insecure Direct Object Reference (IDOR)
1. **Threat Description**: An authenticated user substitutes another user's document UUID into `/api/documents/:id`, `/view`, `/download`, `/share`, or `/audit`.
2. **Potential Impact**: Unauthorized disclosure or destruction of confidential documents.
3. **Security Mitigation**: Centralized `authorizeDocumentAccess(userId, documentId, action)` runs on every document-scoped endpoint and verifies ownership or active unrevoked permission in PostgreSQL.
4. **Relevant Implementation**: `server/src/middleware/authorizationMiddleware.ts`, `server/src/routes/documentRoutes.ts`.
5. **Automated Test**: `g1_unauthorized_access.test.ts`, `attack_vectors.test.ts`.
6. **Remaining Limitations**: UUIDs in URLs are not secret; security relies on DB authorization rather than UUID unpredictability.

### 3.2 Unauthorized API Access
1. **Threat Description**: Direct API requests bypassing the React frontend (via `curl` or scripts) without valid cookies or without sufficient authorization.
2. **Potential Impact**: Full bypass of frontend-only route guards.
3. **Security Mitigation**: `requireAuth` verifies an `HttpOnly` session cookie hashed with HMAC-SHA256 against `sessions` in PostgreSQL; all document/admin routes enforce server-side middleware.
4. **Relevant Implementation**: `server/src/middleware/authMiddleware.ts`, `server/src/routes/adminRoutes.ts`.
5. **Automated Test**: `g1_unauthorized_access.test.ts`.
6. **Remaining Limitations**: Availability of authenticated endpoints depends on PostgreSQL connectivity.

### 3.3 Permission Escalation
1. **Threat Description**: (a) A `VIEW` collaborator calls `/download` or `/share` directly; (b) a user submits `role: "ADMIN"` during registration; (c) a collaborator attempts to elevate themselves to `DOWNLOAD` or `OWNER`.
2. **Potential Impact**: Privilege escalation and unauthorized data exfiltration.
3. **Security Mitigation**: Zod schemas strip/reject disallowed fields (`registerSchema` has no `role`; `register` hardcodes `'USER'`; `shareDocumentSchema` only accepts `'VIEW' | 'DOWNLOAD'`). `authorizeDocumentAccess` permits `share`/`revoke`/`delete` only for `OWNER` (and explicitly audited `ADMIN`).
4. **Relevant Implementation**: `server/src/controllers/authController.ts`, `server/src/validators/documentValidators.ts`, `server/src/middleware/authorizationMiddleware.ts`.
5. **Automated Test**: `g3_permission_enforcement.test.ts`, `g4_owner_only_management.test.ts`, `attack_vectors.test.ts`.
6. **Remaining Limitations**: An `ADMIN` user has governance access to inspect metadata/audit logs and manage shares (all logged as `ADMIN_ACCESS`).

### 3.4 Revoked-Link Reuse
1. **Threat Description**: A formerly authorized collaborator saves `/api/documents/:id/view` or `/download` URLs and replays them after revocation.
2. **Potential Impact**: Continued access to confidential documents after offboarding.
3. **Security Mitigation**: No permanent public URLs or pre-signed object URLs are issued. Files stream exclusively through Express after querying `document_permissions WHERE revoked_at IS NULL`. Revoking sets `revoked_at = NOW()` inside a row-locked transaction.
4. **Relevant Implementation**: `server/src/controllers/shareController.ts`, `server/src/controllers/documentController.ts`, `server/src/middleware/authorizationMiddleware.ts`.
5. **Automated Test**: `g2_immediate_revocation.test.ts`.
6. **Remaining Limitations**: Revocation stops all **new** HTTP requests immediately; however, bytes already downloaded or rendered on a user's screen prior to revocation cannot be remotely recalled.

### 3.5 Session Theft, Hijacking & Fixation
1. **Threat Description**: Stealing tokens from `localStorage` via XSS, replaying expired/logged-out cookies, or fixing a session ID before login.
2. **Potential Impact**: Account takeover.
3. **Security Mitigation**: Session tokens are stored only in `HttpOnly`, `SameSite`, `Secure` (prod) cookies—never `localStorage`. Only `HMAC-SHA256(token)` is persisted in PostgreSQL. Login and registration destroy any existing session cookie and issue a fresh token. Logout deletes the session row immediately.
4. **Relevant Implementation**: `server/src/controllers/authController.ts`, `server/src/middleware/authMiddleware.ts`, `server/src/utils/crypto.ts`.
5. **Automated Test**: `attack_vectors.test.ts` (expired & logged-out session rejection).
6. **Remaining Limitations**: If a user's machine or TLS channel is compromised, an active `HttpOnly` cookie could still be proxied until expiration or logout.

### 3.6 Cross-Site Request Forgery (CSRF)
1. **Threat Description**: A malicious third-party website induces a logged-in user's browser to send state-changing requests (`POST /share`, `DELETE /documents/:id`).
2. **Potential Impact**: Unwanted sharing or deletion of confidential files.
3. **Security Mitigation**: All mutating authenticated endpoints enforce `requireCsrf`, verifying `X-CSRF-Token` against the session's server-stored `csrf_token` using `crypto.timingSafeEqual`, paired with strict CORS origin allowlisting (`CLIENT_URL`) and `SameSite` cookies.
4. **Relevant Implementation**: `server/src/middleware/authMiddleware.ts`, `client/src/services/api.ts`.
5. **Automated Test**: `attack_vectors.test.ts`.
6. **Remaining Limitations**: In cross-origin production deployments (`SameSite=None; Secure`), CSRF protection relies on CORS preventing cross-origin reading of `/api/auth/me` and strict `X-CSRF-Token` header verification.

### 3.7 Cross-Site Scripting (XSS)
1. **Threat Description**: Rendering uploaded HTML/SVG/JS documents inline in the same origin as the TrustVault application.
2. **Potential Impact**: Arbitrary script execution in the victim's session (allowing CSRF token theft or unauthorized API calls).
3. **Security Mitigation**: React escapes all rendered metadata; `.html`/`.htm`/`.svg`/`.js` uploads are forbidden; streamed previews enforce `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; sandbox`.
4. **Relevant Implementation**: `server/src/utils/fileValidation.ts`, `server/src/controllers/documentController.ts`.
5. **Automated Test**: `attack_vectors.test.ts`.
6. **Remaining Limitations**: Complex binary formats (PDF/Office) rely on browser PDF viewers / OS readers; sandbox CSP disables active script execution in browser previews.

### 3.8 SQL Injection
1. **Threat Description**: Supplying SQL metacharacters in email, search filters, or document ID parameters.
2. **Potential Impact**: Data exfiltration or authentication bypass.
3. **Security Mitigation**: Every query uses `node-postgres` parameterized statements (`$1, $2, ...`) combined with Zod schema validation and UUID format checks (`isValidUuid`).
4. **Relevant Implementation**: All controllers under `server/src/controllers/` and `server/src/middleware/authorizationMiddleware.ts`.
5. **Automated Test**: `attack_vectors.test.ts`.
6. **Remaining Limitations**: Future developers must maintain strict parameterized query discipline when adding SQL queries.

### 3.9 File Upload Attacks (Executables & MIME Spoofing)
1. **Threat Description**: Uploading `.exe`/ELF/script payloads or renaming a PNG/executable as `.pdf` with a forged `Content-Type` header.
2. **Potential Impact**: Malware distribution or parser exploits.
3. **Security Mitigation**: `validateUploadedFile` enforces `MAX_FILE_SIZE`, extension allowlist, dangerous magic-byte rejection (`MZ`, `ELF`, `#!`), and `file-type` buffer inspection matching magic bytes against the claimed extension. Text files reject NUL bytes and binary signatures.
4. **Relevant Implementation**: `server/src/utils/fileValidation.ts`.
5. **Automated Test**: `attack_vectors.test.ts`.
6. **Remaining Limitations**: Deep macro/embedded-payload scanning inside complex Office/PDF containers (e.g., ClamAV antivirus) is not integrated in this build.

### 3.10 Path Traversal
1. **Threat Description**: Supplying `../../etc/passwd` or `..\windows\system32` as `originalname` or manipulating storage keys.
2. **Potential Impact**: Arbitrary file overwrite or read on the host filesystem.
3. **Security Mitigation**: `sanitizeOriginalFilename` strips directory components and control characters; actual storage uses randomly generated 64-char hex `storageKey`s validated against `/^[a-f0-9]{64}$/` and canonical `path.resolve` prefix assertions.
4. **Relevant Implementation**: `server/src/utils/fileValidation.ts`, `server/src/services/storageService.ts`.
5. **Automated Test**: `attack_vectors.test.ts`.
6. **Remaining Limitations**: Relies on OS filesystem permissions for the `storage/` directory in local development mode.

### 3.11 Audit-Log Tampering
1. **Threat Description**: Modifying, deleting, or reordering `audit_logs` records to hide unauthorized access.
2. **Potential Impact**: Loss of forensic integrity and non-repudiation.
3. **Security Mitigation**:
   - Append-only API (zero `PUT`/`PATCH`/`DELETE` endpoints for audit logs).
   - PostgreSQL `BEFORE UPDATE OR DELETE OR TRUNCATE` triggers (`prevent_audit_log_mutation`) reject mutations at the database engine level.
   - Sequential `pg_advisory_xact_lock` + SHA-256 hash chaining (`entry_hash = SHA256(previous_hash + "|" + canonical_event)`).
   - `verifyAuditChain()` / `GET /api/audit/verify` recomputes and validates every link.
4. **Relevant Implementation**: `server/db/migrations/001_init.sql`, `server/src/services/auditService.ts`, `server/src/utils/auditCanonical.ts`.
5. **Automated Test**: `g5_audit_integrity.test.ts`.
6. **Remaining Limitations (Critical Honesty)**: **A hash chain inside PostgreSQL alone does NOT prevent a privileged database administrator (or an attacker who compromises the DB owner/superuser role) from disabling triggers, rewriting events, and recomputing the entire hash chain from the genesis hash.** To defend against full DB compromise, production deployments should periodically anchor the latest `(sequence, entry_hash)` to an external append-only WORM sink (e.g., AWS S3 Object Lock in Compliance Mode, an external syslog/SIEM collector, or an asymmetrically signed external transparency log).

### 3.12 Database Compromise & Insider Threats
1. **Threat Description**: Compromised application DB credentials or malicious DB administrator access.
2. **Potential Impact**: Direct reads of `documents` metadata or `users` emails.
3. **Security Mitigation**: Passwords are hashed with Argon2id (irreversible); session tokens are HMAC-SHA256 hashed; document file bytes reside in separate private storage rather than PostgreSQL; production DB roles should omit `ALTER TABLE` / `SUPERUSER` privileges from the runtime app role (`trustvault_app` with `INSERT, SELECT` only on `audit_logs`).
4. **Relevant Implementation**: `server/db/migrations/001_init.sql`, `server/src/controllers/authController.ts`.
5. **Automated Test**: `g5_audit_integrity.test.ts` (trigger enforcement).
6. **Remaining Limitations**: Local/default Neon owner connection used in development holds schema-owner rights; production should provision a least-privilege application database role.

### 3.13 Denial of Service (DoS)
1. **Threat Description**: Credential-stuffing/brute-force floods on `/api/auth/login` or `/register`, oversized file uploads, or API flooding.
2. **Potential Impact**: Resource exhaustion and degraded availability.
3. **Security Mitigation**: `express-rate-limit` on `/api/auth/login` & `/register` (`authRateLimiter`) and `/api` (`apiGeneralLimiter`), `multer` strict `MAX_FILE_SIZE` limit, and `express.json({ limit: '1mb' })`.
4. **Relevant Implementation**: `server/src/middleware/rateLimiters.ts`, `server/src/routes/documentRoutes.ts`.
5. **Automated Test**: `attack_vectors.test.ts` (HTTP 429 on brute-force login).
6. **Remaining Limitations**: Single-node in-memory rate-limiting counters reset on process restart; multi-instance production scaling should plug in a shared Redis store for `express-rate-limit`.

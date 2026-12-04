# TrustVault — Secure Document Sharing System

TrustVault is a security-first, full-stack enterprise document-sharing platform built with **React + Vite + Tailwind CSS**, **Node.js + Express**, and **Neon PostgreSQL**. Every document is private by default, stored outside public web directories, authorized synchronously on the server per request, revocable immediately, and tracked in a tamper-evident SHA-256 hash-chained audit ledger.

---

## Key Security Features

- **Zero-Trust Server-Side Authorization (`authorizeDocumentAccess`)**: Every metadata, preview, download, share, revoke, delete, and audit request queries PostgreSQL directly—never trusting JWT claims, cached permissions, or frontend UI state.
- **Private-by-Default Storage & Authenticated Streaming**: Uploaded files undergo magic-byte inspection (`file-type`), filename sanitization, and random 64-char hex `storage_key` assignment. Files are stored in private local storage (`storage/`) or private S3 (`STORAGE_PROVIDER=s3`) and streamed exclusively through Express with `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; sandbox`.
- **Immediate Revocation**: Revoking a collaborator sets `revoked_at` inside a row-locked transaction. Because zero public or long-lived signed URLs exist, all subsequent requests immediately fail with `HTTP 403`.
- **Granular `VIEW` vs `DOWNLOAD` Permissions**: `VIEW` collaborators can preview inline (`Content-Disposition: inline`) while `/download` returns `403`. `DOWNLOAD` collaborators can both preview and download.
- **Tamper-Evident Append-Only Audit Log**: Every security event is written transactionally with `pg_advisory_xact_lock` and chained via `entry_hash = SHA256(previous_hash + "|" + canonical_event)`. PostgreSQL `BEFORE UPDATE OR DELETE OR TRUNCATE` triggers block record mutation at the database engine level.
- **Hardened Authentication & CSRF**: Argon2id password hashing, `HttpOnly` + `SameSite` + `Secure` (prod) cookies backed by HMAC-SHA256 hashed server sessions in PostgreSQL, session fixation prevention, synchronizer `X-CSRF-Token` validation, and auth rate limiting.

---

## Technology Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, React Router v7, Axios, Lucide React
- **Backend**: Node.js, Express, TypeScript, Zod, Argon2, Multer v2, `file-type`, Helmet, `express-rate-limit`
- **Database**: Neon PostgreSQL via `node-postgres` (`pg`) with SQL migrations and triggers
- **Storage**: Pluggable `LocalPrivateStorage` (dev) and `S3PrivateStorage` (`@aws-sdk/client-s3`)
- **Testing**: Vitest, Supertest, Playwright

---

## Project Structure

```text
trustvault/
  client/
    src/
      components/       # ProtectedRoute, StatusBadge
      context/          # AuthContext (in-memory CSRF, HttpOnly session sync)
      layouts/          # DashboardLayout (responsive cybersecurity SaaS shell)
      pages/            # All 12 pages (Landing, SignUp, Login, Dashboard, Documents,
                        # SharedWithMe, Upload, Details, ManageSharing, AuditLogs,
                        # Profile, AdminDashboard)
      services/         # Axios client with automatic CSRF header injection
      types/            # Shared frontend TypeScript models
      utils/            # Formatting & safe error extraction
    tests/e2e/          # Playwright end-to-end security tests
  server/
    db/
      migrations/       # 001_init.sql (tables, partial unique index, audit triggers)
      migrate.js        # SQL migration runner
      seed.js           # Development account seeder
    src/
      config/           # Zod env validation & pg Pool/transaction helpers
      controllers/      # auth, document, share, audit, admin controllers
      middleware/       # requireAuth, requireCsrf, requireAdmin, authorizeDocumentAccess
      routes/           # Express REST routers
      services/         # auditService (hash-chain + verify), storageService (Local/S3)
      utils/            # crypto, auditCanonical, fileValidation, requestMeta
      validators/       # Zod request schemas
    tests/security/     # G1–G5 & attack-vector Supertest integration tests
  storage/              # Private local file store (git-ignored)
  THREATS.md            # Threat model, mitigations, and honest limitations
  PROMPTS.md            # AI-assisted engineering log & security review fixes
  .env.example          # Environment variable template
```

---

## Environment Setup

Copy `.env.example` to `.env` and populate your values:

```env
DATABASE_URL=postgresql://USER:PASSWORD@HOST/DATABASE?sslmode=require&channel_binding=require
SESSION_SECRET=<minimum-32-character-random-secret>
NODE_ENV=development
PORT=4000
CLIENT_URL=http://localhost:5173
STORAGE_PROVIDER=local
MAX_FILE_SIZE=10485760
```

For production private object storage (AWS S3 / Cloudflare R2):
```env
STORAGE_PROVIDER=s3
STORAGE_BUCKET=your-private-bucket
STORAGE_ACCESS_KEY=...
STORAGE_SECRET_KEY=...
STORAGE_REGION=us-east-1
```

---

## Installation & Database Setup

```bash
# 1. Install all monorepo dependencies
npm install

# 2. Apply PostgreSQL schema, partial unique index, and audit triggers
npm run db:migrate

# 3. (Optional) Seed development users (Admin, Alice, Bob)
npm run db:seed
```

Seeded dev credentials (for local testing only):
- Admin: `admin@trustvault.local` / `AdminVault#2026!`
- User 1: `alice@trustvault.local` / `AliceVault#2026!`
- User 2: `bob@trustvault.local` / `BobVault#2026!`

---

## Running Locally

```bash
# Start both backend (:4000) and frontend (:5173) concurrently
npm run dev
```

Or run separately:
```bash
npm run dev:server
npm run dev:client
```

---

## Running Security & E2E Tests

```bash
# Run all server unit/integration tests
npm test

# Run mandatory G1–G5 & attack-vector security test suite
npm run test:security

# Run Playwright end-to-end browser security tests
npm run test:e2e
```

---

## REST API Reference

### Authentication
- `POST /api/auth/register` — Register new `USER` account, sets `HttpOnly` cookie, returns `{ user, csrfToken }`
- `POST /api/auth/login` — Authenticate credentials, rotates session, returns `{ user, csrfToken }`
- `POST /api/auth/logout` — Destroys server session & clears cookie (CSRF required)
- `GET /api/auth/me` — Returns authenticated user & session CSRF token
- `PATCH /api/auth/profile` — Updates user display name (CSRF required)

### Documents
- `POST /api/documents` — Upload confidential document (multipart `file`, CSRF required)
- `GET /api/documents/dashboard` — Live statistics, recent documents, recent audit events
- `GET /api/documents/owned` — Documents owned by current user
- `GET /api/documents/shared-with-me` — Active shared documents (`revoked_at IS NULL`)
- `GET /api/documents/:id` — Document metadata (`view` auth check)
- `GET /api/documents/:id/view` — Stream inline preview (`view` auth check)
- `GET /api/documents/:id/download` — Stream original download (`download` auth check)
- `DELETE /api/documents/:id` — Soft-delete document & revoke all shares (`delete` auth check + CSRF)

### Sharing
- `GET /api/users/search?email=...` — Search registered users by email
- `POST /api/documents/:id/share` — Grant `VIEW` or `DOWNLOAD` access (`share` auth check + CSRF)
- `GET /api/documents/:id/shares` — List active collaborators (`share` auth check)
- `DELETE /api/documents/:id/share/:userId` — Immediately revoke collaborator (`revoke` auth check + CSRF)

### Audit & Admin
- `GET /api/audit` — Paginated, filterable audit logs (scoped to user's own docs/actions unless `ADMIN`)
- `GET /api/documents/:id/audit` — Document-specific audit history (`audit` auth check)
- `GET /api/audit/verify` — Cryptographically verify full SHA-256 hash chain
- `GET /api/admin/users` — Admin user inventory (audited)
- `GET /api/admin/documents` — Admin document inventory (audited)
- `GET /api/admin/audit` — Admin system-wide audit logs

---

## Deployment Guide

### Backend (Render or Railway)
1. Connect the repository and set root or build command:
   - Build: `npm install && npm run build --workspace=server`
   - Start: `npm run db:migrate && npm run start --workspace=server`
2. Set environment variables: `DATABASE_URL` (Neon), `SESSION_SECRET`, `NODE_ENV=production`, `CLIENT_URL=https://<your-vercel-domain>`, `STORAGE_PROVIDER=s3` (plus S3 bucket/keys).

### Frontend (Vercel)
1. Set Root Directory to `client`.
2. Build Command: `npm run build` | Output Directory: `dist`.
3. Set `VITE_API_URL=https://<your-backend-domain>`.
4. `client/vercel.json` handles SPA client-side routing rewrites.

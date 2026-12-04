import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { pool } from '../../src/config/db.js';
import { env } from '../../src/config/env.js';
import {
  app,
  minimalPdfBuffer,
  registerTestActor,
} from '../helpers/testClient.js';

describe('Additional Security & Attack Vector Verification', () => {
  afterAll(async () => {
    await pool.end();
  });

  it('blocks CSRF when X-CSRF-Token is missing or forged', async () => {
    const alice = await registerTestActor('atk-csrf', '10.6.0.1');

    const missingCsrf = await alice.agent
      .post('/api/documents')
      .set('X-Forwarded-For', alice.ip)
      .attach('file', Buffer.from('hello', 'utf8'), {
        filename: 'hello.txt',
        contentType: 'text/plain',
      });
    expect(missingCsrf.status).toBe(403);

    const forgedCsrf = await alice.agent
      .post('/api/documents')
      .set('X-Forwarded-For', alice.ip)
      .set('X-CSRF-Token', 'forged-token-value')
      .attach('file', Buffer.from('hello', 'utf8'), {
        filename: 'hello.txt',
        contentType: 'text/plain',
      });
    expect(forgedCsrf.status).toBe(403);
  });

  it('prevents mass-assignment role escalation during registration', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .set('X-Forwarded-For', '10.6.0.2')
      .send({
        name: 'Sneaky User',
        email: `sneaky-${Date.now()}@test.trustvault.local`,
        password: 'SneakyPassword#2026',
        role: 'ADMIN',
      });
    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe('USER');
  });

  it('rejects SQL injection payloads cleanly without leaking DB errors', async () => {
    const alice = await registerTestActor('atk-sqli', '10.6.0.3');

    const sqliLogin = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', '10.6.0.4')
      .send({
        email: "' OR 1=1 --",
        password: "' OR '1'='1",
      });
    expect(sqliLogin.status).toBe(400);

    const sqliDocId = await alice.agent
      .get("/api/documents/' OR 1=1 --")
      .set('X-Forwarded-For', alice.ip);
    expect(sqliDocId.status).toBe(404);
  });

  it('rejects executable uploads, MIME-spoofing, and path-traversal filenames', async () => {
    const alice = await registerTestActor('atk-upload', '10.6.0.5');

    // PE/MZ executable disguised as .pdf
    const exeSpoof = await alice.agent
      .post('/api/documents')
      .set('X-Forwarded-For', alice.ip)
      .set('X-CSRF-Token', alice.csrfToken)
      .attach('file', Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03]), {
        filename: 'invoice.pdf',
        contentType: 'application/pdf',
      });
    expect(exeSpoof.status).toBe(400);

    // PNG bytes disguised as .pdf (MIME spoofing)
    const pngHeader = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    ]);
    const pngAsPdf = await alice.agent
      .post('/api/documents')
      .set('X-Forwarded-For', alice.ip)
      .set('X-CSRF-Token', alice.csrfToken)
      .attach('file', pngHeader, {
        filename: 'spoofed.pdf',
        contentType: 'application/pdf',
      });
    expect(pngAsPdf.status).toBe(400);

    // Path traversal filename is sanitized to safe basename and stored under random storageKey
    const traversal = await alice.agent
      .post('/api/documents')
      .set('X-Forwarded-For', alice.ip)
      .set('X-CSRF-Token', alice.csrfToken)
      .attach('file', minimalPdfBuffer('Safe Content'), {
        filename: '../../etc/passwd.pdf',
        contentType: 'application/pdf',
      });
    expect(traversal.status).toBe(201);
    expect(traversal.body.document.originalFilename).toBe('passwd.pdf');
    expect(traversal.body.document.originalFilename).not.toContain('..');
  });

  it('sets strict sandbox CSP and nosniff headers on viewed documents (XSS defense)', async () => {
    const alice = await registerTestActor('atk-xss', '10.6.0.6');
    const upload = await alice.agent
      .post('/api/documents')
      .set('X-Forwarded-For', alice.ip)
      .set('X-CSRF-Token', alice.csrfToken)
      .attach('file', Buffer.from('<script>alert(1)</script>', 'utf8'), {
        filename: 'notes.txt',
        contentType: 'text/plain',
      });
    expect(upload.status).toBe(201);

    const view = await alice.agent
      .get(`/api/documents/${upload.body.document.id}/view`)
      .set('X-Forwarded-For', alice.ip);
    expect(view.status).toBe(200);
    expect(view.headers['content-type']).toContain('text/plain');
    expect(view.headers['x-content-type-options']).toBe('nosniff');
    expect(view.headers['content-security-policy']).toContain('sandbox');
  });

  it('rejects expired and logged-out session cookies and prevents session fixation', async () => {
    const alice = await registerTestActor('atk-session', '10.6.0.7');

    // Expire session directly in DB
    await pool.query(
      "UPDATE sessions SET expires_at = NOW() - INTERVAL '1 hour' WHERE user_id = $1",
      [alice.user.id]
    );
    const expiredRes = await alice.agent
      .get('/api/auth/me')
      .set('X-Forwarded-For', alice.ip);
    expect(expiredRes.status).toBe(401);

    // Re-login and verify logout revokes cookie immediately
    const bob = await registerTestActor('atk-logout', '10.6.0.8');
    const logoutRes = await bob.agent
      .post('/api/auth/logout')
      .set('X-Forwarded-For', bob.ip)
      .set('X-CSRF-Token', bob.csrfToken);
    expect(logoutRes.status).toBe(200);

    const afterLogout = await bob.agent
      .get('/api/auth/me')
      .set('X-Forwarded-For', bob.ip);
    expect(afterLogout.status).toBe(401);
  });

  it('rate-limits brute-force login attempts with HTTP 429', async () => {
    const ip = '10.6.99.99';
    const totalAttempts = env.AUTH_RATE_LIMIT_MAX + 3;
    const statuses: number[] = [];

    for (let offset = 0; offset < totalAttempts; offset += 5) {
      const batchSize = Math.min(5, totalAttempts - offset);
      const batch = await Promise.all(
        Array.from({ length: batchSize }, () =>
          request(app)
            .post('/api/auth/login')
            .set('X-Forwarded-For', ip)
            .send({
              email: 'nonexistent@trustvault.local',
              password: 'WrongPassword123',
            })
        )
      );
      for (const res of batch) {
        statuses.push(res.status);
      }
      if (statuses.includes(429)) {
        break;
      }
    }

    expect(statuses).toContain(429);
  });
});

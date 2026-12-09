import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { pool } from '../../src/config/db.js';
import {
  app,
  minimalPdfBuffer,
  registerTestActor,
} from '../helpers/testClient.js';

describe('G1 — No Unauthorized Access', () => {
  afterAll(async () => {
    await pool.end();
  });

  it('denies unauthenticated and unauthorized User B access to User A private document across all endpoints', async () => {
    const userA = await registerTestActor('g1-alice', '10.1.0.1');
    const userB = await registerTestActor('g1-bob', '10.1.0.2');

    // User A uploads a private PDF
    const uploadRes = await userA.agent
      .post('/api/documents')
      .set('X-Forwarded-For', userA.ip)
      .set('X-CSRF-Token', userA.csrfToken)
      .attach('file', minimalPdfBuffer('Secret Merger Plan'), {
        filename: 'merger-plan.pdf',
        contentType: 'application/pdf',
      });

    expect(uploadRes.status).toBe(201);
    const docId = uploadRes.body.document.id;
    expect(uploadRes.body.document.storageKey).toBeUndefined();

    // Unauthenticated access must fail with 401
    const unauthView = await request(app).get(`/api/documents/${docId}/view`);
    expect(unauthView.status).toBe(401);

    const unauthDownload = await request(app).get(
      `/api/documents/${docId}/download`
    );
    expect(unauthDownload.status).toBe(401);

    // User B tries metadata, view, download, audit, shares — all must be denied (403)
    const metaRes = await userB.agent
      .get(`/api/documents/${docId}`)
      .set('X-Forwarded-For', userB.ip);
    expect(metaRes.status).toBe(403);
    expect(metaRes.body.document).toBeUndefined();

    const viewRes = await userB.agent
      .get(`/api/documents/${docId}/view`)
      .set('X-Forwarded-For', userB.ip);
    expect(viewRes.status).toBe(403);

    const downloadRes = await userB.agent
      .get(`/api/documents/${docId}/download`)
      .set('X-Forwarded-For', userB.ip);
    expect(downloadRes.status).toBe(403);

    const auditRes = await userB.agent
      .get(`/api/documents/${docId}/audit`)
      .set('X-Forwarded-For', userB.ip);
    expect(auditRes.status).toBe(403);

    // Guessing another UUID returns 404 without leaking internals
    const fakeId = '00000000-0000-4000-8000-000000000099';
    const guessRes = await userB.agent
      .get(`/api/documents/${fakeId}`)
      .set('X-Forwarded-For', userB.ip);
    expect(guessRes.status).toBe(404);
  });
});

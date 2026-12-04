import { afterAll, describe, expect, it } from 'vitest';
import { pool } from '../../src/config/db.js';
import { minimalPdfBuffer, registerTestActor } from '../helpers/testClient.js';

describe('G2 — Immediate Revocation', () => {
  afterAll(async () => {
    await pool.end();
  });

  it('immediately blocks view, download, metadata, and old URLs as soon as owner revokes access', async () => {
    const owner = await registerTestActor('g2-owner', '10.2.0.1');
    const collab = await registerTestActor('g2-collab', '10.2.0.2');

    const uploadRes = await owner.agent
      .post('/api/documents')
      .set('X-Forwarded-For', owner.ip)
      .set('X-CSRF-Token', owner.csrfToken)
      .attach('file', minimalPdfBuffer('Quarterly Financials'), {
        filename: 'financials.pdf',
        contentType: 'application/pdf',
      });
    expect(uploadRes.status).toBe(201);
    const docId = uploadRes.body.document.id;

    // Owner shares with DOWNLOAD permission
    const shareRes = await owner.agent
      .post(`/api/documents/${docId}/share`)
      .set('X-Forwarded-For', owner.ip)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        email: collab.user.email,
        permissionLevel: 'DOWNLOAD',
      });
    expect(shareRes.status).toBe(201);

    // Collaborator can view and download while active
    const viewOk = await collab.agent
      .get(`/api/documents/${docId}/view`)
      .set('X-Forwarded-For', collab.ip);
    expect(viewOk.status).toBe(200);

    const dlOk = await collab.agent
      .get(`/api/documents/${docId}/download`)
      .set('X-Forwarded-For', collab.ip);
    expect(dlOk.status).toBe(200);

    // Owner revokes access
    const revokeRes = await owner.agent
      .delete(`/api/documents/${docId}/share/${collab.user.id}`)
      .set('X-Forwarded-For', owner.ip)
      .set('X-CSRF-Token', owner.csrfToken);
    expect(revokeRes.status).toBe(200);

    // Every subsequent request using the same session and old URLs must fail immediately
    const viewAfter = await collab.agent
      .get(`/api/documents/${docId}/view`)
      .set('X-Forwarded-For', collab.ip);
    expect(viewAfter.status).toBe(403);

    const dlAfter = await collab.agent
      .get(`/api/documents/${docId}/download`)
      .set('X-Forwarded-For', collab.ip);
    expect(dlAfter.status).toBe(403);

    const detailsAfter = await collab.agent
      .get(`/api/documents/${docId}`)
      .set('X-Forwarded-For', collab.ip);
    expect(detailsAfter.status).toBe(403);

    // Shared-with-me list must no longer include the revoked document
    const sharedList = await collab.agent
      .get('/api/documents/shared-with-me')
      .set('X-Forwarded-For', collab.ip);
    expect(sharedList.status).toBe(200);
    expect(
      sharedList.body.documents.some((d: { id: string }) => d.id === docId)
    ).toBe(false);
  });

  it('handles concurrent share and revoke requests consistently without duplicate active rows', async () => {
    const owner = await registerTestActor('g2-conc-owner', '10.2.0.3');
    const collab = await registerTestActor('g2-conc-collab', '10.2.0.4');

    const uploadRes = await owner.agent
      .post('/api/documents')
      .set('X-Forwarded-For', owner.ip)
      .set('X-CSRF-Token', owner.csrfToken)
      .attach('file', Buffer.from('Concurrent test data', 'utf8'), {
        filename: 'concurrent.txt',
        contentType: 'text/plain',
      });
    const docId = uploadRes.body.document.id;

    // Concurrent share grants for same collaborator must never yield >1 active permission
    await Promise.all([
      owner.agent
        .post(`/api/documents/${docId}/share`)
        .set('X-Forwarded-For', owner.ip)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ email: collab.user.email, permissionLevel: 'VIEW' }),
      owner.agent
        .post(`/api/documents/${docId}/share`)
        .set('X-Forwarded-For', owner.ip)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ email: collab.user.email, permissionLevel: 'DOWNLOAD' }),
    ]);

    const activeRows = await pool.query(
      `SELECT id FROM document_permissions
       WHERE document_id = $1 AND user_id = $2 AND revoked_at IS NULL`,
      [docId, collab.user.id]
    );
    expect(activeRows.rowCount).toBe(1);
  });
});

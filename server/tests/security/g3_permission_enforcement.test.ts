import { afterAll, describe, expect, it } from 'vitest';
import { pool } from '../../src/config/db.js';
import { minimalPdfBuffer, registerTestActor } from '../helpers/testClient.js';

describe('G3 — Permission Enforcement (VIEW vs DOWNLOAD)', () => {
  afterAll(async () => {
    await pool.end();
  });

  it('allows preview for VIEW but blocks download, then allows download once upgraded to DOWNLOAD', async () => {
    const owner = await registerTestActor('g3-owner', '10.3.0.1');
    const userB = await registerTestActor('g3-userb', '10.3.0.2');

    const uploadRes = await owner.agent
      .post('/api/documents')
      .set('X-Forwarded-For', owner.ip)
      .set('X-CSRF-Token', owner.csrfToken)
      .attach('file', minimalPdfBuffer('Board Deck'), {
        filename: 'board-deck.pdf',
        contentType: 'application/pdf',
      });
    const docId = uploadRes.body.document.id;

    // Grant VIEW permission
    const grantView = await owner.agent
      .post(`/api/documents/${docId}/share`)
      .set('X-Forwarded-For', owner.ip)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ email: userB.user.email, permissionLevel: 'VIEW' });
    expect(grantView.status).toBe(201);

    // User B CAN view
    const viewRes = await userB.agent
      .get(`/api/documents/${docId}/view`)
      .set('X-Forwarded-For', userB.ip);
    expect(viewRes.status).toBe(200);
    expect(viewRes.headers['content-disposition']).toMatch(/^inline/);

    // User B CANNOT download
    const dlBlocked = await userB.agent
      .get(`/api/documents/${docId}/download`)
      .set('X-Forwarded-For', userB.ip);
    expect(dlBlocked.status).toBe(403);

    // User B CANNOT elevate their own permission
    const selfElevate = await userB.agent
      .post(`/api/documents/${docId}/share`)
      .set('X-Forwarded-For', userB.ip)
      .set('X-CSRF-Token', userB.csrfToken)
      .send({ email: userB.user.email, permissionLevel: 'DOWNLOAD' });
    expect(selfElevate.status).toBe(403);

    // Owner upgrades User B to DOWNLOAD
    const grantDl = await owner.agent
      .post(`/api/documents/${docId}/share`)
      .set('X-Forwarded-For', owner.ip)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ email: userB.user.email, permissionLevel: 'DOWNLOAD' });
    expect(grantDl.status).toBe(201);

    // User B CAN now download
    const dlAllowed = await userB.agent
      .get(`/api/documents/${docId}/download`)
      .set('X-Forwarded-For', userB.ip);
    expect(dlAllowed.status).toBe(200);
    expect(dlAllowed.headers['content-disposition']).toMatch(/^attachment/);
  });
});

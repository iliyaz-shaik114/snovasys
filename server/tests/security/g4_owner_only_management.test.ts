import { afterAll, describe, expect, it } from 'vitest';
import { pool } from '../../src/config/db.js';
import { registerTestActor } from '../helpers/testClient.js';

describe('G4 — Owner-Only Management', () => {
  afterAll(async () => {
    await pool.end();
  });

  it('refuses share, revoke, and delete attempts by non-owner collaborators or outsiders', async () => {
    const owner = await registerTestActor('g4-owner', '10.4.0.1');
    const collabB = await registerTestActor('g4-collab-b', '10.4.0.2');
    const collabC = await registerTestActor('g4-collab-c', '10.4.0.3');

    const uploadRes = await owner.agent
      .post('/api/documents')
      .set('X-Forwarded-For', owner.ip)
      .set('X-CSRF-Token', owner.csrfToken)
      .attach('file', Buffer.from('Internal policy', 'utf8'), {
        filename: 'policy.txt',
        contentType: 'text/plain',
      });
    const docId = uploadRes.body.document.id;

    // Owner shares with B (DOWNLOAD) and C (VIEW)
    await owner.agent
      .post(`/api/documents/${docId}/share`)
      .set('X-Forwarded-For', owner.ip)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ email: collabB.user.email, permissionLevel: 'DOWNLOAD' });

    await owner.agent
      .post(`/api/documents/${docId}/share`)
      .set('X-Forwarded-For', owner.ip)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ email: collabC.user.email, permissionLevel: 'VIEW' });

    // B (even with DOWNLOAD) cannot share with another user
    const bShare = await collabB.agent
      .post(`/api/documents/${docId}/share`)
      .set('X-Forwarded-For', collabB.ip)
      .set('X-CSRF-Token', collabB.csrfToken)
      .send({ email: collabC.user.email, permissionLevel: 'DOWNLOAD' });
    expect(bShare.status).toBe(403);

    // B cannot revoke C
    const bRevoke = await collabB.agent
      .delete(`/api/documents/${docId}/share/${collabC.user.id}`)
      .set('X-Forwarded-For', collabB.ip)
      .set('X-CSRF-Token', collabB.csrfToken);
    expect(bRevoke.status).toBe(403);

    // B cannot delete owner's document
    const bDelete = await collabB.agent
      .delete(`/api/documents/${docId}`)
      .set('X-Forwarded-For', collabB.ip)
      .set('X-CSRF-Token', collabB.csrfToken);
    expect(bDelete.status).toBe(403);

    // Verify document is still active and C still has VIEW access
    const cView = await collabC.agent
      .get(`/api/documents/${docId}/view`)
      .set('X-Forwarded-For', collabC.ip);
    expect(cView.status).toBe(200);
  });
});

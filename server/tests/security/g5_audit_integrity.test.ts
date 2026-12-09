import { afterAll, describe, expect, it } from 'vitest';
import { pool } from '../../src/config/db.js';
import { verifyAuditChain } from '../../src/services/auditService.js';
import { registerTestActor } from '../helpers/testClient.js';

describe('G5 — Tamper-Evident Audit Integrity', () => {
  afterAll(async () => {
    await pool.end();
  });

  it('records security events, blocks SQL UPDATE/DELETE via triggers, and detects tampering', async () => {
    const owner = await registerTestActor('g5-owner', '10.5.0.1');
    const outsider = await registerTestActor('g5-outsider', '10.5.0.2');

    const uploadRes = await owner.agent
      .post('/api/documents')
      .set('X-Forwarded-For', owner.ip)
      .set('X-CSRF-Token', owner.csrfToken)
      .attach('file', Buffer.from('Audit integrity check', 'utf8'), {
        filename: 'audit-target.txt',
        contentType: 'text/plain',
      });
    const docId = uploadRes.body.document.id;

    // Trigger an ACCESS_DENIED audit event
    const denied = await outsider.agent
      .get(`/api/documents/${docId}/view`)
      .set('X-Forwarded-For', outsider.ip);
    expect(denied.status).toBe(403);

    // Outsider cannot read owner's document audit logs
    const outsiderAudit = await outsider.agent
      .get(`/api/documents/${docId}/audit`)
      .set('X-Forwarded-For', outsider.ip);
    expect(outsiderAudit.status).toBe(403);

    // Owner sees both DOCUMENT_UPLOAD and ACCESS_DENIED in document audit log
    const ownerAudit = await owner.agent
      .get(`/api/documents/${docId}/audit`)
      .set('X-Forwarded-For', owner.ip);
    expect(ownerAudit.status).toBe(200);
    const actions = ownerAudit.body.logs.map((l: { action: string }) => l.action);
    expect(actions).toContain('DOCUMENT_UPLOAD');
    expect(actions).toContain('ACCESS_DENIED');

    // Hash-chain verification succeeds on intact log
    const verifyRes = await owner.agent
      .get('/api/audit/verify')
      .set('X-Forwarded-For', owner.ip);
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.verification.valid).toBe(true);

    // Database triggers must block UPDATE and DELETE on audit_logs
    await expect(
      pool.query("UPDATE audit_logs SET action = 'TAMPERED' WHERE sequence = 1")
    ).rejects.toThrow(/append-only/i);

    await expect(
      pool.query('DELETE FROM audit_logs WHERE sequence = 1')
    ).rejects.toThrow(/append-only/i);

    // Simulate privileged DB tampering inside a rolled-back transaction and verify detection
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        'ALTER TABLE audit_logs DISABLE TRIGGER trg_audit_logs_no_update'
      );
      await client.query(
        "UPDATE audit_logs SET action = 'FORGED_ACTION' WHERE document_id = $1",
        [docId]
      );
      const tamperedCheck = await verifyAuditChain(client);
      expect(tamperedCheck.valid).toBe(false);
      expect(tamperedCheck.brokenAtSequence).not.toBeNull();
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
});

import { describe, expect, it } from 'vitest';
import {
  GENESIS_HASH,
  computeAuditEntryHash,
} from '../../src/utils/auditCanonical.js';
import { constantTimeEqual, isValidUuid } from '../../src/utils/crypto.js';
import {
  FileValidationError,
  sanitizeOriginalFilename,
  validateUploadedFile,
} from '../../src/utils/fileValidation.js';

describe('Security Utilities Unit Tests', () => {
  it('canonicalizes audit events deterministically regardless of metadata key order', () => {
    const base = {
      id: '11111111-1111-4111-8111-111111111111',
      actorId: '22222222-2222-4222-8222-222222222222',
      action: 'DOCUMENT_SHARE',
      documentId: '33333333-3333-4333-8333-333333333333',
      targetUserId: '44444444-4444-4444-8444-444444444444',
      timestampIso: '2026-12-04T12:00:00.000Z',
      ipAddress: '127.0.0.1',
      userAgent: 'Vitest',
    };

    const h1 = computeAuditEntryHash(GENESIS_HASH, {
      ...base,
      metadata: { b: 2, a: 1 },
    });
    const h2 = computeAuditEntryHash(GENESIS_HASH, {
      ...base,
      metadata: { a: 1, b: 2 },
    });

    expect(h1).toHaveLength(64);
    expect(h1).toBe(h2);
  });

  it('sanitizes traversal filenames and rejects dangerous file types', async () => {
    expect(sanitizeOriginalFilename('../../etc/passwd')).toBe('passwd');
    expect(sanitizeOriginalFilename('..\\..\\secret\\report.pdf')).toBe(
      'report.pdf'
    );

    await expect(
      validateUploadedFile({
        originalname: 'evil.html',
        mimetype: 'text/html',
        size: 20,
        buffer: Buffer.from('<script>alert(1)</script>', 'utf8'),
      })
    ).rejects.toBeInstanceOf(FileValidationError);

    await expect(
      validateUploadedFile({
        originalname: 'binary.txt',
        mimetype: 'text/plain',
        size: 5,
        buffer: Buffer.from([0x41, 0x00, 0x42]),
      })
    ).rejects.toBeInstanceOf(FileValidationError);
  });

  it('validates UUIDs and performs constant-time string comparisons', () => {
    expect(isValidUuid('550e8400-e29b-41d4-a716-446655440000')).toBe(true);
    expect(isValidUuid("' OR 1=1 --")).toBe(false);
    expect(constantTimeEqual('abc123', 'abc123')).toBe(true);
    expect(constantTimeEqual('abc123', 'abc124')).toBe(false);
    expect(constantTimeEqual('abc', 'abcd')).toBe(false);
  });
});

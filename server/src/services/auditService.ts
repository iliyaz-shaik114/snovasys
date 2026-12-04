import crypto from 'node:crypto';
import type pg from 'pg';
import { type DbClient, pool, withTransaction } from '../config/db.js';
import {
  GENESIS_HASH,
  computeAuditEntryHash,
} from '../utils/auditCanonical.js';

export const AUDIT_ACTIONS = {
  USER_REGISTER: 'USER_REGISTER',
  AUTH_LOGIN_SUCCESS: 'AUTH_LOGIN_SUCCESS',
  AUTH_LOGIN_FAILED: 'AUTH_LOGIN_FAILED',
  AUTH_LOGOUT: 'AUTH_LOGOUT',
  DOCUMENT_UPLOAD: 'DOCUMENT_UPLOAD',
  DOCUMENT_VIEW: 'DOCUMENT_VIEW',
  DOCUMENT_DOWNLOAD: 'DOCUMENT_DOWNLOAD',
  DOCUMENT_SHARE: 'DOCUMENT_SHARE',
  DOCUMENT_REVOKE: 'DOCUMENT_REVOKE',
  DOCUMENT_DELETE: 'DOCUMENT_DELETE',
  ACCESS_DENIED: 'ACCESS_DENIED',
  ADMIN_ACCESS: 'ADMIN_ACCESS',
  ADMIN_AUDIT_VERIFY: 'ADMIN_AUDIT_VERIFY',
} as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];

export interface RecordAuditInput {
  actorId?: string | null;
  action: AuditAction | string;
  documentId?: string | null;
  targetUserId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown> | null;
}

const AUDIT_CHAIN_LOCK_ID = 987654321;

async function insertAuditEntry(
  client: pg.PoolClient,
  input: RecordAuditInput
) {
  // Serialize hash-chain appends across concurrent transactions to prevent forks
  await client.query(`SELECT pg_advisory_xact_lock(${AUDIT_CHAIN_LOCK_ID})`);

  const lastRes = await client.query<{ entry_hash: string }>(
    `SELECT entry_hash FROM audit_logs ORDER BY sequence DESC LIMIT 1`
  );

  const previousHash = lastRes.rows[0]?.entry_hash ?? GENESIS_HASH;
  const id = crypto.randomUUID();
  const timestamp = new Date();
  const metadata = input.metadata ?? null;
  const ipAddress = input.ipAddress ? input.ipAddress.slice(0, 64) : null;
  const userAgent = input.userAgent ? input.userAgent.slice(0, 512) : null;

  const entryHash = computeAuditEntryHash(previousHash, {
    id,
    actorId: input.actorId ?? null,
    action: input.action,
    documentId: input.documentId ?? null,
    targetUserId: input.targetUserId ?? null,
    timestampIso: timestamp.toISOString(),
    ipAddress,
    userAgent,
    metadata,
  });

  const inserted = await client.query(
    `INSERT INTO audit_logs (
      id, actor_id, action, document_id, target_user_id,
      timestamp, ip_address, user_agent, metadata, previous_hash, entry_hash
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11)
    RETURNING *`,
    [
      id,
      input.actorId ?? null,
      input.action,
      input.documentId ?? null,
      input.targetUserId ?? null,
      timestamp,
      ipAddress,
      userAgent,
      metadata === null ? null : JSON.stringify(metadata),
      previousHash,
      entryHash,
    ]
  );

  return inserted.rows[0];
}

export async function recordAuditEvent(
  input: RecordAuditInput,
  client?: pg.PoolClient
) {
  if (client) {
    return insertAuditEntry(client, input);
  }
  return withTransaction((txClient) => insertAuditEntry(txClient, input));
}

export interface AuditVerificationResult {
  valid: boolean;
  totalEntries: number;
  verifiedEntries: number;
  brokenAtSequence: number | null;
  brokenEntryId: string | null;
  reason: string | null;
}

interface RawAuditRow {
  id: string;
  sequence: number;
  actor_id: string | null;
  action: string;
  document_id: string | null;
  target_user_id: string | null;
  timestamp: Date;
  ip_address: string | null;
  user_agent: string | null;
  metadata: unknown;
  previous_hash: string;
  entry_hash: string;
}

export async function verifyAuditChain(
  db: DbClient = pool
): Promise<AuditVerificationResult> {
  const res = await db.query<RawAuditRow>(
    `SELECT id, sequence, actor_id, action, document_id, target_user_id,
            timestamp, ip_address, user_agent, metadata, previous_hash, entry_hash
     FROM audit_logs
     ORDER BY sequence ASC`
  );
  const entries = res.rows;

  let expectedPreviousHash = GENESIS_HASH;
  let verifiedCount = 0;

  for (const entry of entries) {
    if (entry.previous_hash !== expectedPreviousHash) {
      return {
        valid: false,
        totalEntries: entries.length,
        verifiedEntries: verifiedCount,
        brokenAtSequence: entry.sequence,
        brokenEntryId: entry.id,
        reason: `Previous hash mismatch at sequence ${entry.sequence}: expected ${expectedPreviousHash}, found ${entry.previous_hash}`,
      };
    }

    const recomputed = computeAuditEntryHash(entry.previous_hash, {
      id: entry.id,
      actorId: entry.actor_id,
      action: entry.action,
      documentId: entry.document_id,
      targetUserId: entry.target_user_id,
      timestampIso: new Date(entry.timestamp).toISOString(),
      ipAddress: entry.ip_address,
      userAgent: entry.user_agent,
      metadata: entry.metadata ?? null,
    });

    if (recomputed !== entry.entry_hash) {
      return {
        valid: false,
        totalEntries: entries.length,
        verifiedEntries: verifiedCount,
        brokenAtSequence: entry.sequence,
        brokenEntryId: entry.id,
        reason: `Entry hash mismatch at sequence ${entry.sequence}: record contents appear tampered`,
      };
    }

    expectedPreviousHash = entry.entry_hash;
    verifiedCount += 1;
  }

  return {
    valid: true,
    totalEntries: entries.length,
    verifiedEntries: verifiedCount,
    brokenAtSequence: null,
    brokenEntryId: null,
    reason: null,
  };
}

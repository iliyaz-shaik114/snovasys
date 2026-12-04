import { sha256Hex } from './crypto.js';

export const GENESIS_HASH = '0'.repeat(64);

export interface CanonicalAuditPayload {
  id: string;
  actorId: string | null;
  action: string;
  documentId: string | null;
  targetUserId: string | null;
  timestampIso: string;
  ipAddress: string | null;
  userAgent: string | null;
  metadata: unknown;
}

function sortObjectKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortObjectKeys);
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      const val = record[key];
      if (val !== undefined) {
        sorted[key] = sortObjectKeys(val);
      }
    }
    return sorted;
  }
  return value;
}

export function canonicalizeAuditEvent(payload: CanonicalAuditPayload): string {
  const normalized = {
    id: payload.id,
    actorId: payload.actorId ?? null,
    action: payload.action,
    documentId: payload.documentId ?? null,
    targetUserId: payload.targetUserId ?? null,
    timestampIso: payload.timestampIso,
    ipAddress: payload.ipAddress ?? null,
    userAgent: payload.userAgent ?? null,
    metadata: sortObjectKeys(payload.metadata ?? null),
  };
  return JSON.stringify(normalized);
}

export function computeAuditEntryHash(
  previousHash: string,
  payload: CanonicalAuditPayload
): string {
  const canonical = canonicalizeAuditEvent(payload);
  return sha256Hex(`${previousHash}|${canonical}`);
}

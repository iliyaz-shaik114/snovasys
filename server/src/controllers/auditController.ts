import type { NextFunction, Request, Response } from 'express';
import { pool } from '../config/db.js';
import {
  AUDIT_ACTIONS,
  recordAuditEvent,
  verifyAuditChain,
} from '../services/auditService.js';
import { extractRequestMeta } from '../utils/requestMeta.js';

function parsePagination(req: Request) {
  const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);
  const limit = Math.min(
    100,
    Math.max(1, Number.parseInt(String(req.query.limit ?? '25'), 10) || 25)
  );
  return { page, limit, offset: (page - 1) * limit };
}

function mapAuditRow(r: Record<string, unknown>) {
  return {
    id: r.id,
    sequence: r.sequence,
    actorId: r.actor_id,
    action: r.action,
    documentId: r.document_id,
    targetUserId: r.target_user_id,
    timestamp: r.timestamp,
    ipAddress: r.ip_address,
    userAgent: r.user_agent,
    metadata: r.metadata,
    previousHash: r.previous_hash,
    entryHash: r.entry_hash,
    actor: r.actor_id
      ? { id: r.actor_id, name: r.actor_name, email: r.actor_email }
      : null,
    document: r.document_id
      ? { id: r.document_id, originalFilename: r.doc_filename }
      : null,
    targetUser: r.target_user_id
      ? { id: r.target_user_id, name: r.target_name, email: r.target_email }
      : null,
  };
}

export async function listAuditLogs(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { page, limit, offset } = parsePagination(req);
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (req.user!.role !== 'ADMIN') {
      params.push(req.user!.id);
      conditions.push(`(doc.owner_id = $${params.length} OR a.actor_id = $${params.length})`);
    }

    if (typeof req.query.action === 'string' && req.query.action.trim()) {
      params.push(req.query.action.trim());
      conditions.push(`a.action = $${params.length}`);
    }

    if (typeof req.query.search === 'string' && req.query.search.trim()) {
      params.push(`%${req.query.search.trim()}%`);
      const idx = params.length;
      conditions.push(
        `(a.action ILIKE $${idx} OR a.ip_address ILIKE $${idx} OR actor.email ILIKE $${idx} OR actor.name ILIKE $${idx} OR tu.email ILIKE $${idx} OR doc.original_filename ILIKE $${idx})`
      );
    }

    if (typeof req.query.from === 'string' && req.query.from) {
      const fromDate = new Date(req.query.from);
      if (!Number.isNaN(fromDate.getTime())) {
        params.push(fromDate);
        conditions.push(`a.timestamp >= $${params.length}`);
      }
    }

    if (typeof req.query.to === 'string' && req.query.to) {
      const toDate = new Date(req.query.to);
      if (!Number.isNaN(toDate.getTime())) {
        params.push(toDate);
        conditions.push(`a.timestamp <= $${params.length}`);
      }
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countQuery = `
      SELECT COUNT(*) AS count
      FROM audit_logs a
      LEFT JOIN users actor ON actor.id = a.actor_id
      LEFT JOIN documents doc ON doc.id = a.document_id
      LEFT JOIN users tu ON tu.id = a.target_user_id
      ${whereClause}
    `;

    const dataParams = [...params, limit, offset];
    const dataQuery = `
      SELECT a.id, a.sequence, a.actor_id, a.action, a.document_id, a.target_user_id,
             a.timestamp, a.ip_address, a.user_agent, a.metadata, a.previous_hash, a.entry_hash,
             actor.name AS actor_name, actor.email AS actor_email,
             doc.original_filename AS doc_filename,
             tu.name AS target_name, tu.email AS target_email
      FROM audit_logs a
      LEFT JOIN users actor ON actor.id = a.actor_id
      LEFT JOIN documents doc ON doc.id = a.document_id
      LEFT JOIN users tu ON tu.id = a.target_user_id
      ${whereClause}
      ORDER BY a.sequence DESC
      LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}
    `;

    const [countRes, logsRes] = await Promise.all([
      pool.query<{ count: string }>(countQuery, params),
      pool.query(dataQuery, dataParams),
    ]);

    const total = Number.parseInt(countRes.rows[0].count, 10);

    res.status(200).json({
      logs: logsRes.rows.map(mapAuditRow),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function listDocumentAuditLogs(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const auth = req.documentAuth!;
    const { page, limit, offset } = parsePagination(req);

    if (auth.isAdminOverride) {
      const meta = extractRequestMeta(req);
      await recordAuditEvent({
        actorId: req.user!.id,
        action: AUDIT_ACTIONS.ADMIN_ACCESS,
        documentId: auth.document.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { operation: 'VIEW_DOCUMENT_AUDIT' },
      });
    }

    const [countRes, logsRes] = await Promise.all([
      pool.query<{ count: string }>(
        'SELECT COUNT(*) AS count FROM audit_logs WHERE document_id = $1',
        [auth.document.id]
      ),
      pool.query(
        `SELECT a.id, a.sequence, a.actor_id, a.action, a.document_id, a.target_user_id,
                a.timestamp, a.ip_address, a.user_agent, a.metadata, a.previous_hash, a.entry_hash,
                actor.name AS actor_name, actor.email AS actor_email,
                doc.original_filename AS doc_filename,
                tu.name AS target_name, tu.email AS target_email
         FROM audit_logs a
         LEFT JOIN users actor ON actor.id = a.actor_id
         LEFT JOIN documents doc ON doc.id = a.document_id
         LEFT JOIN users tu ON tu.id = a.target_user_id
         WHERE a.document_id = $1
         ORDER BY a.sequence DESC
         LIMIT $2 OFFSET $3`,
        [auth.document.id, limit, offset]
      ),
    ]);

    const total = Number.parseInt(countRes.rows[0].count, 10);

    res.status(200).json({
      logs: logsRes.rows.map(mapAuditRow),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function verifyAuditLogs(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const result = await verifyAuditChain();
    const meta = extractRequestMeta(req);

    await recordAuditEvent({
      actorId: req.user!.id,
      action: AUDIT_ACTIONS.ADMIN_AUDIT_VERIFY,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        valid: result.valid,
        totalEntries: result.totalEntries,
      },
    });

    res.status(200).json({ verification: result });
  } catch (err) {
    next(err);
  }
}

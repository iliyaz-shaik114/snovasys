import type { NextFunction, Request, Response } from 'express';
import { pool } from '../config/db.js';
import { AUDIT_ACTIONS, recordAuditEvent } from '../services/auditService.js';
import { extractRequestMeta } from '../utils/requestMeta.js';
import { listAuditLogs } from './auditController.js';

export async function listAdminUsers(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const meta = extractRequestMeta(req);
    const result = await pool.query(
      `SELECT u.id, u.name, u.email, u.role, u.created_at,
              COUNT(DISTINCT d.id) FILTER (WHERE d.deleted_at IS NULL) AS owned_documents,
              COUNT(DISTINCT dp.id) FILTER (WHERE dp.revoked_at IS NULL) AS shared_access
       FROM users u
       LEFT JOIN documents d ON d.owner_id = u.id
       LEFT JOIN document_permissions dp ON dp.user_id = u.id
       GROUP BY u.id
       ORDER BY u.created_at DESC`
    );

    await recordAuditEvent({
      actorId: req.user!.id,
      action: AUDIT_ACTIONS.ADMIN_ACCESS,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { operation: 'ADMIN_LIST_USERS', count: result.rows.length },
    });

    res.status(200).json({
      users: result.rows.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        createdAt: u.created_at,
        ownedDocuments: Number.parseInt(u.owned_documents, 10),
        sharedAccess: Number.parseInt(u.shared_access, 10),
      })),
    });
  } catch (err) {
    next(err);
  }
}

export async function listAdminDocuments(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const meta = extractRequestMeta(req);
    const result = await pool.query(
      `SELECT d.id, d.original_filename, d.mime_type, d.file_size, d.created_at, d.deleted_at,
              u.id AS owner_id, u.name AS owner_name, u.email AS owner_email,
              COUNT(dp.id) FILTER (WHERE dp.revoked_at IS NULL) AS active_collaborators
       FROM documents d
       INNER JOIN users u ON u.id = d.owner_id
       LEFT JOIN document_permissions dp ON dp.document_id = d.id
       GROUP BY d.id, u.id
       ORDER BY d.created_at DESC`
    );

    await recordAuditEvent({
      actorId: req.user!.id,
      action: AUDIT_ACTIONS.ADMIN_ACCESS,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { operation: 'ADMIN_LIST_DOCUMENTS', count: result.rows.length },
    });

    res.status(200).json({
      documents: result.rows.map((d) => ({
        id: d.id,
        originalFilename: d.original_filename,
        mimeType: d.mime_type,
        fileSize: d.file_size,
        createdAt: d.created_at,
        deletedAt: d.deleted_at,
        owner: {
          id: d.owner_id,
          name: d.owner_name,
          email: d.owner_email,
        },
        activeCollaborators: Number.parseInt(d.active_collaborators, 10),
      })),
    });
  } catch (err) {
    next(err);
  }
}

export async function listAdminAudit(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  return listAuditLogs(req, res, next);
}

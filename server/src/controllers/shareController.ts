import type { NextFunction, Request, Response } from 'express';
import { pool, withTransaction } from '../config/db.js';
import { AUDIT_ACTIONS, recordAuditEvent } from '../services/auditService.js';
import { extractRequestMeta } from '../utils/requestMeta.js';
import {
  revokeShareParamSchema,
  shareDocumentSchema,
  userSearchQuerySchema,
} from '../validators/documentValidators.js';

export async function searchUsersByEmail(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const query = userSearchQuerySchema.parse(req.query);
    const result = await pool.query<{ id: string; name: string; email: string }>(
      `SELECT id, name, email
       FROM users
       WHERE email ILIKE $1 AND id <> $2
       ORDER BY email ASC
       LIMIT 10`,
      [`%${query.email}%`, req.user!.id]
    );

    res.status(200).json({ users: result.rows });
  } catch (err) {
    next(err);
  }
}

export async function listDocumentShares(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const doc = req.documentAuth!.document;
    const result = await pool.query(
      `SELECT dp.id, dp.permission_level, dp.created_at, dp.updated_at,
              u.id AS user_id, u.name AS user_name, u.email AS user_email,
              g.id AS grantor_id, g.name AS grantor_name, g.email AS grantor_email
       FROM document_permissions dp
       INNER JOIN users u ON u.id = dp.user_id
       INNER JOIN users g ON g.id = dp.granted_by
       WHERE dp.document_id = $1 AND dp.revoked_at IS NULL
       ORDER BY dp.created_at DESC`,
      [doc.id]
    );

    res.status(200).json({
      shares: result.rows.map((r) => ({
        id: r.id,
        permissionLevel: r.permission_level,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        user: {
          id: r.user_id,
          name: r.user_name,
          email: r.user_email,
        },
        grantor: {
          id: r.grantor_id,
          name: r.grantor_name,
          email: r.grantor_email,
        },
      })),
    });
  } catch (err) {
    next(err);
  }
}

export async function shareDocument(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const auth = req.documentAuth!;
    const doc = auth.document;
    const input = shareDocumentSchema.parse(req.body);
    const meta = extractRequestMeta(req);

    const targetRes = await pool.query<{ id: string; name: string; email: string }>(
      'SELECT id, name, email FROM users WHERE email = $1 LIMIT 1',
      [input.email]
    );
    const targetUser = targetRes.rows[0];

    if (!targetUser) {
      res.status(404).json({ error: 'Target user not found' });
      return;
    }

    if (targetUser.id === doc.owner_id) {
      res.status(400).json({
        error: 'Document owner already holds full permissions',
      });
      return;
    }

    const share = await withTransaction(async (tx) => {
      // Lock document row to serialize concurrent share/revoke operations
      await tx.query('SELECT id FROM documents WHERE id = $1 FOR UPDATE', [doc.id]);

      await tx.query(
        `UPDATE document_permissions
         SET revoked_at = NOW(), updated_at = NOW()
         WHERE document_id = $1 AND user_id = $2 AND revoked_at IS NULL`,
        [doc.id, targetUser.id]
      );

      const inserted = await tx.query<{
        id: string;
        permission_level: string;
        created_at: Date;
        updated_at: Date;
      }>(
        `INSERT INTO document_permissions (document_id, user_id, permission_level, granted_by)
         VALUES ($1, $2, $3::permission_level, $4)
         RETURNING id, permission_level, created_at, updated_at`,
        [doc.id, targetUser.id, input.permissionLevel, req.user!.id]
      );

      await recordAuditEvent(
        {
          actorId: req.user!.id,
          action: AUDIT_ACTIONS.DOCUMENT_SHARE,
          documentId: doc.id,
          targetUserId: targetUser.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            permissionLevel: input.permissionLevel,
            adminOverride: auth.isAdminOverride,
          },
        },
        tx
      );

      if (auth.isAdminOverride) {
        await recordAuditEvent(
          {
            actorId: req.user!.id,
            action: AUDIT_ACTIONS.ADMIN_ACCESS,
            documentId: doc.id,
            targetUserId: targetUser.id,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { operation: 'DOCUMENT_SHARE' },
          },
          tx
        );
      }

      const row = inserted.rows[0];
      return {
        id: row.id,
        permissionLevel: row.permission_level,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        user: targetUser,
      };
    });

    res.status(201).json({ share });
  } catch (err) {
    next(err);
  }
}

export async function revokeDocumentShare(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const auth = req.documentAuth!;
    const doc = auth.document;
    const params = revokeShareParamSchema.parse(req.params);
    const meta = extractRequestMeta(req);

    const revokedCount = await withTransaction(async (tx) => {
      await tx.query('SELECT id FROM documents WHERE id = $1 FOR UPDATE', [doc.id]);

      const result = await tx.query(
        `UPDATE document_permissions
         SET revoked_at = NOW(), updated_at = NOW()
         WHERE document_id = $1 AND user_id = $2 AND revoked_at IS NULL`,
        [doc.id, params.userId]
      );

      const count = result.rowCount ?? 0;
      if (count > 0) {
        await recordAuditEvent(
          {
            actorId: req.user!.id,
            action: AUDIT_ACTIONS.DOCUMENT_REVOKE,
            documentId: doc.id,
            targetUserId: params.userId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              adminOverride: auth.isAdminOverride,
            },
          },
          tx
        );

        if (auth.isAdminOverride) {
          await recordAuditEvent(
            {
              actorId: req.user!.id,
              action: AUDIT_ACTIONS.ADMIN_ACCESS,
              documentId: doc.id,
              targetUserId: params.userId,
              ipAddress: meta.ipAddress,
              userAgent: meta.userAgent,
              metadata: { operation: 'DOCUMENT_REVOKE' },
            },
            tx
          );
        }
      }

      return count;
    });

    if (revokedCount === 0) {
      res.status(404).json({ error: 'Active share permission not found' });
      return;
    }

    res.status(200).json({ message: 'Access revoked immediately' });
  } catch (err) {
    next(err);
  }
}

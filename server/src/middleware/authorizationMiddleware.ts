import type { NextFunction, Request, Response } from 'express';
import { pool } from '../config/db.js';
import { AUDIT_ACTIONS, recordAuditEvent } from '../services/auditService.js';
import type { DocumentRow, PermissionLevel, UserRole } from '../types/models.js';
import { isValidUuid } from '../utils/crypto.js';
import { extractRequestMeta } from '../utils/requestMeta.js';

export type DocumentAction =
  | 'view'
  | 'download'
  | 'share'
  | 'revoke'
  | 'delete'
  | 'audit';

export type EffectiveRole = 'OWNER' | 'ADMIN' | PermissionLevel;

export interface AuthorizationDecision {
  allowed: boolean;
  status: 200 | 401 | 403 | 404;
  reason: string;
  effectiveRole?: EffectiveRole;
  isAdminOverride?: boolean;
  document?: DocumentRow;
  actorRole?: UserRole;
}

/**
 * Centralized, non-cached, PostgreSQL-backed document authorization check.
 * Re-evaluated on every single request; never trusts client claims or cached permissions.
 */
export async function authorizeDocumentAccess(
  userId: string,
  documentId: string,
  action: DocumentAction
): Promise<AuthorizationDecision> {
  if (!isValidUuid(userId)) {
    return {
      allowed: false,
      status: 401,
      reason: 'Authentication required',
    };
  }

  if (!isValidUuid(documentId)) {
    return {
      allowed: false,
      status: 404,
      reason: 'Document not found',
    };
  }

  const [userRes, docRes] = await Promise.all([
    pool.query<{ id: string; role: UserRole }>(
      'SELECT id, role FROM users WHERE id = $1 LIMIT 1',
      [userId]
    ),
    pool.query<DocumentRow>(
      `SELECT id, owner_id, original_filename, storage_key, mime_type,
              file_size, created_at, updated_at, deleted_at
       FROM documents
       WHERE id = $1
       LIMIT 1`,
      [documentId]
    ),
  ]);

  const user = userRes.rows[0];
  const document = docRes.rows[0];

  if (!user) {
    return {
      allowed: false,
      status: 401,
      reason: 'Authentication required',
    };
  }

  if (!document || document.deleted_at !== null) {
    return {
      allowed: false,
      status: 404,
      reason: 'Document not found',
    };
  }

  // 1. Document Owner has full authority
  if (document.owner_id === user.id) {
    return {
      allowed: true,
      status: 200,
      reason: 'Document owner',
      effectiveRole: 'OWNER',
      isAdminOverride: false,
      document,
      actorRole: user.role,
    };
  }

  // 2. Active collaborator check (must have revoked_at IS NULL)
  const permRes = await pool.query<{ id: string; permission_level: PermissionLevel }>(
    `SELECT id, permission_level
     FROM document_permissions
     WHERE document_id = $1 AND user_id = $2 AND revoked_at IS NULL
     LIMIT 1`,
    [document.id, user.id]
  );
  const permission = permRes.rows[0];

  if (permission) {
    if (permission.permission_level === 'DOWNLOAD') {
      if (action === 'view' || action === 'download') {
        return {
          allowed: true,
          status: 200,
          reason: 'Active DOWNLOAD permission',
          effectiveRole: 'DOWNLOAD',
          isAdminOverride: false,
          document,
          actorRole: user.role,
        };
      }
    } else if (permission.permission_level === 'VIEW') {
      if (action === 'view') {
        return {
          allowed: true,
          status: 200,
          reason: 'Active VIEW permission',
          effectiveRole: 'VIEW',
          isAdminOverride: false,
          document,
          actorRole: user.role,
        };
      }
      if (action === 'download' && user.role !== 'ADMIN') {
        return {
          allowed: false,
          status: 403,
          reason: 'Download permission required',
          document,
          actorRole: user.role,
        };
      }
    }
  }

  // 3. Explicit Administrative Authorization Rules
  if (user.role === 'ADMIN') {
    if (
      action === 'audit' ||
      action === 'view' ||
      action === 'share' ||
      action === 'revoke' ||
      action === 'delete'
    ) {
      return {
        allowed: true,
        status: 200,
        reason: 'Authorized administrator access',
        effectiveRole: 'ADMIN',
        isAdminOverride: true,
        document,
        actorRole: user.role,
      };
    }
    return {
      allowed: false,
      status: 403,
      reason: 'Administrators cannot download unshared user documents',
      document,
      actorRole: user.role,
    };
  }

  return {
    allowed: false,
    status: 403,
    reason: 'Access denied',
    document,
    actorRole: user.role,
  };
}

declare global {
  namespace Express {
    interface Request {
      documentAuth?: {
        document: DocumentRow;
        effectiveRole: EffectiveRole;
        isAdminOverride: boolean;
      };
    }
  }
}

export function requireDocumentAccess(action: DocumentAction) {
  return async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required' });
        return;
      }

      const documentId = String(req.params.id ?? '');
      const decision = await authorizeDocumentAccess(
        req.user.id,
        documentId,
        action
      );

      if (!decision.allowed || !decision.document || !decision.effectiveRole) {
        const meta = extractRequestMeta(req);
        await recordAuditEvent({
          actorId: req.user.id,
          action: AUDIT_ACTIONS.ACCESS_DENIED,
          documentId: decision.document?.id ?? null,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            attemptedAction: action,
            requestedDocumentId: documentId,
            status: decision.status,
            reason: decision.reason,
          },
        });

        res.status(decision.status).json({
          error:
            decision.status === 404
              ? 'Document not found'
              : decision.reason,
        });
        return;
      }

      req.documentAuth = {
        document: decision.document,
        effectiveRole: decision.effectiveRole,
        isAdminOverride: Boolean(decision.isAdminOverride),
      };

      next();
    } catch (err) {
      next(err);
    }
  };
}

import type { NextFunction, Request, Response } from 'express';
import { pool, withTransaction } from '../config/db.js';
import { AUDIT_ACTIONS, recordAuditEvent } from '../services/auditService.js';
import { storageAdapter } from '../services/storageService.js';
import { generateSecureToken } from '../utils/crypto.js';
import { validateUploadedFile } from '../utils/fileValidation.js';
import { extractRequestMeta } from '../utils/requestMeta.js';

interface DocumentWithOwnerRow {
  id: string;
  owner_id: string;
  original_filename: string;
  mime_type: string;
  file_size: number;
  created_at: Date;
  updated_at: Date;
  owner_name: string;
  owner_email: string;
  active_collaborators?: string;
  permission_level?: string;
  shared_at?: Date;
}

function mapDocumentDto(row: DocumentWithOwnerRow) {
  return {
    id: row.id,
    ownerId: row.owner_id,
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    fileSize: row.file_size,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    owner: {
      id: row.owner_id,
      name: row.owner_name,
      email: row.owner_email,
    },
    ...(row.active_collaborators !== undefined
      ? { activeCollaborators: Number.parseInt(row.active_collaborators, 10) }
      : {}),
  };
}

export async function uploadDocument(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  let savedStorageKey: string | null = null;
  try {
    if (!req.file) {
      res.status(400).json({ error: 'Document file is required' });
      return;
    }

    const validated = await validateUploadedFile(req.file);
    const storageKey = generateSecureToken(32);
    const meta = extractRequestMeta(req);

    await storageAdapter.save(
      storageKey,
      req.file.buffer,
      validated.detectedMimeType
    );
    savedStorageKey = storageKey;

    const document = await withTransaction(async (tx) => {
      const inserted = await tx.query<{
        id: string;
        owner_id: string;
        original_filename: string;
        mime_type: string;
        file_size: number;
        created_at: Date;
        updated_at: Date;
      }>(
        `INSERT INTO documents (owner_id, original_filename, storage_key, mime_type, file_size)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, owner_id, original_filename, mime_type, file_size, created_at, updated_at`,
        [
          req.user!.id,
          validated.safeOriginalFilename,
          storageKey,
          validated.detectedMimeType,
          validated.fileSize,
        ]
      );
      const doc = inserted.rows[0];

      await recordAuditEvent(
        {
          actorId: req.user!.id,
          action: AUDIT_ACTIONS.DOCUMENT_UPLOAD,
          documentId: doc.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            originalFilename: doc.original_filename,
            mimeType: doc.mime_type,
            fileSize: doc.file_size,
          },
        },
        tx
      );

      return doc;
    });

    res.status(201).json({
      document: {
        id: document.id,
        ownerId: document.owner_id,
        originalFilename: document.original_filename,
        mimeType: document.mime_type,
        fileSize: document.file_size,
        createdAt: document.created_at,
        updatedAt: document.updated_at,
        owner: {
          id: req.user!.id,
          name: req.user!.name,
          email: req.user!.email,
        },
      },
    });
  } catch (err) {
    if (savedStorageKey) {
      await storageAdapter.delete(savedStorageKey).catch(() => undefined);
    }
    next(err);
  }
}

export async function getOwnedDocuments(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const result = await pool.query<DocumentWithOwnerRow>(
      `SELECT d.id, d.owner_id, d.original_filename, d.mime_type, d.file_size,
              d.created_at, d.updated_at,
              u.name AS owner_name, u.email AS owner_email,
              COUNT(dp.id) FILTER (WHERE dp.revoked_at IS NULL) AS active_collaborators
       FROM documents d
       INNER JOIN users u ON u.id = d.owner_id
       LEFT JOIN document_permissions dp ON dp.document_id = d.id
       WHERE d.owner_id = $1 AND d.deleted_at IS NULL
       GROUP BY d.id, u.name, u.email
       ORDER BY d.created_at DESC`,
      [req.user!.id]
    );

    res.status(200).json({
      documents: result.rows.map((row) => ({
        ...mapDocumentDto(row),
        effectivePermission: 'OWNER',
      })),
    });
  } catch (err) {
    next(err);
  }
}

export async function getSharedWithMe(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const result = await pool.query<DocumentWithOwnerRow>(
      `SELECT d.id, d.owner_id, d.original_filename, d.mime_type, d.file_size,
              d.created_at, d.updated_at,
              u.name AS owner_name, u.email AS owner_email,
              dp.permission_level, dp.created_at AS shared_at
       FROM document_permissions dp
       INNER JOIN documents d ON d.id = dp.document_id
       INNER JOIN users u ON u.id = d.owner_id
       WHERE dp.user_id = $1
         AND dp.revoked_at IS NULL
         AND d.deleted_at IS NULL
       ORDER BY dp.created_at DESC`,
      [req.user!.id]
    );

    res.status(200).json({
      documents: result.rows.map((row) => ({
        ...mapDocumentDto(row),
        effectivePermission: row.permission_level,
        sharedAt: row.shared_at,
      })),
    });
  } catch (err) {
    next(err);
  }
}

export async function getDocumentDetails(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const auth = req.documentAuth!;
    const result = await pool.query<DocumentWithOwnerRow>(
      `SELECT d.id, d.owner_id, d.original_filename, d.mime_type, d.file_size,
              d.created_at, d.updated_at,
              u.name AS owner_name, u.email AS owner_email
       FROM documents d
       INNER JOIN users u ON u.id = d.owner_id
       WHERE d.id = $1 AND d.deleted_at IS NULL
       LIMIT 1`,
      [auth.document.id]
    );

    const doc = result.rows[0];
    if (!doc) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }

    if (auth.isAdminOverride) {
      const meta = extractRequestMeta(req);
      await recordAuditEvent({
        actorId: req.user!.id,
        action: AUDIT_ACTIONS.ADMIN_ACCESS,
        documentId: doc.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { operation: 'VIEW_METADATA' },
      });
    }

    res.status(200).json({
      document: {
        ...mapDocumentDto(doc),
        effectivePermission: auth.effectiveRole,
      },
    });
  } catch (err) {
    next(err);
  }
}

function formatContentDisposition(
  disposition: 'inline' | 'attachment',
  filename: string
): string {
  const asciiFallback = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  const encoded = encodeURIComponent(filename);
  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

async function streamDocument(
  req: Request,
  res: Response,
  next: NextFunction,
  disposition: 'inline' | 'attachment',
  auditAction: string
): Promise<void> {
  try {
    const auth = req.documentAuth!;
    const doc = auth.document;
    const meta = extractRequestMeta(req);

    const exists = await storageAdapter.exists(doc.storage_key);
    if (!exists) {
      res.status(404).json({ error: 'Document content unavailable' });
      return;
    }

    await withTransaction(async (tx) => {
      await recordAuditEvent(
        {
          actorId: req.user!.id,
          action: auditAction,
          documentId: doc.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            effectiveRole: auth.effectiveRole,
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
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { operation: auditAction },
          },
          tx
        );
      }
    });

    const stream = await storageAdapter.readStream(doc.storage_key);

    res.setHeader('Content-Type', doc.mime_type);
    res.setHeader(
      'Content-Disposition',
      formatContentDisposition(disposition, doc.original_filename)
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Cache-Control',
      'no-store, no-cache, must-revalidate, private'
    );
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");

    stream.on('error', (err) => {
      if (!res.headersSent) {
        next(err);
      } else {
        res.destroy(err);
      }
    });

    stream.pipe(res);
  } catch (err) {
    next(err);
  }
}

export async function viewDocument(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  return streamDocument(req, res, next, 'inline', AUDIT_ACTIONS.DOCUMENT_VIEW);
}

export async function downloadDocument(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  return streamDocument(
    req,
    res,
    next,
    'attachment',
    AUDIT_ACTIONS.DOCUMENT_DOWNLOAD
  );
}

export async function deleteDocument(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const auth = req.documentAuth!;
    const doc = auth.document;
    const meta = extractRequestMeta(req);

    await withTransaction(async (tx) => {
      const now = new Date();
      await tx.query(
        'UPDATE documents SET deleted_at = $1, updated_at = $1 WHERE id = $2',
        [now, doc.id]
      );

      await tx.query(
        `UPDATE document_permissions
         SET revoked_at = $1, updated_at = $1
         WHERE document_id = $2 AND revoked_at IS NULL`,
        [now, doc.id]
      );

      await recordAuditEvent(
        {
          actorId: req.user!.id,
          action: AUDIT_ACTIONS.DOCUMENT_DELETE,
          documentId: doc.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            originalFilename: doc.original_filename,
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
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { operation: 'DOCUMENT_DELETE' },
          },
          tx
        );
      }
    });

    await storageAdapter.delete(doc.storage_key).catch(() => undefined);

    res.status(200).json({ message: 'Document deleted successfully' });
  } catch (err) {
    next(err);
  }
}

export async function getDashboardSummary(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;

    const [
      ownedCountRes,
      sharedWithOthersRes,
      sharedWithMeRes,
      activeCollabRes,
      recentDocsRes,
      recentAuditRes,
    ] = await Promise.all([
      pool.query<{ count: string }>(
        'SELECT COUNT(*) AS count FROM documents WHERE owner_id = $1 AND deleted_at IS NULL',
        [userId]
      ),
      pool.query<{ count: string }>(
        `SELECT COUNT(DISTINCT d.id) AS count
         FROM documents d
         INNER JOIN document_permissions dp ON dp.document_id = d.id
         WHERE d.owner_id = $1 AND d.deleted_at IS NULL AND dp.revoked_at IS NULL`,
        [userId]
      ),
      pool.query<{ count: string }>(
        `SELECT COUNT(*) AS count
         FROM document_permissions dp
         INNER JOIN documents d ON d.id = dp.document_id
         WHERE dp.user_id = $1 AND dp.revoked_at IS NULL AND d.deleted_at IS NULL`,
        [userId]
      ),
      pool.query<{ count: string }>(
        `SELECT COUNT(DISTINCT dp.user_id) AS count
         FROM document_permissions dp
         INNER JOIN documents d ON d.id = dp.document_id
         WHERE d.owner_id = $1 AND d.deleted_at IS NULL AND dp.revoked_at IS NULL`,
        [userId]
      ),
      pool.query<DocumentWithOwnerRow>(
        `SELECT DISTINCT d.id, d.owner_id, d.original_filename, d.mime_type,
                d.file_size, d.created_at, d.updated_at,
                u.name AS owner_name, u.email AS owner_email
         FROM documents d
         INNER JOIN users u ON u.id = d.owner_id
         LEFT JOIN document_permissions dp
           ON dp.document_id = d.id AND dp.user_id = $1 AND dp.revoked_at IS NULL
         WHERE d.deleted_at IS NULL
           AND (d.owner_id = $1 OR dp.id IS NOT NULL)
         ORDER BY d.updated_at DESC
         LIMIT 6`,
        [userId]
      ),
      pool.query(
        `SELECT a.id, a.sequence, a.action, a.timestamp, a.ip_address,
                actor.id AS actor_id, actor.name AS actor_name, actor.email AS actor_email,
                doc.id AS doc_id, doc.original_filename AS doc_filename,
                tu.id AS target_id, tu.name AS target_name, tu.email AS target_email
         FROM audit_logs a
         LEFT JOIN users actor ON actor.id = a.actor_id
         LEFT JOIN documents doc ON doc.id = a.document_id
         LEFT JOIN users tu ON tu.id = a.target_user_id
         WHERE a.actor_id = $1 OR doc.owner_id = $1
         ORDER BY a.sequence DESC
         LIMIT 8`,
        [userId]
      ),
    ]);

    res.status(200).json({
      stats: {
        totalOwned: Number.parseInt(ownedCountRes.rows[0].count, 10),
        sharedWithOthers: Number.parseInt(sharedWithOthersRes.rows[0].count, 10),
        sharedWithMe: Number.parseInt(sharedWithMeRes.rows[0].count, 10),
        activeCollaborators: Number.parseInt(activeCollabRes.rows[0].count, 10),
      },
      recentDocuments: recentDocsRes.rows.map(mapDocumentDto),
      recentAuditEvents: recentAuditRes.rows.map((r) => ({
        id: r.id,
        sequence: r.sequence,
        action: r.action,
        timestamp: r.timestamp,
        ipAddress: r.ip_address,
        actor: r.actor_id
          ? { id: r.actor_id, name: r.actor_name, email: r.actor_email }
          : null,
        document: r.doc_id
          ? { id: r.doc_id, originalFilename: r.doc_filename }
          : null,
        targetUser: r.target_id
          ? { id: r.target_id, name: r.target_name, email: r.target_email }
          : null,
      })),
    });
  } catch (err) {
    next(err);
  }
}

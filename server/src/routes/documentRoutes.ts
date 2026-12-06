import { Router } from 'express';
import multer from 'multer';
import { env } from '../config/env.js';
import { listDocumentAuditLogs } from '../controllers/auditController.js';
import {
  deleteDocument,
  downloadDocument,
  getDashboardSummary,
  getDocumentDetails,
  getOwnedDocuments,
  getSharedWithMe,
  uploadDocument,
  viewDocument,
} from '../controllers/documentController.js';
import {
  listDocumentShares,
  revokeDocumentShare,
  shareDocument,
} from '../controllers/shareController.js';
import { requireAuth, requireCsrf } from '../middleware/authMiddleware.js';
import { requireDocumentAccess } from '../middleware/authorizationMiddleware.js';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.MAX_FILE_SIZE,
    files: 1,
  },
});

// Static routes before parameterized :id routes
router.post(
  '/',
  requireAuth,
  requireCsrf,
  upload.single('file'),
  uploadDocument
);
router.get('/dashboard', requireAuth, getDashboardSummary);
router.get('/owned', requireAuth, getOwnedDocuments);
router.get('/shared-with-me', requireAuth, getSharedWithMe);

// Document-scoped routes — all guarded by centralized authorizeDocumentAccess
router.get('/:id', requireAuth, requireDocumentAccess('view'), getDocumentDetails);
router.get('/:id/view', requireAuth, requireDocumentAccess('view'), viewDocument);
router.get(
  '/:id/download',
  requireAuth,
  requireDocumentAccess('download'),
  downloadDocument
);
router.delete(
  '/:id',
  requireAuth,
  requireCsrf,
  requireDocumentAccess('delete'),
  deleteDocument
);

// Sharing management
router.post(
  '/:id/share',
  requireAuth,
  requireCsrf,
  requireDocumentAccess('share'),
  shareDocument
);
router.get(
  '/:id/shares',
  requireAuth,
  requireDocumentAccess('share'),
  listDocumentShares
);
router.delete(
  '/:id/share/:userId',
  requireAuth,
  requireCsrf,
  requireDocumentAccess('revoke'),
  revokeDocumentShare
);

// Document-specific audit log
router.get(
  '/:id/audit',
  requireAuth,
  requireDocumentAccess('audit'),
  listDocumentAuditLogs
);

export default router;

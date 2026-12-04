import { Router } from 'express';
import {
  listAdminAudit,
  listAdminDocuments,
  listAdminUsers,
} from '../controllers/adminController.js';
import { requireAdmin, requireAuth } from '../middleware/authMiddleware.js';

const router = Router();

router.use(requireAuth, requireAdmin);

router.get('/users', listAdminUsers);
router.get('/documents', listAdminDocuments);
router.get('/audit', listAdminAudit);

export default router;

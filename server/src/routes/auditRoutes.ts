import { Router } from 'express';
import {
  listAuditLogs,
  verifyAuditLogs,
} from '../controllers/auditController.js';
import { requireAuth } from '../middleware/authMiddleware.js';

const router = Router();

router.get('/verify', requireAuth, verifyAuditLogs);
router.get('/', requireAuth, listAuditLogs);

export default router;

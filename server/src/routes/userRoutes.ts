import { Router } from 'express';
import { searchUsersByEmail } from '../controllers/shareController.js';
import { requireAuth } from '../middleware/authMiddleware.js';

const router = Router();

router.get('/search', requireAuth, searchUsersByEmail);

export default router;

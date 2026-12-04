import { Router } from 'express';
import {
  login,
  logout,
  me,
  register,
  updateProfile,
} from '../controllers/authController.js';
import { requireAuth, requireCsrf } from '../middleware/authMiddleware.js';
import { authRateLimiter } from '../middleware/rateLimiters.js';

const router = Router();

router.post('/register', authRateLimiter, register);
router.post('/login', authRateLimiter, login);
router.post('/logout', requireAuth, requireCsrf, logout);
router.get('/me', requireAuth, me);
router.patch('/profile', requireAuth, requireCsrf, updateProfile);

export default router;

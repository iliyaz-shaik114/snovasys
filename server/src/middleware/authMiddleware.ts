import type { NextFunction, Request, Response } from 'express';
import { pool } from '../config/db.js';
import { env } from '../config/env.js';
import type { UserRole } from '../types/models.js';
import { constantTimeEqual, hashSessionToken } from '../utils/crypto.js';

export const SESSION_COOKIE_NAME = 'tv_session';

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export interface AuthenticatedSession {
  id: string;
  csrfToken: string;
  expiresAt: Date;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      authSession?: AuthenticatedSession;
    }
  }
}

export function getSessionCookieOptions(req?: Request) {
  const isHttps =
    env.isProduction ||
    env.CLIENT_URL.startsWith('https://') ||
    Boolean(req?.secure) ||
    req?.headers['x-forwarded-proto'] === 'https';

  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: (isHttps ? 'none' : 'lax') as 'none' | 'lax',
    path: '/',
    maxAge: env.SESSION_TTL_HOURS * 60 * 60 * 1000,
  };
}

export function getClearCookieOptions(req?: Request) {
  const isHttps =
    env.isProduction ||
    env.CLIENT_URL.startsWith('https://') ||
    Boolean(req?.secure) ||
    req?.headers['x-forwarded-proto'] === 'https';

  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: (isHttps ? 'none' : 'lax') as 'none' | 'lax',
    path: '/',
  };
}

interface SessionJoinRow {
  session_id: string;
  csrf_token: string;
  expires_at: Date;
  user_id: string;
  name: string;
  email: string;
  role: UserRole;
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
    if (typeof rawToken !== 'string' || rawToken.length < 32) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    const tokenHash = hashSessionToken(rawToken);
    const result = await pool.query<SessionJoinRow>(
      `SELECT s.id AS session_id, s.csrf_token, s.expires_at,
              u.id AS user_id, u.name, u.email, u.role
       FROM sessions s
       INNER JOIN users u ON u.id = s.user_id
       WHERE s.session_token_hash = $1
       LIMIT 1`,
      [tokenHash]
    );

    const session = result.rows[0];
    if (!session) {
      res.clearCookie(SESSION_COOKIE_NAME, getClearCookieOptions(req));
      res.status(401).json({ error: 'Invalid or expired session' });
      return;
    }

    if (new Date(session.expires_at).getTime() <= Date.now()) {
      await pool
        .query('DELETE FROM sessions WHERE id = $1', [session.session_id])
        .catch(() => undefined);
      res.clearCookie(SESSION_COOKIE_NAME, getClearCookieOptions(req));
      res.status(401).json({ error: 'Session expired' });
      return;
    }

    req.user = {
      id: session.user_id,
      name: session.name,
      email: session.email,
      role: session.role,
    };
    req.authSession = {
      id: session.session_id,
      csrfToken: session.csrf_token,
      expiresAt: new Date(session.expires_at),
    };

    next();
  } catch (err) {
    next(err);
  }
}

export function requireCsrf(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const safeMethods = ['GET', 'HEAD', 'OPTIONS'];
  if (safeMethods.includes(req.method)) {
    next();
    return;
  }

  if (!req.authSession) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  const headerToken = req.headers['x-csrf-token'];
  if (
    typeof headerToken !== 'string' ||
    !constantTimeEqual(headerToken, req.authSession.csrfToken)
  ) {
    res.status(403).json({ error: 'Invalid or missing CSRF token' });
    return;
  }

  next();
}

export function requireAdmin(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (req.user.role !== 'ADMIN') {
    res.status(403).json({ error: 'Administrator privileges required' });
    return;
  }
  next();
}

import type { NextFunction, Request, Response } from 'express';
import argon2 from 'argon2';
import { pool, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import {
  SESSION_COOKIE_NAME,
  getClearCookieOptions,
  getSessionCookieOptions,
} from '../middleware/authMiddleware.js';
import { AUDIT_ACTIONS, recordAuditEvent } from '../services/auditService.js';
import type { UserRow } from '../types/models.js';
import { generateSecureToken, hashSessionToken } from '../utils/crypto.js';
import { extractRequestMeta } from '../utils/requestMeta.js';
import {
  loginSchema,
  registerSchema,
  updateProfileSchema,
} from '../validators/authValidators.js';

function mapUserDto(row: {
  id: string;
  name: string;
  email: string;
  role: string;
  created_at: Date;
}) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    createdAt: row.created_at,
  };
}

async function destroyExistingCookieSession(req: Request): Promise<void> {
  const existingRaw = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof existingRaw === 'string' && existingRaw.length >= 32) {
    const existingHash = hashSessionToken(existingRaw);
    await pool
      .query('DELETE FROM sessions WHERE session_token_hash = $1', [existingHash])
      .catch(() => undefined);
  }
}

export async function register(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const input = registerSchema.parse(req.body);
    const meta = extractRequestMeta(req);

    const existing = await pool.query<{ id: string }>(
      'SELECT id FROM users WHERE email = $1 LIMIT 1',
      [input.email]
    );

    if (existing.rowCount && existing.rowCount > 0) {
      res.status(409).json({ error: 'An account with this email already exists' });
      return;
    }

    const passwordHash = await argon2.hash(input.password, {
      type: argon2.argon2id,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });

    await destroyExistingCookieSession(req);

    const rawSessionToken = generateSecureToken(32);
    const sessionTokenHash = hashSessionToken(rawSessionToken);
    const csrfToken = generateSecureToken(32);
    const expiresAt = new Date(
      Date.now() + env.SESSION_TTL_HOURS * 60 * 60 * 1000
    );

    const user = await withTransaction(async (tx) => {
      const inserted = await tx.query<UserRow>(
        `INSERT INTO users (name, email, password_hash, role)
         VALUES ($1, $2, $3, 'USER'::user_role)
         RETURNING id, name, email, role, created_at`,
        [input.name, input.email, passwordHash]
      );
      const createdUser = inserted.rows[0];

      await tx.query(
        `INSERT INTO sessions (user_id, session_token_hash, csrf_token, expires_at)
         VALUES ($1, $2, $3, $4)`,
        [createdUser.id, sessionTokenHash, csrfToken, expiresAt]
      );

      await recordAuditEvent(
        {
          actorId: createdUser.id,
          action: AUDIT_ACTIONS.USER_REGISTER,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { email: createdUser.email },
        },
        tx
      );

      return createdUser;
    });

    res.cookie(SESSION_COOKIE_NAME, rawSessionToken, getSessionCookieOptions(req));
    res.status(201).json({
      user: mapUserDto(user),
      csrfToken,
    });
  } catch (err) {
    next(err);
  }
}

export async function login(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const input = loginSchema.parse(req.body);
    const meta = extractRequestMeta(req);

    const userRes = await pool.query<UserRow>(
      `SELECT id, name, email, role, password_hash, created_at
       FROM users WHERE email = $1 LIMIT 1`,
      [input.email]
    );
    const userRecord = userRes.rows[0];

    if (!userRecord) {
      await recordAuditEvent({
        actorId: null,
        action: AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { email: input.email, reason: 'INVALID_CREDENTIALS' },
      });
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    const passwordValid = await argon2.verify(
      userRecord.password_hash,
      input.password
    );

    if (!passwordValid) {
      await recordAuditEvent({
        actorId: userRecord.id,
        action: AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { email: input.email, reason: 'INVALID_CREDENTIALS' },
      });
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    await destroyExistingCookieSession(req);

    const rawSessionToken = generateSecureToken(32);
    const sessionTokenHash = hashSessionToken(rawSessionToken);
    const csrfToken = generateSecureToken(32);
    const expiresAt = new Date(
      Date.now() + env.SESSION_TTL_HOURS * 60 * 60 * 1000
    );

    await withTransaction(async (tx) => {
      await tx.query(
        `INSERT INTO sessions (user_id, session_token_hash, csrf_token, expires_at)
         VALUES ($1, $2, $3, $4)`,
        [userRecord.id, sessionTokenHash, csrfToken, expiresAt]
      );

      await recordAuditEvent(
        {
          actorId: userRecord.id,
          action: AUDIT_ACTIONS.AUTH_LOGIN_SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { email: userRecord.email },
        },
        tx
      );
    });

    res.cookie(SESSION_COOKIE_NAME, rawSessionToken, getSessionCookieOptions(req));
    res.status(200).json({
      user: mapUserDto(userRecord),
      csrfToken,
    });
  } catch (err) {
    next(err);
  }
}

export async function logout(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const meta = extractRequestMeta(req);
    const userId = req.user!.id;
    const sessionId = req.authSession!.id;

    await withTransaction(async (tx) => {
      await tx.query('DELETE FROM sessions WHERE id = $1', [sessionId]);
      await recordAuditEvent(
        {
          actorId: userId,
          action: AUDIT_ACTIONS.AUTH_LOGOUT,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {},
        },
        tx
      );
    });

    res.clearCookie(SESSION_COOKIE_NAME, getClearCookieOptions(req));
    res.status(200).json({ message: 'Logged out successfully' });
  } catch (err) {
    next(err);
  }
}

export async function me(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const result = await pool.query<UserRow>(
      'SELECT id, name, email, role, created_at FROM users WHERE id = $1 LIMIT 1',
      [req.user!.id]
    );
    const user = result.rows[0];
    if (!user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    res.status(200).json({
      user: mapUserDto(user),
      csrfToken: req.authSession!.csrfToken,
    });
  } catch (err) {
    next(err);
  }
}

export async function updateProfile(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const input = updateProfileSchema.parse(req.body);
    const result = await pool.query<UserRow>(
      `UPDATE users
       SET name = $1, updated_at = NOW()
       WHERE id = $2
       RETURNING id, name, email, role, created_at`,
      [input.name, req.user!.id]
    );
    res.status(200).json({ user: mapUserDto(result.rows[0]) });
  } catch (err) {
    next(err);
  }
}

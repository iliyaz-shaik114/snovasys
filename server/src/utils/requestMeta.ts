import type { Request } from 'express';

export interface RequestMeta {
  ipAddress: string | null;
  userAgent: string | null;
}

export function extractRequestMeta(req: Request): RequestMeta {
  const forwarded = req.headers['x-forwarded-for'];
  let ip: string | null = null;

  if (typeof forwarded === 'string' && forwarded.trim().length > 0) {
    ip = forwarded.split(',')[0].trim();
  } else if (req.ip) {
    ip = req.ip;
  } else if (req.socket?.remoteAddress) {
    ip = req.socket.remoteAddress;
  }

  const ua =
    typeof req.headers['user-agent'] === 'string'
      ? req.headers['user-agent'].slice(0, 512)
      : null;

  return {
    ipAddress: ip ? ip.slice(0, 64) : null,
    userAgent: ua,
  };
}

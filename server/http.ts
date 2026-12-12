import crypto from 'crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

/** An error whose message is safe to return to the client. */
export class HttpError extends Error {
  status: number;
  code: string;
  extra?: Record<string, unknown>;

  constructor(status: number, code: string, message: string, extra?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

/** Raised when a required server environment variable is missing or invalid. */
export class ConfigError extends HttpError {
  constructor(message: string) {
    super(503, 'SERVER_NOT_CONFIGURED', message);
  }
}

/** Express 4 does not catch rejected promises; route them to the error handler. */
export function asyncHandler<R extends Request = Request>(
  fn: (req: R, res: Response, next: NextFunction) => Promise<unknown>
): RequestHandler {
  return (req, res, next) => {
    fn(req as R, res, next).catch(next);
  };
}

const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();

/**
 * Best-effort, per-instance rate limiter. Serverless instances do not share memory, so this
 * only blunts bursts against a single warm instance; it is not a hard global limit.
 */
export function rateLimit(maxRequests: number, windowMs: number): RequestHandler {
  return (req, res, next) => {
    const key = `${req.ip || 'unknown'}:${req.method}:${req.baseUrl}${req.route?.path || req.path}`;
    const now = Date.now();
    const bucket = rateLimitBuckets.get(key);
    if (!bucket || bucket.resetAt < now) {
      rateLimitBuckets.set(key, { count: 1, resetAt: now + windowMs });
      if (rateLimitBuckets.size > 5000) {
        for (const [k, b] of rateLimitBuckets) {
          if (b.resetAt < now) rateLimitBuckets.delete(k);
        }
      }
      next();
      return;
    }
    if (bucket.count >= maxRequests) {
      res.status(429).json({
        error: 'Too many requests. Please wait a moment before retrying.',
        code: 'RATE_LIMITED',
      });
      return;
    }
    bucket.count += 1;
    next();
  };
}

export function requireString(
  value: unknown,
  field: string,
  { min = 1, max = 200, pattern }: { min?: number; max?: number; pattern?: RegExp } = {}
): string {
  const str = typeof value === 'string' ? value.trim() : '';
  if (str.length < min || str.length > max || (pattern && !pattern.test(str))) {
    throw new HttpError(400, 'INVALID_INPUT', `Invalid or missing field: ${field}.`);
  }
  return str;
}

export const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${crypto
    .randomBytes(3)
    .toString('hex')
    .toUpperCase()}`;
}

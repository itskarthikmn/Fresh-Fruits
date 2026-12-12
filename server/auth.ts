import type { NextFunction, Request, Response } from 'express';
import { isAdminUser, verifyIdToken, type VerifiedUser } from './firebaseAdmin.ts';
import { asyncHandler, HttpError } from './http.ts';

export interface AuthedRequest extends Request {
  authUser?: VerifiedUser & { isAdmin: boolean };
}

export const requireAuth = asyncHandler<AuthedRequest>(async (req, _res, next) => {
  const header = String(req.headers.authorization || '');
  if (!header.startsWith('Bearer ') || header.length < 20) {
    throw new HttpError(401, 'AUTH_REQUIRED', 'Authentication required. Please sign in.');
  }
  const user = await verifyIdToken(header.slice(7).trim());
  req.authUser = { ...user, isAdmin: await isAdminUser(user) };
  next();
});

export const requireAdmin = [
  requireAuth,
  (req: AuthedRequest, _res: Response, next: NextFunction) => {
    if (!req.authUser?.isAdmin) {
      next(new HttpError(403, 'FORBIDDEN', 'Administrator privileges are required.'));
      return;
    }
    next();
  },
];

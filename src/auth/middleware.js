import { forbidden, unauthorized } from '../errors.js';

export function createAttachUser({ models }) {
  return async function attachUser(req, _res, next) {
    try {
      req.user = null;
      const userId = req.session?.userId;
      if (userId) {
        const user = await models.User.findByPk(userId);
        if (user) req.user = user;
        else req.session = null;
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function requireAuth(req, _res, next) {
  if (!req.user) return next(unauthorized());
  return next();
}

export function requireAdmin(req, _res, next) {
  if (!req.user) return next(unauthorized());
  if (req.user.role !== 'admin') return next(forbidden('Administrator access is required.'));
  return next();
}

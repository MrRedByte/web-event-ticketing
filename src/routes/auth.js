import { Router } from 'express';
import { asyncHandler, conflict, unauthorized } from '../errors.js';
import { asObject, emailField, enumField, stringField } from '../validation.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import { publicUser } from '../serializers.js';
import { recordAudit } from '../services/audit.js';
import { TIER_IDS } from '../domain/tiers.js';

export function authRouter({ models }) {
  const router = Router();

  router.post(
    '/register',
    asyncHandler(async (req, res) => {
      const body = asObject(req.body);
      const name = stringField(body, 'name', { min: 2, max: 80 });
      const email = emailField(body);
      const password = stringField(body, 'password', { min: 8, max: 200, trim: false });
      const tier = enumField(body, 'tier', TIER_IDS, { required: false, fallback: 'REGULAR' });

      const existing = await models.User.findOne({ where: { email } });
      if (existing) throw conflict('EMAIL_TAKEN', 'That email address is already registered.');

      const passwordHash = await hashPassword(password);
      const user = await models.sequelize.transaction(async (transaction) => {
        const created = await models.User.create(
          { name, email, passwordHash, role: 'user', tier },
          { transaction },
        );
        await recordAudit({
          models,
          actor: created,
          action: 'auth.registered',
          entityType: 'user',
          entityId: created.id,
          details: { tier },
          transaction,
        });
        return created;
      });

      req.session.userId = user.id;
      res.status(201).json({ user: publicUser(user) });
    }),
  );

  router.post(
    '/login',
    asyncHandler(async (req, res) => {
      const body = asObject(req.body);
      const email = emailField(body);
      const password = stringField(body, 'password', { min: 1, max: 200, trim: false });

      const user = await models.User.findOne({ where: { email } });
      const valid = user ? await verifyPassword(password, user.passwordHash) : false;

      if (!valid) {
        await recordAudit({
          models,
          actor: null,
          action: 'auth.login_failed',
          entityType: 'user',
          entityId: user?.id ?? null,
          outcome: 'failure',
          details: { email },
        });
        throw unauthorized('Email or password is incorrect.');
      }

      req.session.userId = user.id;
      await recordAudit({
        models,
        actor: user,
        action: 'auth.login_succeeded',
        entityType: 'user',
        entityId: user.id,
        details: { role: user.role },
      });

      res.json({ user: publicUser(user) });
    }),
  );

  router.post(
    '/logout',
    asyncHandler(async (req, res) => {
      if (req.user) {
        await recordAudit({
          models,
          actor: req.user,
          action: 'auth.logged_out',
          entityType: 'user',
          entityId: req.user.id,
          details: {},
        });
      }
      req.session = null;
      res.status(204).end();
    }),
  );

  router.get(
    '/me',
    asyncHandler(async (req, res) => {
      res.json({ user: publicUser(req.user) });
    }),
  );

  return router;
}

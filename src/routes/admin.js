import { Router } from 'express';
import { Op } from 'sequelize';
import { asyncHandler, badRequest, notFound } from '../errors.js';
import {
  asObject,
  dateField,
  enumField,
  integerField,
  paginationMeta,
  parseId,
  parsePagination,
  parseSort,
  stringField,
} from '../validation.js';
import { requireAdmin } from '../auth/middleware.js';
import { availabilityForEvents } from '../services/availability.js';
import { createEvent, setEventStatus } from '../services/events.js';
import { loadReservation } from '../services/reservations.js';
import { auditDto, eventDto, reservationDto, ticketDto } from '../serializers.js';

const EVENT_STATUSES = ['draft', 'published', 'cancelled'];
const RESERVATION_STATUSES = ['HELD', 'CONFIRMED', 'EXPIRED', 'CANCELLED'];

export function adminRouter({ models }) {
  const router = Router();
  router.use(requireAdmin);

  router.get(
    '/events',
    asyncHandler(async (req, res) => {
      const { page, pageSize, offset } = parsePagination(req.query, {
        defaultPageSize: 20,
        maxPageSize: 100,
      });
      const { field, order } = parseSort(
        req.query,
        ['createdAt', 'startsAt', 'title'],
        'createdAt',
        'desc',
      );
      const where = {};
      if (req.query.status) {
        where.status = enumField(req.query, 'status', EVENT_STATUSES);
      }
      if (req.query.search) {
        const search = stringField(req.query, 'search', { max: 100 });
        where.title = { [Op.like]: `%${search}%` };
      }

      const { rows, count } = await models.Event.findAndCountAll({
        where,
        order: [[field, order.toUpperCase()]],
        limit: pageSize,
        offset,
      });
      const availability = await availabilityForEvents(models, rows);
      res.json({
        data: rows.map((event) => eventDto(event, availability.get(event.id), 'REGULAR')),
        pagination: paginationMeta(page, pageSize, count),
      });
    }),
  );

  router.post(
    '/events',
    asyncHandler(async (req, res) => {
      const body = asObject(req.body);
      const title = stringField(body, 'title', { min: 3, max: 160 });
      const description = stringField(body, 'description', {
        required: false,
        max: 2000,
        fallback: '',
      });
      const startsAt = dateField(body, 'startsAt');
      if (startsAt <= new Date()) {
        throw badRequest('The event start must be in the future.', { field: 'startsAt' });
      }

      const prices = {
        priceRing1: integerField(body, 'priceRing1', { min: 0, max: 100000000 }),
        priceRing2: integerField(body, 'priceRing2', { min: 0, max: 100000000 }),
        priceRing3: integerField(body, 'priceRing3', { min: 0, max: 100000000 }),
      };
      const capacities = {
        capacityRing1: integerField(body, 'capacityRing1', { min: 0, max: 20000 }),
        capacityRing2: integerField(body, 'capacityRing2', { min: 0, max: 6000 }),
        capacityRing3: integerField(body, 'capacityRing3', { min: 0, max: 20000 }),
      };
      if (capacities.capacityRing1 + capacities.capacityRing2 + capacities.capacityRing3 === 0) {
        throw badRequest('At least one ring must have capacity.');
      }

      const publish = body.publish === true;
      const event = await createEvent({
        models,
        actor: req.user,
        data: { title, description, startsAt, ...prices, ...capacities },
        publish,
      });
      const availability = await availabilityForEvents(models, [event]);
      res.status(201).json({ event: eventDto(event, availability.get(event.id), 'REGULAR') });
    }),
  );

  router.patch(
    '/events/:id/status',
    asyncHandler(async (req, res) => {
      const id = parseId(req.params.id, 'event id');
      const body = asObject(req.body);
      const status = enumField(body, 'status', ['published', 'cancelled']);
      const event = await setEventStatus({ models, actor: req.user, eventId: id, status });
      const availability = await availabilityForEvents(models, [event]);
      res.json({ event: eventDto(event, availability.get(event.id), 'REGULAR') });
    }),
  );

  router.get(
    '/reservations',
    asyncHandler(async (req, res) => {
      const { page, pageSize, offset } = parsePagination(req.query, {
        defaultPageSize: 20,
        maxPageSize: 100,
      });
      const { field, order } = parseSort(
        req.query,
        ['createdAt', 'holdExpiresAt', 'totalPrice', 'status'],
        'createdAt',
        'desc',
      );
      const where = {};
      if (req.query.status) {
        where.status = enumField(req.query, 'status', RESERVATION_STATUSES);
      }
      if (req.query.eventId) {
        where.eventId = parseId(req.query.eventId, 'event id');
      }
      if (req.query.userId) {
        where.userId = parseId(req.query.userId, 'user id');
      }

      const userWhere = {};
      if (req.query.search) {
        const search = stringField(req.query, 'search', { max: 100 });
        userWhere[Op.or] = [
          { email: { [Op.like]: `%${search}%` } },
          { name: { [Op.like]: `%${search}%` } },
        ];
      }

      const { rows, count } = await models.Reservation.findAndCountAll({
        where,
        include: [
          { model: models.Event, as: 'event' },
          {
            model: models.User,
            as: 'user',
            attributes: ['id', 'name', 'email', 'tier'],
            where: Object.keys(userWhere).length ? userWhere : undefined,
            required: Object.keys(userWhere).length > 0,
          },
        ],
        order: [[field, order.toUpperCase()]],
        limit: pageSize,
        offset,
        distinct: true,
      });

      res.json({
        data: rows.map(reservationDto),
        pagination: paginationMeta(page, pageSize, count),
      });
    }),
  );

  router.get(
    '/audit',
    asyncHandler(async (req, res) => {
      const { page, pageSize, offset } = parsePagination(req.query, {
        defaultPageSize: 20,
        maxPageSize: 100,
      });
      const { field, order } = parseSort(
        req.query,
        ['createdAt', 'action', 'id'],
        'createdAt',
        'desc',
      );

      const where = {};
      if (req.query.action) where.action = stringField(req.query, 'action', { max: 80 });
      if (req.query.entityType) {
        where.entityType = stringField(req.query, 'entityType', { max: 40 });
      }
      if (req.query.entityId) where.entityId = parseId(req.query.entityId, 'entity id');
      if (req.query.reservationId) {
        where.reservationId = parseId(req.query.reservationId, 'reservation id');
      }
      if (req.query.actorId) where.actorId = parseId(req.query.actorId, 'actor id');
      if (req.query.outcome) {
        where.outcome = enumField(req.query, 'outcome', ['success', 'failure']);
      }
      if (req.query.from || req.query.to) {
        where.createdAt = {};
        if (req.query.from) where.createdAt[Op.gte] = dateField(req.query, 'from');
        if (req.query.to) where.createdAt[Op.lte] = dateField(req.query, 'to');
      }

      const { rows, count } = await models.AuditLog.findAndCountAll({
        where,
        include: [
          { model: models.User, as: 'actor', attributes: ['id', 'name', 'email'], required: false },
        ],
        order: [[field, order.toUpperCase()]],
        limit: pageSize,
        offset,
      });

      res.json({
        data: rows.map(auditDto),
        pagination: paginationMeta(page, pageSize, count),
      });
    }),
  );

  router.get(
    '/audit/timeline/:reservationId',
    asyncHandler(async (req, res) => {
      const reservationId = parseId(req.params.reservationId, 'reservation id');
      const reservation = await loadReservation({
        models,
        reservationId,
        withUser: true,
      });

      const [logs, tickets] = await Promise.all([
        models.AuditLog.findAll({
          where: {
            [Op.or]: [
              { reservationId },
              { entityType: 'reservation', entityId: reservationId },
              { entityType: 'ticket', reservationId },
            ],
          },
          include: [
            {
              model: models.User,
              as: 'actor',
              attributes: ['id', 'name', 'email'],
              required: false,
            },
          ],
          order: [
            ['createdAt', 'ASC'],
            ['id', 'ASC'],
          ],
        }),
        models.Ticket.findAll({
          where: { reservationId },
          include: [
            { model: models.Event, as: 'event' },
            { model: models.Seat, as: 'seat' },
          ],
          order: [['id', 'ASC']],
        }),
      ]);

      res.json({
        reservation: reservationDto(reservation),
        tickets: tickets.map(ticketDto),
        events: logs.map(auditDto),
      });
    }),
  );

  return router;
}

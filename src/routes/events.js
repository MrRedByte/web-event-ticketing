import { Router } from 'express';
import { Op } from 'sequelize';
import { asyncHandler, badRequest, notFound } from '../errors.js';
import {
  parseId,
  parsePagination,
  parseSort,
  paginationMeta,
  stringField,
} from '../validation.js';
import { availabilityForEvents } from '../services/availability.js';
import { eventDto } from '../serializers.js';

const WHEN_VALUES = ['upcoming', 'past', 'all'];

export function eventsRouter({ models }) {
  const router = Router();

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const { page, pageSize, offset } = parsePagination(req.query, {
        defaultPageSize: 9,
        maxPageSize: 50,
      });
      const { field, order } = parseSort(
        req.query,
        ['startsAt', 'title', 'createdAt'],
        'startsAt',
        'asc',
      );
      const when = req.query.when === undefined ? 'upcoming' : String(req.query.when);
      if (!WHEN_VALUES.includes(when)) {
        throw badRequest('The when filter must be upcoming, past or all.', { field: 'when' });
      }
      const search = req.query.search
        ? stringField(req.query, 'search', { max: 100, trim: true })
        : null;

      const now = new Date();
      const where = { status: 'published' };
      if (when === 'upcoming') where.startsAt = { [Op.gte]: now };
      if (when === 'past') where.startsAt = { [Op.lt]: now };
      if (search) where.title = { [Op.like]: `%${search}%` };

      const { rows, count } = await models.Event.findAndCountAll({
        where,
        order: [[field, order.toUpperCase()]],
        limit: pageSize,
        offset,
      });

      const availability = await availabilityForEvents(models, rows);
      res.json({
        data: rows.map((event) =>
          eventDto(event, availability.get(event.id), req.user?.tier ?? 'REGULAR'),
        ),
        pagination: paginationMeta(page, pageSize, count),
      });
    }),
  );

  router.get(
    '/:id',
    asyncHandler(async (req, res) => {
      const id = parseId(req.params.id, 'event id');
      const event = await models.Event.findByPk(id);
      if (!event) throw notFound('EVENT_NOT_FOUND', 'Event not found.');
      if (event.status !== 'published' && req.user?.role !== 'admin') {
        throw notFound('EVENT_NOT_FOUND', 'Event not found.');
      }

      const availability = await availabilityForEvents(models, [event]);
      res.json({
        event: eventDto(event, availability.get(event.id), req.user?.tier ?? 'REGULAR'),
      });
    }),
  );

  return router;
}

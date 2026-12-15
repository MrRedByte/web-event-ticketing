import { Router } from 'express';
import { asyncHandler, forbidden, notFound } from '../errors.js';
import { parseId } from '../validation.js';
import { requireAuth } from '../auth/middleware.js';
import { ticketDto } from '../serializers.js';

export function ticketsRouter({ models }) {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const tickets = await models.Ticket.findAll({
        where: { userId: req.user.id },
        include: [
          { model: models.Event, as: 'event' },
          { model: models.Seat, as: 'seat' },
        ],
        order: [
          ['issuedAt', 'DESC'],
          ['id', 'DESC'],
        ],
      });
      res.json({ data: tickets.map(ticketDto) });
    }),
  );

  router.get(
    '/:id',
    asyncHandler(async (req, res) => {
      const id = parseId(req.params.id, 'ticket id');
      const ticket = await models.Ticket.findByPk(id, {
        include: [
          { model: models.Event, as: 'event' },
          { model: models.Seat, as: 'seat' },
        ],
      });
      if (!ticket) throw notFound('TICKET_NOT_FOUND', 'Ticket not found.');
      if (ticket.userId !== req.user.id && req.user.role !== 'admin') {
        throw notFound('TICKET_NOT_FOUND', 'Ticket not found.');
      }
      res.json({ ticket: ticketDto(ticket) });
    }),
  );

  return router;
}

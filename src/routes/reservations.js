import { Router } from 'express';
import { asyncHandler, badRequest, forbidden, notFound } from '../errors.js';
import { parseId, enumField, integerField, asObject } from '../validation.js';
import {
  cancelReservation,
  confirmReservation,
  createReservation,
  expireDueReservations,
  listUserReservations,
  loadReservation,
} from '../services/reservations.js';
import { reservationDto } from '../serializers.js';
import { RESERVATION_STATES } from '../domain/reservation-state.js';
import { requireAuth } from '../auth/middleware.js';

export function reservationsRouter({ models, config, paymentClient }) {
  const router = Router();
  router.use(requireAuth);

  router.post(
    '/',
    asyncHandler(async (req, res) => {
      const body = asObject(req.body);
      const eventId = integerField(body, 'eventId', { min: 1 });
      const ring = integerField(body, 'ring', { min: 1, max: 3 });
      const quantity = integerField(body, 'quantity', { min: 1, max: 100 });

      const reservation = await createReservation({
        models,
        config,
        user: req.user,
        eventId,
        ring,
        quantity,
      });
      res.status(201).json({ reservation: reservationDto(reservation) });
    }),
  );

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      await expireDueReservations({ models });
      const status = req.query.status
        ? enumField(req.query, 'status', RESERVATION_STATES)
        : null;
      const reservations = await listUserReservations({ models, user: req.user, status });
      res.json({ data: reservations.map(reservationDto) });
    }),
  );

  router.get(
    '/:id',
    asyncHandler(async (req, res) => {
      const id = parseId(req.params.id, 'reservation id');
      await expireDueReservations({ models });
      const isAdmin = req.user.role === 'admin';
      const reservation = await loadReservation({
        models,
        reservationId: id,
        userId: isAdmin ? null : req.user.id,
        withUser: isAdmin,
      });
      res.json({ reservation: reservationDto(reservation) });
    }),
  );

  router.post(
    '/:id/confirm',
    asyncHandler(async (req, res) => {
      const id = parseId(req.params.id, 'reservation id');
      const reservation = await confirmReservation({
        models,
        config,
        user: req.user,
        reservationId: id,
        paymentClient,
      });
      res.json({ reservation: reservationDto(reservation) });
    }),
  );

  router.post(
    '/:id/cancel',
    asyncHandler(async (req, res) => {
      const id = parseId(req.params.id, 'reservation id');
      const reservation = await cancelReservation({
        models,
        user: req.user,
        reservationId: id,
        allowAny: req.user.role === 'admin',
      });
      res.json({ reservation: reservationDto(reservation) });
    }),
  );

  return router;
}

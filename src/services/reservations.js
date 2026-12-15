import { randomBytes } from 'node:crypto';
import { Op, QueryTypes } from 'sequelize';
import { AppError, badRequest, conflict, notFound } from '../errors.js';
import { canTransition } from '../domain/reservation-state.js';
import { maxSeatsForTier, tierPrice } from '../domain/tiers.js';
import { ACTIVE_SLOT, withImmediateTransaction } from './transactions.js';
import { recordAudit } from './audit.js';
import { PaymentError } from './payment-client.js';

function includes(models, { withUser = false } = {}) {
  const list = [
    { model: models.Event, as: 'event' },
    {
      model: models.ReservationSeat,
      as: 'allocations',
      include: [{ model: models.Seat, as: 'seat' }],
    },
  ];
  if (withUser) {
    list.push({
      model: models.User,
      as: 'user',
      attributes: ['id', 'name', 'email', 'tier'],
    });
  }
  return list;
}

export async function loadReservation({
  models,
  reservationId,
  userId = null,
  withUser = false,
  transaction,
}) {
  const where = { id: reservationId };
  if (userId !== null) where.userId = userId;
  const reservation = await models.Reservation.findOne({
    where,
    include: includes(models, { withUser }),
    transaction,
  });
  if (!reservation) {
    throw notFound('RESERVATION_NOT_FOUND', 'Reservation not found.');
  }
  return reservation;
}

function ticketCode() {
  return `TKT-${randomBytes(6).toString('hex').toUpperCase()}`;
}

async function selectAvailableSeats({ models, eventId, ring, quantity, transaction }) {
  return models.sequelize.query(
    `SELECT s.id
       FROM seats s
      WHERE s.eventId = :eventId
        AND s.ring = :ring
        AND NOT EXISTS (
          SELECT 1 FROM reservation_seats rs
           WHERE rs.seatId = s.id AND rs.activeSlot = 1
        )
      ORDER BY s.section ASC, s.number ASC
      LIMIT :quantity`,
    {
      replacements: { eventId, ring, quantity },
      type: QueryTypes.SELECT,
      transaction,
    },
  );
}

async function expireReservationInTransaction({
  models,
  reservation,
  transaction,
  actor = null,
  reason = 'hold expired',
}) {
  const [updated] = await models.Reservation.update(
    { status: 'EXPIRED' },
    {
      where: { id: reservation.id, status: 'HELD' },
      transaction,
    },
  );
  if (updated !== 1) return false;

  await models.ReservationSeat.update(
    { activeSlot: null },
    { where: { reservationId: reservation.id, activeSlot: ACTIVE_SLOT }, transaction },
  );

  await recordAudit({
    models,
    actor,
    action: 'reservation.expired',
    entityType: 'reservation',
    entityId: reservation.id,
    reservationId: reservation.id,
    details: {
      reason,
      ring: reservation.ring,
      quantity: reservation.quantity,
      holdExpiresAt: reservation.holdExpiresAt,
    },
    transaction,
  });

  return true;
}

/**
 * Lazy sweeper used by reads and by the periodic job. Expiration releases active
 * allocations in the same transaction as the state change.
 */
export async function expireDueReservations({ models, now = new Date(), limit = 500 }) {
  return withImmediateTransaction(models.sequelize, async (transaction) => {
    const due = await models.Reservation.findAll({
      where: { status: 'HELD', holdExpiresAt: { [Op.lte]: now } },
      order: [['holdExpiresAt', 'ASC']],
      limit,
      transaction,
    });

    let expired = 0;
    for (const reservation of due) {
      const changed = await expireReservationInTransaction({
        models,
        reservation,
        transaction,
        reason: 'sweeper: hold expired',
      });
      if (changed) expired += 1;
    }
    return expired;
  });
}

export async function createReservation({ models, config, user, eventId, ring, quantity }) {
  if (![1, 2, 3].includes(ring)) {
    throw badRequest('The ring must be 1, 2 or 3.', { field: 'ring' });
  }
  if (!Number.isInteger(quantity) || quantity < 1) {
    throw badRequest('The quantity must be a positive integer.', { field: 'quantity' });
  }
  const maxSeats = maxSeatsForTier(user.tier);
  if (quantity > maxSeats) {
    throw conflict(
      'TIER_LIMIT',
      `Your ${user.tier} membership allows at most ${maxSeats} seats per reservation.`,
      { maxSeats },
    );
  }

  try {
    return await withImmediateTransaction(models.sequelize, async (transaction) => {
      const event = await models.Event.findByPk(eventId, { transaction });
      if (!event) throw notFound('EVENT_NOT_FOUND', 'Event not found.');
      if (event.status !== 'published') {
        throw conflict('EVENT_NOT_AVAILABLE', 'This event is not open for reservations.');
      }
      if (new Date(event.startsAt) <= new Date()) {
        throw conflict('EVENT_STARTED', 'This event has already started.');
      }

      const capacity = event[`capacityRing${ring}`];
      const active = await models.ReservationSeat.count({
        where: { eventId, ring, activeSlot: ACTIVE_SLOT },
        transaction,
      });
      const remaining = capacity - active;
      if (remaining < quantity) {
        throw conflict(
          'INSUFFICIENT_CAPACITY',
          `Only ${Math.max(0, remaining)} seat(s) remain in Ring ${ring}.`,
          { remaining: Math.max(0, remaining) },
        );
      }

      const seats = await selectAvailableSeats({
        models,
        eventId,
        ring,
        quantity,
        transaction,
      });
      if (seats.length < quantity) {
        throw conflict(
          'INSUFFICIENT_CAPACITY',
          `Only ${seats.length} seat(s) remain in Ring ${ring}.`,
          { remaining: seats.length },
        );
      }

      const unitPrice = tierPrice(event[`priceRing${ring}`], user.tier);
      const totalPrice = unitPrice * quantity;
      const holdExpiresAt = new Date(Date.now() + config.holdSeconds * 1000);

      const reservation = await models.Reservation.create(
        {
          userId: user.id,
          eventId,
          ring,
          quantity,
          unitPrice,
          totalPrice,
          status: 'HELD',
          holdExpiresAt,
        },
        { transaction },
      );

      await models.ReservationSeat.bulkCreate(
        seats.map((seat) => ({
          reservationId: reservation.id,
          eventId,
          seatId: seat.id,
          ring,
          price: unitPrice,
          activeSlot: ACTIVE_SLOT,
        })),
        { transaction },
      );

      await recordAudit({
        models,
        actor: user,
        action: 'reservation.held',
        entityType: 'reservation',
        entityId: reservation.id,
        reservationId: reservation.id,
        details: {
          eventId,
          ring,
          quantity,
          seatIds: seats.map((seat) => seat.id),
          totalPrice,
          currency: 'RON',
          holdExpiresAt,
        },
        transaction,
      });

      return loadReservation({
        models,
        reservationId: reservation.id,
        transaction,
      });
    });
  } catch (error) {
    if (error?.name === 'SequelizeUniqueConstraintError') {
      throw conflict(
        'SEAT_CONFLICT',
        'One of the selected seats was allocated concurrently. Please try again.',
      );
    }
    throw error;
  }
}

async function refundAfterFailedConfirmation({
  models,
  paymentClient,
  user,
  reservationId,
  payment,
  reason,
}) {
  try {
    await recordAudit({
      models,
      actor: user,
      action: 'payment.succeeded',
      entityType: 'reservation',
      entityId: reservationId,
      reservationId,
      details: {
        chargeId: payment.chargeId,
        amount: payment.amount,
        currency: payment.currency,
        captured: true,
        applied: false,
        reason,
      },
    });
    await paymentClient.refund({
      chargeId: payment.chargeId,
      amount: payment.amount,
      idempotencyKey: `reservation:${reservationId}:refund`,
    });
    await recordAudit({
      models,
      actor: user,
      action: 'payment.refunded',
      entityType: 'reservation',
      entityId: reservationId,
      reservationId,
      details: { chargeId: payment.chargeId, amount: payment.amount, reason },
    });
  } catch (error) {
    console.error('Refund failed:', error.message);
    await recordAudit({
      models,
      actor: user,
      action: 'payment.refund_failed',
      entityType: 'reservation',
      entityId: reservationId,
      reservationId,
      outcome: 'failure',
      details: { chargeId: payment.chargeId, reason, error: error.message },
    });
  }
}

/**
 * Payment is attempted before the confirmation transaction. The transaction then
 * re-checks hold expiry and reservation state, so expiration and confirmation cannot
 * both win. If payment succeeded but confirmation lost the race, the charge is refunded.
 */
export async function confirmReservation({
  models,
  config,
  user,
  reservationId,
  paymentClient,
}) {
  const reservation = await loadReservation({
    models,
    reservationId,
    userId: user.id,
  });

  if (reservation.status === 'CONFIRMED') return reservation;
  if (!canTransition(reservation.status, 'CONFIRMED')) {
    throw conflict('INVALID_STATE', `A ${reservation.status} reservation cannot be confirmed.`);
  }
  if (new Date(reservation.holdExpiresAt) <= new Date()) {
    await withImmediateTransaction(models.sequelize, async (transaction) => {
      const fresh = await models.Reservation.findByPk(reservationId, { transaction });
      if (fresh?.status === 'HELD') {
        await expireReservationInTransaction({
          models,
          reservation: fresh,
          transaction,
          actor: user,
          reason: 'confirmation attempted after expiry',
        });
      }
    });
    throw conflict('HOLD_EXPIRED', 'This hold has expired. Please start a new reservation.');
  }
  if (reservation.event.status !== 'published') {
    throw conflict('EVENT_NOT_AVAILABLE', 'This event is not open for confirmations.');
  }
  if (new Date(reservation.event.startsAt) <= new Date()) {
    throw conflict('EVENT_STARTED', 'This event has already started.');
  }

  let payment;
  try {
    payment = await paymentClient.charge({
      amount: reservation.totalPrice,
      currency: reservation.currency,
      reservationId,
      idempotencyKey: `reservation:${reservationId}:charge`,
    });
  } catch (error) {
    await recordAudit({
      models,
      actor: user,
      action: 'payment.failed',
      entityType: 'reservation',
      entityId: reservationId,
      reservationId,
      outcome: 'failure',
      details: {
        code: error.code,
        message: error.message,
        amount: reservation.totalPrice,
      },
    });
    if (error instanceof PaymentError) {
      throw new AppError(error.status, error.code, error.message);
    }
    throw error;
  }

  let result;
  try {
    result = await withImmediateTransaction(models.sequelize, async (transaction) => {
      const fresh = await models.Reservation.findByPk(reservationId, { transaction });
      if (!fresh) return { outcome: 'missing' };

      if (fresh.status === 'CONFIRMED') {
        return { outcome: 'confirmed' };
      }
      if (fresh.status !== 'HELD') {
        return { outcome: 'invalid', status: fresh.status };
      }
      if (new Date(fresh.holdExpiresAt) <= new Date()) {
        await expireReservationInTransaction({
          models,
          reservation: fresh,
          transaction,
          actor: user,
          reason: 'payment completed after hold expiry',
        });
        return { outcome: 'expired' };
      }

      const now = new Date();
      const [updated] = await models.Reservation.update(
        {
          status: 'CONFIRMED',
          confirmedAt: now,
          paymentRef: payment.chargeId,
        },
        {
          where: {
            id: reservationId,
            status: 'HELD',
            holdExpiresAt: { [Op.gt]: now },
          },
          transaction,
        },
      );

      if (updated !== 1) {
        const latest = await models.Reservation.findByPk(reservationId, { transaction });
        if (latest?.status === 'CONFIRMED') return { outcome: 'confirmed' };
        return { outcome: 'invalid', status: latest?.status ?? 'UNKNOWN' };
      }

      const allocations = await models.ReservationSeat.findAll({
        where: { reservationId, activeSlot: ACTIVE_SLOT },
        transaction,
      });
      const issuedAt = new Date();
      const tickets = await models.Ticket.bulkCreate(
        allocations.map((allocation) => ({
          code: ticketCode(),
          reservationId,
          eventId: fresh.eventId,
          seatId: allocation.seatId,
          userId: fresh.userId,
          status: 'valid',
          issuedAt,
        })),
        { transaction },
      );

      await recordAudit({
        models,
        actor: user,
        action: 'payment.succeeded',
        entityType: 'reservation',
        entityId: reservationId,
        reservationId,
        details: {
          chargeId: payment.chargeId,
          amount: payment.amount,
          currency: payment.currency,
        },
        transaction,
      });

      await recordAudit({
        models,
        actor: user,
        action: 'reservation.confirmed',
        entityType: 'reservation',
        entityId: reservationId,
        reservationId,
        details: { seatIds: allocations.map((allocation) => allocation.seatId) },
        transaction,
      });

      for (const ticket of tickets) {
        await recordAudit({
          models,
          actor: user,
          action: 'ticket.issued',
          entityType: 'ticket',
          entityId: ticket.id,
          reservationId,
          details: { code: ticket.code, seatId: ticket.seatId },
          transaction,
        });
      }

      return { outcome: 'confirmed' };
    });
  } catch (error) {
    await refundAfterFailedConfirmation({
      models,
      paymentClient,
      user,
      reservationId,
      payment,
      reason: 'confirmation transaction failed',
    });
    throw error;
  }

  if (result.outcome !== 'confirmed') {
    await refundAfterFailedConfirmation({
      models,
      paymentClient,
      user,
      reservationId,
      payment,
      reason:
        result.outcome === 'expired'
          ? 'hold expired before confirmation committed'
          : `confirmation rejected (${result.status ?? result.outcome})`,
    });

    if (result.outcome === 'expired') {
      throw conflict('HOLD_EXPIRED', 'This hold expired while the payment was processed.');
    }
    if (result.outcome === 'missing') {
      throw notFound('RESERVATION_NOT_FOUND', 'Reservation not found.');
    }
    throw conflict(
      'INVALID_STATE',
      `A ${result.status ?? 'changed'} reservation cannot be confirmed.`,
    );
  }

  return loadReservation({ models, reservationId, userId: user.id });
}

export async function cancelReservation({
  models,
  user,
  reservationId,
  allowAny = false,
}) {
  const result = await withImmediateTransaction(models.sequelize, async (transaction) => {
    const reservation = await loadReservation({
      models,
      reservationId,
      userId: allowAny ? null : user.id,
      withUser: allowAny,
      transaction,
    });

    if (reservation.status === 'EXPIRED' || reservation.status === 'CANCELLED') {
      return { outcome: 'invalid', status: reservation.status };
    }
    if (new Date(reservation.event.startsAt) <= new Date()) {
      return { outcome: 'started' };
    }
    if (reservation.status === 'HELD' && new Date(reservation.holdExpiresAt) <= new Date()) {
      await expireReservationInTransaction({
        models,
        reservation,
        transaction,
        actor: user,
        reason: 'cancellation attempted after expiry',
      });
      return { outcome: 'expired' };
    }
    if (!canTransition(reservation.status, 'CANCELLED')) {
      return { outcome: 'invalid', status: reservation.status };
    }

    const now = new Date();
    const [updated] = await models.Reservation.update(
      { status: 'CANCELLED', cancelledAt: now },
      { where: { id: reservationId, status: reservation.status }, transaction },
    );
    if (updated !== 1) {
      return { outcome: 'invalid', status: 'CHANGED' };
    }

    await models.ReservationSeat.update(
      { activeSlot: null },
      { where: { reservationId, activeSlot: ACTIVE_SLOT }, transaction },
    );

    const validTickets = await models.Ticket.findAll({
      where: { reservationId, status: 'valid' },
      transaction,
    });
    if (validTickets.length > 0) {
      await models.Ticket.update(
        { status: 'cancelled', cancelledAt: now },
        { where: { reservationId, status: 'valid' }, transaction },
      );
    }

    await recordAudit({
      models,
      actor: user,
      action: 'reservation.cancelled',
      entityType: 'reservation',
      entityId: reservationId,
      reservationId,
      details: {
        from: reservation.status,
        byAdmin: allowAny && reservation.userId !== user.id,
      },
      transaction,
    });

    for (const ticket of validTickets) {
      await recordAudit({
        models,
        actor: user,
        action: 'ticket.cancelled',
        entityType: 'ticket',
        entityId: ticket.id,
        reservationId,
        details: { code: ticket.code, seatId: ticket.seatId },
        transaction,
      });
    }

    return { outcome: 'cancelled' };
  });

  if (result.outcome === 'expired') {
    throw conflict('HOLD_EXPIRED', 'This hold expired and was released.');
  }
  if (result.outcome === 'started') {
    throw conflict('EVENT_STARTED', 'Reservations cannot be cancelled after the event starts.');
  }
  if (result.outcome !== 'cancelled') {
    throw conflict(
      'INVALID_STATE',
      `A ${result.status ?? 'changed'} reservation cannot be cancelled.`,
    );
  }

  return loadReservation({
    models,
    reservationId,
    userId: allowAny ? null : user.id,
    withUser: allowAny,
  });
}

export async function listUserReservations({ models, user, status = null }) {
  const where = { userId: user.id };
  if (status) where.status = status;
  return models.Reservation.findAll({
    where,
    include: includes(models),
    order: [
      ['createdAt', 'DESC'],
      ['id', 'DESC'],
    ],
    limit: 200,
  });
}

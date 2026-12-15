import { conflict } from '../errors.js';
import { withImmediateTransaction } from './transactions.js';
import { createSeatsForEvent } from './seats.js';
import { recordAudit } from './audit.js';

const EVENT_TRANSITIONS = Object.freeze({
  draft: ['published', 'cancelled'],
  published: ['cancelled'],
  cancelled: [],
});

export function assertEventTransition(from, to) {
  if (!EVENT_TRANSITIONS[from]?.includes(to)) {
    throw conflict('INVALID_EVENT_STATE', `Cannot change event status from ${from} to ${to}.`);
  }
}

export async function createEvent({ models, actor, data, publish = false }) {
  return withImmediateTransaction(models.sequelize, async (transaction) => {
    const event = await models.Event.create(
      {
        title: data.title,
        description: data.description ?? '',
        startsAt: data.startsAt,
        status: publish ? 'published' : 'draft',
        priceRing1: data.priceRing1,
        priceRing2: data.priceRing2,
        priceRing3: data.priceRing3,
        capacityRing1: data.capacityRing1,
        capacityRing2: data.capacityRing2,
        capacityRing3: data.capacityRing3,
        createdById: actor.id,
      },
      { transaction },
    );

    await createSeatsForEvent({ Seat: models.Seat, event, transaction });

    await recordAudit({
      models,
      actor,
      action: 'event.created',
      entityType: 'event',
      entityId: event.id,
      details: {
        title: event.title,
        startsAt: event.startsAt,
        capacities: [event.capacityRing1, event.capacityRing2, event.capacityRing3],
        prices: [event.priceRing1, event.priceRing2, event.priceRing3],
      },
      transaction,
    });

    if (publish) {
      await recordAudit({
        models,
        actor,
        action: 'event.published',
        entityType: 'event',
        entityId: event.id,
        reservationId: null,
        details: { from: 'draft', to: 'published' },
        transaction,
      });
    }

    return event;
  });
}

export async function setEventStatus({ models, actor, eventId, status }) {
  return withImmediateTransaction(models.sequelize, async (transaction) => {
    const event = await models.Event.findByPk(eventId, { transaction });
    if (!event) throw conflict('EVENT_NOT_FOUND', 'Event not found.');

    assertEventTransition(event.status, status);
    const from = event.status;
    event.status = status;
    await event.save({ transaction });

    await recordAudit({
      models,
      actor,
      action: status === 'published' ? 'event.published' : 'event.cancelled',
      entityType: 'event',
      entityId: event.id,
      details: { from, to: status },
      transaction,
    });

    return event;
  });
}

import { Op, fn, col } from 'sequelize';

/**
 * Availability = configured ring capacity - active (HELD or CONFIRMED) seat allocations.
 * A single grouped query serves a whole event list page.
 */
export async function availabilityForEvents(models, events, transaction) {
  const eventIds = events.map((event) => event.id);
  const result = new Map();
  if (eventIds.length === 0) return result;

  const rows = await models.ReservationSeat.findAll({
    attributes: ['eventId', 'ring', [fn('COUNT', col('id')), 'active']],
    where: { eventId: { [Op.in]: eventIds }, activeSlot: 1 },
    group: ['eventId', 'ring'],
    raw: true,
    transaction,
  });

  const counts = new Map();
  for (const row of rows) {
    const key = `${row.eventId}:${row.ring}`;
    counts.set(key, Number(row.active));
  }

  for (const event of events) {
    const availability = {};
    for (const ring of [1, 2, 3]) {
      const capacity = event[`capacityRing${ring}`];
      const active = counts.get(`${event.id}:${ring}`) ?? 0;
      availability[ring] = Math.max(0, capacity - active);
    }
    result.set(event.id, availability);
  }

  return result;
}

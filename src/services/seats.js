import { STADIUM } from '../config.js';

const RING_FIELDS = {
  1: { capacity: 'capacityRing1', price: 'priceRing1' },
  2: { capacity: 'capacityRing2', price: 'priceRing2' },
  3: { capacity: 'capacityRing3', price: 'priceRing3' },
};

export function ringCapacityField(ring) {
  return RING_FIELDS[ring]?.capacity;
}

export function ringPriceField(ring) {
  return RING_FIELDS[ring]?.price;
}

export function ringDefinition(ring) {
  return STADIUM.rings[ring];
}

function pad(value) {
  return String(value).padStart(3, '0');
}

/**
 * Materialize numbered seats for an event. Sections keep labels readable while the
 * seat row itself remains the unit of allocation.
 */
export async function createSeatsForEvent({ Seat, event, transaction, chunkSize = 5000 }) {
  const rows = [];

  for (const ring of [1, 2, 3]) {
    const capacity = event[ringCapacityField(ring)];
    const size = ringDefinition(ring).sectionSize;
    let remaining = capacity;
    let section = 1;

    while (remaining > 0) {
      const inSection = Math.min(size, remaining);
      for (let number = 1; number <= inSection; number += 1) {
        rows.push({
          eventId: event.id,
          ring,
          section,
          number,
          label: `R${ring}-S${pad(section)}-${pad(number)}`,
        });
      }
      remaining -= inSection;
      section += 1;
    }
  }

  for (let offset = 0; offset < rows.length; offset += chunkSize) {
    await Seat.bulkCreate(rows.slice(offset, offset + chunkSize), {
      transaction,
      validate: false,
    });
  }

  return rows.length;
}

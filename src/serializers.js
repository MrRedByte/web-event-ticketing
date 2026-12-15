import { STADIUM } from './config.js';
import { tierPrice } from './domain/tiers.js';
import { parseAuditDetails } from './services/audit.js';

export function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    tier: user.tier,
    createdAt: user.createdAt,
  };
}

export function eventDto(event, availability, tier = 'REGULAR') {
  const rings = [1, 2, 3].map((ring) => {
    const basePrice = event[`priceRing${ring}`];
    return {
      ring,
      name: STADIUM.rings[ring].name,
      capacity: event[`capacityRing${ring}`],
      available: availability?.[ring] ?? event[`capacityRing${ring}`],
      basePrice,
      tierPrice: tierPrice(basePrice, tier),
    };
  });

  return {
    id: event.id,
    title: event.title,
    description: event.description,
    startsAt: event.startsAt,
    status: event.status,
    venue: STADIUM.name,
    rings,
    createdAt: event.createdAt,
  };
}

function sortAllocations(allocations = []) {
  return [...allocations].sort((a, b) => {
    if (a.ring !== b.ring) return a.ring - b.ring;
    const seatA = a.seat;
    const seatB = b.seat;
    if (!seatA || !seatB) return a.id - b.id;
    if (seatA.section !== seatB.section) return seatA.section - seatB.section;
    return seatA.number - seatB.number;
  });
}

export function reservationDto(reservation) {
  return {
    id: reservation.id,
    userId: reservation.userId,
    status: reservation.status,
    ring: reservation.ring,
    quantity: reservation.quantity,
    unitPrice: reservation.unitPrice,
    totalPrice: reservation.totalPrice,
    currency: reservation.currency,
    holdExpiresAt: reservation.holdExpiresAt,
    confirmedAt: reservation.confirmedAt,
    cancelledAt: reservation.cancelledAt,
    paymentRef: reservation.paymentRef,
    createdAt: reservation.createdAt,
    event: reservation.event
      ? {
          id: reservation.event.id,
          title: reservation.event.title,
          startsAt: reservation.event.startsAt,
          status: reservation.event.status,
          venue: STADIUM.name,
        }
      : undefined,
    user: reservation.user
      ? {
          id: reservation.user.id,
          name: reservation.user.name,
          email: reservation.user.email,
          tier: reservation.user.tier,
        }
      : undefined,
    seats: sortAllocations(reservation.allocations ?? [])
      .filter((allocation) => allocation.activeSlot === 1)
      .map((allocation) => ({
        seatId: allocation.seatId,
        label: allocation.seat?.label ?? `Seat ${allocation.seatId}`,
        ring: allocation.ring,
        price: allocation.price,
      })),
  };
}

export function ticketDto(ticket) {
  return {
    id: ticket.id,
    code: ticket.code,
    status: ticket.status,
    issuedAt: ticket.issuedAt,
    cancelledAt: ticket.cancelledAt,
    event: ticket.event
      ? {
          id: ticket.event.id,
          title: ticket.event.title,
          startsAt: ticket.event.startsAt,
          venue: STADIUM.name,
        }
      : undefined,
    seat: ticket.seat
      ? { id: ticket.seat.id, label: ticket.seat.label, ring: ticket.seat.ring }
      : undefined,
    reservationId: ticket.reservationId,
  };
}

export function auditDto(log) {
  return {
    id: log.id,
    actorId: log.actorId,
    actorRole: log.actorRole,
    actor: log.actor
      ? { id: log.actor.id, name: log.actor.name, email: log.actor.email }
      : null,
    action: log.action,
    entityType: log.entityType,
    entityId: log.entityId,
    reservationId: log.reservationId,
    outcome: log.outcome,
    details: parseAuditDetails(log.details),
    createdAt: log.createdAt,
  };
}

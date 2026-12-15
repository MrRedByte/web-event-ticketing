import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { loadConfig } from './config.js';
import { createApp } from './app.js';
import { hashPassword } from './auth/password.js';
import { createEvent } from './services/events.js';
import { tierPrice } from './domain/tiers.js';

const args = process.argv.slice(2);
const reservationArg = args.find((arg) => arg.startsWith('--reservations='));
const reservationCount = reservationArg ? Number(reservationArg.split('=')[1]) : 200;

function daysFromNow(days) {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
}

function hoursAgo(hours) {
  return new Date(Date.now() - hours * 60 * 60 * 1000);
}

function ticketCode() {
  return `TKT-${randomBytes(6).toString('hex').toUpperCase()}`;
}

async function createUsers(models, config) {
  const passwordHash = await hashPassword(config.seedPassword);
  const adminPasswordHash = await hashPassword(config.adminPassword);
  const users = {};

  users.admin = await models.User.create({
    name: 'Arena Administrator',
    email: config.adminEmail.toLowerCase(),
    passwordHash: adminPasswordHash,
    role: 'admin',
    tier: 'REGULAR',
  });

  for (const [key, name, email, tier] of [
    ['vip', 'Vera VIP', 'vip@example.com', 'VIP'],
    ['regular', 'Radu Regular', 'regular@example.com', 'REGULAR'],
    ['reduced', 'Roxana Reduced', 'reduced@example.com', 'REDUCED'],
  ]) {
    users[key] = await models.User.create({
      name,
      email,
      passwordHash,
      role: 'user',
      tier,
    });
  }

  return users;
}

async function createEvents(models, admin) {
  const opening = await createEvent({
    models,
    actor: admin,
    publish: true,
    data: {
      title: 'Aurora Live — Opening Night',
      description:
        'A full-stadium concert under the lights. Numbered seats across all three rings. This is the primary demonstration event.',
      startsAt: daysFromNow(14),
      priceRing1: 15000,
      priceRing2: 9000,
      priceRing3: 5000,
      capacityRing1: 20000,
      capacityRing2: 6000,
      capacityRing3: 20000,
    },
  });

  const festival = await createEvent({
    models,
    actor: admin,
    publish: true,
    data: {
      title: 'Stadium Rock Festival',
      description: 'A second published event with the same stadium layout for comparison and load tests.',
      startsAt: daysFromNow(45),
      priceRing1: 18000,
      priceRing2: 11000,
      priceRing3: 6000,
      capacityRing1: 20000,
      capacityRing2: 6000,
      capacityRing3: 20000,
    },
  });

  const draft = await createEvent({
    models,
    actor: admin,
    publish: false,
    data: {
      title: 'Members Rehearsal (draft)',
      description: 'Draft event used to show that unpublished events are hidden from members.',
      startsAt: daysFromNow(7),
      priceRing1: 5000,
      priceRing2: 3000,
      priceRing3: 2000,
      capacityRing1: 200,
      capacityRing2: 60,
      capacityRing3: 200,
    },
  });

  return { opening, festival, draft };
}

function statusPlan(index) {
  const position = index % 20;
  if (position < 12) return 'CONFIRMED';
  if (position < 15) return 'HELD';
  if (position < 18) return 'EXPIRED';
  return 'CANCELLED';
}

async function seedReservations(models, { users, events, count }) {
  if (count <= 0) return { reservations: 0, tickets: 0, audits: 0 };

  const eventList = [events.opening, events.festival];
  const userList = [users.vip, users.regular, users.reduced];
  const perEvent = Math.ceil(count / eventList.length);
  const seatCursor = new Map();

  const reservations = [];
  const allocations = [];
  const tickets = [];
  const audits = [];

  let created = 0;
  for (const event of eventList) {
    const seatPools = new Map();
    for (const ring of [1, 2, 3]) {
      const seats = await models.Seat.findAll({
        where: { eventId: event.id, ring },
        order: [
          ['section', 'ASC'],
          ['number', 'ASC'],
        ],
        limit: Math.ceil(perEvent / 2) + 10,
      });
      seatPools.set(ring, seats);
    }

    for (let index = 0; index < perEvent && created < count; index += 1, created += 1) {
      const ring = (index % 3) + 1;
      const user = userList[index % userList.length];
      const status = statusPlan(index);
      const total = tierPrice(event[`priceRing${ring}`], user.tier);
      const createdAt = status === 'HELD' ? hoursAgo(0.1) : hoursAgo(4 + (index % 60));
      const holdExpiresAt =
        status === 'HELD'
          ? new Date(Date.now() + 10 * 60 * 1000)
          : status === 'EXPIRED'
            ? hoursAgo(1 + (index % 10))
            : new Date(createdAt.getTime() + 10 * 60 * 1000);
      const confirmedAt = status === 'CONFIRMED' || status === 'CANCELLED'
        ? new Date(createdAt.getTime() + 60 * 1000)
        : null;
      const cancelledAt = status === 'CANCELLED'
        ? new Date(createdAt.getTime() + 120 * 1000)
        : null;

      const pool = seatPools.get(ring);
      const cursorKey = `${event.id}:${ring}`;
      const cursor = seatCursor.get(cursorKey) ?? 0;
      const seat = pool[cursor];
      if (!seat) continue;
      seatCursor.set(cursorKey, cursor + 1);

      const reservation = await models.Reservation.create({
        userId: user.id,
        eventId: event.id,
        ring,
        quantity: 1,
        unitPrice: total,
        totalPrice: total,
        status,
        holdExpiresAt,
        confirmedAt,
        cancelledAt,
        paymentRef: confirmedAt ? `ch_seed_${randomBytes(4).toString('hex')}` : null,
        createdAt,
        updatedAt: cancelledAt ?? confirmedAt ?? createdAt,
      });
      reservations.push(reservation);

      const active = status === 'HELD' || status === 'CONFIRMED';
      await models.ReservationSeat.create({
        reservationId: reservation.id,
        eventId: event.id,
        seatId: seat.id,
        ring,
        price: total,
        activeSlot: active ? 1 : null,
      });

      audits.push({
        actorId: user.id,
        actorRole: 'user',
        action: 'reservation.held',
        entityType: 'reservation',
        entityId: reservation.id,
        reservationId: reservation.id,
        outcome: 'success',
        details: JSON.stringify({
          eventId: event.id,
          ring,
          quantity: 1,
          seatIds: [seat.id],
          totalPrice: total,
          currency: 'RON',
          holdExpiresAt,
          seed: true,
        }),
        createdAt,
      });

      if (confirmedAt) {
        audits.push({
          actorId: user.id,
          actorRole: 'user',
          action: 'payment.succeeded',
          entityType: 'reservation',
          entityId: reservation.id,
          reservationId: reservation.id,
          outcome: 'success',
          details: JSON.stringify({ chargeId: reservation.paymentRef, amount: total, seed: true }),
          createdAt: confirmedAt,
        });
        audits.push({
          actorId: user.id,
          actorRole: 'user',
          action: 'reservation.confirmed',
          entityType: 'reservation',
          entityId: reservation.id,
          reservationId: reservation.id,
          outcome: 'success',
          details: JSON.stringify({ seatIds: [seat.id], seed: true }),
          createdAt: confirmedAt,
        });

        const ticket = await models.Ticket.create({
          code: ticketCode(),
          reservationId: reservation.id,
          eventId: event.id,
          seatId: seat.id,
          userId: user.id,
          status: status === 'CANCELLED' ? 'cancelled' : 'valid',
          issuedAt: confirmedAt,
          cancelledAt,
        });
        tickets.push(ticket);
        audits.push({
          actorId: user.id,
          actorRole: 'user',
          action: 'ticket.issued',
          entityType: 'ticket',
          entityId: ticket.id,
          reservationId: reservation.id,
          outcome: 'success',
          details: JSON.stringify({ code: ticket.code, seatId: seat.id, seed: true }),
          createdAt: confirmedAt,
        });

        if (status === 'CANCELLED') {
          audits.push({
            actorId: user.id,
            actorRole: 'user',
            action: 'reservation.cancelled',
            entityType: 'reservation',
            entityId: reservation.id,
            reservationId: reservation.id,
            outcome: 'success',
            details: JSON.stringify({ from: 'CONFIRMED', byAdmin: false, seed: true }),
            createdAt: cancelledAt,
          });
          audits.push({
            actorId: user.id,
            actorRole: 'user',
            action: 'ticket.cancelled',
            entityType: 'ticket',
            entityId: ticket.id,
            reservationId: reservation.id,
            outcome: 'success',
            details: JSON.stringify({ code: ticket.code, seatId: seat.id, seed: true }),
            createdAt: cancelledAt,
          });
        }
      }

      if (status === 'EXPIRED') {
        audits.push({
          actorId: null,
          actorRole: 'system',
          action: 'reservation.expired',
          entityType: 'reservation',
          entityId: reservation.id,
          reservationId: reservation.id,
          outcome: 'success',
          details: JSON.stringify({ reason: 'sweeper: hold expired', seed: true }),
          createdAt: holdExpiresAt,
        });
      }
    }
  }

  await models.AuditLog.bulkCreate(audits, { validate: false });
  return { reservations: reservations.length, tickets: tickets.length, audits: audits.length };
}

const config = loadConfig();
for (const suffix of ['', '-wal', '-shm']) {
  if (fs.existsSync(config.dbPath + suffix)) {
    fs.rmSync(config.dbPath + suffix);
  }
}

const context = await createApp({ config });
try {
  const users = await createUsers(context.models, config);
  const events = await createEvents(context.models, users.admin);
  const result = await seedReservations(context.models, {
    users,
    events,
    count: reservationCount,
  });

  console.log(`Seeded users:        ${Object.keys(users).length}`);
  console.log(`Seeded events:       3 (2 published, 1 draft)`);
  console.log(`Seeded reservations: ${result.reservations}`);
  console.log(`Seeded tickets:      ${result.tickets}`);
  console.log(`Seeded audit rows:   ${result.audits}`);
  console.log('');
  console.log(`Admin:    ${config.adminEmail} / ${config.adminPassword}`);
  console.log(`VIP:      vip@example.com / ${config.seedPassword}`);
  console.log(`Regular:  regular@example.com / ${config.seedPassword}`);
  console.log(`Reduced:  reduced@example.com / ${config.seedPassword}`);
} finally {
  await context.close();
}

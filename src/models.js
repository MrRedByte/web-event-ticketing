import { DataTypes } from 'sequelize';
import { TIER_IDS } from './domain/tiers.js';
import { RESERVATION_STATES } from './domain/reservation-state.js';

const ROLES = ['user', 'admin'];
const EVENT_STATUSES = ['draft', 'published', 'cancelled'];
const TICKET_STATUSES = ['valid', 'cancelled'];

export function defineModels(sequelize) {
  const User = sequelize.define(
    'User',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      name: { type: DataTypes.STRING(80), allowNull: false },
      email: { type: DataTypes.STRING(160), allowNull: false, unique: true },
      passwordHash: { type: DataTypes.STRING, allowNull: false },
      role: {
        type: DataTypes.STRING(20),
        allowNull: false,
        defaultValue: 'user',
        validate: { isIn: [ROLES] },
      },
      tier: {
        type: DataTypes.STRING(20),
        allowNull: false,
        defaultValue: 'REGULAR',
        validate: { isIn: [TIER_IDS] },
      },
    },
    { tableName: 'users' },
  );

  const Event = sequelize.define(
    'Event',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      title: { type: DataTypes.STRING(160), allowNull: false },
      description: { type: DataTypes.TEXT, allowNull: false, defaultValue: '' },
      startsAt: { type: DataTypes.DATE, allowNull: false },
      status: {
        type: DataTypes.STRING(20),
        allowNull: false,
        defaultValue: 'draft',
        validate: { isIn: [EVENT_STATUSES] },
      },
      priceRing1: { type: DataTypes.INTEGER, allowNull: false },
      priceRing2: { type: DataTypes.INTEGER, allowNull: false },
      priceRing3: { type: DataTypes.INTEGER, allowNull: false },
      capacityRing1: { type: DataTypes.INTEGER, allowNull: false },
      capacityRing2: { type: DataTypes.INTEGER, allowNull: false },
      capacityRing3: { type: DataTypes.INTEGER, allowNull: false },
      createdById: { type: DataTypes.INTEGER, allowNull: false },
    },
    {
      tableName: 'events',
      indexes: [{ fields: ['status', 'startsAt'] }],
    },
  );

  const Seat = sequelize.define(
    'Seat',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      eventId: { type: DataTypes.INTEGER, allowNull: false },
      ring: { type: DataTypes.INTEGER, allowNull: false },
      section: { type: DataTypes.INTEGER, allowNull: false },
      number: { type: DataTypes.INTEGER, allowNull: false },
      label: { type: DataTypes.STRING(32), allowNull: false },
    },
    {
      tableName: 'seats',
      indexes: [
        { unique: true, fields: ['eventId', 'ring', 'section', 'number'], name: 'uniq_seat' },
        { fields: ['eventId', 'ring'] },
      ],
    },
  );

  const Reservation = sequelize.define(
    'Reservation',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      eventId: { type: DataTypes.INTEGER, allowNull: false },
      ring: { type: DataTypes.INTEGER, allowNull: false },
      quantity: { type: DataTypes.INTEGER, allowNull: false },
      unitPrice: { type: DataTypes.INTEGER, allowNull: false },
      totalPrice: { type: DataTypes.INTEGER, allowNull: false },
      currency: { type: DataTypes.STRING(8), allowNull: false, defaultValue: 'RON' },
      status: {
        type: DataTypes.STRING(20),
        allowNull: false,
        defaultValue: 'HELD',
        validate: { isIn: [RESERVATION_STATES] },
      },
      holdExpiresAt: { type: DataTypes.DATE, allowNull: false },
      confirmedAt: { type: DataTypes.DATE, allowNull: true },
      cancelledAt: { type: DataTypes.DATE, allowNull: true },
      paymentRef: { type: DataTypes.STRING(80), allowNull: true },
    },
    {
      tableName: 'reservations',
      indexes: [
        { fields: ['status', 'holdExpiresAt'] },
        { fields: ['userId', 'createdAt'] },
        { fields: ['eventId', 'status'] },
      ],
    },
  );

  const ReservationSeat = sequelize.define(
    'ReservationSeat',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      reservationId: { type: DataTypes.INTEGER, allowNull: false },
      eventId: { type: DataTypes.INTEGER, allowNull: false },
      seatId: { type: DataTypes.INTEGER, allowNull: false },
      ring: { type: DataTypes.INTEGER, allowNull: false },
      price: { type: DataTypes.INTEGER, allowNull: false },
      /**
       * 1 = currently allocated to a HELD/CONFIRMED reservation; NULL = released.
       * SQLite treats NULLs as distinct in unique indexes, so released rows do not
       * collide, while only one active row per seat can ever exist.
       */
      activeSlot: { type: DataTypes.INTEGER, allowNull: true },
    },
    {
      tableName: 'reservation_seats',
      indexes: [
        {
          unique: true,
          fields: ['seatId', 'activeSlot'],
          name: 'uniq_active_seat',
        },
        { unique: true, fields: ['reservationId', 'seatId'], name: 'uniq_reservation_seat' },
        { fields: ['eventId', 'ring', 'activeSlot'] },
      ],
    },
  );

  const Ticket = sequelize.define(
    'Ticket',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      code: { type: DataTypes.STRING(32), allowNull: false, unique: true },
      reservationId: { type: DataTypes.INTEGER, allowNull: false },
      eventId: { type: DataTypes.INTEGER, allowNull: false },
      seatId: { type: DataTypes.INTEGER, allowNull: false },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      status: {
        type: DataTypes.STRING(20),
        allowNull: false,
        defaultValue: 'valid',
        validate: { isIn: [TICKET_STATUSES] },
      },
      issuedAt: { type: DataTypes.DATE, allowNull: false },
      cancelledAt: { type: DataTypes.DATE, allowNull: true },
    },
    {
      tableName: 'tickets',
      indexes: [
        { unique: true, fields: ['reservationId', 'seatId'], name: 'uniq_ticket_seat' },
        { fields: ['userId', 'status'] },
      ],
    },
  );

  const AuditLog = sequelize.define(
    'AuditLog',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      actorId: { type: DataTypes.INTEGER, allowNull: true },
      actorRole: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'system' },
      action: { type: DataTypes.STRING(80), allowNull: false },
      entityType: { type: DataTypes.STRING(40), allowNull: false },
      entityId: { type: DataTypes.INTEGER, allowNull: true },
      reservationId: { type: DataTypes.INTEGER, allowNull: true },
      outcome: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'success' },
      details: { type: DataTypes.TEXT, allowNull: false, defaultValue: '{}' },
    },
    {
      tableName: 'audit_logs',
      timestamps: true,
      updatedAt: false,
      indexes: [
        { fields: ['action', 'createdAt'] },
        { fields: ['entityType', 'entityId'] },
        { fields: ['reservationId', 'createdAt'] },
        { fields: ['actorId', 'createdAt'] },
      ],
    },
  );

  User.hasMany(Reservation, { foreignKey: 'userId', as: 'reservations' });
  Reservation.belongsTo(User, { foreignKey: 'userId', as: 'user' });

  Event.belongsTo(User, { foreignKey: 'createdById', as: 'createdBy' });
  Event.hasMany(Seat, { foreignKey: 'eventId', as: 'seats' });
  Seat.belongsTo(Event, { foreignKey: 'eventId', as: 'event' });

  Event.hasMany(Reservation, { foreignKey: 'eventId', as: 'reservations' });
  Reservation.belongsTo(Event, { foreignKey: 'eventId', as: 'event' });

  Reservation.hasMany(ReservationSeat, { foreignKey: 'reservationId', as: 'allocations' });
  ReservationSeat.belongsTo(Reservation, { foreignKey: 'reservationId', as: 'reservation' });
  ReservationSeat.belongsTo(Seat, { foreignKey: 'seatId', as: 'seat' });

  Reservation.hasMany(Ticket, { foreignKey: 'reservationId', as: 'tickets' });
  Ticket.belongsTo(Reservation, { foreignKey: 'reservationId', as: 'reservation' });
  Ticket.belongsTo(Event, { foreignKey: 'eventId', as: 'event' });
  Ticket.belongsTo(Seat, { foreignKey: 'seatId', as: 'seat' });
  Ticket.belongsTo(User, { foreignKey: 'userId', as: 'user' });

  AuditLog.belongsTo(User, { foreignKey: 'actorId', as: 'actor' });

  return {
    sequelize,
    User,
    Event,
    Seat,
    Reservation,
    ReservationSeat,
    Ticket,
    AuditLog,
  };
}

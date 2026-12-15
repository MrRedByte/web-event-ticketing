/**
 * Append-only audit trail. Callers pass the same transaction as the business write
 * whenever the audit entry must be atomic with the change it records.
 */
export async function recordAudit({
  models,
  actor = null,
  action,
  entityType,
  entityId = null,
  reservationId = null,
  outcome = 'success',
  details = {},
  transaction,
}) {
  return models.AuditLog.create(
    {
      actorId: actor?.id ?? null,
      actorRole: actor?.role ?? 'system',
      action,
      entityType,
      entityId,
      reservationId,
      outcome,
      details: JSON.stringify(details ?? {}),
    },
    { transaction },
  );
}

export function parseAuditDetails(value) {
  try {
    return JSON.parse(value ?? '{}');
  } catch {
    return {};
  }
}

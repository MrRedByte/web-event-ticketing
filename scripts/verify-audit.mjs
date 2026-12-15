import { PASSWORD, startStack, uniqueEmail, writeEvidence } from './lib.mjs';

let failures = 0;

function check(label, condition, detail = '') {
  if (condition) {
    console.log(`PASS  ${label}`);
  } else {
    failures += 1;
    console.error(`FAIL  ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

async function triggerStillExists(models, id) {
  try {
    await models.AuditLog.update({ action: 'tampered' }, { where: { id } });
    return false;
  } catch (error) {
    return /append-only/.test(String(error?.original?.message ?? error?.message ?? ''));
  }
}

const stack = await startStack({ holdSeconds: 60 });
try {
  const admin = await stack.createAdmin('audit-script-admin@example.test');
  const memberEmail = uniqueEmail('audit-script-member');
  const member = await stack.createUser({ email: memberEmail, name: 'Audited Member' });
  const memberCookie = await stack.login(memberEmail, PASSWORD);
  const adminCookie = await stack.login('audit-script-admin@example.test', PASSWORD);

  const event = await stack.makeEvent({
    admin,
    title: 'AUD lifecycle event',
    capacities: [2, 0, 0],
  });

  const hold = await stack.api(memberCookie, '/reservations', {
    method: 'POST',
    body: { eventId: event.id, ring: 1, quantity: 1 },
  });
  check('member can hold a seat', hold.status === 201, `status=${hold.status}`);
  const reservationId = hold.data.reservation.id;

  const confirm = await stack.api(memberCookie, `/reservations/${reservationId}/confirm`, {
    method: 'POST',
  });
  check('member can pay and confirm', confirm.status === 200, `status=${confirm.status}`);

  const cancel = await stack.api(memberCookie, `/reservations/${reservationId}/cancel`, {
    method: 'POST',
  });
  check('member can cancel the confirmed reservation', cancel.status === 200, `status=${cancel.status}`);

  const forbidden = await stack.api(memberCookie, `/admin/audit/timeline/${reservationId}`);
  check('ordinary members cannot read the audit trail', forbidden.status === 403, `status=${forbidden.status}`);

  const anonymous = await stack.api(null, '/admin/audit');
  check('anonymous requests cannot read the audit trail', anonymous.status === 401, `status=${anonymous.status}`);

  const timeline = await stack.api(adminCookie, `/admin/audit/timeline/${reservationId}`);
  check('admin receives the reconstructed timeline', timeline.status === 200, `status=${timeline.status}`);

  const actions = timeline.data.events.map((entry) => entry.action);
  check(
    'the timeline contains the full lifecycle in order',
    JSON.stringify(actions) ===
      JSON.stringify([
        'reservation.held',
        'payment.succeeded',
        'reservation.confirmed',
        'ticket.issued',
        'reservation.cancelled',
        'ticket.cancelled',
      ]),
    actions.join(', '),
  );
  check('the reconstruction contains the reservation actor', timeline.data.events[0]?.actor?.email === memberEmail);
  check('the reconstruction includes the issued ticket record', timeline.data.tickets.length === 1);
  check('the ticket was cancelled with the reservation', timeline.data.tickets[0]?.status === 'cancelled');
  check('the payment reference is preserved', Boolean(timeline.data.reservation.paymentRef));

  const firstLog = await stack.models.AuditLog.findOne({ order: [['id', 'ASC']] });
  check('database trigger blocks audit UPDATE', await triggerStillExists(stack.models, firstLog.id));
  let deleteBlocked = false;
  try {
    await stack.models.AuditLog.destroy({ where: { id: firstLog.id } });
  } catch (error) {
    deleteBlocked = /append-only/.test(String(error?.original?.message ?? error?.message ?? ''));
  }
  check('database trigger blocks audit DELETE', deleteBlocked);

  const patch = await stack.api(adminCookie, `/admin/audit/${firstLog.id}`, { method: 'PATCH', body: { action: 'x' } });
  const remove = await stack.api(adminCookie, `/admin/audit/${firstLog.id}`, { method: 'DELETE' });
  check('no HTTP endpoint mutates audit rows', patch.status === 404 && remove.status === 404);

  for (const entry of timeline.data.events) {
    console.log(
      `      #${String(entry.id).padStart(3)} ${entry.createdAt}  ${entry.action.padEnd(22)} ${entry.actor?.email ?? entry.actorRole}`,
    );
  }

  const evidence = {
    generatedAt: new Date().toISOString(),
    experiment: 'AUD — auditability and reconstruction',
    result: failures === 0 ? 'PASS' : 'FAIL',
    reservationId,
    reservationStatus: timeline.data.reservation.status,
    paymentRef: timeline.data.reservation.paymentRef,
    tickets: timeline.data.tickets,
    actions,
    timeline: timeline.data,
  };
  const file = writeEvidence('audit-timeline.json', evidence);
  console.log(`\nEvidence written to ${file}`);
  console.log(failures === 0 ? 'AUD verification PASSED' : `AUD verification FAILED (${failures} check(s))`);
  process.exitCode = failures === 0 ? 0 : 1;
} catch (error) {
  console.error('AUD verification crashed:', error);
  process.exitCode = 1;
} finally {
  await stack.close();
}

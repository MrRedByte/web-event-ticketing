import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { startPaymentApp } from './payment-service.js';
import { expireDueReservations } from './services/reservations.js';

const config = loadConfig();
const context = await createApp({ config });

let paymentService = null;
if (config.startMockPayment) {
  try {
    paymentService = await startPaymentApp({ port: config.paymentPort });
    console.log(`Mock payment gateway:  http://127.0.0.1:${paymentService.port}`);
  } catch (error) {
    if (error.code === 'EADDRINUSE') {
      console.warn(
        `Payment port ${config.paymentPort} is already in use; using the existing gateway at ${config.paymentUrl}.`,
      );
    } else {
      console.warn(
        `Mock payment gateway was not started (${error.code || error.message}). ` +
          `Using PAYMENT_URL=${config.paymentUrl}.`,
      );
    }
  }
}

const sweeper = setInterval(async () => {
  try {
    const expired = await expireDueReservations({ models: context.models });
    if (expired > 0) console.log(`Expired ${expired} stale reservation hold(s).`);
  } catch (error) {
    console.error('Expiration sweeper failed:', error.message);
  }
}, config.sweepIntervalMs);

// Express 5 passes listen errors to the callback, so use the server's own events
// instead: log success only on "listening" and handle bind failures separately.
const server = context.app.listen(config.port);
server.once('listening', () => {
  console.log(`Event ticketing app:   http://127.0.0.1:${config.port}`);
  console.log(`Database:              ${config.dbPath}`);
  console.log(`Hold duration:         ${config.holdSeconds}s`);
});

server.once('error', async (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(
      `Port ${config.port} is already in use. The ticketing app may already be running at ` +
        `http://127.0.0.1:${config.port}. Stop the other instance or set PORT to a free port.`,
    );
  } else {
    console.error('HTTP server failed:', error.message);
  }
  clearInterval(sweeper);
  if (paymentService) paymentService.server.close();
  try {
    await context.close();
  } finally {
    process.exit(1);
  }
});

let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n${signal} received, shutting down...`);
  clearInterval(sweeper);
  server.close();
  if (paymentService) paymentService.server.close();
  await context.close();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

import test from 'node:test';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer';
import {
  ADMIN_PASSWORD,
  PASSWORD,
  createAdmin,
  startTestApp,
  uniqueEmail,
} from '../helpers.js';

async function setValue(page, selector, value) {
  await page.$eval(
    selector,
    (element, nextValue) => {
      element.value = nextValue;
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
    },
    value,
  );
}

async function login(page, baseUrl, email, password) {
  await page.goto(`${baseUrl}/#/login`);
  await page.waitForSelector('#email');
  await page.type('#email', email);
  await page.type('#password', password);
  await page.click('[data-testid="login-submit"]');
  await page.waitForSelector('[data-testid="logout"]');
}

test(
  'E2E: register, admin publishes an event, member buys and cancels a ticket, audit reconstructs it',
  { timeout: 120000 },
  async () => {
    const context = await startTestApp({ holdSeconds: 120 });
    const adminEmail = 'e2e-admin@example.test';
    await createAdmin(context, { email: adminEmail, password: ADMIN_PASSWORD });
    const browser = await puppeteer.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    });

    try {
      const page = await browser.newPage();
      page.on('dialog', (dialog) => dialog.accept());
      const baseUrl = context.baseUrl;
      const memberEmail = uniqueEmail('e2e-member');
      const eventTitle = `E2E Show ${Date.now()}`;

      // Theme switch is available before authentication.
      await page.goto(`${baseUrl}/#/events`);
      await page.waitForSelector('#theme-toggle');
      const startingTheme = await page.evaluate(() => document.documentElement.dataset.theme);
      await page.click('#theme-toggle');
      const toggledTheme = await page.evaluate(() => document.documentElement.dataset.theme);
      assert.notEqual(toggledTheme, startingTheme);
      await page.click('#theme-toggle');

      // Registration workflow.
      await page.goto(`${baseUrl}/#/register`);
      await page.waitForSelector('#name');
      await page.type('#name', 'E2E Member');
      await page.type('#email', memberEmail);
      await page.type('#password', PASSWORD);
      await page.select('#tier', 'REGULAR');
      await page.click('[data-testid="register-submit"]');
      await page.waitForFunction(() => location.hash.startsWith('#/events'));
      await page.waitForSelector('[data-testid="logout"]');

      // Admin creates and publishes an event through the UI.
      await page.click('[data-testid="logout"]');
      await page.waitForSelector('[data-testid="login-link"]');
      await login(page, baseUrl, adminEmail, ADMIN_PASSWORD);
      await page.waitForSelector('a[href="#/admin/events"]');
      await page.goto(`${baseUrl}/#/admin/events/new`);
      await page.waitForSelector('[data-testid="event-title"]');
      await page.type('[data-testid="event-title"]', eventTitle);
      await setValue(page, '[data-testid="capacity-1"]', '2');
      await setValue(page, '[data-testid="capacity-2"]', '1');
      await setValue(page, '[data-testid="capacity-3"]', '0');
      await page.click('[data-testid="event-submit"]');
      await page.waitForFunction(() => location.hash === '#/admin/events');
      await page.waitForFunction(
        (title) => document.body.innerText.includes(title),
        {},
        eventTitle,
      );

      // Member logs in and completes checkout.
      await page.click('[data-testid="logout"]');
      await page.waitForSelector('[data-testid="login-link"]');
      await login(page, baseUrl, memberEmail, PASSWORD);
      await page.waitForFunction(
        (title) =>
          [...document.querySelectorAll('.event-card h2 a')].some(
            (link) => link.textContent.trim() === title,
          ),
        {},
        eventTitle,
      );
      await page.evaluate((title) => {
        const link = [...document.querySelectorAll('.event-card h2 a')].find(
          (item) => item.textContent.trim() === title,
        );
        link.click();
      }, eventTitle);
      await page.waitForFunction(() => /^#\/events\/\d+$/.test(location.hash));
      await page.waitForSelector('[data-testid="reserve-submit"]');
      await page.click('[data-testid="reserve-submit"]');
      await page.waitForFunction(() => /^#\/reservations\/\d+$/.test(location.hash));
      const reservationId = await page.evaluate(() => location.hash.split('/').pop());
      assert.match(reservationId, /^\d+$/);

      await page.waitForSelector('[data-testid="confirm-payment"]');
      await page.click('[data-testid="confirm-payment"]');
      await page.waitForSelector('.alert-success');
      const seatCount = await page.$$eval('[data-testid="seat-list"] .seat', (nodes) => nodes.length);
      assert.equal(seatCount, 1);

      // Tickets page exposes a unique code.
      await page.goto(`${baseUrl}/#/tickets`);
      await page.waitForSelector('[data-testid="ticket-code"]');
      const ticketCode = await page.$eval('[data-testid="ticket-code"]', (node) =>
        node.textContent.trim(),
      );
      assert.match(ticketCode, /^TKT-[0-9A-F]{12}$/);

      // Cancelling the confirmed reservation releases the seat and cancels the ticket.
      await page.goto(`${baseUrl}/#/reservations/${reservationId}`);
      await page.waitForSelector('[data-testid="cancel-reservation"]');
      await page.click('[data-testid="cancel-reservation"]');
      await page.waitForFunction(() => document.body.innerText.includes('This reservation is cancelled'));
      await page.goto(`${baseUrl}/#/tickets`);
      await page.waitForSelector('[data-testid="ticket-card"]');
      await page.waitForFunction(() => document.body.innerText.includes('CANCELLED'));

      // Admin reconstructs the full lifecycle from the audit trail.
      await page.click('[data-testid="logout"]');
      await page.waitForSelector('[data-testid="login-link"]');
      await login(page, baseUrl, adminEmail, ADMIN_PASSWORD);
      await page.waitForSelector('a[href="#/admin/events"]');
      await page.goto(`${baseUrl}/#/admin/audit/timeline/${reservationId}`);
      await page.waitForSelector('[data-testid="audit-timeline"]');
      const timelineText = await page.$eval('[data-testid="audit-timeline"]', (node) =>
        node.innerText,
      );
      assert.match(timelineText, /reservation\.held/);
      assert.match(timelineText, /payment\.succeeded/);
      assert.match(timelineText, /reservation\.confirmed/);
      assert.match(timelineText, /ticket\.issued/);
      assert.match(timelineText, /reservation\.cancelled/);
      assert.match(timelineText, /ticket\.cancelled/);

      // Remaining admin pages render their tables and filters.
      await page.goto(`${baseUrl}/#/admin/events`);
      await page.waitForFunction(() => document.body.innerText.includes('Event administration'));
      await page.waitForSelector('table tbody tr');

      await page.goto(`${baseUrl}/#/admin/reservations`);
      await page.waitForFunction(() => document.body.innerText.includes('Inspect holds'));
      await page.waitForFunction(
        (id) => document.body.innerText.includes(`#${id}`),
        {},
        reservationId,
      );

      await page.goto(`${baseUrl}/#/admin/audit`);
      await page.waitForSelector('#admin-audit-filters');
      await page.waitForFunction(() => document.body.innerText.includes('Append-only'));

      // Responsive sanity: a narrow viewport still renders the main navigation.
      await page.setViewport({ width: 390, height: 844 });
      await page.goto(`${baseUrl}/#/events`);
      await page.waitForSelector('.event-card');
      const navVisible = await page.$eval('#nav', (node) => node.getBoundingClientRect().height > 0);
      assert.equal(navVisible, true);
    } finally {
      await browser.close();
      await context.close();
    }
  },
);

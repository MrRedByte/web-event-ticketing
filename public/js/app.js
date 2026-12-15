import { api } from './api.js';
import {
  applyTheme,
  loadStoredTheme,
  loadUser,
  rememberRedirect,
  setUser,
  state,
  toggleTheme,
} from './store.js';
import { escapeHtml, setActiveRouteHash, setContent, toast } from './ui.js';
import { clearCleanup } from './view-state.js';
import { renderForbidden, renderLogin, renderRegister } from './views/auth.js';
import { renderEvents } from './views/events.js';
import { renderEventDetail } from './views/event-detail.js';
import { renderReservations } from './views/reservations.js';
import { renderReservationDetail } from './views/reservation-detail.js';
import { renderTickets } from './views/tickets.js';
import { renderAdminEvents } from './views/admin-events.js';
import { renderAdminNewEvent } from './views/admin-event-new.js';
import { renderAdminReservations } from './views/admin-reservations.js';
import { renderAdminAudit } from './views/admin-audit.js';
import { renderAdminTimeline } from './views/admin-timeline.js';

function parseHash() {
  const raw = window.location.hash.replace(/^#/, '') || '/events';
  const [pathPart, queryPart] = raw.split('?');
  const segments = pathPart.split('/').filter(Boolean);
  return {
    path: `/${segments.join('/')}`,
    segments,
    query: new URLSearchParams(queryPart ?? ''),
  };
}

function navLink(href, label, active) {
  return `<a href="${href}" ${active ? 'aria-current="page"' : ''}>${escapeHtml(label)}</a>`;
}

function renderNav() {
  const nav = document.getElementById('nav');
  const account = document.getElementById('account');
  if (!nav || !account) return;

  const { path } = parseHash();
  const user = state.user;
  const links = [navLink('#/events', 'Events', path.startsWith('/events'))];

  if (user) {
    links.push(
      navLink('#/reservations', 'Reservations', path.startsWith('/reservations')),
      navLink('#/tickets', 'Tickets', path === '/tickets'),
    );
  }
  if (user?.role === 'admin') {
    links.push(navLink('#/admin/events', 'Admin', path.startsWith('/admin')));
  }
  nav.innerHTML = links.join('');

  if (user) {
    account.innerHTML = `
      <span class="user-chip">${escapeHtml(user.name)} · ${escapeHtml(user.tier)}</span>
      <button class="btn btn-sm" id="logout-button" type="button" data-testid="logout">Log out</button>
    `;
    document.getElementById('logout-button').addEventListener('click', async () => {
      try {
        await api.logout();
      } catch {
        /* clear the local state even if the request fails */
      }
      setUser(null);
      toast('Logged out.');
      window.location.hash = '#/events';
    });
  } else {
    account.innerHTML = `
      <a href="#/login" data-testid="login-link">Log in</a>
      <a class="btn btn-sm btn-primary" href="#/register">Sign up</a>
    `;
  }
}

function renderNotFound() {
  setContent(`
    <section class="error-page">
      <h1>Page not found</h1>
      <p>The page you requested does not exist.</p>
      <a class="btn btn-primary" href="#/events">Back to events</a>
    </section>
  `);
}

async function route() {
  clearCleanup();
  setActiveRouteHash(window.location.hash);
  const { path, segments, query } = parseHash();

  const needsAuth =
    path === '/reservations' ||
    path.startsWith('/reservations/') ||
    path === '/tickets';
  if (needsAuth && !state.user) {
    rememberRedirect(window.location.hash);
    window.location.hash = '#/login';
    return;
  }

  try {
    if (path === '/' || path === '/events') {
      document.title = 'Events · Stadium Ticketing';
      await renderEvents(query);
    } else if (segments.length === 2 && segments[0] === 'events') {
      document.title = 'Event · Stadium Ticketing';
      await renderEventDetail(segments[1]);
    } else if (path === '/login') {
      document.title = 'Log in · Stadium Ticketing';
      await renderLogin();
    } else if (path === '/register') {
      document.title = 'Register · Stadium Ticketing';
      await renderRegister();
    } else if (path === '/reservations') {
      document.title = 'My reservations · Stadium Ticketing';
      await renderReservations();
    } else if (segments.length === 2 && segments[0] === 'reservations') {
      document.title = 'Reservation · Stadium Ticketing';
      await renderReservationDetail(segments[1]);
    } else if (path === '/tickets') {
      document.title = 'My tickets · Stadium Ticketing';
      await renderTickets();
    } else if (path === '/admin/events') {
      document.title = 'Admin events · Stadium Ticketing';
      await renderAdminEvents(query);
    } else if (path === '/admin/events/new') {
      document.title = 'New event · Stadium Ticketing';
      await renderAdminNewEvent();
    } else if (path === '/admin/reservations') {
      document.title = 'Admin reservations · Stadium Ticketing';
      await renderAdminReservations(query);
    } else if (path === '/admin/audit') {
      document.title = 'Audit log · Stadium Ticketing';
      await renderAdminAudit(query);
    } else if (segments.length === 4 && segments[0] === 'admin' && segments[1] === 'audit' && segments[2] === 'timeline') {
      document.title = 'Reservation history · Stadium Ticketing';
      await renderAdminTimeline(segments[3]);
    } else {
      document.title = 'Not found · Stadium Ticketing';
      renderNotFound();
    }
  } catch (error) {
    console.error(error);
    if (error?.status === 403) renderForbidden(error.message);
    else renderNotFound();
  }

  renderNav();
}

function bindThemeToggle() {
  const button = document.getElementById('theme-toggle');
  button?.addEventListener('click', () => {
    toggleTheme();
  });
}

async function boot() {
  applyTheme(loadStoredTheme());
  bindThemeToggle();
  await loadUser();
  renderNav();

  window.addEventListener('auth-changed', renderNav);
  window.addEventListener('hashchange', route);
  if (!window.location.hash) {
    window.history.replaceState(null, '', '#/events');
  }
  await route();
}

boot();

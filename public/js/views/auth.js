import { api } from '../api.js';
import { setUser, takeRedirect } from '../store.js';
import {
  clearFormError,
  escapeHtml,
  setContent,
  setFormError,
  toast,
  withBusy,
} from '../ui.js';

function finishAuth(data, message) {
  setUser(data.user);
  const redirect = takeRedirect();
  toast(message);
  window.location.hash = redirect || '#/events';
}

export async function renderLogin() {
  setContent(`
    <div class="auth-layout">
      <section class="panel narrow">
        <h1>Log in</h1>
        <p class="subtitle">Use your member account or the seeded demo accounts from the README.</p>
        <form id="login-form" class="form-grid" novalidate>
          <div class="form-error" id="login-error" role="alert"></div>
          <div class="form-row">
            <label for="email">Email</label>
            <input id="email" name="email" type="email" autocomplete="email" required />
          </div>
          <div class="form-row">
            <label for="password">Password</label>
            <input id="password" name="password" type="password" autocomplete="current-password" required />
          </div>
          <button class="btn btn-primary btn-block" type="submit" data-testid="login-submit">Log in</button>
        </form>
        <p class="small" style="margin-top:1rem">
          No account? <a href="#/register">Create one</a>.
        </p>
      </section>
    </div>
  `);

  const form = document.getElementById('login-form');
  const errorBox = document.getElementById('login-error');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearFormError(errorBox);
    const button = form.querySelector('button[type="submit"]');
    const data = Object.fromEntries(new FormData(form).entries());
    try {
      await withBusy(button, 'Logging in…', async () => {
        const result = await api.login(data.email, data.password);
        finishAuth(result, 'Logged in.');
      });
    } catch (error) {
      setFormError(errorBox, error);
    }
  });
}

export async function renderRegister() {
  setContent(`
    <div class="auth-layout">
      <section class="panel narrow">
        <h1>Create an account</h1>
        <p class="subtitle">Choose a membership tier. Tiers change pricing and per-reservation seat limits.</p>
        <form id="register-form" class="form-grid" novalidate>
          <div class="form-error" id="register-error" role="alert"></div>
          <div class="form-row">
            <label for="name">Full name</label>
            <input id="name" name="name" type="text" autocomplete="name" minlength="2" maxlength="80" required />
          </div>
          <div class="form-row">
            <label for="email">Email</label>
            <input id="email" name="email" type="email" autocomplete="email" required />
          </div>
          <div class="form-row">
            <label for="password">Password</label>
            <input id="password" name="password" type="password" autocomplete="new-password" minlength="8" required />
            <span class="hint">At least 8 characters. Passwords are hashed; never stored in plaintext.</span>
          </div>
          <div class="form-row">
            <label for="tier">Membership tier</label>
            <select id="tier" name="tier">
              <option value="REGULAR" selected>Regular — standard price, up to 4 seats</option>
              <option value="VIP">VIP — 1.5× price, up to 6 seats</option>
              <option value="REDUCED">Reduced — 0.5× price, up to 2 seats</option>
            </select>
          </div>
          <button class="btn btn-primary btn-block" type="submit" data-testid="register-submit">Create account</button>
        </form>
        <p class="small" style="margin-top:1rem">
          Already registered? <a href="#/login">Log in</a>.
        </p>
      </section>
    </div>
  `);

  const form = document.getElementById('register-form');
  const errorBox = document.getElementById('register-error');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearFormError(errorBox);
    const button = form.querySelector('button[type="submit"]');
    const data = Object.fromEntries(new FormData(form).entries());
    try {
      await withBusy(button, 'Creating account…', async () => {
        const result = await api.register({
          name: data.name,
          email: data.email,
          password: data.password,
          tier: data.tier,
        });
        finishAuth(result, 'Account created.');
      });
    } catch (error) {
      setFormError(errorBox, error);
    }
  });
}

export function renderForbidden(message = 'You need administrator access to open this page.') {
  setContent(`
    <section class="error-page">
      <h1>Access denied</h1>
      <p>${escapeHtml(message)}</p>
      <div class="actions-row" style="justify-content:center;margin-top:1.25rem">
        <a class="btn btn-primary" href="#/events">Back to events</a>
        <a class="btn" href="#/login">Log in as admin</a>
      </div>
    </section>
  `);
}

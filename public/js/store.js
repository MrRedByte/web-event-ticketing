import { api } from './api.js';

const THEME_KEY = 'ticketing.theme';
const REDIRECT_KEY = 'ticketing.redirect';

function safeStorage(store) {
  try {
    return store;
  } catch {
    return null;
  }
}

export const state = {
  user: null,
  theme: 'light',
};

export function loadStoredTheme() {
  const local = safeStorage(window.localStorage);
  let saved = null;
  try {
    saved = local?.getItem(THEME_KEY) ?? null;
  } catch {
    saved = null;
  }
  if (saved === 'dark' || saved === 'light') return saved;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyTheme(theme = state.theme) {
  state.theme = theme;
  document.documentElement.dataset.theme = theme;
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    /* storage can be unavailable in private mode */
  }
  const button = document.getElementById('theme-toggle');
  if (button) {
    button.textContent = theme === 'dark' ? 'Light' : 'Dark';
    button.setAttribute('aria-label', `Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`);
  }
}

export function toggleTheme() {
  applyTheme(state.theme === 'dark' ? 'light' : 'dark');
}

export async function loadUser() {
  try {
    const data = await api.me();
    state.user = data.user ?? null;
  } catch {
    state.user = null;
  }
  return state.user;
}

export function setUser(user) {
  state.user = user;
  window.dispatchEvent(new CustomEvent('auth-changed'));
}

export function rememberRedirect(hash) {
  try {
    window.sessionStorage.setItem(REDIRECT_KEY, hash);
  } catch {
    /* ignore */
  }
}

export function takeRedirect() {
  try {
    const value = window.sessionStorage.getItem(REDIRECT_KEY);
    window.sessionStorage.removeItem(REDIRECT_KEY);
    return value;
  } catch {
    return null;
  }
}

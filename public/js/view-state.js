let cleanup = null;

export function setCleanup(fn) {
  if (cleanup) {
    try {
      cleanup();
    } catch {
      /* ignore cleanup errors */
    }
  }
  cleanup = typeof fn === 'function' ? fn : null;
}

export function clearCleanup() {
  setCleanup(null);
}

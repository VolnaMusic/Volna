'use strict';

// One-time move of settings and the auth token from previous Volna builds.
// Runs before the app modules, so they only ever read `nothing.*` keys.
try {
  const oldPrefix = 'volna.';
  const newPrefix = 'nothing.';
  const moves = [];
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (key && key.startsWith(oldPrefix)) moves.push(key);
  }
  for (const key of moves) {
    const target = newPrefix + key.slice(oldPrefix.length);
    if (localStorage.getItem(target) === null) {
      localStorage.setItem(target, localStorage.getItem(key));
    }
  }
} catch {
  // Storage can be unavailable in hardened environments; defaults still work.
}

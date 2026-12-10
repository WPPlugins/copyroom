// Copyroom build: stands in for "react-dom/client". React is not bundled: this only chooses which copy on the page to call.
//
// WordPress 6.6 ships React 18 and exposes createRoot on window.ReactDOM (there is no separate react-dom/client script). React 18's
// development build then logs "You are importing createRoot from "react-dom" which is not supported" on every call, unless the call
// goes through its client entry point, which marks it with a flag in React's internals while the call runs. This shim does the same
// (a pattern other libraries use for React 18) and prefers wp.element.createRoot when WordPress provides it. Every access is
// guarded: React 19 (WordPress 7+) has no such flag and no warning, so nothing is touched there.
const INTERNALS_KEY = '__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED';

function target(name) {
  const wpElement = typeof window !== 'undefined' && window.wp && window.wp.element;
  if (wpElement && typeof wpElement[name] === 'function') return wpElement;
  return window.ReactDOM;
}

function viaClientEntryPoint(name, args) {
  const internals = window.ReactDOM && window.ReactDOM[INTERNALS_KEY];
  const flagged = !!internals && typeof internals === 'object' && internals.usingClientEntryPoint === false;
  if (flagged) internals.usingClientEntryPoint = true;
  try {
    return target(name)[name](...args);
  } finally {
    if (flagged) internals.usingClientEntryPoint = false;
  }
}

export function createRoot(...args) { return viaClientEntryPoint('createRoot', args); }
export function hydrateRoot(...args) { return viaClientEntryPoint('hydrateRoot', args); }

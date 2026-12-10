// FREE edition: Comfort Canvas is a Pro-exclusive feature.
// Empty stubs ensure the Free plugin bundle remains lightweight, untouched, and pure.
export const COMFORT_MODES = [];
export const COMFORT_SWATCHES = {};
export const COMFORT_CSS = '';
export function readComfort() { return { mode: 'off', dim: 0, brightness: 100 }; }
export function nextMode() { return 'off'; }
export function comfortAttrs() { return {}; }
export function ComfortPopover() { return null; }
export const DEFAULT_CARET = { width: 'standard', shape: 'bar', color: 'theme' };
export function readCaret() { return { ...DEFAULT_CARET }; }
export function caretStyle() { return {}; }
export function caretClasses() { return []; }
export function caretNeedsOverlay() { return false; }
export function createCaretPlugin() { return null; }
export function CaretStyler() { return null; }

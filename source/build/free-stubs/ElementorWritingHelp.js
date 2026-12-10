// FREE edition stand-in for ContentEditor/ElementorWritingHelp.js: writing help is a Pro plugin feature, so no writing help code ships here.
export function FieldAi() { return null; }
export const plainCapture = () => ({ ok: false, reason: 'noText' });
export const plainApply = () => ({ ok: false, reason: 'bad' });
export const richCapture = () => ({ ok: false, reason: 'noText' });
export const richApply = () => () => ({ ok: false, reason: 'bad' });
export const richTrack = () => () => {};
export function useElementorWritingHelp() {
  return { aiVisible: false, aiReason: '', aiStart: () => {}, aiPanelFor: () => null };
}

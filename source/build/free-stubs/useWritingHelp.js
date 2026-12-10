// FREE edition stand-in for ContentEditor/useWritingHelp.js: writing help is a Pro plugin feature, so no writing help code ships here.
export default function useWritingHelp() {
  return { aiOn: false, aiBusyReason: '', aiStatusReason: '', suggestAlt: null, menuAi: null, toolbarAi: null, settingsAi: null, panel: null };
}

"use client";

/**
 * Voice dictation with spoken punctuation. Uses the browser's own SpeechRecognition (no keys, nothing sent by us; the browser
 * vendor may process the audio). Interim text is reported through onStatusChange only: the document receives final results only,
 * so a moved cursor or a user edit can never leave half-recognised text behind.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

// Longest phrases first so "new paragraph" wins over "new line" and "exclamation point" over "point".
const COMMANDS = [
  [/\s*\bnew paragraph\b\s*/gi, "\n\n"],
  [/\s*\bnew line\b\s*/gi, "\n"],
  [/[ \t]*\bquestion mark\b[ \t]*/gi, "? "],
  [/[ \t]*\bexclamation (?:point|mark)\b[ \t]*/gi, "! "],
  [/[ \t]*\b(?:period|full stop)\b[ \t]*/gi, ". "],
  [/[ \t]*\bsemicolon\b[ \t]*/gi, "; "],
  [/[ \t]*\bcomma\b[ \t]*/gi, ", "],
  [/[ \t]*\bcolon\b[ \t]*/gi, ": "],
];

/** Replace spoken punctuation phrases (English) with symbols and tidy the spacing around them. Pure. */
export function parseSpeechCommands(text) {
  let out = String(text || "");
  for (const [re, rep] of COMMANDS) out = out.replace(re, rep);
  out = out
    .replace(/[ \t]+([.,;:?!])/g, "$1")
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/(^|[.?!]\s+|\n)([a-z])/g, (m, a, b) => a + b.toUpperCase());
  return out.trim();
}

/** Join a recognised chunk to existing text: a separating space unless punctuation/whitespace is adjacent; capitalise after a sentence end. */
export function joinChunk(prevText, chunk) {
  if (!chunk) return "";
  const prev = prevText || "";
  const last = prev.slice(-1);
  let out = chunk;
  if (!prev.trim() || /[.?!]\s*$/.test(prev) || last === "\n") out = out.replace(/^([a-z])/, c => c.toUpperCase());
  const needsSpace = last && !/\s/.test(last) && !/^[\s.,;:?!\n]/.test(out);
  return (needsSpace ? " " : "") + out;
}

const LANGS = { en: "en-US", fr: "fr-FR", de: "de-DE", ar: "ar-SA" };

export function getSpeechRecognition() {
  if (typeof window === "undefined") return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

/** Insert text with "\n" as a line break and "\n\n" as a new paragraph. */
function insertText(editor, text) {
  const parts = text.split(/(\n\n|\n)/);
  const chain = editor.chain().focus();
  for (const p of parts) {
    if (p === "\n\n") chain.splitBlock();
    else if (p === "\n") chain.setHardBreak();
    else if (p) chain.insertContent(p);
  }
  chain.run();
}

export function useVoiceDictation({ editor, locale, onStatusChange }) {
  const supported = useSyncExternalStore(() => () => {}, () => !!getSpeechRecognition(), () => false);
  const [listening, setListening] = useState(false);
  const recRef = useRef(null);
  const wantRef = useRef(false);
  const cbRef = useRef(onStatusChange);
  const editorRef = useRef(editor);
  useEffect(() => { cbRef.current = onStatusChange; editorRef.current = editor; });

  const report = useCallback(s => { if (cbRef.current) cbRef.current(s); }, []);

  const stop = useCallback(() => {
    wantRef.current = false;
    const r = recRef.current;
    recRef.current = null;
    if (r) { try { r.stop(); } catch { /* already stopped */ } }
    setListening(false);
    report({ listening: false, interim: "" });
  }, [report]);

  const start = useCallback(() => {
    const SR = getSpeechRecognition();
    if (!SR || !editorRef.current || wantRef.current) return;
    const rec = new SR();
    rec.lang = LANGS[locale] || LANGS.en;
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = ev => {
      let interim = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const res = ev.results[i];
        const said = res[0] ? res[0].transcript : "";
        if (res.isFinal) {
          const ed = editorRef.current;
          if (!ed || ed.isDestroyed) continue;
          const { from } = ed.state.selection;
          const before = ed.state.doc.textBetween(Math.max(0, from - 2), from, "\n", "\n");
          const chunk = joinChunk(before, locale === "en" || !locale ? parseSpeechCommands(said) : said.trim());
          if (chunk) insertText(ed, chunk);
        } else interim += said;
      }
      report({ listening: true, interim });
    };
    rec.onerror = ev => {
      if (ev && (ev.error === "not-allowed" || ev.error === "service-not-allowed" || ev.error === "audio-capture")) {
        report({ listening: false, interim: "", error: ev.error });
        stop();
      }
    };
    // Browsers end a session after a silence; restart while the user still wants to dictate.
    rec.onend = () => {
      if (!wantRef.current || recRef.current !== rec) return;
      try { rec.start(); } catch { stop(); }
    };
    wantRef.current = true;
    recRef.current = rec;
    try { rec.start(); } catch { wantRef.current = false; recRef.current = null; return; }
    setListening(true);
    report({ listening: true, interim: "" });
  }, [locale, report, stop]);

  const toggle = useCallback(() => { if (wantRef.current) stop(); else start(); }, [start, stop]);

  useEffect(() => () => {
    wantRef.current = false;
    const r = recRef.current;
    recRef.current = null;
    if (r) { try { r.abort(); } catch { /* ignore */ } }
  }, []);

  return { supported, listening, start, stop, toggle };
}

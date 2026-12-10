"use client";

/**
 * Small outline icon set for the editor chrome (24x24, 2px strokes). Drawn in-house so the editor
 * has no icon dependency; icons never carry text, buttons always have an aria-label.
 */

const P = {
  crosshair: ["M12 3v4", "M12 17v4", "M3 12h4", "M17 12h4", "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z"],
  undo: ["M9 14 4 9l5-5", "M4 9h10.5a5.5 5.5 0 0 1 0 11H11"],
  chart: ["M4 20V11", "M10 20V5", "M16 20v-7", "M21 20H3"],
  equation: ["M18 5H6l6.5 7L6 19h12"],
  fx: ["M7 5a3 3 0 0 0-3 3v11", "M2 11h5", "m13 11 6 6", "m19 11-6 6"],
  signature: ["M3 19c3.5-1 6-2 9-2s4 1 6-1", "m14 4 4 4L7 19H3v-4L14 4z"],
  symbol: ["M5 19h4.5v-2.2a6.5 6.5 0 1 1 5 0V19H19"],
  emoji: ["M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm0 18a8 8 0 1 1 8-8 8 8 0 0 1-8 8zm-3.5-9a1.5 1.5 0 1 0 1.5-1.5A1.5 1.5 0 0 0 8.5 11zm7 0a1.5 1.5 0 1 0 1.5-1.5 1.5 1.5 0 0 0-1.5 1.5zm-7 3.5a5 5 0 0 0 7 0"],
  copyStyle: ["M4 4h13v5H4z", "M17 6.5h2.5V12H11v2.5", "M10 14.5h2V21h-2z"],
  font: ["M4 19 9.5 5h1L16 19", "M6.2 14h7.6", "M17 12.5h4", "M19 10.5v8"],
  ruler: ["M8 3h8v18H8z", "M8 7h3", "M8 11h4", "M8 15h3", "M8 19h4"],
  rowMore: ["M4 7h16", "M4 12h16", "M4 17h10"],
  redo: ["m15 14 5-5-5-5", "M20 9H9.5a5.5 5.5 0 0 0 0 11H13"],
  search: ["M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z", "m21 21-4.3-4.3"],
  bold: ["M7 5h6a3.5 3.5 0 0 1 0 7H7z", "M7 12h7a3.5 3.5 0 0 1 0 7H7z"],
  italic: ["M19 4h-9", "M14 20H5", "M15 4 9 20"],
  underline: ["M6 4v6a6 6 0 0 0 12 0V4", "M4 21h16"],
  strike: ["M16 5H9.5a3 3 0 0 0-2.8 4", "M14 12a4 4 0 0 1 0 8H6", "M4 12h16"],
  code: ["m16 18 6-6-6-6", "m8 6-6 6 6 6"],
  link: ["M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7", "M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"],
  image: ["M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z", "M9 7.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z", "m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"],
  bullets: ["M9 6h11", "M9 12h11", "M9 18h11", "M4 6h.01", "M4 12h.01", "M4 18h.01"],
  taskList: ["M9 6h11", "M9 12h11", "M9 18h11", "m3 6 1.5 1.5 3-3", "m3 12 1.5 1.5 3-3", "m3 18 1.5 1.5 3-3"],
  numbers: ["M10 6h11", "M10 12h11", "M10 18h11", "M4 6h1v4", "M4 10h2", "M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"],
  alignLeft: ["M21 6H3", "M15 12H3", "M18 18H3"],
  alignCenter: ["M21 6H3", "M17 12H7", "M19 18H5"],
  alignRight: ["M21 6H3", "M21 12H9", "M21 18H6"],
  alignJustify: ["M21 6H3", "M21 12H3", "M21 18H3"],
  quote: ["M5 7h5v5c0 3-2 5-5 5", "M14 7h5v5c0 3-2 5-5 5"],
  line: ["M4 12h16"],
  table: ["M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z", "M3 9h18", "M3 15h18", "M9 3v18", "M15 3v18"],
  columns: ["M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z", "M12 3v18"],
  section: ["M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z", "M7 10h10", "M7 14h6"],
  cover: ["M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z", "m3 16 5-5 4 4 3-3 6 6", "M15.5 8h.01"],
  button: ["M7 8h10a4 4 0 0 1 0 8H7a4 4 0 0 1 0-8z", "M9 12h6"],
  video: ["M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z", "m10 9 5 3-5 3z"],
  more: ["M12 5h.01", "M12 12h.01", "M12 19h.01"],
  chevron: ["m6 9 6 6 6-6"],
  check: ["m5 13 4 4L19 7"],
  close: ["M18 6 6 18", "M6 6l12 12"],
  pin: ["M12 17v5", "M9 3h6l-1 7 3.5 4v3h-11v-3L10 10z"],
  doc: ["M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z", "M14 3v5h5", "M9 13h6", "M9 17h6"],
  panel: ["M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z", "M15 4v16"],
  outline: ["M4 6h16", "M8 12h12", "M12 18h8"],
  clear: ["M4 7V4h16v3", "M5 20h6", "m13 4-5 16", "m15 15 5 5", "m20 15-5 5"],
  highlighter: ["m9 11-6 6v3h9l3-3", "m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"],
  help: ["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", "M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5", "M12 17h.01"],
  keyboard: ["M4 6h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z", "M6 10h.01", "M10 10h.01", "M14 10h.01", "M18 10h.01", "M8 14h8"],
  timer: ["M10 2h4", "M12 14l3-3", "M12 22a8 8 0 1 0 0-16 8 8 0 0 0 0 16z"],
  palette: ["M12 3a9 9 0 1 0 0 18c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.4A3.6 3.6 0 0 0 21 8.8C21 5.5 16.97 3 12 3z", "M7.5 11h.01", "M9.5 7.5h.01", "M14.5 7.5h.01"],
  eye: ["M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z", "M12 9.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z"],
  history: ["M3 12a9 9 0 1 0 3-6.7L3 8", "M3 3v5h5", "M12 7v5l3 2"],
  trash: ["M4 7h16", "M10 11v6", "M14 11v6", "M6 7l1 13h10l1-13", "M9 7V4h6v3"],
  refresh: ["M21 12a9 9 0 1 1-3-6.7L21 8", "M21 3v5h-5"],
  external: ["M15 3h6v6", "M10 14 21 3", "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"],
  desktop: ["M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z", "M8 21h8", "M12 17v4"],
  tablet: ["M6 2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z", "M12 18h.01"],
  phone: ["M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z", "M12 18h.01"],
  upload: ["M12 16V4", "m7 9 5-5 5 5", "M4 20h16"],
  plus: ["M12 5v14", "M5 12h14"],
  grip: ["M9 6h.01", "M15 6h.01", "M9 12h.01", "M15 12h.01", "M9 18h.01", "M15 18h.01"],
  merge: ["M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z", "M3 12h5", "M16 12h5", "m10 9 2 3-2 3", "m14 9-2 3 2 3"],
  split: ["M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z", "M12 3v18", "m6 9-2 3 2 3", "m18 9 2 3-2 3"],
  settings: ["M4 6h10", "M18 6h2", "M4 12h2", "M10 12h10", "M4 18h12", "M20 18h0", "M16 4v4", "M8 10v4", "M18 16v4"],
  headerRow: ["M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z", "M3 9h18", "M3 15h18", "M12 9v12"],
  arrowUp: ["M12 19V5", "m5 12 7-7 7 7"],
  arrowDown: ["M12 5v14", "m19 12-7 7-7-7"],
  arrowLeft: ["M19 12H5", "m12 19-7-7 7-7"],
  arrowRight: ["M5 12h14", "m12 5 7 7-7 7"],
  equal: ["M4 8h16", "M4 16h16"],
  codeBlock: ["M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z", "m9 9-3 3 3 3", "m15 9 3 3-3 3", "m13 8-2 8"],
  html: ["m8 7-5 5 5 5", "m16 7 5 5-5 5", "m14 4-4 16"],
  shortcode: ["M8 4H5v16h3", "M16 4h3v16h-3", "M14 8l-4 8"],
  pre: ["M4 6h16", "M4 10h12", "M8 14h12", "M4 18h9"],
  pullquote: ["M4 5h16", "M4 19h16", "M8 9h3v3c0 1.5-1 2.5-3 2.5", "M14 9h3v3c0 1.5-1 2.5-3 2.5"],
  details: ["m6 7 3 3-3 3", "M12 10h8", "M6 17h14"],
  spacer: ["M12 4v16", "m8 8 4-4 4 4", "m8 16 4 4 4-4", "M4 12h3", "M17 12h3"],
  pageBreak: ["M6 3v6h12V3", "M6 21v-6h12v6", "M3 12h3", "M9 12h2", "M13 12h2", "M18 12h3"],
  mic: ["M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z", "M19 10v2a7 7 0 0 1-14 0v-2", "M12 19v4", "M8 23h8"],
  headphones: ["M3 18v-6a9 9 0 0 1 18 0v6", "M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"],
  sparkle: ["M12 3l1.8 4.9L19 9.7l-5.2 1.8L12 16.5l-1.8-5L5 9.7l5.2-1.8z", "M19 15v4", "M17 17h4", "M5 3v3", "M3.5 4.5h3"],
};

// `flip` mirrors a direction-implying icon (undo, redo) in right-to-left editors; the caller decides, the icon itself stays neutral.
export default function Icon({ name, size = 20, className, filled, flip }) {
  const paths = P[name];
  if (!paths) return null;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      className={className} aria-hidden="true" focusable="false" style={filled || flip ? { ...(filled ? { fill: "currentColor" } : null), ...(flip ? { transform: "scaleX(-1)" } : null) } : undefined}>
      {paths.map((d, i) => <path key={i} d={d} />)}
    </svg>
  );
}

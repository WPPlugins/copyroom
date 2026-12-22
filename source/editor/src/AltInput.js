"use client";

/**
 * The alt text box of an image. It reports every keystroke (so the pre-publish checklist is right as soon as you type),
 * keeps its own text while you type (so the cursor stays put), and follows the stored value when that changes elsewhere
 * (for example when writing help fills it in).
 */
import { useEffect, useState } from "react";

export default function AltInput({ value, onValue, ...rest }) {
  const [text, setText] = useState(value || "");
  useEffect(() => { setText(value || ""); }, [value]);
  return (
    <input
      {...rest}
      value={text}
      onChange={e => {
        setText(e.target.value);
        if (e.target.value !== (value || "")) onValue(e.target.value);
      }}
    />
  );
}

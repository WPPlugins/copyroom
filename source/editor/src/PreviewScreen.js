"use client";

/**
 * Review mode: the current draft shown on the client's real site (their theme, header, footer
 * and fonts) in a frame, with desktop, tablet and phone widths. Changes that are not saved yet
 * are included; nothing is published or changed by looking.
 */
import { useEffect, useRef, useState } from "react";
import { safeHttpUrl } from "../lib/safeUrl";
import { useI18n } from "../lib/i18n";
import Icon from "./Icons";
import styles from "./ContentEditor.module.css";

const DEVICES = [
  { id: "desktop", icon: "desktop", width: null },
  { id: "tablet", icon: "tablet", width: 768 },
  { id: "phone", icon: "phone", width: 390 },
];

export default function PreviewScreen({ state, title, status, onClose, onReload }) {
  const { t } = useI18n();
  const [device, setDevice] = useState("desktop");
  const [frameLoaded, setFrameLoaded] = useState({ url: null });
  const backRef = useRef(null);
  const previous = useRef(typeof document !== "undefined" ? document.activeElement : null);

  useEffect(() => {
    if (backRef.current) backRef.current.focus();
    const prev = previous.current;
    const onKey = e => { if (e.key === "Escape") { e.preventDefault(); onClose(); } };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); if (prev && prev.focus && document.contains(prev)) prev.focus(); };
  }, [onClose]);

  const width = (DEVICES.find(d => d.id === device) || DEVICES[0]).width;
  const loading = state.busy || (state.url && frameLoaded.url !== state.url);
  return (
    <div className={styles.preview} role="region" aria-label={t("editor.preview.title")}>
      <div className={styles.previewBar}>
        <button ref={backRef} type="button" className={styles.primaryBtn} onClick={onClose}>{t("editor.preview.back")}</button>
        <span className={styles.previewTitle}>{t("editor.preview.title")}{title ? `: ${title}` : ""}</span>
        <span className={styles.spacer} />
        <div className={styles.deviceGroup} role="group" aria-label={t("editor.preview.device")}>
          {DEVICES.map(d => (
            <button key={d.id} type="button" className={`${styles.tb} ${device === d.id ? styles.tbActive : ""}`} aria-pressed={device === d.id} aria-label={t(`editor.preview.${d.id}`)} title={t(`editor.preview.${d.id}`)} onClick={() => setDevice(d.id)}>
              <Icon name={d.icon} size={18} />
            </button>
          ))}
        </div>
        <button type="button" className={styles.smallBtn} onClick={onReload} disabled={state.busy}><Icon name="refresh" size={16} />{t("editor.preview.reload")}</button>
        {state.url && <a className={styles.smallBtn} href={safeHttpUrl(state.url)} target="_blank" rel="noopener noreferrer"><Icon name="external" size={16} />{t("editor.preview.newTab")}</a>}
      </div>
      <div className={styles.previewNote}>{t(status === "publish" ? "editor.preview.noteLive" : "editor.preview.noteDraft")}</div>
      <div className={styles.previewStage}>
        {state.error && <div className={styles.screenMessage} role="alert"><p>{state.error}</p></div>}
        {loading && !state.error && <div className={styles.previewLoading} role="status">{t("editor.preview.loading")}</div>}
        {state.url && (
          <div className={styles.previewFrameWrap} style={width ? { width: `${width}px` } : undefined} data-device={device}>
            {/* No sandbox attribute, on purpose. The page is this site's own preview (same site, content already filtered by WordPress), and it
                needs its theme scripts and the same origin: a sandbox without allow-same-origin gives the page an opaque origin, so browsers block
                the theme's web fonts and module scripts (navigation, interactivity) by CORS and the preview looks wrong (found on the Playground
                run, R.4). A sandbox with both allow-scripts and allow-same-origin gives no protection (the page can remove it) and browsers warn. */}
            <iframe key={state.url} className={styles.previewFrame} src={safeHttpUrl(state.url)} title={t("editor.preview.title")}
              referrerPolicy="no-referrer"
              onLoad={() => setFrameLoaded({ url: state.url })} />
          </div>
        )}
      </div>
      <div className={styles.previewHint}>{t("editor.preview.hint")}</div>
    </div>
  );
}

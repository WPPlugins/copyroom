"use client";

import { useI18n } from "../lib/i18n";
import { Dialog } from "./EditorChrome";
import Icon from "./Icons";
import styles from "./ContentEditor.module.css";

export function PrePublishDialog({ checks, canPublish, allPass, scheduling = false, onPublish, onFix, onClose }) {
  const { t } = useI18n();

  return (
    <Dialog title={t("editor.prepublish.dialogTitle") || "Pre-Publish Checklist"} onClose={onClose} wide>
      <div className={styles.prepublishBody}>
        <p className={styles.prepublishIntro}>
          {allPass
            ? t("editor.prepublish.allGood")
            : t("editor.prepublish.reviewIntro")}
        </p>

        <div className={styles.prepublishList}>
          {checks.map((c) => (
            <div key={c.id} className={`${styles.prepublishRow} ${c.ok ? styles.prepublishRowOk : styles.prepublishRowWarn}`}>
              <div className={styles.prepublishIcon}>
                <Icon name={c.ok ? "check" : c.blocking ? "close" : "sparkle"} size={16} />
              </div>
              <div className={styles.prepublishInfo}>
                <div className={styles.prepublishLabel}>{c.labelKey ? t(c.labelKey) : c.defaultLabel}</div>
                <div className={styles.prepublishMessage}>{c.messageKey ? t(c.messageKey, { count: c.count }) : c.defaultMessage}</div>
              </div>
              {!c.ok && c.target && onFix && (
                <button
                  type="button"
                  className={styles.smallBtn}
                  onClick={() => {
                    onFix(c.target);
                    onClose();
                  }}
                >
                  {t("editor.prepublish.fix")}
                </button>
              )}
            </div>
          ))}
        </div>

        <div className={styles.dialogFoot}>
          <button type="button" className={styles.smallBtn} onClick={onClose}>
            {t("editor.prepublish.backToEditing")}
          </button>
          <span className={styles.spacer} />
          <button
            type="button"
            className={styles.primaryBtn}
            disabled={!canPublish}
            onClick={() => {
              onPublish();
              onClose();
            }}
          >
            {scheduling ? (allPass ? t("editor.prepublish.scheduleNow") : t("editor.prepublish.scheduleAnyway")) : allPass ? t("editor.prepublish.publishNow") : t("editor.prepublish.publishAnyway")}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

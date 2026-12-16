// The request for a review above the content table. The server decides who sees it and when (window.CopyroomEditor.review); the three
// answers are remembered for this person on the server. It is a plain card in the page: nothing pops up and the editor never shows it.
import React, { useState } from 'react';
import { useI18n } from '../shims/i18n';
import { manage } from './api.js';
import './review.css';

export default function ReviewCard() {
  const { t } = useI18n();
  const c = window.CopyroomEditor || {};
  const [open, setOpen] = useState(true);
  if (!open || !c.review) return null;
  const answer = (choice) => {
    manage('POST', '/review', { body: { choice } }).catch(() => { /* it shows again on the next visit */ });
    // Hidden a moment later: a link that is removed during its own click does not open.
    setTimeout(() => { delete c.review; setOpen(false); }, 0);
  };
  return (
    <section className="crd-review" aria-labelledby="crd-review-title">
      <div className="crd-review-text">
        <h2 id="crd-review-title">{t('editor.copyroom.review.title')}</h2>
        <p>{t('editor.copyroom.review.text')}</p>
      </div>
      <div className="crd-review-actions">
        <a className="crd-btn crd-primary" href={c.review.url} target="_blank" rel="noopener noreferrer" onClick={() => answer('review')}>
          {t('editor.copyroom.review.leave')}<span className="crd-review-sr"> {t('editor.copyroom.review.newTab')}</span>
        </a>
        <button type="button" className="crd-btn" onClick={() => answer('later')}>{t('editor.copyroom.review.later')}</button>
        <button type="button" className="crd-btn crd-ghost" onClick={() => answer('never')}>{t('editor.copyroom.review.never')}</button>
      </div>
    </section>
  );
}

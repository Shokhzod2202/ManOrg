'use client';

import { useEffect, useState } from 'react';
import { t } from '../lib/i18n';
import { DEFAULT_THEME, getTheme, setTheme, THEMES, type ThemeId } from '../lib/theme';

/** Decided 2026-12-03: pick the app's look on this device; a small preview shows each one. */
export function ThemePicker() {
  const [theme, setChosen] = useState<ThemeId>(DEFAULT_THEME);
  useEffect(() => setChosen(getTheme()), []);
  function choose(id: ThemeId) {
    setTheme(id);
    setChosen(id);
  }
  return (
    <section className="card" data-testid="theme-picker">
      <h2>{t('Look')}</h2>
      <span className="muted small">
        {t('Choose how the app looks on this device. Classic is the default.')}
      </span>
      <div className="theme-grid" role="radiogroup" aria-label={t('Look')}>
        {THEMES.map((x) => (
          <button
            key={x.id}
            type="button"
            role="radio"
            aria-checked={theme === x.id}
            className="theme-option"
            data-theme-id={x.id}
            onClick={() => choose(x.id)}
          >
            <span className="theme-swatch" style={{ background: x.preview.bg }} aria-hidden>
              <span
                className="sw-card"
                style={{
                  background: x.preview.card,
                  boxShadow: '0 1px 3px rgba(0,0,0,0.12)',
                }}
              >
                <i style={{ background: x.preview.ink, width: '55%', opacity: 0.85 }} />
                <span
                  className="sw-field"
                  style={{
                    background: x.preview.field,
                    border: `1.5px solid ${x.preview.ink}33`,
                  }}
                />
                <span className="sw-btn" style={{ background: x.preview.primary }} />
              </span>
            </span>
            <span className="row">
              <span>{t(x.label)}</span>
              {theme === x.id ? <span aria-hidden>✓</span> : null}
            </span>
            <span className="muted small" style={{ fontWeight: 500 }}>
              {t(x.sub)}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

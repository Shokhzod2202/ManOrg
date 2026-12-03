'use client';

import {
  Children,
  type ChangeEvent,
  isValidElement,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type SelectHTMLAttributes,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { t } from '../lib/i18n';

/**
 * Decided 2026-12-03: one picker for every choice in the app, in place of the browser's own
 * dropdown. It is a drop-in for `<select>`: same props and `<option>` children. A real `<select>`
 * stays in the page (invisible) for forms, keyboard fallback and tests; the visible part is a
 * button that opens a sheet from the bottom on phones and a list under the button on wide
 * screens, with big rows, a tick on the chosen one, and a search box for long lists.
 * `chips` shows short lists as a row of chips instead (filters).
 */
type Opt = { value: string; label: string; disabled: boolean };

export type SelectProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, 'onChange'> & {
  onChange?: (e: ChangeEvent<HTMLSelectElement>) => void;
  /** Show the choices as a row of chips (short lists, filters). */
  chips?: boolean;
  /** Title of the sheet; defaults to aria-label. */
  title?: string;
  /** The choices are people: each row shows their initials. */
  people?: boolean;
};

const SEARCH_FROM = 8;

function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (isValidElement(node)) return textOf((node.props as { children?: ReactNode }).children);
  return '';
}

function optionsOf(children: ReactNode): Opt[] {
  const out: Opt[] = [];
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    const el = child as ReactElement<{
      value?: string | number;
      disabled?: boolean;
      children?: ReactNode;
    }>;
    if (el.type === 'option') {
      const label = textOf(el.props.children);
      out.push({
        value: el.props.value !== undefined ? String(el.props.value) : label,
        label,
        disabled: Boolean(el.props.disabled),
      });
    } else if (el.props.children) out.push(...optionsOf(el.props.children));
  });
  return out;
}

/** Sets the real select's value and lets React see a normal change event. */
function pick(el: HTMLSelectElement | null, value: string) {
  if (!el || el.value === value) return;
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

const initials = (s: string) =>
  s
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');

export function Select({
  chips = false,
  people = false,
  title,
  className,
  style,
  children,
  onChange,
  ...rest
}: SelectProps) {
  const native = useRef<HTMLSelectElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const opts = optionsOf(children);
  const [own, setOwn] = useState<string | undefined>(
    rest.defaultValue !== undefined ? String(rest.defaultValue) : undefined,
  );
  const [open, setOpen] = useState(false);
  const [named, setNamed] = useState('');
  const value =
    rest.value !== undefined && rest.value !== null ? String(rest.value) : (own ?? opts[0]?.value);
  const chosen = opts.find((o) => o.value === value);
  const label = title ?? (rest['aria-label'] as string | undefined) ?? '';
  const listId = useId();

  const nativeEl = (
    <select
      {...rest}
      ref={native}
      className="picker-native"
      tabIndex={-1}
      onChange={(e) => {
        setOwn(e.target.value);
        onChange?.(e);
      }}
    >
      {children}
    </select>
  );

  if (chips) {
    return (
      <span
        className={`picker-chips ${className ?? ''}`}
        style={style}
        role="radiogroup"
        aria-label={label}
      >
        {nativeEl}
        {opts.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={o.value === value}
            disabled={o.disabled || rest.disabled}
            className="pchip"
            onClick={() => pick(native.current, o.value)}
          >
            {o.value === value ? <span className="pchip-tick" aria-hidden /> : null}
            {o.label}
          </button>
        ))}
      </span>
    );
  }

  return (
    <span className={`picker ${(className ?? '').replace(/\binput\b/, '')}`} style={style}>
      {nativeEl}
      <button
        ref={trigger}
        type="button"
        className="input picker-btn"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={label ? `${label}: ${chosen?.label ?? ''}` : undefined}
        disabled={rest.disabled}
        onClick={() => {
          // Without a title, the sheet is named after the field's label.
          const field = trigger.current?.closest('label');
          const own = field?.querySelector('.picker')?.textContent ?? '';
          setNamed((field?.textContent ?? '').replace(own, '').trim());
          setOpen(true);
        }}
      >
        <span className="picker-value">{chosen?.label ?? '—'}</span>
        <span className="picker-caret" aria-hidden />
      </button>
      {open ? (
        <Sheet
          id={listId}
          title={label || named}
          options={opts}
          value={value}
          people={people}
          anchor={trigger.current}
          onPick={(v) => {
            pick(native.current, v);
            setOpen(false);
            trigger.current?.focus();
          }}
          onClose={() => {
            setOpen(false);
            trigger.current?.focus();
          }}
        />
      ) : null}
    </span>
  );
}

function Sheet({
  id,
  title,
  options,
  value,
  people,
  anchor,
  onPick,
  onClose,
}: {
  id: string;
  title: string;
  options: Opt[];
  value: string | undefined;
  people: boolean;
  anchor: HTMLElement | null;
  onPick: (v: string) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  // Opened by a tap, so the window is there to ask.
  const [phone, setPhone] = useState(() => window.matchMedia('(max-width: 760px)').matches);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; up: boolean }>();
  const list = useRef<HTMLDivElement>(null);
  const search = options.length >= SEARCH_FROM;
  const shown = q
    ? options.filter((o) => o.label.toLowerCase().includes(q.trim().toLowerCase()))
    : options;
  const [active, setActive] = useState(() =>
    Math.max(
      0,
      shown.findIndex((o) => o.value === value),
    ),
  );

  useLayoutEffect(() => {
    const narrow = window.matchMedia('(max-width: 760px)').matches;
    setPhone(narrow);
    if (!narrow && anchor) {
      const r = anchor.getBoundingClientRect();
      const below = window.innerHeight - r.bottom;
      setPos({
        top: below > 320 || below > r.top ? r.bottom + 6 : r.top - 6,
        left: Math.min(r.left, window.innerWidth - Math.max(r.width, 240) - 8),
        width: Math.max(r.width, 240),
        up: !(below > 320 || below > r.top),
      });
    }
  }, [anchor]);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onScroll = (e: Event) => {
      if (!phone && !(e.target instanceof Node && list.current?.parentElement?.contains(e.target)))
        onClose();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [onClose, phone]);

  useEffect(() => {
    list.current
      ?.querySelector<HTMLElement>(`[data-i="${active}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  useEffect(() => {
    if (!search) list.current?.focus();
  }, [search]);

  function keys(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(shown.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const o = shown[active];
      if (o && !o.disabled) onPick(o.value);
    }
  }

  const panel = (
    <div
      className={phone ? 'sheet' : 'popover'}
      role="dialog"
      aria-label={title}
      style={
        !phone && pos
          ? {
              top: pos.up ? undefined : pos.top,
              bottom: pos.up ? window.innerHeight - pos.top : undefined,
              left: pos.left,
              width: pos.width,
            }
          : undefined
      }
      onKeyDown={keys}
    >
      {phone ? (
        <div className="sheet-head">
          <span className="sheet-grip" aria-hidden />
          <b>{title}</b>
          <button type="button" className="sheet-x" onClick={onClose} aria-label={t('Close')}>
            ×
          </button>
        </div>
      ) : null}
      {search ? (
        <input
          className="input sheet-search"
          type="search"
          // Phones: no keyboard until the search box is tapped.
          autoFocus={!phone}
          placeholder={t('Search')}
          aria-label={t('Search')}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(0);
          }}
        />
      ) : null}
      <div className="sheet-list" role="listbox" id={id} tabIndex={-1} ref={list}>
        {shown.map((o, i) => (
          <button
            key={o.value}
            type="button"
            role="option"
            data-i={i}
            aria-selected={o.value === value}
            disabled={o.disabled}
            className={i === active ? 'sheet-opt on' : 'sheet-opt'}
            onMouseEnter={() => setActive(i)}
            onClick={() => onPick(o.value)}
          >
            {people && o.value ? (
              <span className="sheet-av" aria-hidden>
                {initials(o.label) || '•'}
              </span>
            ) : (
              <span className="sheet-radio" aria-hidden />
            )}
            <span className="sheet-label">{o.label}</span>
            {people && o.value && o.value === value ? (
              <span className="sheet-tick" aria-hidden />
            ) : null}
          </button>
        ))}
        {!shown.length ? <div className="sheet-none">{t('Nothing found.')}</div> : null}
      </div>
    </div>
  );

  return createPortal(
    <div className={phone ? 'sheet-layer' : 'popover-layer'} onMouseDown={onClose}>
      <div onMouseDown={(e) => e.stopPropagation()}>{panel}</div>
    </div>,
    document.body,
  );
}

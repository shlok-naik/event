import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from './Icon';
import { colorFor, gradientFor, initials } from '../lib/format';

export function Button({ variant, small, block, className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'secondary' | 'ghost' | 'danger' | 'joined'; small?: boolean; block?: boolean }) {
  return <button {...p} className={`btn ${variant ?? ''} ${small ? 'small' : ''} ${block ? 'block' : ''} ${className}`} />;
}
export function IconButton({ icon, label, badge, size = 18, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: string; label: string; badge?: boolean; size?: number }) {
  return <button type="button" {...p} className={`iconbtn ${p.className ?? ''}`} aria-label={label} title={label}><Icon name={icon} size={size} />{badge && <span className="badge dot" />}</button>;
}

/** People: circles, initials on a soft tint of their colour. `ring` marks something unread. */
export function Avatar({ name, src, size = 32, square = false, ring = false }: { name: string; src?: string | null; size?: number; square?: boolean; ring?: boolean }) {
  const c = colorFor(name);
  return (
    <span className={`avatar ${square ? 'square' : ''} ${ring ? 'ring' : ''}`} role="img" aria-label={name}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.42), color: c, backgroundColor: src ? 'var(--surface-2)' : `color-mix(in srgb, ${c} 18%, var(--bg))`, backgroundImage: src ? `url(${src})` : undefined }}>
      {!src && initials(name)}
    </span>
  );
}
/** Groups: rounded squares filled with the group's own sunset gradient. */
export function GroupAvatar({ name, src, size = 32, ring = false }: { name: string; src?: string | null; size?: number; ring?: boolean }) {
  const [a, b] = gradientFor(name);
  return (
    <span className={`avatar square grad ${ring ? 'ring' : ''}`} role="img" aria-label={name}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.4), backgroundImage: src ? `url(${src})` : `linear-gradient(135deg, ${a}, ${b})` }}>
      {!src && initials(name)}
    </span>
  );
}

/** Animated headcount ring: fills towards the minimum and turns lime once the event is on. */
export function Ring({ value, max, size = 64, ok, onTile, children }: { value: number; max: number; size?: number; ok?: boolean; onTile?: boolean; children?: ReactNode }) {
  const id = useId(); const stroke = Math.max(4, Math.round(size / 11)); const r = (size - stroke) / 2; const c = 2 * Math.PI * r;
  const target = Math.min(1, value / Math.max(1, max));
  const [shown, setShown] = useState(0);
  useEffect(() => { const t = requestAnimationFrame(() => setShown(target)); return () => cancelAnimationFrame(t); }, [target]);
  const color = ok ? 'var(--lime)' : onTile ? '#fff' : `url(#${id})`;
  return (
    <div className={`ring ${onTile ? 'on-tile' : ''}`} style={{ width: size, height: size }} role="img" aria-label={`${value} of ${max} needed`}>
      <svg width={size} height={size} aria-hidden="true">
        <defs><linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ff5c7a" /><stop offset="1" stopColor="#7c5cff" /></linearGradient></defs>
        <circle className="track" cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} />
        <circle className="bar" cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} strokeLinecap="round" stroke={color} strokeDasharray={c} strokeDashoffset={c * (1 - shown)} />
      </svg>
      <div className="lbl" style={{ fontSize: Math.round(size * 0.3) }}>{children}</div>
    </div>
  );
}

/** Counts up to `n` (jumps straight there under reduced motion). */
export function useCountUp(n: number, ms = 700) {
  const [v, setV] = useState(n); const from = useRef(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setV(n); from.current = n; return; }
    const start = performance.now(), a = from.current; let raf = 0;
    const tick = (t: number) => { const k = Math.min(1, (t - start) / ms); setV(Math.round(a + (n - a) * (1 - Math.pow(1 - k, 3)))); if (k < 1) raf = requestAnimationFrame(tick); else from.current = n; };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [n, ms]);
  return v;
}

export function Badge({ n }: { n: number }) { return n > 0 ? <span className="badge" aria-label={`${n} unread`}>{n > 99 ? '99+' : n}</span> : null; }

export function Tag({ tone, children }: { tone?: 'ok' | 'warn' | 'brand' | 'danger'; children: ReactNode }) { return <span className={`tag ${tone ?? ''}`}>{children}</span>; }

export function Field({ label, error, hint, children }: { label: string; error?: string | null; hint?: string; children: (id: string, invalid: boolean) => ReactNode }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children(id, !!error)}
      {error ? <span className="err" role="alert">{error}</span> : hint ? <span className="hint">{hint}</span> : null}
    </div>
  );
}
export const TextInput = ({ invalid, ...p }: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }) => <input {...p} className={`input ${p.className ?? ''}`} aria-invalid={invalid || undefined} />;
export const TextArea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={`textarea ${p.className ?? ''}`} />;

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  const [v, setV] = useState(checked);   // optimistic: flips instantly, re-syncs when the prop changes (e.g. rollback)
  useEffect(() => setV(checked), [checked]);
  return <input type="checkbox" role="switch" className="toggle" checked={v} disabled={disabled} aria-label={label} onChange={(e) => { setV(e.target.checked); onChange(e.target.checked); }} />;
}

export function Stepper({ value, onChange, min = 1, max = 999, label }: { value: number; onChange: (n: number) => void; min?: number; max?: number; label: string }) {
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" aria-label={`Decrease ${label}`} onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min}>−</button>
      <output aria-live="polite">{value}</output>
      <button type="button" aria-label={`Increase ${label}`} onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max}>+</button>
    </div>
  );
}

export function Progress({ value, max, ok }: { value: number; max: number; ok?: boolean }) {
  return <div className={`meter ${ok ? 'ok' : ''}`} role="progressbar" aria-valuenow={value} aria-valuemax={max}><i style={{ width: `${Math.min(100, (value / Math.max(1, max)) * 100)}%` }} /></div>;
}

export function Spinner({ label = 'Loading' }: { label?: string }) { return <div className="spinner" role="status" aria-label={label} />; }
export function Loading({ rows = 4 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading" style={{ padding: '12px 0', display: 'grid', gap: 16 }}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="row" style={{ gap: 12 }}><div className="skel" style={{ width: 32, height: 32, borderRadius: 8 }} /><div className="grow" style={{ display: 'grid', gap: 8 }}><div className="skel" style={{ height: 12, width: '45%' }} /><div className="skel" style={{ height: 10, width: '75%' }} /></div></div>
      ))}
    </div>
  );
}
export function Empty({ icon = 'chat', title, children, action }: { icon?: string; title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="empty"><div className="ic"><Icon name={icon} size={28} /></div><h2>{title}</h2>{children && <p className="small">{children}</p>}{action}</div>;
}
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div className="empty" role="alert">
      <div className="ic" style={{ color: 'var(--red)' }}><Icon name="close" size={28} /></div>
      <h2>Couldn't load this</h2>
      <p className="small">{error instanceof Error ? error.message : 'Something went wrong. Check your connection and try again.'}</p>
      {onRetry && <Button variant="secondary" small onClick={onRetry}>Try again</Button>}
    </div>
  );
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="sheet-back" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ marginBottom: 12 }}><h2 className="grow">{title}</h2><IconButton icon="close" label="Close" onClick={onClose} /></div>
        {children}
      </div>
    </div>
  );
}

/** Slim header row above a page (breadcrumb-style title, actions on the right). */
export function TopBar({ title, subtitle, back = true, right, onTitleClick }: { title: ReactNode; subtitle?: ReactNode; back?: boolean | string; right?: ReactNode; onTitleClick?: () => void }) {
  const nav = useNavigate();
  return (
    <header className="topbar">
      {back && <IconButton icon="back" label="Back" onClick={() => (typeof back === 'string' ? nav(back) : window.history.length > 1 ? nav(-1) : nav('/'))} />}
      <div className={`titles ${onTitleClick ? 'clickable' : ''}`} onClick={onTitleClick} role={onTitleClick ? 'button' : undefined} tabIndex={onTitleClick ? 0 : undefined}
        onKeyDown={onTitleClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onTitleClick(); } } : undefined}>
        <h1 className="ellipsis">{title}</h1>{subtitle && <span className="sub ellipsis">{subtitle}</span>}
      </div>
      {right && <div className="actions">{right}</div>}
    </header>
  );
}

/** Big page title, like the title of a Notion page. */
export function PageHead({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="pagehead">
      <div className="grow"><h1>{title}</h1>{description && <p>{description}</p>}</div>
      {actions && <div className="actions">{actions}</div>}
    </div>
  );
}

export function SectionTitle({ id, children, right }: { id?: string; children: ReactNode; right?: ReactNode }) {
  return <h2 id={id} className="section-title"><span className="grow">{children}</span>{right}</h2>;
}

/** Month + day block used to anchor events. `grad` fills it with the event's gradient (pass gradVars on a parent). */
export function DateBox({ iso, grad = false }: { iso: string; grad?: boolean }) {
  const d = new Date(iso);
  return <span className={`datebox ${grad ? 'grad' : ''}`} aria-hidden="true"><span className="m">{d.toLocaleDateString(undefined, { month: 'short' })}</span><span className="d">{d.getDate()}</span></span>;
}

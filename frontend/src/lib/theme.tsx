import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';

export type Theme = 'dark' | 'light' | 'auto';
const KEY = 'gather.theme';
const read = (): Theme => { try { const t = localStorage.getItem(KEY); return t === 'light' || t === 'auto' ? t : 'dark'; } catch { return 'dark'; } };

function apply(t: Theme) {
  document.documentElement.dataset.theme = t;
  const dark = t === 'dark' || (t === 'auto' && !window.matchMedia('(prefers-color-scheme: light)').matches);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0f0b1e' : '#fff8f3');
}

/** Theme state shared via the <html data-theme> attribute; persisted in localStorage. Default: dark. */
export function useTheme() {
  const [theme, set] = useState<Theme>(read);
  useEffect(() => { apply(theme); }, [theme]);
  const setTheme = (t: Theme) => { try { localStorage.setItem(KEY, t); } catch { /* private mode */ } set(t); apply(t); window.dispatchEvent(new Event('gather-theme')); };
  useEffect(() => { const on = () => set(read()); window.addEventListener('gather-theme', on); return () => window.removeEventListener('gather-theme', on); }, []);
  return { theme, setTheme };
}

/** Round sun/moon button: flips between dark and light. */
export function ThemeButton() {
  const { theme, setTheme } = useTheme();
  const dark = theme === 'dark' || (theme === 'auto' && !window.matchMedia('(prefers-color-scheme: light)').matches);
  return (
    <button className="iconbtn nav-ic" aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} title={dark ? 'Light mode' : 'Dark mode'} onClick={() => setTheme(dark ? 'light' : 'dark')}>
      <Icon name={dark ? 'sun' : 'moon'} />
    </button>
  );
}

/** Three-way selector for the Profile screen. */
export function ThemePicker() {
  const { theme, setTheme } = useTheme();
  const opts: { v: Theme; label: string; icon: string }[] = [{ v: 'dark', label: 'Dark', icon: 'moon' }, { v: 'light', label: 'Light', icon: 'sun' }, { v: 'auto', label: 'Auto', icon: 'sync' }];
  return (
    <div className="chips" role="radiogroup" aria-label="Theme">
      {opts.map((o) => <button key={o.v} role="radio" aria-checked={theme === o.v} className={`chip ${theme === o.v ? 'sel' : ''}`} onClick={() => setTheme(o.v)}><Icon name={o.icon} size={16} />{o.label}</button>)}
    </div>
  );
}

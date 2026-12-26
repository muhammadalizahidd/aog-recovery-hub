import { Palette } from 'lucide-react';
import { useState } from 'react';
import { Menu } from './Menu';
import { THEMES, setTheme, useTheme, type Theme } from './theme';
import { Tick } from './ui';

/** Changes the colours of the site. The choice is kept in this browser. */
export function ThemeMenu() {
  const [open, setOpen] = useState(false);
  const theme = useTheme();
  return (
    <Menu className="themes" title="Colour theme" open={open} setOpen={setOpen} label={<><Palette aria-hidden="true" /><span className="sr">Colour theme</span></>}>
      <div role="group" aria-label="Colour theme">
        <h3>Colour theme</h3>
        {(Object.keys(THEMES) as Theme[]).map((t) => (
          <button type="button" key={t} aria-pressed={t === theme} onClick={() => { setTheme(t); setOpen(false); }}>
            <span className="theme-dots" aria-hidden="true">{THEMES[t].dots.map((c) => <i key={c} style={{ background: c }} />)}</span>
            {THEMES[t].name}{t === theme && <Tick />}
          </button>
        ))}
      </div>
    </Menu>
  );
}

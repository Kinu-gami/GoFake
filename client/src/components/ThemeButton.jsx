import { Moon, Sun } from 'lucide-react';
import { changeTheme, THEMES, useTheme } from '../utils/theme.js';

const LOOK = { day: { label: 'Day', icon: Sun }, night: { label: 'Night', icon: Moon } };

export function ThemeButton() {
  const theme = useTheme();
  const next = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
  const Icon = LOOK[next].icon;
  const label = `Change to ${LOOK[next].label.toLowerCase()}`;
  return (
    <button type="button" onClick={() => changeTheme(next)} aria-label={label} title={label} className="grid size-10 shrink-0 place-items-center rounded-full hover:bg-ink/10">
      <Icon className="size-5" aria-hidden />
    </button>
  );
}

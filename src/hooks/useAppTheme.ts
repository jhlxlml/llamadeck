import { useEffect, useState } from 'react';
import type { ThemeColor } from '../types';

export function useAppTheme() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    localStorage.getItem('llamadesk-theme') === 'dark' ? 'dark' : 'light',
  );
  const [themeColor, setThemeColorState] = useState<ThemeColor>(
    () => (localStorage.getItem('llamadesk-theme-color') as ThemeColor) || 'violet',
  );

  useEffect(() => {
    window.llama?.setWindowTheme?.(theme);
  }, [theme]);

  const toggleTheme = () => {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    localStorage.setItem('llamadesk-theme', next);
  };

  const setThemeColor = (color: ThemeColor) => {
    setThemeColorState(color);
    localStorage.setItem('llamadesk-theme-color', color);
  };

  return { theme, themeColor, toggleTheme, setThemeColor };
}

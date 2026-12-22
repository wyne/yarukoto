import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Appearance, Platform, useColorScheme } from 'react-native';
import { DESKTOP_UI } from '../data/platform';
import {
  ListPaperLayout, loadAccent, loadListPaperLayout, loadScheme, loadTextScale,
  saveAccent, saveListPaperLayout, saveScheme, saveTextScale,
} from '../data/storage';
import { clampTextScale } from './textScale';
import {
  ACCENT_DARK,
  AccentColor,
  DEFAULT_ACCENT,
  Palette,
  Scheme,
  SchemePref,
  palettes,
} from './colors';

export type { Scheme, SchemePref };

/**
 * Held down while the app is still being converted to `useColors()`.
 *
 * A half-converted app that obeyed the device would be half dark, so the whole
 * mechanism resolves light until every screen can follow. Native is pinned by
 * `userInterfaceStyle: "light"` in app.json regardless, but the web build has
 * no such pin and would otherwise go dark the moment a converted file landed.
 *
 * Lifting this is what turns dark mode on.
 */
const DARK_MODE_READY = true;

interface ThemeContextValue {
  listPaperLayout: ListPaperLayout;
  setListPaperLayout: (layout: ListPaperLayout) => void;
  accent: AccentColor;
  setAccent: (accent: AccentColor) => void;
  /** The stored choice, which is what the settings control edits. */
  schemePref: SchemePref;
  setSchemePref: (pref: SchemePref) => void;
  /** The choice resolved against the device. What everything else reads. */
  scheme: Scheme;
  colors: Palette;
  /** The desktop's text size (View › Bigger / Smaller). Always 1 on a phone. */
  textScale: number;
  setTextScale: (scale: number) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  listPaperLayout: 'header',
  setListPaperLayout: () => {},
  accent: DEFAULT_ACCENT,
  setAccent: () => {},
  schemePref: 'system',
  setSchemePref: () => {},
  scheme: 'light',
  colors: palettes.light,
  textScale: 1,
  setTextScale: () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  // Read straight from the cache primed by initStorage(), so the first frame is
  // already the chosen accent rather than flashing the default and correcting.
  const [listPaperLayout, setListPaperLayoutState] = useState(loadListPaperLayout);
  const setListPaperLayout = useCallback((layout: ListPaperLayout) => {
    setListPaperLayoutState(layout);
    saveListPaperLayout(layout);
  }, []);
  const [accent, setAccentState] = useState<AccentColor>(loadAccent);
  const [schemePref, setSchemePrefState] = useState<SchemePref>(loadScheme);
  // A phone follows the system text size instead, so a scale stored there (by an
  // iPad with a keyboard, say) is never applied on top of it.
  const [textScale, setTextScaleState] = useState(() => (DESKTOP_UI ? clampTextScale(loadTextScale()) : 1));
  const device = useColorScheme();

  const setAccent = useCallback((next: AccentColor) => {
    setAccentState(next);
    saveAccent(next);
  }, []);

  const setSchemePref = useCallback((next: SchemePref) => {
    setSchemePrefState(next);
    saveScheme(next);
  }, []);

  const setTextScale = useCallback((next: number) => {
    const scale = clampTextScale(next);
    setTextScaleState(scale);
    saveTextScale(scale);
  }, []);

  const scheme: Scheme = !DARK_MODE_READY
    ? 'light'
    : schemePref === 'system'
      ? device === 'dark'
        ? 'dark'
        : 'light'
      : schemePref;

  /**
   * Native controls follow the app's scheme, not only the views we draw.
   *
   * Menus, date pickers, alerts and glass are UIKit's, and take their light or
   * dark from the window rather than from our palette. Left alone they follow the
   * device, so a dark app on a light device opened light menus over dark
   * screens. Overriding the window's style makes them agree; 'unspecified' for
   * "system" hands the choice back to the device, which also keeps
   * useColorScheme() reporting the device rather than our own override.
   *
   * iOS only, the Mac included. Web has no native controls to reconcile, and on
   * Android the same call sets the process-wide night mode, which can recreate
   * the activity — a different change, for another day.
   */
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    Appearance.setColorScheme(!DARK_MODE_READY ? 'light' : schemePref === 'system' ? 'unspecified' : schemePref);
  }, [schemePref]);

  const value = useMemo(
    () => ({
      listPaperLayout,
      setListPaperLayout,
      accent,
      setAccent,
      schemePref,
      setSchemePref,
      scheme,
      colors: palettes[scheme],
      textScale,
      setTextScale,
    }),
    [listPaperLayout, setListPaperLayout, accent, setAccent, schemePref, setSchemePref, scheme, textScale, setTextScale]
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/**
 * The accent, already resolved for the current scheme.
 *
 * Callers get the colour to draw with rather than the one that was stored, so
 * nowhere outside this file has to know the two differ.
 */
export function useAccent(): string {
  const { accent, scheme } = useContext(ThemeContext);
  return scheme === 'dark' ? ACCENT_DARK[accent] ?? accent : accent;
}

export function useScheme(): Scheme {
  return useContext(ThemeContext).scheme;
}

/** The desktop's text size, for sizes decided at render time rather than in a stylesheet. */
export function useTextScale(): number {
  return useContext(ThemeContext).textScale;
}

/** The palette, for colours decided at render time rather than in a stylesheet. */
export function useColors(): Palette {
  return useContext(ThemeContext).colors;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}

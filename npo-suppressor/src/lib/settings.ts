import type { Blocks } from './schedule';

export interface Settings extends Blocks {
  spotifyEnabled: boolean;
  spotifyClientId: string;
  spotifyPlaylist: string;
}

export const DEFAULTS: Settings = {
  top: { enabled: true, start: 58, end: 7, weekendEnabled: true },
  half: { enabled: true, start: 29, end: 32, weekendEnabled: false },
  spotifyEnabled: false,
  spotifyClientId: '',
  spotifyPlaylist: '',
};

const KEY = 'r2_dim_settings';

export function loadSettings(): Settings {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { ...DEFAULTS, ...s, top: { ...DEFAULTS.top, ...s.top }, half: { ...DEFAULTS.half, ...s.half } };
  } catch {
    return DEFAULTS;
  }
}

export const saveSettings = (s: Settings) => localStorage.setItem(KEY, JSON.stringify(s));

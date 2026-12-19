import { DEFAULT_SCHEDULE, Schedule } from './schedule';
import type { Mode, ListenMode } from '../types';

export interface Settings {
  mode: Mode;
  listen: ListenMode;
  schedule: Schedule;
  dimLevel: number; // 0..1, volume tijdens dimmen
}

export const DEFAULT_SETTINGS: Settings = {
  mode: 'hybrid',
  listen: 'eco',
  schedule: DEFAULT_SCHEDULE,
  dimLevel: 0.04,
};

const KEY = 'npo2-settings-v1';

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const s = JSON.parse(raw);
    return { ...DEFAULT_SETTINGS, ...s, schedule: { ...DEFAULT_SCHEDULE, ...s.schedule } };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(s: Settings) {
  localStorage.setItem(KEY, JSON.stringify(s));
}

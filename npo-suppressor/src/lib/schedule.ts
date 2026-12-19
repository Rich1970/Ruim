// Tijdschema-logica (zonder AI). Puur rekenwerk, zodat het makkelijk te testen is.

/** Een venster dat elk uur terugkomt, in minuten binnen het uur. "van 55 tot 7" loopt over het hele uur heen. */
export interface HourlyWindow {
  id: string;
  label: string;
  from: number; // minuut (0-59), inclusief
  to: number; // minuut (0-59), exclusief: om xx:07:00 is het weer hard
  enabled: boolean;
}

export interface Schedule {
  windows: HourlyWindow[];
  nightOff: boolean; // Muzieknacht: niet dimmen
  nightFrom: number; // uur, inclusief
  nightTo: number; // uur, exclusief
}

export const DEFAULT_SCHEDULE: Schedule = {
  windows: [
    { id: 'hour', label: 'Rond het hele uur (reclame, nieuws, verkeer)', from: 55, to: 7, enabled: true },
    { id: 'half', label: 'Rond het halve uur (kort nieuws)', from: 30, to: 33, enabled: true },
  ],
  nightOff: true,
  nightFrom: 1,
  nightTo: 6,
};

const secOfHour = (d: Date) => d.getMinutes() * 60 + d.getSeconds();

/** Valt minuut-tijdstip (in seconden binnen het uur) in het venster, met optionele marge ervoor/erna (minuten)? */
export function inWindow(d: Date, w: HourlyWindow, padBefore = 0, padAfter = 0): boolean {
  const s = secOfHour(d);
  const from = (((w.from - padBefore) * 60) % 3600 + 3600) % 3600;
  const to = (((w.to + padAfter) * 60) % 3600 + 3600) % 3600;
  if (from === to) return true; // venster van een heel uur
  return from < to ? s >= from && s < to : s >= from || s < to;
}

export function isNight(d: Date, sch: Schedule): boolean {
  if (!sch.nightOff) return false;
  const h = d.getHours();
  const { nightFrom: a, nightTo: b } = sch;
  if (a === b) return false;
  return a < b ? h >= a && h < b : h >= a || h < b;
}

/** Moet het tijdschema nu dimmen? */
export function scheduleSuppresses(d: Date, sch: Schedule): boolean {
  if (isNight(d, sch)) return false;
  return sch.windows.some((w) => w.enabled && inWindow(d, w));
}

/** Zuinige stand: luistert de AI nu mee? (5 min vóór tot 3 min na elk venster). */
export const ECO_PAD_BEFORE = 5;
export const ECO_PAD_AFTER = 3;
export function ecoListening(d: Date, sch: Schedule): boolean {
  if (isNight(d, sch)) return false;
  return sch.windows.some((w) => w.enabled && inWindow(d, w, ECO_PAD_BEFORE, ECO_PAD_AFTER));
}

/** Eerstvolgende minuut waarop een venster begint (voor tekst "AI in rust tot :25"). */
export function nextWindowStart(d: Date, sch: Schedule, padBefore = 0): string | null {
  const active = sch.windows.filter((w) => w.enabled);
  if (!active.length) return null;
  const m = d.getMinutes();
  let best = 61, bestMin = 0;
  for (const w of active) {
    const start = (((w.from - padBefore) % 60) + 60) % 60;
    const diff = (start - m + 60) % 60 || 60;
    if (diff < best) { best = diff; bestMin = start; }
  }
  return `:${String(bestMin).padStart(2, '0')}`;
}

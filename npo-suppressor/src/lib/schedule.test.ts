import { describe, it, expect } from 'vitest';
import { DEFAULT_SCHEDULE as S, scheduleSuppresses, ecoListening, Schedule } from './schedule';

const at = (h: number, m: number, s = 0) => new Date(2026, 11, 20, h, m, s); // zondag
const sup = (h: number, m: number, s = 0, sch: Schedule = S) => scheduleSuppresses(at(h, m, s), sch);

describe('tijdschema randtijden', () => {
  it('hele uur: xx:55 t/m xx:06:59', () => {
    expect(sup(14, 54, 59)).toBe(false);
    expect(sup(14, 55, 0)).toBe(true);
    expect(sup(14, 59, 59)).toBe(true);
    expect(sup(15, 0, 0)).toBe(true);
    expect(sup(15, 6, 59)).toBe(true);
    expect(sup(15, 7, 0)).toBe(false);
  });
  it('halve uur: xx:30 t/m xx:32:59', () => {
    expect(sup(14, 29, 59)).toBe(false);
    expect(sup(14, 30, 0)).toBe(true);
    expect(sup(14, 32, 59)).toBe(true);
    expect(sup(14, 33, 0)).toBe(false);
  });
  it('gewoon muziek ertussen', () => {
    expect(sup(14, 15)).toBe(false);
    expect(sup(14, 45)).toBe(false);
  });
  it('Muzieknacht 01:00-06:00 niet dimmen', () => {
    expect(sup(0, 55)).toBe(true);
    expect(sup(0, 59, 59)).toBe(true);
    expect(sup(1, 0, 0)).toBe(false);
    expect(sup(3, 30)).toBe(false);
    expect(sup(5, 59, 59)).toBe(false);
    expect(sup(6, 0, 0)).toBe(true);
    expect(sup(6, 7, 0)).toBe(false);
  });
  it('Muzieknacht uitgezet: ook dan dimmen', () => {
    const s2 = { ...S, nightOff: false };
    expect(sup(3, 0, 0, s2)).toBe(true);
    expect(sup(3, 30, 0, s2)).toBe(true);
  });
  it('venster uitzetten werkt', () => {
    const s2 = { ...S, windows: S.windows.map((w) => (w.id === 'half' ? { ...w, enabled: false } : w)) };
    expect(sup(14, 31, 0, s2)).toBe(false);
    expect(sup(14, 56, 0, s2)).toBe(true);
  });
  it('aangepaste tijden (bv. 50 tot 10)', () => {
    const s2 = { ...S, windows: [{ ...S.windows[0], from: 50, to: 10 }] };
    expect(sup(14, 49, 59, s2)).toBe(false);
    expect(sup(14, 50, 0, s2)).toBe(true);
    expect(sup(15, 9, 59, s2)).toBe(true);
    expect(sup(15, 10, 0, s2)).toBe(false);
  });
  it('zuinige stand luistert 5 min ervoor tot 3 min erna', () => {
    const e = (h: number, m: number) => ecoListening(at(h, m), S);
    expect(e(14, 49)).toBe(false);
    expect(e(14, 50)).toBe(true);
    expect(e(15, 9)).toBe(true);
    expect(e(15, 10)).toBe(false);
    expect(e(14, 25)).toBe(true);
    expect(e(14, 35)).toBe(true);
    expect(e(14, 36)).toBe(false);
    expect(e(3, 0)).toBe(false); // nacht
  });
});

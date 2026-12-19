import { describe, expect, it } from 'vitest';
import { DEFAULTS } from './settings';
import { shouldDim } from './schedule';

const vr = (h: number, m: number) => shouldDim(new Date(2026, 11, 18, h, m), DEFAULTS);
const za = (h: number, m: number) => shouldDim(new Date(2026, 11, 19, h, m), DEFAULTS);

describe('tijdschema', () => {
  it('heel uur loopt over het uur heen', () => {
    expect([vr(14, 57), vr(14, 58), vr(15, 0), vr(15, 6), vr(15, 7)]).toEqual([false, true, true, true, false]);
  });
  it('half uur', () => {
    expect([vr(14, 28), vr(14, 29), vr(14, 31), vr(14, 32)]).toEqual([false, true, true, false]);
  });
  it('weekend volgt het vinkje per blok', () => {
    expect([za(15, 0), za(14, 30)]).toEqual([true, false]);
  });
});

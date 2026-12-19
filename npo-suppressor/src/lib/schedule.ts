/** Dimblok dat elk uur terugkomt, in minuten. start > end loopt over het hele uur heen. */
export interface Block { enabled: boolean; start: number; end: number; weekendEnabled: boolean }
export interface Blocks { top: Block; half: Block }

function inBlock(d: Date, b: Block): boolean {
  const weekend = d.getDay() === 0 || d.getDay() === 6;
  if (!b.enabled || (weekend && !b.weekendEnabled)) return false;
  const m = d.getMinutes();
  return b.start > b.end ? m >= b.start || m < b.end : m >= b.start && m < b.end;
}

export const shouldDim = (d: Date, s: Blocks) => inBlock(d, s.top) || inBlock(d, s.half);

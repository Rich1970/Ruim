// Bijhouden hoeveel seconden audio er naar Gemini is gestuurd, per dag en per maand.
// Prijs gemini-live-1 (dec 2026): audio-input $3 per 1M tokens = 25 tokens/sec ≈ $0,0045/min.
// We rekenen voorzichtig met $0,005/min inclusief de korte functie-antwoorden.
export const USD_PER_MIN = 0.005;
export const EUR_PER_USD = 0.92;

const KEY = 'npo2-usage-v1';
type Usage = Record<string, number>; // 'YYYY-MM-DD' -> seconden

const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function loadUsage(): Usage {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; }
}

export function addSeconds(sec: number): Usage {
  const u = loadUsage();
  const k = dayKey();
  u[k] = (u[k] || 0) + sec;
  localStorage.setItem(KEY, JSON.stringify(u));
  return u;
}

export function summarize(u: Usage) {
  const today = dayKey();
  const month = today.slice(0, 7);
  const todaySec = u[today] || 0;
  const monthSec = Object.entries(u).filter(([k]) => k.startsWith(month)).reduce((a, [, v]) => a + v, 0);
  const cost = (sec: number) => (sec / 60) * USD_PER_MIN * EUR_PER_USD;
  return { todayMin: todaySec / 60, monthMin: monthSec / 60, todayEur: cost(todaySec), monthEur: cost(monthSec) };
}

export const eur = (v: number) =>
  v.toLocaleString('nl-NL', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: v < 1 ? 3 : 2 });

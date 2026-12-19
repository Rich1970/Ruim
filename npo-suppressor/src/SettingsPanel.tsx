import React from 'react';
import { X, Plus, Trash2, Leaf, Ear } from 'lucide-react';
import type { Settings } from './lib/settings';
import { DEFAULT_SETTINGS } from './lib/settings';
import { ECO_PAD_AFTER, ECO_PAD_BEFORE, HourlyWindow } from './lib/schedule';
import { eur, USD_PER_MIN, EUR_PER_USD } from './lib/usage';

interface Props {
  settings: Settings;
  onChange: (s: Settings) => void;
  onClose: () => void;
  usage: { todayMin: number; monthMin: number; todayEur: number; monthEur: number };
}

const clampMin = (v: number) => Math.max(0, Math.min(59, Math.round(v || 0)));
const clampHour = (v: number) => Math.max(0, Math.min(23, Math.round(v || 0)));

const NumBox: React.FC<{ value: number; onChange: (v: number) => void; max: number; label: string }> = ({ value, onChange, max, label }) => (
  <input
    type="number"
    inputMode="numeric"
    min={0}
    max={max}
    aria-label={label}
    value={value}
    onChange={(e) => onChange(Number(e.target.value))}
    className="w-16 h-12 rounded-xl bg-slate-900 border border-white/10 text-center text-lg font-black"
  />
);

const Toggle: React.FC<{ on: boolean; onClick: () => void; label: string }> = ({ on, onClick, label }) => (
  <button
    onClick={onClick}
    role="switch"
    aria-checked={on}
    aria-label={label}
    className={`w-16 h-9 rounded-full relative transition-colors shrink-0 ${on ? 'bg-orange-600' : 'bg-slate-600'}`}
  >
    <span className={`absolute top-1 w-7 h-7 rounded-full bg-white transition-all ${on ? 'left-8' : 'left-1'}`} />
  </button>
);

const SettingsPanel: React.FC<Props> = ({ settings, onChange, onClose }) => {
  const sch = settings.schedule;
  const setSch = (patch: Partial<typeof sch>) => onChange({ ...settings, schedule: { ...sch, ...patch } });
  const setWin = (id: string, patch: Partial<HourlyWindow>) =>
    setSch({ windows: sch.windows.map((w) => (w.id === id ? { ...w, ...patch } : w)) });

  // Schatting: zuinig ≈ (venstergrootte + marges) per uur, 18 uur per dag (zonder Muzieknacht)
  const ecoMinPerHour = sch.windows.filter((w) => w.enabled)
    .reduce((a, w) => a + (((w.to - w.from + 60) % 60) || 60) + ECO_PAD_BEFORE + ECO_PAD_AFTER, 0);
  const hoursPerDay = sch.nightOff ? 24 - ((sch.nightTo - sch.nightFrom + 24) % 24) : 24;
  const perHour = (min: number) => min * USD_PER_MIN * EUR_PER_USD;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex justify-center overflow-y-auto" role="dialog" aria-label="Instellingen">
      <div className="w-full max-w-xl bg-slate-900 min-h-full md:min-h-0 md:my-8 md:rounded-[2rem] border border-white/10 p-6 space-y-8">
        <div className="flex items-center justify-between">
          <h2 className="text-2xl font-black italic">Instellingen</h2>
          <button onClick={onClose} aria-label="Sluiten" className="w-14 h-14 rounded-2xl bg-slate-800 flex items-center justify-center active:scale-95">
            <X size={28} />
          </button>
        </div>

        <section className="space-y-3">
          <h3 className="text-xs font-black uppercase tracking-widest text-slate-400">AI meeluisteren</h3>
          <div className="grid grid-cols-2 gap-2">
            {([['eco', 'Zuinig', Leaf, 'Alleen rond het hele en halve uur'], ['always', 'Altijd', Ear, 'Luistert continu mee']] as const).map(([v, label, I, sub]) => (
              <button
                key={v}
                onClick={() => onChange({ ...settings, listen: v })}
                className={`p-4 rounded-2xl text-left border active:scale-95 ${settings.listen === v ? 'bg-orange-600 border-orange-400' : 'bg-slate-800 border-white/10'}`}
              >
                <I size={22} />
                <p className="font-black mt-1">{label}</p>
                <p className="text-xs text-slate-200/80">{sub}</p>
              </button>
            ))}
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Kosten (schatting, betaald Gemini-account): zuinig ≈ {eur(perHour(ecoMinPerHour) * hoursPerDay)} per dag,
            altijd ≈ {eur(perHour(60) * hoursPerDay)} per dag als de radio de hele dag aanstaat. Met een gratis Gemini-account betaal je niets (wel met limieten).
            Zuinig luistert {ECO_PAD_BEFORE} min vóór tot {ECO_PAD_AFTER} min na elk tijdvenster.
          </p>
        </section>

        <section className="space-y-3">
          <h3 className="text-xs font-black uppercase tracking-widest text-slate-400">Tijdschema (elk uur, ook weekend en feestdagen)</h3>
          {sch.windows.map((w) => (
            <div key={w.id} className="bg-slate-800 rounded-2xl p-4 space-y-3 border border-white/5">
              <div className="flex items-center justify-between gap-3">
                <input
                  value={w.label}
                  onChange={(e) => setWin(w.id, { label: e.target.value })}
                  className="bg-transparent font-bold flex-grow min-w-0"
                  aria-label="Naam venster"
                />
                <Toggle on={w.enabled} onClick={() => setWin(w.id, { enabled: !w.enabled })} label="Venster aan/uit" />
              </div>
              <div className="flex items-center gap-2 text-lg font-black flex-wrap">
                <span className="text-slate-400 text-sm font-bold">van</span>
                <span>xx:</span><NumBox label="van minuut" max={59} value={w.from} onChange={(v) => setWin(w.id, { from: clampMin(v) })} />
                <span className="text-slate-400 text-sm font-bold">tot</span>
                <span>xx:</span><NumBox label="tot minuut" max={59} value={w.to} onChange={(v) => setWin(w.id, { to: clampMin(v) })} />
                <button
                  onClick={() => setSch({ windows: sch.windows.filter((x) => x.id !== w.id) })}
                  aria-label="Venster verwijderen"
                  className="ml-auto w-12 h-12 rounded-xl bg-slate-900 flex items-center justify-center text-slate-400"
                >
                  <Trash2 size={20} />
                </button>
              </div>
            </div>
          ))}
          <button
            onClick={() => setSch({ windows: [...sch.windows, { id: Math.random().toString(36).slice(2, 8), label: 'Eigen venster', from: 15, to: 17, enabled: true }] })}
            className="w-full h-14 rounded-2xl border-2 border-dashed border-white/15 text-slate-300 font-bold flex items-center justify-center gap-2"
          >
            <Plus size={20} /> Venster toevoegen
          </button>

          <div className="bg-slate-800 rounded-2xl p-4 border border-white/5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <p className="font-bold">Muzieknacht: niet dimmen</p>
              <Toggle on={sch.nightOff} onClick={() => setSch({ nightOff: !sch.nightOff })} label="Muzieknacht aan/uit" />
            </div>
            <div className="flex items-center gap-2 text-lg font-black">
              <span className="text-slate-400 text-sm font-bold">van</span>
              <NumBox label="nacht vanaf uur" max={23} value={sch.nightFrom} onChange={(v) => setSch({ nightFrom: clampHour(v) })} /><span>:00</span>
              <span className="text-slate-400 text-sm font-bold">tot</span>
              <NumBox label="nacht tot uur" max={23} value={sch.nightTo} onChange={(v) => setSch({ nightTo: clampHour(v) })} /><span>:00</span>
            </div>
          </div>
        </section>

        <section className="space-y-3">
          <h3 className="text-xs font-black uppercase tracking-widest text-slate-400">Volume tijdens dimmen: {Math.round(settings.dimLevel * 100)}%</h3>
          <input
            type="range" min={0} max={30} value={Math.round(settings.dimLevel * 100)}
            onChange={(e) => onChange({ ...settings, dimLevel: Number(e.target.value) / 100 })}
            className="w-full h-10 accent-orange-600" aria-label="Volume tijdens dimmen"
          />
        </section>

        <section className="space-y-2 text-xs text-slate-400 leading-relaxed">
          <h3 className="text-xs font-black uppercase tracking-widest text-slate-400">Wat doen de modi?</h3>
          <p><b className="text-white">AI</b>: Gemini luistert mee en dimt bij nieuws, reclame en verkeer.</p>
          <p><b className="text-white">Tijdschema</b>: dimt op de vaste tijden hierboven, zonder AI (gratis).</p>
          <p><b className="text-white">AI + vangnet</b>: de AI beslist. Valt de AI weg of heeft hij in een tijdvenster nog niets gemeld, dan dimt het tijdschema.</p>
        </section>

        <button
          onClick={() => onChange(DEFAULT_SETTINGS)}
          className="w-full h-12 rounded-2xl bg-slate-800 text-slate-300 font-bold"
        >
          Standaardinstellingen terugzetten
        </button>
      </div>
    </div>
  );
};

export default SettingsPanel;

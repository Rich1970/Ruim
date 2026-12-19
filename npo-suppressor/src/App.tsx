import { useCallback, useEffect, useRef, useState } from 'react';
import { Beaker, ChevronDown, ChevronUp, Clock, Music, Pause, Play, RefreshCw, ShieldCheck, Volume2, VolumeX } from 'lucide-react';
import { shouldDim, type Block } from './lib/schedule';
import { loadSettings, saveSettings, type Settings } from './lib/settings';
import { redirectUri, startLogin } from './lib/spotifyAuth';
import { useSpotify } from './useSpotify';

const STREAM = 'https://icecast.omroep.nl/radio2-bb-mp3';
const DIM = 0.05;

const label = 'block text-[10px] text-zinc-400 uppercase mb-1';
const field = 'w-full bg-black border border-zinc-700 rounded-lg p-2 text-sm focus:outline-none focus:border-emerald-500';
const card = (on: boolean) => `p-4 rounded-2xl border transition-colors ${on ? 'bg-zinc-800/20 border-zinc-700' : 'border-zinc-800 opacity-60'}`;

function Toggle({ on, text, name, onClick }: { on: boolean; text: string; name: string; onClick: () => void }) {
  return (
    <button onClick={onClick} aria-pressed={on} aria-label={name}
      className={`px-4 py-2 rounded-lg text-[10px] font-black uppercase transition-colors ${on ? 'bg-emerald-500/20 text-emerald-500' : 'bg-zinc-800 text-zinc-400'}`}>
      {text}
    </button>
  );
}

function BlockCard({ title, b, onChange }: { title: string; b: Block; onChange: (b: Block) => void }) {
  const minute = (key: 'start' | 'end', text: string) => (
    <label className="flex-1">
      <span className={label}>{text}</span>
      <input type="number" inputMode="numeric" min={0} max={59} value={b[key]}
        onChange={(e) => onChange({ ...b, [key]: Math.max(0, Math.min(59, parseInt(e.target.value) || 0)) })}
        className={`${field} font-mono text-emerald-500`} />
    </label>
  );
  return (
    <div className={card(b.enabled)}>
      <div className="flex justify-between items-center mb-3">
        <span className="text-xs font-black uppercase tracking-normal text-zinc-300">{title}</span>
        <Toggle on={b.enabled} text={b.enabled ? 'Actief' : 'Uit'} name={title} onClick={() => onChange({ ...b, enabled: !b.enabled })} />
      </div>
      <div className="flex items-center gap-4 mb-4">{minute('start', 'Begin (min)')}{minute('end', 'Einde (min)')}</div>
      <label className="flex items-center gap-2 cursor-pointer bg-black/30 p-3 rounded-lg border border-zinc-800">
        <input type="checkbox" checked={b.weekendEnabled} onChange={(e) => onChange({ ...b, weekendEnabled: e.target.checked })} className="accent-emerald-500 w-4 h-4" />
        <span className="text-[10px] text-zinc-400 uppercase font-black">Actief in het weekend</span>
      </label>
    </div>
  );
}

export default function App() {
  const [settings, setSettings] = useState(loadSettings);
  const [now, setNow] = useState(() => new Date());
  const [on, setOn] = useState(false);
  const [loading, setLoading] = useState(false);
  const [testing, setTesting] = useState(false);
  const [message, setMessage] = useState('');
  const [open, setOpen] = useState(() => /[?&](code|error)=/.test(location.search)); // terug van Spotify
  const audio = useRef<HTMLAudioElement>(null);
  const ctx = useRef<AudioContext | null>(null);
  const gain = useRef<GainNode | null>(null);
  const progress = useRef({ pos: 0, at: 0 });
  const spotify = useSpotify(settings.spotifyEnabled);
  const { player } = spotify;
  const patch = (p: Partial<Settings>) => setSettings((s) => ({ ...s, ...p }));

  useEffect(() => saveSettings(settings), [settings]);
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const scheduled = shouldDim(now, settings);
  const dimmed = on && (scheduled || testing);
  const spotifyPlays = dimmed && spotify.playing;
  // Pas helemaal stil als Spotify echt speelt; anders blijft de radio zacht hoorbaar.
  const level = !dimmed ? 1 : spotifyPlays ? 0 : DIM;

  useEffect(() => {
    if (gain.current && ctx.current) gain.current.gain.setTargetAtTime(level, ctx.current.currentTime, 0.5);
  }, [level]);

  useEffect(() => { player?.want(dimmed ? settings.spotifyPlaylist : ''); }, [player, dimmed, settings.spotifyPlaylist]);

  const tune = useCallback(async () => {
    const a = audio.current!;
    progress.current = { pos: 0, at: Date.now() };
    a.src = `${STREAM}?cb=${Date.now()}`;
    await a.play();
  }, []);

  const start = useCallback(async () => {
    setMessage('');
    setLoading(true);
    try {
      if (!ctx.current) {
        const c = new AudioContext();
        const g = c.createGain();
        c.createMediaElementSource(audio.current!).connect(g).connect(c.destination);
        ctx.current = c;
        gain.current = g;
      }
      player?.activate();
      void ctx.current.resume();
      await tune();
      setOn(true);
    } catch {
      setMessage('De radio start niet. Controleer je internet en probeer het opnieuw.');
    } finally {
      setLoading(false);
    }
  }, [player, tune]);

  const stop = useCallback(() => {
    const a = audio.current!;
    a.pause();
    a.removeAttribute('src');
    a.load();
    setOn(false);
    setTesting(false);
  }, []);

  // Stream hangt (bijvoorbeeld na een tunnel): na 7 seconden opnieuw verbinden.
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => {
      const a = audio.current!;
      if (ctx.current?.state !== 'running') void ctx.current?.resume();
      if (a.currentTime !== progress.current.pos) {
        progress.current = { pos: a.currentTime, at: Date.now() };
        setLoading(false);
      } else if (Date.now() - progress.current.at > 7000) {
        setLoading(true);
        tune().catch(() => {});
      }
    }, 2000);
    return () => { clearInterval(t); setLoading(false); };
  }, [on, tune]);

  useEffect(() => {
    if (!testing) return;
    const t = setTimeout(() => setTesting(false), 5000);
    return () => clearTimeout(t);
  }, [testing]);

  // Bediening vanaf het vergrendelscherm en bluetooth.
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const m = navigator.mediaSession;
    m.metadata = new MediaMetadata({
      title: dimmed ? 'Gedimd' : 'NPO Radio 2', artist: 'R2 Dimmer',
      artwork: [{ src: '/icon-512.png', sizes: '512x512', type: 'image/png' }],
    });
    m.playbackState = on ? 'playing' : 'paused';
    m.setActionHandler('play', () => { if (!on) void start(); });
    m.setActionHandler('pause', stop);
    m.setActionHandler('stop', stop);
  }, [on, dimmed, start, stop]);

  const ring = testing ? 'border-blue-500 bg-blue-500/10 shadow-[0_0_50px_rgba(59,130,246,0.2)]'
    : scheduled ? 'border-orange-500 bg-orange-500/10 shadow-[0_0_50px_rgba(249,115,22,0.2)]'
    : 'border-emerald-500 bg-emerald-500/10 shadow-[0_0_50px_rgba(16,185,129,0.2)]';
  const status = 'text-xs font-black mt-2 tracking-normal uppercase';
  const DimIcon = spotifyPlays ? Music : VolumeX;
  const error = spotify.loginError || spotify.error;

  return (
    <div className="min-h-screen bg-black text-white font-sans flex items-center justify-center p-4">
      <main className="max-w-md w-full bg-zinc-900 border border-zinc-800 rounded-[2.5rem] p-8 shadow-2xl">
        <div className="flex justify-between items-center mb-10">
          <div>
            <h1 className="text-xl font-black italic tracking-tighter text-emerald-500 uppercase">R2 Dimmer V3</h1>
            <p className="text-[10px] text-zinc-500 font-bold tracking-widest uppercase">Web Audio Engine</p>
          </div>
          <div className="bg-black/50 px-4 py-2 rounded-2xl border border-zinc-800 flex items-center gap-2">
            <Clock size={14} className="text-emerald-500" />
            <span className="font-mono text-sm text-emerald-500">{now.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
          </div>
        </div>

        <div className="flex justify-center mb-10">
          <div className={`w-56 h-56 rounded-full flex items-center justify-center border-8 transition-all duration-500 ${ring}`}>
            <div className="text-center">
              {testing ? (
                <>
                  <Beaker size={64} className="mx-auto text-blue-500 animate-bounce" />
                  <p className={`${status} text-blue-400`}>{spotifyPlays ? 'Test: Spotify speelt' : '5s Test Dim'}</p>
                </>
              ) : scheduled ? (
                <>
                  <DimIcon size={64} className="mx-auto text-orange-500" />
                  <p className={`${status} text-orange-400`}>{!on ? 'Dimblok, radio uit' : spotifyPlays ? 'Spotify speelt' : 'Gedimd (5%)'}</p>
                </>
              ) : (
                <>
                  <Volume2 size={64} className={`mx-auto transition-colors ${on ? 'text-emerald-500' : 'text-zinc-700'}`} />
                  <p className={`${status} text-emerald-500`}>{on ? 'Vol Volume' : 'Radio Uit'}</p>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <button onClick={on ? stop : start} disabled={loading && !on}
            className={`w-full py-6 rounded-3xl font-black text-2xl transition-all active:scale-95 flex items-center justify-center gap-4 ${on ? 'bg-zinc-800 text-zinc-400 border border-zinc-700' : 'bg-emerald-600 text-white'}`}>
            {loading ? <RefreshCw className="animate-spin" /> : on ? <Pause size={32} fill="currentColor" /> : <Play size={32} fill="currentColor" className="ml-1" />}
            {on ? 'STOP RADIO' : 'START RADIO'}
          </button>
          <button onClick={() => (on ? setTesting(true) : setMessage('Start eerst de radio.'))}
            className="w-full py-4 rounded-2xl bg-zinc-800/50 border border-zinc-700 text-zinc-400 font-bold text-sm hover:bg-zinc-800 transition-colors flex items-center justify-center gap-2">
            <Beaker size={18} />TEST DIM NU (5 SEC)
          </button>
          {message && <p role="alert" className="text-sm text-orange-400 text-center">{message}</p>}
        </div>

        <div className="mt-8 pt-8 border-t border-zinc-800/50">
          <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex items-center justify-between w-full text-left py-2">
            <span className="text-[10px] text-zinc-400 font-black uppercase tracking-[0.2em]">Instellingen</span>
            {open ? <ChevronUp size={16} className="text-zinc-500" /> : <ChevronDown size={16} className="text-zinc-500" />}
          </button>
          {open && (
            <div className="space-y-4 mt-6">
              <BlockCard title="Heel Uur Block" b={settings.top} onChange={(top) => patch({ top })} />
              <BlockCard title="Half Uur Block" b={settings.half} onChange={(half) => patch({ half })} />
              <div className={card(settings.spotifyEnabled)}>
                <div className="flex justify-between items-center">
                  <span className="text-xs font-black uppercase tracking-normal text-zinc-300">Spotify Integratie</span>
                  <Toggle on={settings.spotifyEnabled} text={settings.spotifyEnabled ? 'Aan' : 'Uit'} name="Spotify Integratie"
                    onClick={() => patch({ spotifyEnabled: !settings.spotifyEnabled })} />
                </div>
                {settings.spotifyEnabled && (
                  <div className="space-y-3 mt-3 pt-3 border-t border-zinc-800/50">
                    {spotify.loggedIn ? (
                      <>
                        <div className="flex items-center justify-between bg-black rounded-lg p-2 border border-zinc-700">
                          <span className="text-xs text-[#1DB954] font-bold flex items-center gap-2"><ShieldCheck size={14} /> Gekoppeld</span>
                          <button onClick={spotify.disconnect} className="text-[10px] text-zinc-400 hover:text-zinc-200 uppercase font-black p-1">Afmelden</button>
                        </div>
                        <label className="block">
                          <span className={label}>Kies Afspeellijst</span>
                          <select value={settings.spotifyPlaylist} onChange={(e) => patch({ spotifyPlaylist: e.target.value })} className={`${field} text-zinc-300`}>
                            <option value="">-- Selecteer een lijst --</option>
                            {spotify.playlists.map((p) => <option key={p.id} value={p.uri}>{p.name}</option>)}
                          </select>
                        </label>
                        {!error && (
                          <p className="text-[10px] text-zinc-400 uppercase tracking-widest text-center">
                            {spotify.playing ? 'Spotify speelt' : spotify.ready ? 'Speler staat klaar' : 'Wachten op speler (Premium nodig)'}
                          </p>
                        )}
                      </>
                    ) : (
                      <>
                        <label className="block">
                          <span className={label}>Spotify Client ID</span>
                          <input type="text" value={settings.spotifyClientId} placeholder="Je Spotify Client ID" autoComplete="off" autoCapitalize="off" spellCheck={false}
                            onChange={(e) => patch({ spotifyClientId: e.target.value.trim() })} className={`${field} font-mono text-emerald-500`} />
                        </label>
                        <div className="bg-black/50 p-3 rounded-lg border border-orange-500/30">
                          <p className="text-[10px] text-orange-400 font-bold uppercase mb-1">Belangrijk: Redirect URI</p>
                          <p className="text-[11px] text-zinc-400 leading-snug mb-2">Zet dit exacte adres in je Spotify Dashboard onder "Redirect URIs":</p>
                          <code className="block bg-black border border-zinc-700 rounded p-2 text-[11px] font-mono text-emerald-500 break-all select-all">{redirectUri()}</code>
                        </div>
                        <button disabled={!settings.spotifyClientId} onClick={() => void startLogin(settings.spotifyClientId)}
                          className="w-full py-3 bg-[#1DB954] hover:bg-[#1ed760] disabled:opacity-40 text-black font-bold text-xs uppercase tracking-wider rounded-lg transition-colors">
                          Verbind met Spotify
                        </button>
                      </>
                    )}
                    {error && <p role="alert" className="text-xs text-orange-400 text-center">{error}</p>}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="flex justify-center mt-6">
          <div className="flex items-center gap-2 bg-black/50 px-3 py-1.5 rounded-full border border-zinc-800">
            <ShieldCheck size={12} className="text-emerald-500" />
            <span className="text-[9px] text-zinc-500 font-bold uppercase tracking-widest">Background Engine Active</span>
          </div>
        </div>
        <audio ref={audio} crossOrigin="anonymous" preload="none" />
      </main>
    </div>
  );
}

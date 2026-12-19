import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { GoogleGenAI, LiveServerMessage, Session } from '@google/genai';
import { SuppressionType, AudioLog, Mode } from './types';
import {
  Play, Pause, Radio, Zap, AlertTriangle, MessageSquare, RefreshCw, Moon, Eye, Volume2, VolumeX,
  ShieldAlert, WifiOff, FileDown, Settings as SettingsIcon, Clock, Brain, ShieldCheck, Euro,
} from 'lucide-react';
import { LIVE_CONFIG } from '../shared/ai-config';
import { scheduleSuppresses, ecoListening, isNight, nextWindowStart, ECO_PAD_BEFORE } from './lib/schedule';
import { loadSettings, saveSettings, Settings } from './lib/settings';
import { addSeconds, loadUsage, summarize, eur } from './lib/usage';
import SettingsPanel from './SettingsPanel';

const DIRECT_STREAM = 'https://icecast.omroep.nl/radio2-bb-mp3';
const PROXY_STREAM = '/api/stream';
const AI_RATE = 16000;

function encode(bytes: Uint8Array) {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

/** Zet audio van de AudioContext-snelheid (bv. 48 kHz) om naar 16 kHz PCM voor Gemini. */
function downsampleToPcm16(input: Float32Array, inRate: number): Int16Array {
  const ratio = inRate / AI_RATE;
  const outLen = Math.floor(input.length / ratio);
  const out = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j];
    const v = Math.max(-1, Math.min(1, sum / Math.max(1, end - start)));
    out[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
  }
  return out;
}

const formatTime = (date: Date) =>
  date.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

const STATE_THEMES: Record<string, { bg: string; text: string; border: string; glow: string; icon: any }> = {
  [SuppressionType.NEWS]: { bg: 'bg-red-600', text: 'text-red-400', border: 'border-red-500/50', glow: 'shadow-red-500/40', icon: ShieldAlert },
  [SuppressionType.ADVERTISING]: { bg: 'bg-orange-500', text: 'text-orange-400', border: 'border-orange-500/50', glow: 'shadow-orange-500/40', icon: VolumeX },
  [SuppressionType.TRAFFIC]: { bg: 'bg-yellow-500', text: 'text-yellow-400', border: 'border-yellow-500/50', glow: 'shadow-yellow-500/40', icon: AlertTriangle },
  [SuppressionType.MUSIC_DJ]: { bg: 'bg-emerald-500', text: 'text-emerald-400', border: 'border-emerald-500/50', glow: 'shadow-emerald-500/40', icon: Volume2 },
  [SuppressionType.SCHEDULE]: { bg: 'bg-violet-600', text: 'text-violet-400', border: 'border-violet-500/50', glow: 'shadow-violet-500/40', icon: Clock },
  system: { bg: 'bg-blue-600', text: 'text-blue-400', border: 'border-blue-500/50', glow: 'shadow-blue-500/40', icon: Zap },
};

const MODE_LABELS: Record<Mode, { label: string; icon: any }> = {
  ai: { label: 'AI', icon: Brain },
  schedule: { label: 'Tijdschema', icon: Clock },
  hybrid: { label: 'AI + vangnet', icon: ShieldCheck },
};

type ConnStatus = 'connected' | 'disconnected' | 'reconnecting' | 'hibernating' | 'error' | 'off';

const App: React.FC = () => {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [showSettings, setShowSettings] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isInitializing, setIsInitializing] = useState(false);
  const [logs, setLogs] = useState<AudioLog[]>([]);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [aiTranscription, setAiTranscription] = useState('');
  const [connectionStatus, setConnectionStatus] = useState<ConnStatus>('disconnected');
  const [usage, setUsage] = useState(() => summarize(loadUsage()));

  // AI-oordeel en handmatige correctie
  const [aiSuppress, setAiSuppress] = useState(false);
  const [aiReason, setAiReason] = useState<SuppressionType>(SuppressionType.MUSIC_DJ);
  const [aiDecidedAt, setAiDecidedAt] = useState(0);
  const [manualOverride, setManualOverride] = useState(false);
  const windowStartRef = useRef(0);

  const audioContextRef = useRef<AudioContext | null>(null);
  const streamSourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const audioTagRef = useRef<HTMLAudioElement | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const connectingRef = useRef(false);
  const playingRef = useRef(false);
  const shouldListenRef = useRef(false);
  const usedStreamRef = useRef<'direct' | 'proxy'>('direct');
  const pendingSecondsRef = useRef(0);
  const debugDataRef = useRef<Array<{ time: string; type: string; transcription: string; action: string }>>([]);

  useEffect(() => saveSettings(settings), [settings]);

  const sch = settings.schedule;
  const night = isNight(currentTime, sch);
  const scheduleOn = scheduleSuppresses(currentTime, sch);
  const aiWanted = settings.mode !== 'schedule' && !night;
  const isAnalysisWindowActive = aiWanted && (settings.listen === 'always' || ecoListening(currentTime, sch));
  const shouldListen = isPlaying && isAnalysisWindowActive;
  shouldListenRef.current = shouldListen;

  const addLog = useCallback((type: SuppressionType | 'system', message: string) => {
    setLogs((prev) => [{ id: Math.random().toString(36).substring(2, 9), timestamp: new Date(), type, message }, ...prev].slice(0, 50));
    debugDataRef.current.push({ time: new Date().toISOString(), type, transcription: 'LOG EVENT', action: message });
  }, []);

  // Begin van een tijdschema-venster onthouden (voor de vangnet-logica)
  const prevScheduleOn = useRef(false);
  useEffect(() => {
    if (scheduleOn && !prevScheduleOn.current) windowStartRef.current = Date.now();
    if (!scheduleOn && prevScheduleOn.current) setManualOverride(false);
    prevScheduleOn.current = scheduleOn;
  }, [scheduleOn]);

  /** Het uiteindelijke besluit: dimmen of niet, en waarom. */
  const decision = useMemo((): { suppress: boolean; reason: SuppressionType } => {
    const music = { suppress: false, reason: SuppressionType.MUSIC_DJ };
    if (!isPlaying || night || manualOverride) return music;
    const ai = { suppress: aiSuppress && aiReason !== SuppressionType.MUSIC_DJ, reason: aiReason };
    const aiLive = connectionStatus === 'connected';
    switch (settings.mode) {
      case 'schedule':
        return scheduleOn ? { suppress: true, reason: SuppressionType.SCHEDULE } : music;
      case 'ai':
        return aiLive ? (ai.suppress ? ai : music) : music;
      case 'hybrid': {
        if (scheduleOn) {
          // Binnen het tijdvenster: AI beslist als hij verbonden is en al iets gehoord heeft, anders dimt het schema.
          if (aiLive && aiDecidedAt >= windowStartRef.current) return ai.suppress ? ai : music;
          return { suppress: true, reason: SuppressionType.SCHEDULE };
        }
        return aiLive && ai.suppress ? ai : music;
      }
    }
  }, [isPlaying, night, manualOverride, aiSuppress, aiReason, connectionStatus, settings.mode, scheduleOn, aiDecidedAt]);

  const isSuppressed = decision.suppress;
  const currentContent = isSuppressed ? decision.reason : SuppressionType.MUSIC_DJ;

  // Volume toepassen + loggen bij elke verandering
  const lastApplied = useRef<string>('');
  useEffect(() => {
    if (gainNodeRef.current && audioContextRef.current) {
      const target = isSuppressed ? settings.dimLevel : 1.0;
      gainNodeRef.current.gain.setTargetAtTime(target, audioContextRef.current.currentTime, 0.15);
    }
    const key = `${isSuppressed}-${currentContent}`;
    if (key !== lastApplied.current) {
      if (lastApplied.current) addLog(currentContent, isSuppressed ? `GEDEMPT: ${currentContent.toUpperCase()}` : 'VRIJGEGEVEN: MUZIEK');
      lastApplied.current = key;
    }
  }, [isSuppressed, currentContent, settings.dimLevel, addLog]);

  const clearReconnect = () => {
    if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
    reconnectTimeoutRef.current = null;
  };

  const disconnectAI = useCallback((status: ConnStatus = 'hibernating') => {
    clearReconnect();
    const s = sessionRef.current;
    sessionRef.current = null;
    if (s) { try { s.close(); } catch { /* al dicht */ } }
    if (scriptProcessorRef.current) {
      scriptProcessorRef.current.onaudioprocess = null;
      scriptProcessorRef.current.disconnect();
      scriptProcessorRef.current = null;
    }
    setAiSuppress(false);
    setAiReason(SuppressionType.MUSIC_DJ);
    setConnectionStatus(status);
  }, []);

  const scheduleReconnect = useCallback((ms: number, msg: string) => {
    addLog('system', msg);
    clearReconnect();
    reconnectTimeoutRef.current = setTimeout(() => {
      reconnectTimeoutRef.current = null;
      if (shouldListenRef.current) connectAIRef.current();
    }, ms);
  }, [addLog]);

  const connectAI = useCallback(async () => {
    if (!shouldListenRef.current || sessionRef.current || connectingRef.current) return;
    connectingRef.current = true;
    setConnectionStatus('reconnecting');
    try {
      const res = await fetch('/api/token', { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.token) throw new Error(body.error || `token-fout ${res.status}`);

      const ai = new GoogleGenAI({ apiKey: body.token, httpOptions: { apiVersion: 'v1beta' } });
      let session: Session | null = null;
      session = await ai.live.connect({
        model: body.model,
        config: LIVE_CONFIG,
        callbacks: {
          onopen: () => {},
          onmessage: (message: LiveServerMessage) => {
            const t = message.serverContent?.outputTranscription?.text;
            if (t) {
              setAiTranscription(t);
              debugDataRef.current.push({ time: new Date().toISOString(), type: 'TRANSCRIPTION', transcription: t, action: '-' });
            }
            for (const fc of message.toolCall?.functionCalls || []) {
              if (fc.name !== 'setSuppression') continue;
              const args = (fc.args || {}) as { suppress?: boolean; reason?: SuppressionType };
              const reason = (args.reason as SuppressionType) || SuppressionType.MUSIC_DJ;
              setAiSuppress(!!args.suppress && reason !== SuppressionType.MUSIC_DJ);
              setAiReason(reason);
              setAiDecidedAt(Date.now());
              if (args.suppress) setManualOverride(false);
              debugDataRef.current.push({ time: new Date().toISOString(), type: 'DECISION', transcription: t || '(audio)', action: `SET ${args.suppress} (${reason})` });
              try {
                session?.sendToolResponse({ functionResponses: [{ id: fc.id, name: fc.name, response: { status: 'ok' } }] });
              } catch { /* sessie sluit */ }
            }
          },
          onclose: (e: CloseEvent) => {
            if (sessionRef.current !== session) return; // bewust gesloten
            sessionRef.current = null;
            if (scriptProcessorRef.current) { scriptProcessorRef.current.disconnect(); scriptProcessorRef.current = null; }
            setConnectionStatus('disconnected');
            if (shouldListenRef.current) scheduleReconnect(3000, `AI-verbinding gesloten${e?.reason ? ` (${e.reason})` : ''}. Opnieuw verbinden...`);
          },
          onerror: (e: ErrorEvent) => {
            console.error('AI Live Session Error:', e);
          },
        },
      });
      sessionRef.current = session;
      setConnectionStatus('connected');
      addLog('system', 'AI verbonden. Protocol: Muziek Eerst.');

      const ctx = audioContextRef.current!;
      const sp = ctx.createScriptProcessor(4096, 1, 1);
      scriptProcessorRef.current = sp;
      sp.onaudioprocess = (ev) => {
        const s = sessionRef.current;
        if (!s || s !== session) return;
        const pcm = downsampleToPcm16(ev.inputBuffer.getChannelData(0), ctx.sampleRate);
        try {
          s.sendRealtimeInput({ audio: { data: encode(new Uint8Array(pcm.buffer)), mimeType: `audio/pcm;rate=${AI_RATE}` } });
          pendingSecondsRef.current += ev.inputBuffer.duration;
        } catch { /* sessie sluit */ }
      };
      // Tik het geluid af VOOR de volumeknop, zodat de AI ook tijdens dimmen alles goed hoort.
      streamSourceRef.current!.connect(sp);
      const mute = ctx.createGain();
      mute.gain.value = 0;
      sp.connect(mute).connect(ctx.destination);
    } catch (err: any) {
      const msg = String(err?.message || err);
      console.error('AI-verbinding mislukt:', err);
      if (/GEMINI_API_KEY|permission|API key|invalid/i.test(msg)) {
        setConnectionStatus('error');
        addLog('system', `Kritieke fout: ${msg}`);
        scheduleReconnect(60000, 'Nieuwe poging over 1 minuut.');
      } else {
        setConnectionStatus('disconnected');
        scheduleReconnect(/503|unavailable/i.test(msg) ? 10000 : 5000, `Verbindingsfout: ${msg}. Opnieuw proberen...`);
      }
    } finally {
      connectingRef.current = false;
    }
  }, [addLog, scheduleReconnect]);

  const connectAIRef = useRef(connectAI);
  connectAIRef.current = connectAI;

  // Klok + kostenteller
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    const flush = setInterval(() => {
      if (pendingSecondsRef.current > 0) {
        const sec = pendingSecondsRef.current;
        pendingSecondsRef.current = 0;
        setUsage(summarize(addSeconds(sec)));
      }
    }, 10000);
    return () => { clearInterval(timer); clearInterval(flush); clearReconnect(); };
  }, []);

  // AI aan/uit volgens modus, zuinige stand en nacht
  useEffect(() => {
    if (shouldListen) {
      if (!sessionRef.current && !connectingRef.current && !reconnectTimeoutRef.current) connectAI();
    } else if (sessionRef.current || connectingRef.current || reconnectTimeoutRef.current) {
      if (isPlaying) addLog('system', settings.mode === 'schedule' ? 'Tijdschema-modus: AI uit.' : 'Risico-venster gesloten. AI in ruststand.');
      disconnectAI(isPlaying ? (aiWanted ? 'hibernating' : 'off') : 'disconnected');
    } else if (isPlaying) {
      setConnectionStatus(aiWanted ? 'hibernating' : 'off');
    }
  }, [shouldListen, isPlaying, aiWanted, connectAI, disconnectAI, addLog, settings.mode]);

  const loadStream = (which: 'direct' | 'proxy') => {
    const a = audioTagRef.current!;
    usedStreamRef.current = which;
    a.src = (which === 'direct' ? DIRECT_STREAM : PROXY_STREAM) + `?t=${Date.now()}`;
    a.load();
  };

  const initAudio = async () => {
    if (isInitializing) return;
    setIsInitializing(true);
    try {
      if (!audioContextRef.current) audioContextRef.current = new AudioContext();
      const ctx = audioContextRef.current;
      if (!audioTagRef.current) {
        const a = new Audio();
        a.crossOrigin = 'anonymous';
        a.preload = 'none';
        audioTagRef.current = a;
        if (import.meta.env.DEV) (window as any).__radio = { a, gain: () => gainNodeRef.current?.gain.value };
        // Als de stream wegvalt: opnieuw verbinden. Eerste fout op direct = waarschijnlijk CORS -> via server.
        a.addEventListener('error', () => {
          if (!playingRef.current) return;
          if (usedStreamRef.current === 'direct') {
            addLog('system', 'Directe stream geweigerd, overschakelen naar servervoeding.');
            loadStream('proxy');
          } else {
            addLog('system', 'Stream onderbroken. Opnieuw verbinden...');
            setTimeout(() => playingRef.current && loadStream('proxy'), 2000);
          }
          a.play().catch(() => {});
        });
        a.addEventListener('ended', () => {
          if (playingRef.current) { loadStream(usedStreamRef.current); a.play().catch(() => {}); }
        });
      }
      if (!gainNodeRef.current) {
        gainNodeRef.current = ctx.createGain();
        gainNodeRef.current.connect(ctx.destination);
      }
      if (!streamSourceRef.current) {
        streamSourceRef.current = ctx.createMediaElementSource(audioTagRef.current);
        streamSourceRef.current.connect(gainNodeRef.current);
      }
      if (ctx.state === 'suspended') await ctx.resume();
      loadStream(usedStreamRef.current);
      playingRef.current = true;
      await audioTagRef.current.play().catch((e) => {
        if (e?.name === 'NotAllowedError') throw e;
      });
      setIsPlaying(true);
      if (!isAnalysisWindowActive) addLog('system', settings.mode === 'schedule' ? 'Radio live. Tijdschema actief.' : 'Radio live. AI wacht op volgend blok.');
    } catch (error: any) {
      playingRef.current = false;
      addLog('system', `Audio Fout: ${error.message}`);
    } finally {
      setIsInitializing(false);
    }
  };


  const stopRadio = () => {
    playingRef.current = false;
    const a = audioTagRef.current;
    if (a) { a.pause(); a.removeAttribute('src'); a.load(); }
    setIsPlaying(false);
    disconnectAI('disconnected');
    setManualOverride(false);
    addLog('system', 'Radio uit.');
  };

  const togglePlay = () => (isPlaying ? stopRadio() : initAudio());
  const toggleRef = useRef(togglePlay);
  toggleRef.current = togglePlay;

  // Bediening vanaf vergrendelscherm / koptelefoon / auto (Media Session)
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: isSuppressed ? `Gedimd: ${currentContent}` : 'NPO Radio 2 live',
      artist: 'Smart Suppressor',
      artwork: [{ src: '/icon-512.png', sizes: '512x512', type: 'image/png' }],
    });
    navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
    navigator.mediaSession.setActionHandler('play', () => { if (!playingRef.current) toggleRef.current(); });
    navigator.mediaSession.setActionHandler('pause', () => { if (playingRef.current) toggleRef.current(); });
    navigator.mediaSession.setActionHandler('stop', () => { if (playingRef.current) toggleRef.current(); });
  }, [isPlaying, isSuppressed, currentContent]);

  const handleManualOverride = () => {
    setManualOverride(true);
    setAiSuppress(false);
    addLog('system', 'Handmatige correctie (Muziek hervat).');
    debugDataRef.current.push({ time: new Date().toISOString(), type: 'MANUAL_OVERRIDE', transcription: '-', action: 'USER FORCED MUSIC' });
  };

  const downloadDebugLog = () => {
    const blob = new Blob([JSON.stringify(debugDataRef.current, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `npo2-debug-log-${new Date().toISOString().slice(0, 16)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const setMode = (mode: Mode) => setSettings((s) => ({ ...s, mode }));

  const currentTheme = STATE_THEMES[currentContent];
  const Icon = currentTheme.icon;
  const nextBlock = nextWindowStart(currentTime, sch, settings.listen === 'eco' ? ECO_PAD_BEFORE : 0);

  const statusText =
    connectionStatus === 'error' ? 'CONNECTION ERROR'
      : connectionStatus === 'off' ? 'AI UIT • TIJDSCHEMA'
        : `AI ${connectionStatus}`;

  const riskLabel = night && sch.nightOff ? 'MUZIEKNACHT'
    : scheduleOn ? 'BLOK NU (SCHEMA)'
      : isAnalysisWindowActive ? 'RISICO: GEMIDDELD' : 'AI IN RUST';
  const riskWidth = night ? 0 : scheduleOn ? 95 : isAnalysisWindowActive ? 60 : 0;

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 lg:py-10 flex flex-col min-h-screen" style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}>
      <header className="flex flex-col md:flex-row items-center justify-between mb-6 gap-4">
        <div className="flex items-center gap-4 w-full md:w-auto">
          <div className="bg-orange-600 p-3 rounded-xl shadow-lg shadow-orange-600/20">
            <Radio size={32} className="text-white" />
          </div>
          <div className="flex-grow">
            <h1 className="text-2xl font-black tracking-tight italic">NPO RADIO 2</h1>
            <div className="flex items-center gap-2 mt-1">
              <span className={`w-2 h-2 rounded-full ${
                connectionStatus === 'connected' ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.8)]'
                  : connectionStatus === 'hibernating' || connectionStatus === 'off' ? 'bg-blue-400'
                    : connectionStatus === 'reconnecting' ? 'bg-orange-500 animate-pulse'
                      : connectionStatus === 'error' ? 'bg-red-500' : 'bg-slate-600'}`} />
              <p className="text-slate-400 text-[10px] font-mono uppercase tracking-widest">
                {statusText} | {formatTime(currentTime)}
              </p>
            </div>
          </div>
          <button
            onClick={() => setShowSettings(true)}
            aria-label="Instellingen"
            className="md:hidden w-14 h-14 rounded-2xl bg-slate-800 border border-white/10 flex items-center justify-center active:scale-95"
          >
            <SettingsIcon size={26} />
          </button>
        </div>

        <div className="flex items-center gap-3 w-full md:w-auto">
          <div className="bg-slate-800/80 border border-white/10 rounded-2xl p-3 flex flex-col flex-grow min-w-[240px] shadow-lg">
            <div className="flex justify-between items-center mb-1 text-[10px] font-bold text-slate-400 uppercase tracking-widest">
              <div className="flex items-center gap-1">
                {isAnalysisWindowActive || scheduleOn ? <Eye size={10} className="text-orange-500" /> : <Moon size={10} className="text-blue-400" />}
                <span>{isAnalysisWindowActive ? 'Monitor Actief' : 'Ruststand'}</span>
              </div>
              <span className={scheduleOn ? 'text-red-400 animate-pulse' : isAnalysisWindowActive ? 'text-orange-500 animate-pulse' : 'text-blue-400'}>{riskLabel}</span>
            </div>
            <div className="h-2 w-full bg-slate-700 rounded-full overflow-hidden">
              <div className={`h-full transition-all duration-1000 ease-in-out ${scheduleOn ? 'bg-red-500' : isAnalysisWindowActive ? 'bg-orange-500' : 'bg-blue-500 opacity-30'}`} style={{ width: `${riskWidth}%` }} />
            </div>
          </div>
          <button
            onClick={() => setShowSettings(true)}
            aria-label="Instellingen"
            className="hidden md:flex w-14 h-14 rounded-2xl bg-slate-800 border border-white/10 items-center justify-center hover:bg-slate-700 active:scale-95"
          >
            <SettingsIcon size={26} />
          </button>
        </div>
      </header>

      {/* Modus-keuze: groot en simpel, ook in de auto */}
      <nav className="grid grid-cols-3 gap-2 mb-6" aria-label="Modus">
        {(Object.keys(MODE_LABELS) as Mode[]).map((m) => {
          const M = MODE_LABELS[m];
          const active = settings.mode === m;
          return (
            <button
              key={m}
              onClick={() => setMode(m)}
              aria-pressed={active}
              className={`h-16 rounded-2xl flex flex-col items-center justify-center gap-1 font-black text-xs uppercase tracking-wide transition-all active:scale-95 border ${
                active ? 'bg-orange-600 border-orange-400 text-white shadow-lg shadow-orange-600/30' : 'bg-slate-800/70 border-white/10 text-slate-300'}`}
            >
              <M.icon size={20} />
              {M.label}
            </button>
          );
        })}
      </nav>

      <main className="flex-grow grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8">
        <div className="lg:col-span-7 space-y-6">
          <section className="bg-slate-800/50 backdrop-blur-xl border border-white/10 p-8 rounded-[2.5rem] flex flex-col items-center justify-center text-center relative overflow-hidden min-h-[450px]">
            <div className={`absolute -inset-24 opacity-15 blur-[120px] transition-all duration-1000 ${currentTheme.bg}`} />

            <div className="mb-8 relative group">
              <div className={`absolute -inset-16 rounded-full blur-3xl transition-opacity duration-1000 ${isPlaying && !isSuppressed ? 'bg-emerald-600/10 opacity-100' : 'opacity-0'}`} />
              <img
                src="https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=500&h=500&fit=crop"
                alt="Radio"
                className={`w-48 h-48 lg:w-56 lg:h-56 rounded-[3rem] object-cover relative z-10 shadow-2xl transition-all duration-700 bg-slate-700 ${isPlaying && !isSuppressed ? 'scale-105 rotate-1 border-4 border-emerald-500/20' : 'scale-100 opacity-60 border-4 border-white/5'}`}
              />

              {isSuppressed && (
                <div className={`absolute -inset-6 bg-slate-900/95 rounded-[3rem] z-20 flex flex-col items-center justify-center backdrop-blur-md p-6 border-4 ${currentTheme.border} ${currentTheme.glow}`}>
                  <div className={`p-4 rounded-full mb-3 ${currentTheme.bg} bg-opacity-20`}>
                    <Icon size={44} className={currentTheme.text} />
                  </div>
                  <h3 className={`font-black text-3xl mb-1 tracking-tighter italic uppercase ${currentTheme.text}`}>{currentContent}</h3>
                  <p className="text-[10px] text-slate-400 mb-5 font-black tracking-[0.2em] uppercase">
                    {currentContent === SuppressionType.SCHEDULE ? 'Gedimd op tijd' : 'AI Gedimd'}
                  </p>
                  <button
                    onClick={handleManualOverride}
                    className="flex items-center gap-3 bg-white text-slate-900 px-8 py-5 rounded-2xl font-black text-sm hover:bg-slate-100 transition-all shadow-2xl active:scale-95 group/btn uppercase tracking-tight"
                  >
                    <RefreshCw size={18} className="group-hover/btn:rotate-180 transition-transform duration-500" />
                    Correctie: Muziek
                  </button>
                </div>
              )}

              {connectionStatus === 'error' && !isSuppressed && (
                <div className="absolute inset-0 bg-red-900/90 rounded-[3rem] z-20 flex flex-col items-center justify-center backdrop-blur-md p-6 border-4 border-red-500/50">
                  <WifiOff size={48} className="text-red-400 mb-4" />
                  <h3 className="font-black text-white text-xl uppercase italic">Netwerk Fout</h3>
                  <p className="text-[10px] text-red-200 mt-2 text-center leading-relaxed">AI niet bereikbaar. {settings.mode === 'hybrid' ? 'Tijdschema vangt op.' : ''}</p>
                </div>
              )}

              {!isSuppressed && isPlaying && connectionStatus !== 'error' && (
                <div className="absolute -bottom-4 left-1/2 -translate-x-1/2 bg-emerald-500 text-white px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest z-30 shadow-lg animate-bounce flex items-center gap-2 whitespace-nowrap">
                  <Volume2 size={12} /> Live Muziek
                </div>
              )}
            </div>

            <div className="relative z-10">
              <button
                onClick={togglePlay}
                disabled={isInitializing}
                aria-label={isPlaying ? 'Stop' : 'Start'}
                className={`w-32 h-32 rounded-full flex items-center justify-center transition-all active:scale-90 ${
                  isPlaying ? 'bg-slate-700 hover:bg-slate-600 text-white shadow-xl border border-white/5' : 'bg-orange-600 hover:bg-orange-500 text-white shadow-2xl shadow-orange-600/40'}`}
              >
                {isInitializing ? (
                  <div className="w-12 h-12 border-4 border-white/20 border-t-white rounded-full animate-spin" />
                ) : isPlaying ? (
                  <Pause size={56} fill="currentColor" />
                ) : (
                  <Play size={56} fill="currentColor" className="ml-2" />
                )}
              </button>
              <p className="mt-4 text-xs font-bold text-slate-500 uppercase tracking-[0.2em]">
                {!isPlaying ? 'KLAAR VOOR START'
                  : settings.mode === 'schedule' ? 'TIJDSCHEMA ACTIEF'
                    : isAnalysisWindowActive ? 'AI MONITORING FLOW' : 'MUZIEK GENOT (AI RUST)'}
              </p>
            </div>
          </section>

          <section className="bg-slate-900/40 border border-white/5 p-5 rounded-3xl flex items-start gap-4 min-h-24 overflow-hidden">
            <div className={`p-2 rounded-lg shrink-0 transition-colors ${isSuppressed ? currentTheme.bg + ' bg-opacity-20' : 'bg-blue-500/10'}`}>
              <MessageSquare size={20} className={isSuppressed ? currentTheme.text : 'text-blue-400'} />
            </div>
            <div className="flex-grow">
              <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest mb-1">AI Transcriptie</p>
              <p className="text-sm text-slate-300 italic line-clamp-2 leading-snug">
                {!isPlaying ? 'Start de radio voor analyse'
                  : settings.mode === 'schedule' ? 'AI staat uit: er wordt gedimd op vaste tijden.'
                    : night ? 'Muzieknacht: niet dimmen, AI in rust.'
                      : connectionStatus === 'hibernating' ? `AI in rust tot ${nextBlock ?? '—'}.`
                        : aiTranscription || 'AI luistert naar tunes en jingles...'}
              </p>
            </div>
          </section>

          {/* Verbruik en kosten */}
          <section className="bg-slate-900/40 border border-white/5 p-5 rounded-3xl flex items-center gap-4">
            <div className="p-2 rounded-lg shrink-0 bg-amber-500/10"><Euro size={20} className="text-amber-400" /></div>
            <div className="grid grid-cols-2 gap-4 flex-grow">
              <div>
                <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest mb-1">Vandaag naar Gemini</p>
                <p className="text-lg font-black">{Math.round(usage.todayMin)} min <span className="text-sm text-slate-400 font-semibold">≈ {eur(usage.todayEur)}</span></p>
              </div>
              <div>
                <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest mb-1">Deze maand</p>
                <p className="text-lg font-black">{Math.round(usage.monthMin)} min <span className="text-sm text-slate-400 font-semibold">≈ {eur(usage.monthEur)}</span></p>
              </div>
            </div>
          </section>
        </div>

        <div className="lg:col-span-5 h-full">
          <section className="bg-slate-900/60 border border-white/10 p-6 rounded-[2.5rem] flex flex-col h-full max-h-[590px] min-h-[300px] shadow-2xl">
            <div className="flex items-center justify-between mb-6 border-b border-white/10 pb-4">
              <div className="flex items-center gap-2 text-slate-300">
                <Zap size={18} className="text-orange-500" />
                <h3 className="font-bold uppercase text-[10px] tracking-[0.3em]">Activiteiten Log</h3>
              </div>
              <div className={`px-3 py-1 rounded-full text-[9px] font-black tracking-tighter ${isSuppressed ? currentTheme.bg + ' text-white animate-pulse' : 'bg-emerald-500/20 text-emerald-400'}`}>
                {isSuppressed ? currentContent.toUpperCase() : 'WAKEND'}
              </div>
            </div>
            <div className="flex-grow overflow-y-auto space-y-3 pr-2 custom-scrollbar">
              {logs.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-slate-700 space-y-4">
                  <p className="text-xs font-bold uppercase tracking-widest opacity-20 italic">Wachten op data...</p>
                </div>
              ) : (
                logs.map((log) => {
                  const logTheme = STATE_THEMES[log.type] || STATE_THEMES.system;
                  return (
                    <div key={log.id} className="text-xs bg-slate-800/40 p-4 rounded-2xl border border-white/5">
                      <div className="flex justify-between items-center mb-2">
                        <span className={`font-black px-2 py-0.5 rounded-md uppercase text-[8px] tracking-widest ${logTheme.bg} text-white shadow-sm`}>{log.type}</span>
                        <span className="text-slate-500 font-mono text-[9px]">{formatTime(log.timestamp)}</span>
                      </div>
                      <p className="text-slate-200 font-medium leading-relaxed">{log.message}</p>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
      </main>

      <footer className="mt-8 flex flex-col items-center gap-4 text-center text-slate-600 text-[9px] font-bold uppercase tracking-[0.4em]">
        <span className="opacity-40">AI SHIELD v6.0 • NPO Radio 2 • DJ SAFEGUARD</span>
        <button
          onClick={downloadDebugLog}
          className="flex items-center gap-2 px-3 py-1 bg-slate-800/50 hover:bg-slate-700/50 rounded-lg text-slate-500 hover:text-slate-300 transition-colors cursor-pointer"
          title="Download sessie analyse voor debugging"
        >
          <FileDown size={12} />
          <span>Download Debug Data</span>
        </button>
      </footer>

      {showSettings && <SettingsPanel settings={settings} onChange={setSettings} onClose={() => setShowSettings(false)} usage={usage} />}
    </div>
  );
};

export default App;

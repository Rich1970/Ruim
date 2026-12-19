// Eén Spotify-speler die blijft bestaan zolang je gekoppeld bent. Een vernieuwd token
// raakt de speler niet; valt hij toch weg, dan wordt hij opnieuw gemaakt.
export interface SdkPlayer {
  connect(): Promise<boolean>;
  disconnect(): void;
  pause(): Promise<void>;
  setVolume(v: number): Promise<void>;
  activateElement?(): Promise<void>;
  addListener(event: string, cb: (x: any) => void): void;
}

export interface PlayerDeps {
  createPlayer(): Promise<SdkPlayer>;
  api(path: string, init?: RequestInit): Promise<Response>;
  refreshToken(): Promise<unknown>;
  onChange(): void;
  fadeMs?: number;
  retryMs?: number;
  readyTimeoutMs?: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class SpotifyPlayer {
  ready = false;
  playing = false;
  error = '';
  private player: SdkPlayer | null = null;
  private device = '';
  private connecting: Promise<void> | null = null;
  private wanted = '';
  private loaded = '';
  private volume = 0;
  private running = false;
  private closed = false;
  private retry: ReturnType<typeof setTimeout> | undefined;

  constructor(private d: PlayerDeps) {}

  /** Aanroepen vanuit een tik op het scherm; telefoons staan anders geen geluid toe. */
  activate() { this.player?.activateElement?.().catch(() => {}); }

  connect(): Promise<void> {
    if (this.ready) return Promise.resolve();
    this.connecting ??= this.open().finally(() => { this.connecting = null; });
    return this.connecting;
  }

  close() {
    this.closed = true;
    clearTimeout(this.retry);
    this.drop();
    this.playing = false;
  }

  /** Afspeellijst die nu moet spelen, of '' voor stilte. */
  want(playlist: string) {
    if (playlist === this.wanted) return;
    this.wanted = playlist;
    clearTimeout(this.retry);
    void this.run();
  }

  private drop() {
    const p = this.player;
    this.player = null;
    this.ready = false;
    this.device = '';
    this.loaded = '';
    p?.disconnect();
  }

  private async open() {
    this.drop();
    const p = await this.d.createPlayer();
    if (this.closed) return p.disconnect();
    this.player = p;
    this.volume = 0;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Spotify-speler reageert niet')), this.d.readyTimeoutMs ?? 10_000);
      const fail = (message: string) => { clearTimeout(timer); reject(new Error(message)); };
      p.addListener('ready', ({ device_id }) => {
        if (this.player !== p) return;
        clearTimeout(timer);
        if (this.device !== device_id) this.loaded = '';
        this.device = device_id;
        this.ready = true;
        this.error = '';
        this.d.onChange();
        resolve();
      });
      p.addListener('not_ready', () => {
        if (this.player !== p) return;
        this.ready = false;
        this.playing = false;
        this.d.onChange();
        void this.run();
      });
      p.addListener('authentication_error', () => {
        if (this.player !== p) return;
        this.d.refreshToken().then(() => p.connect()).catch(() => fail('Spotify-inlog verlopen'));
      });
      p.addListener('account_error', () => fail('Spotify Premium is nodig'));
      p.addListener('initialization_error', () => fail('Deze browser ondersteunt de Spotify-speler niet'));
      p.addListener('autoplay_failed', () => {
        this.error = 'Stop en start de radio om Spotify geluid te geven';
        this.d.onChange();
      });
      p.connect().then(
        (ok) => { if (!ok) fail('Spotify-speler kan niet verbinden'); },
        () => fail('Spotify-speler kan niet verbinden'),
      );
    });
  }

  /** Brengt Spotify stap voor stap in de gewenste toestand; nooit twee opdrachten door elkaar. */
  private async run() {
    if (this.running) return;
    this.running = true;
    try {
      while (!this.closed) {
        const target = this.wanted;
        if (target && (!this.playing || !this.loaded.endsWith(target))) {
          await this.start(target);
          this.playing = true;
          this.error = '';
          this.d.onChange();
        } else if (target && this.volume < 1) {
          await this.fade(1);
        } else if (!target && this.playing) {
          await this.fade(0);
          if (this.wanted) continue;
          await this.player?.pause();
          this.playing = false;
          this.d.onChange();
        } else break;
      }
    } catch (e: any) {
      this.playing = false;
      this.error = e?.message || 'Spotify-fout';
      if (!this.closed) {
        this.d.onChange();
        if (this.wanted) this.retry = setTimeout(() => void this.run(), this.d.retryMs ?? 10_000);
      }
    } finally {
      this.running = false;
    }
  }

  private async start(playlist: string) {
    for (let attempt = 0; ; attempt++) {
      await this.connect();
      const q = `device_id=${this.device}`;
      const key = `${this.device}|${playlist}`;
      const fresh = this.loaded !== key;
      if (fresh) await this.d.api(`/me/player/shuffle?state=true&${q}`, { method: 'PUT' });
      const r = await this.d.api(`/me/player/play?${q}`, {
        method: 'PUT',
        ...(fresh && { body: JSON.stringify({ context_uri: playlist }), headers: { 'Content-Type': 'application/json' } }),
      });
      if (r.ok) {
        this.loaded = key;
        await sleep(Math.min(500, this.d.fadeMs ?? 500));
        await this.d.api(`/me/player/next?${q}`, { method: 'POST' });
        return;
      }
      if (attempt) throw new Error(`Spotify start niet (${r.status})`);
      this.drop(); // apparaat kwijt: nieuwe speler maken en nog één keer proberen
    }
  }

  private async fade(to: number) {
    const from = this.volume;
    const ms = this.d.fadeMs ?? 1000;
    for (let i = 1; i <= 20; i++) {
      this.volume = i === 20 ? to : from + ((to - from) * i) / 20;
      await this.player?.setVolume(this.volume);
      await sleep(ms / 20);
    }
  }
}

let sdk: Promise<any> | null = null;

export function loadSdk(): Promise<any> {
  const w = window as any;
  if (w.Spotify) return Promise.resolve(w.Spotify);
  sdk ??= new Promise((resolve, reject) => {
    w.onSpotifyWebPlaybackSDKReady = () => resolve(w.Spotify);
    const s = document.createElement('script');
    s.src = 'https://sdk.scdn.co/spotify-player.js';
    s.onerror = () => { sdk = null; s.remove(); reject(new Error('Spotify is niet bereikbaar')); };
    document.body.appendChild(s);
  });
  return sdk;
}

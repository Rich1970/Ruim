import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SpotifyPlayer } from './spotifyPlayer';

function setup() {
  const s = { made: 0, live: '', paused: 0, offline: false, listeners: {} as Record<string, (x: any) => void> };
  const p = new SpotifyPlayer({
    fadeMs: 0, retryMs: 5, readyTimeoutMs: 500, onChange() {}, refreshToken: async () => {},
    createPlayer: async () => {
      const id = `d${++s.made}`;
      const l: Record<string, (x: any) => void> = {};
      s.listeners = l;
      return {
        connect: async () => { s.live = id; setTimeout(() => l.ready({ device_id: id })); return true; },
        disconnect: () => { if (s.live === id) s.live = ''; },
        pause: async () => { s.paused++; },
        setVolume: async () => {},
        addListener: (e, cb) => { l[e] = cb; },
      };
    },
    api: async (path) => {
      const ok = !s.offline && !!s.live && path.includes(`device_id=${s.live}`);
      return new Response(null, { status: ok ? 204 : 404 });
    },
  });
  return { s, p };
}
const playing = (p: SpotifyPlayer, v: boolean) =>
  vi.waitFor(() => expect(p.playing).toBe(v), { timeout: 4000, interval: 2 });

describe('Spotify-speler', () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => { t = setup(); });

  it('start bij elke dimbeurt opnieuw, met dezelfde speler', async () => {
    for (let i = 0; i < 4; i++) {
      t.p.want('lijst'); await playing(t.p, true);
      t.p.want(''); await playing(t.p, false);
    }
    expect(t.s.made).toBe(1);
    expect(t.s.paused).toBe(4);
  });
  it('maakt een nieuwe speler als Spotify het apparaat niet meer kent', async () => {
    t.p.want('lijst'); await playing(t.p, true);
    t.p.want(''); await playing(t.p, false);
    t.s.live = '';
    t.p.want('lijst'); await playing(t.p, true);
    expect(t.s.made).toBe(2);
  });
  it('herstelt als de speler tijdens het dimmen wegvalt', async () => {
    t.p.want('lijst'); await playing(t.p, true);
    t.s.live = '';
    t.s.listeners.not_ready({});
    expect(t.p.playing).toBe(false);
    await playing(t.p, true);
  });
  it('meldt bij een storing niet dat Spotify speelt, en probeert opnieuw', async () => {
    t.s.offline = true;
    t.p.want('lijst');
    await vi.waitFor(() => expect(t.p.error).toContain('404'));
    expect(t.p.playing).toBe(false);
    t.s.offline = false;
    await playing(t.p, true);
  });
  it('eindigt stil als het dimmen tijdens het starten al voorbij is', async () => {
    t.p.want('lijst');
    t.p.want('');
    await vi.waitFor(() => expect(t.s.paused).toBe(1), { timeout: 4000 });
    expect(t.p.playing).toBe(false);
  });
});

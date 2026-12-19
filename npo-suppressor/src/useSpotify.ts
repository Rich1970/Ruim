import { useCallback, useEffect, useReducer, useState } from 'react';
import { finishLogin, getToken, isLoggedIn, logout, spotifyApi } from './lib/spotifyAuth';
import { loadSdk, SpotifyPlayer } from './lib/spotifyPlayer';

export interface Playlist { id: string; uri: string; name: string }

let login: Promise<string | null> | null = null; // de inlogcode is maar één keer bruikbaar

export function useSpotify(enabled: boolean) {
  const [loggedIn, setLoggedIn] = useState(isLoggedIn);
  const [loginError, setLoginError] = useState('');
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [player, setPlayer] = useState<SpotifyPlayer | null>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    login ??= finishLogin();
    login.then((e) => { setLoginError(e || ''); setLoggedIn(isLoggedIn()); });
  }, []);

  // Alleen afhankelijk van aan/uit en gekoppeld: een vernieuwd token laat de speler met rust.
  useEffect(() => {
    if (!enabled || !loggedIn) return;
    const p = new SpotifyPlayer({
      api: spotifyApi,
      refreshToken: async () => getToken(await getToken()),
      onChange: () => { redraw(); if (!isLoggedIn()) setLoggedIn(false); },
      createPlayer: async () => {
        const sdk = await loadSdk();
        return new sdk.Player({
          name: 'Radio 2 Dimmer',
          volume: 0,
          getOAuthToken: (cb: (t: string) => void) => { getToken().then(cb, () => {}); },
        });
      },
    });
    setPlayer(p);
    p.connect().catch((e) => { p.error = e.message; redraw(); });
    spotifyApi('/me/playlists?limit=50')
      .then((r) => r.json())
      .then((j) => setPlaylists((j.items || []).filter(Boolean)))
      .catch(() => setLoggedIn(isLoggedIn()));
    return () => { p.close(); setPlayer(null); };
  }, [enabled, loggedIn]);

  return {
    loggedIn, loginError, playlists, player,
    ready: !!player?.ready, playing: !!player?.playing, error: player?.error || '',
    disconnect: useCallback(() => { logout(); setLoggedIn(false); setPlaylists([]); }, []),
  };
}

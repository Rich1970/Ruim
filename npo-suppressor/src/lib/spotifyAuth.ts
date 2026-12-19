// Inloggen bij Spotify (PKCE, zonder geheim) en het token vers houden.
const KEY = 'r2_spotify_auth';
const PENDING = 'r2_spotify_pending';
const TOKEN_URL = 'https://accounts.spotify.com/api/token';
const SCOPE =
  'streaming user-read-email user-read-private user-read-playback-state user-modify-playback-state playlist-read-private playlist-read-collaborative';

interface Auth { access: string; refresh: string; expiresAt: number; clientId: string }

export const redirectUri = () => `${location.origin}/`;

function load(): Auth | null {
  try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; }
}

export const isLoggedIn = () => !!load();
export const logout = () => localStorage.removeItem(KEY);

const b64url = (b: Uint8Array) =>
  btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => b64url(crypto.getRandomValues(new Uint8Array(48)));

export async function startLogin(clientId: string) {
  const verifier = random();
  const state = random();
  localStorage.setItem(PENDING, JSON.stringify({ verifier, state, clientId }));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  location.assign(
    `https://accounts.spotify.com/authorize?${new URLSearchParams({
      client_id: clientId, response_type: 'code', redirect_uri: redirectUri(), scope: SCOPE, state,
      code_challenge_method: 'S256', code_challenge: b64url(new Uint8Array(hash)),
    })}`,
  );
}

function store(j: any, clientId: string, oldRefresh = ''): string {
  const a: Auth = {
    access: j.access_token, refresh: j.refresh_token || oldRefresh,
    expiresAt: Date.now() + (j.expires_in || 3600) * 1000, clientId,
  };
  localStorage.setItem(KEY, JSON.stringify(a));
  return a.access;
}

/** Verwerkt de terugkeer van Spotify. Geeft een foutmelding terug, of null. */
export async function finishLogin(): Promise<string | null> {
  const q = new URLSearchParams(location.search);
  const code = q.get('code');
  if (!code && !q.get('error')) return null;
  const pending = JSON.parse(localStorage.getItem(PENDING) || 'null');
  localStorage.removeItem(PENDING);
  history.replaceState(null, '', '/');
  if (!pending || pending.state !== q.get('state')) return 'Inloggen is verlopen. Probeer het opnieuw.';
  if (!code) return 'Inloggen bij Spotify is geannuleerd.';
  try {
    const r = await fetch(TOKEN_URL, {
      method: 'POST',
      body: new URLSearchParams({
        client_id: pending.clientId, grant_type: 'authorization_code', code,
        redirect_uri: redirectUri(), code_verifier: pending.verifier,
      }),
    });
    const j = await r.json();
    if (!r.ok || !j.access_token) return 'Inloggen mislukt. Controleer de Client ID en Redirect URI.';
    store(j, pending.clientId);
    return null;
  } catch {
    return 'Spotify is niet bereikbaar. Probeer het opnieuw.';
  }
}

let refreshing: Promise<string> | null = null;

/** Geeft een geldig token. Geef een geweigerd token mee om te vernieuwen. */
export async function getToken(rejected?: string): Promise<string> {
  const a = load();
  if (!a) throw new Error('Niet gekoppeld met Spotify');
  if (a.access !== rejected && a.expiresAt - 60_000 > Date.now()) return a.access;
  refreshing ??= (async () => {
    const r = await fetch(TOKEN_URL, {
      method: 'POST',
      body: new URLSearchParams({ client_id: a.clientId, grant_type: 'refresh_token', refresh_token: a.refresh }),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.access_token) return store(j, a.clientId, a.refresh);
    // Alleen uitloggen als Spotify de koppeling echt heeft ingetrokken, niet bij een storing.
    if (j.error === 'invalid_grant') logout();
    throw new Error('Spotify-inlog vernieuwen mislukt');
  })().finally(() => { refreshing = null; });
  return refreshing;
}

export async function spotifyApi(path: string, init: RequestInit = {}): Promise<Response> {
  const call = (t: string) =>
    fetch(`https://api.spotify.com/v1${path}`, { ...init, headers: { ...init.headers, Authorization: `Bearer ${t}` } });
  const token = await getToken();
  const r = await call(token);
  return r.status === 401 ? call(await getToken(token)) : r;
}

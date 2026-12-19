// Serverless functie: maakt een kortlevend Gemini Live-token aan.
// De echte API-sleutel (GEMINI_API_KEY) blijft op de server en komt nooit in de browser.
import { GoogleGenAI } from '@google/genai';
import { DEFAULT_MODEL, LIVE_CONFIG } from '../shared/ai-config.js';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

export async function POST(req: Request): Promise<Response> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return json({ error: 'GEMINI_API_KEY ontbreekt op de server.' }, 500);

  // Eenvoudige bescherming: alleen aanvragen vanaf de eigen site.
  const origin = req.headers.get('origin');
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
  if (origin && host && new URL(origin).host !== host) return json({ error: 'Niet toegestaan.' }, 403);

  const model = process.env.GEMINI_MODEL || DEFAULT_MODEL;
  const ai = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1beta' } });
  const now = Date.now();
  try {
    const token = await ai.authTokens.create({
      config: {
        uses: 1,
        expireTime: new Date(now + 30 * 60_000).toISOString(),
        newSessionExpireTime: new Date(now + 60_000).toISOString(),
        liveConnectConstraints: { model, config: LIVE_CONFIG },
      },
    });
    return json({ token: token.name, model });
  } catch (e: any) {
    return json({ error: `Token aanmaken mislukt: ${e?.message || e}` }, 502);
  }
}

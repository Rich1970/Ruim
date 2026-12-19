// Reserve-route voor de radiostream, voor als de browser de stream niet direct
// mag analyseren (CORS). Stuurt de stream door met de juiste CORS-header.
export const config = { runtime: 'edge' };
const STREAM_URL = 'https://icecast.omroep.nl/radio2-bb-mp3';

export default async function handler(): Promise<Response> {
  const upstream = await fetch(STREAM_URL, { headers: { 'Icy-MetaData': '0' } });
  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      'content-type': upstream.headers.get('content-type') || 'audio/mpeg',
      'access-control-allow-origin': '*',
      'cache-control': 'no-store',
    },
  });
}

/* Free Cloudflare Worker: add CORS to Kalshi's public markets API.
   Deploy (after `wrangler login` on a free Cloudflare account):
     cd workers/kalshi-proxy && npx wrangler deploy
   Then set window.TD_KALSHI_PROXY to the worker URL. */
const KALSHI = 'https://api.elections.kalshi.com';
const ALLOW = [
  'https://franklin782-coder.github.io',
  'http://localhost',
  'http://127.0.0.1'
];

function cors(origin) {
  const allow = ALLOW.some((a) => origin === a || origin.startsWith(a + ':')) ? origin : ALLOW[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Vary': 'Origin'
  };
}

export default {
  async fetch(request) {
    const origin = request.headers.get('Origin') || '';
    const headers = cors(origin);
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers });
    }
    if (request.method !== 'GET') {
      return new Response('method not allowed', { status: 405, headers });
    }
    const src = new URL(request.url);
    const dest = new URL('/trade-api/v2/markets', KALSHI);
    src.searchParams.forEach((v, k) => dest.searchParams.set(k, v));
    if (!dest.searchParams.has('limit')) dest.searchParams.set('limit', '50');
    const r = await fetch(dest.toString(), {
      headers: { Accept: 'application/json' }
    });
    const body = await r.arrayBuffer();
    const out = new Headers(headers);
    out.set('Content-Type', r.headers.get('Content-Type') || 'application/json');
    out.set('Cache-Control', 'no-store');
    return new Response(body, { status: r.status, headers: out });
  }
};

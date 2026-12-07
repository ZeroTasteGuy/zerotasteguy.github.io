import { Innertube } from 'youtubei.js/cf-worker';
import { videoFps } from './fps.js';

// Pages allowed to ask. Anything else gets no CORS header, so browsers block it.
const ORIGINS = ['https://maxd.ax', 'http://localhost:3000'];
const DAY = 86400;

let yt;

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin') || '';
    const cors = ORIGINS.includes(origin) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : { Vary: 'Origin' };
    const reply = (body, status, maxAge) => new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=' + maxAge, ...cors },
    });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'GET') return reply({ error: 'GET only' }, 405, 0);

    const id = new URL(request.url).searchParams.get('v') || '';
    if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return reply({ error: 'bad video id' }, 400, DAY);

    // A video's frame rate never changes, so answers are kept in Cloudflare's
    // cache for a day. Nothing is logged or stored anywhere else.
    const cache = caches.default;
    const key = new Request('https://ytfps.cache/' + id);
    const hit = await cache.match(key);
    if (hit) return reply(await hit.json(), 200, DAY);

    try {
      yt ??= await Innertube.create({ retrieve_player: false, generate_session_locally: true });
      const { fps, reason } = await videoFps(yt, id);
      if (!fps) return reply({ fps: 0, error: reason }, 502, 0);
      ctx.waitUntil(cache.put(key, new Response(JSON.stringify({ fps }), { headers: { 'Cache-Control': 'max-age=' + DAY } })));
      return reply({ fps }, 200, DAY);
    } catch (e) {
      yt = undefined;
      return reply({ fps: 0, error: 'youtube unavailable' }, 502, 0);
    }
  },
};

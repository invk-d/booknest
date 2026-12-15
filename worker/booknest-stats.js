// BookNest reading-time Worker (Cloudflare Workers, one file, no build step).
//
// Needs, in the Worker's Settings:
//   - a KV namespace bound as  STATS
//   - a secret named           WRITE_KEY  (any long random text; type the same text into BookNest)
//
// POST /log    BookNest sends { device, days: { "YYYY-MM-DD": seconds } } with
//              "Authorization: Bearer <WRITE_KEY>". Per device and day the larger value is kept,
//              so a repeated or retried send never counts twice.
// GET  /stats  Public, read-only: { updated, days: { "YYYY-MM-DD": seconds } } for the last
//              90 days, summed over devices. This is what the widget reads.

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
};
const DAY = /^\d{4}-\d{2}-\d{2}$/, DEVICE = /^[a-z0-9-]{6,40}$/;
const KEEP_DAYS = 400, SHOW_DAYS = 90;

const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...CORS, ...extra } });

// Compare in constant time, so the key can't be guessed one letter at a time.
function sameKey(a, b) {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    if (req.method === 'GET' && url.pathname === '/stats') {
      const stored = (await env.STATS.get('stats', { type: 'json' })) || { devices: {}, updated: null };
      const days = {};
      for (const d of Object.values(stored.devices)) for (const [k, v] of Object.entries(d)) days[k] = (days[k] || 0) + v;
      const recent = Object.keys(days).sort().slice(-SHOW_DAYS);
      return json({ updated: stored.updated, days: Object.fromEntries(recent.map(k => [k, days[k]])) }, 200,
        { 'Cache-Control': 'public, max-age=60' });
    }

    if (req.method === 'POST' && url.pathname === '/log') {
      const auth = req.headers.get('Authorization') || '';
      if (!env.WRITE_KEY || !sameKey(auth, 'Bearer ' + env.WRITE_KEY)) return json({ error: 'unauthorized' }, 401);
      const text = await req.text();
      if (text.length > 20000) return json({ error: 'too large' }, 413);
      let body;
      try { body = JSON.parse(text); } catch (e) { return json({ error: 'bad json' }, 400); }
      if (!DEVICE.test(body?.device || '') || typeof body.days !== 'object' || !body.days) return json({ error: 'bad shape' }, 400);

      const stored = (await env.STATS.get('stats', { type: 'json' })) || { devices: {}, updated: null };
      const mine = stored.devices[body.device] || {};
      for (const [k, v] of Object.entries(body.days)) {
        if (!DAY.test(k) || typeof v !== 'number' || !(v >= 0)) continue;
        mine[k] = Math.max(mine[k] || 0, Math.min(Math.round(v), 86400));
      }
      stored.devices[body.device] = Object.fromEntries(Object.keys(mine).sort().slice(-KEEP_DAYS).map(k => [k, mine[k]]));
      stored.updated = new Date().toISOString();
      await env.STATS.put('stats', JSON.stringify(stored));
      return json({ ok: true });
    }

    return json({ error: 'not found' }, 404);
  },
};

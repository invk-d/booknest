// Reading time: counted only while a book is open in the reader and on screen.
// If nothing happens for IDLE (no page turn, scroll, tap or key), counting stops at that
// point, so a phone left on a page doesn't keep adding time.
// Totals are kept per local day on this device and, if sync is set up in Settings,
// sent to the person's own Cloudflare Worker, which the BookNest widget reads.
// These keys don't start with "booknest." on purpose: backups copy every "booknest." key,
// and the write key must never end up in a backup file.
const TOTALS = 'bn-readtime', SYNC = 'bn-readsync', DEVICE = 'bn-device';
const IDLE = 5 * 60e3, KEEP_DAYS = 120, SEND_DAYS = 30, SYNC_EVERY = 2 * 60e3;

const read = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } };
const pad = n => String(n).padStart(2, '0');
export const dayOf = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

let open = false;     // a book is open in the reader
let last = null;      // time of the last activity while counting; null when paused
let lastSync = 0;

function add(totals, day, ms) { if (ms > 0) totals[day] = Math.round((totals[day] || 0) + ms / 1000); }

// Credit the time from `from` to `to`, split at midnight so each day gets its own share.
function credit(from, to) {
  if (!(to > from)) return;
  const totals = read(TOTALS, {});
  while (dayOf(from) !== dayOf(to)) {
    const mid = new Date(from); mid.setHours(24, 0, 0, 0);
    add(totals, dayOf(from), mid - from);
    from = +mid;
  }
  add(totals, dayOf(to), to - from);
  const keep = Object.keys(totals).sort().slice(-KEEP_DAYS);
  write(TOTALS, Object.fromEntries(keep.map(k => [k, totals[k]])));
}

// Count up to now (but no further than IDLE past the last activity).
function settle(now) {
  if (last == null) return;
  credit(last, Math.min(now, last + IDLE));
  last = now;
}

/** The reader opened a book. */
export function startReading() {
  open = true;
  last = document.hidden ? null : Date.now();
}

/** Something happened in the reader: a page turn, a scroll, a tap or a key. */
export function readingActivity() {
  if (!open || document.hidden) return;
  const now = Date.now();
  if (last == null) { last = now; return; }
  settle(now);
  if (now - lastSync > SYNC_EVERY) sync();
}

/** The reader closed. */
export function stopReading() {
  if (!open) return;
  settle(Date.now());
  open = false; last = null;
  sync(true);
}

// Leaving the app (Home Screen, another app, phone locked) pauses counting.
document.addEventListener('visibilitychange', () => {
  if (!open) return;
  if (document.hidden) { settle(Date.now()); last = null; sync(true); }
  else last = Date.now();
});

/** Seconds read today on this device, counting the session in progress. */
export function secondsToday() {
  const now = Date.now();
  let s = read(TOTALS, {})[dayOf(now)] || 0;
  if (last != null) s += Math.max(0, Math.min(now, last + IDLE) - Math.max(last, new Date(now).setHours(0, 0, 0, 0))) / 1000;
  return Math.round(s);
}

// ---------- sync ----------
export function syncSettings() { return read(SYNC, null); }
export function setSyncSettings(v) { if (v) write(SYNC, v); else localStorage.removeItem(SYNC); lastSync = 0; }

function deviceId() {
  let id = read(DEVICE, null);
  if (!id) { id = 'd-' + Math.random().toString(36).slice(2, 12) + Date.now().toString(36); write(DEVICE, id); }
  return id;
}

/** Send this device's last SEND_DAYS of totals. The Worker keeps the larger value per day,
 *  so sending the same totals twice, or after a failed try, is always safe. */
export async function sync(urgent = false) {
  const cfg = read(SYNC, null);
  if (!cfg?.url || !cfg?.key) return { ok: false, reason: 'off' };
  lastSync = Date.now();
  const totals = read(TOTALS, {});
  const days = Object.fromEntries(Object.keys(totals).sort().slice(-SEND_DAYS).map(k => [k, totals[k]]));
  try {
    const r = await fetch(cfg.url.replace(/\/+$/, '') + '/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + cfg.key },
      body: JSON.stringify({ device: deviceId(), days }),
      keepalive: urgent,
    });
    return { ok: r.ok, reason: r.ok ? '' : r.status === 401 ? 'key' : 'HTTP ' + r.status };
  } catch (e) {
    return { ok: false, reason: 'offline' };
  }
}

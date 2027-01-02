// Reads every source at its own pace, keeps the last good answer in memory, and merges them into one collection.
import {problem} from './types.js?v=1798870829';

/** One entry per id. The later one wins: sources correct their own entries. Newest first. */
export function merge(lists) {
  const by = new Map();
  for (const list of lists) for (const f of list) {
    const had = by.get(f.properties.id);
    if (!had || f.properties.timestamp >= had.properties.timestamp) by.set(f.properties.id, f);
  }
  return [...by.values()].sort((a, b) => b.properties.timestamp.localeCompare(a.properties.timestamp));
}

/**
 * @param {Object} o
 * @param {import('./types.js').Adapter[]} o.adapters
 * @param {(c: import('./types.js').IncidentCollection) => void} [o.onUpdate]  called after each source that answers or fails
 * @param {() => boolean} [o.awake]  false = nobody is looking, so nothing is read
 */
export function createFeed({adapters, onUpdate = () => {}, fetch = (...a) => globalThis.fetch(...a), now = Date.now, awake = () => !globalThis.document?.hidden}) {
  const S = new Map(adapters.map(a => [a.source, {a, features: [], okAt: 0, next: 0, fails: 0, error: '', busy: null}]));
  let timer = 0;

  async function pull(s) {
    const {a} = s;
    try {
      const all = a.normalize(await a.read({fetch, now: now()}), now());
      const good = all.filter(f => !problem(f));
      if (all.length && !good.length) throw new Error('its format changed: ' + problem(all[0]));
      if (good.length < all.length) console.warn(`${a.source}: ${all.length - good.length} entries left out, first: ${problem(all.find(problem))}`);
      Object.assign(s, {features: good, okAt: now(), next: now() + a.every, fails: 0, error: ''});
    } catch (e) {
      // wait longer after each failure in a row, up to 8 times the usual pace, or as long as the source asks
      const wait = Math.max(a.every * 2 ** Math.min(s.fails, 3), e.retryAfter || 0);
      Object.assign(s, {next: now() + wait, fails: s.fails + 1, error: e.message || String(e)});
      throw e;
    } finally { s.busy = null; onUpdate(collection()); }
  }

  /** Reads what is due. One source failing never holds back or stops another. */
  function refresh({force = false} = {}) {
    const due = [...S.values()].filter(s => s.busy || force || now() >= s.next);
    return Promise.allSettled(due.map(s => s.busy ||= pull(s)));
  }

  function collection() {
    const t = now(), sources = {}, lists = [];
    for (const [name, s] of S) {
      const live = t - s.okAt > s.a.dropAfter ? [] : s.features.filter(f => !f.until || Date.parse(f.until) > t);
      lists.push(live);
      sources[name] = {ok: !s.error && !!s.okAt, at: s.okAt ? new Date(s.okAt).toISOString() : null, count: live.length, credit: s.a.credit, ...(s.error && {error: s.error})};
    }
    return {type: 'FeatureCollection', features: merge(lists), sources};
  }

  const tick = () => { if (awake()) refresh(); };
  return {
    refresh, collection,
    start() { if (timer) return; timer = setInterval(tick, 15e3); globalThis.document?.addEventListener('visibilitychange', tick); tick(); },
    stop() { clearInterval(timer); timer = 0; globalThis.document?.removeEventListener('visibilitychange', tick); },
  };
}

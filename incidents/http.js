// Reading a source: a time limit, and errors that say what happened.
export class SourceError extends Error {
  constructor(message, retryAfter = 0) { super(message); this.retryAfter = retryAfter; }   // retryAfter in milliseconds
}

/** @param {'json'|'text'|'arrayBuffer'} as */
export async function get(fetch, url, as = 'json', {limit = 20e3, headers, cache = 'no-store'} = {}) {
  let r;
  try {
    r = await fetch(url, {headers, signal: AbortSignal.timeout(limit), cache, credentials: 'omit'});
    if (r.ok) return await r[as]();
  } catch (e) {
    throw new SourceError(e.name === 'TimeoutError' ? `no answer in ${limit / 1000} seconds` : e instanceof SyntaxError ? 'unreadable answer' : `could not be reached (${e.message})`);
  }
  const wait = Number(r.headers.get('retry-after'));
  throw new SourceError(r.status === 429 ? 'asked us to slow down' : `answered with error ${r.status}`, wait > 0 ? wait * 1000 : 0);
}

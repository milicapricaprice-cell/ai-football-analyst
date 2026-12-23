const BASE = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');

function withCacheBust(path) {
  const separator = path.includes('?') ? '&' : '?';
  return `${path}${separator}t=${Date.now()}`;
}

async function fetchJson(path) {
  try {
    const response = await fetch(withCacheBust(BASE + path.replace(/^\/+/, '')), {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } catch (error) {
    console.warn('fetchJson failed:', path, error?.message || error);
    return null;
  }
}

export function fetchMeta() {
  return fetchJson('data/meta.json');
}

export function fetchDay(date) {
  return fetchJson(`data/days/${date}.json`);
}

export function fetchAnalysis(fixtureId) {
  return fetchJson(`data/analyses/${fixtureId}.json`);
}

export function fetchTips() {
  return fetchJson('data/tips.json');
}

export function baseUrl() {
  return BASE;
}

export function dataUrl(path) {
  return BASE + path.replace(/^\/+/, '');
}

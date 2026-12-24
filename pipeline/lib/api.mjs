export class ApiError extends Error {}

export class BudgetExceededError extends Error {}

export class FootballApi {
  constructor(options) {
    this.apiKey = options.apiKey;
    this.headers = options.headers || (options.apiKey ? { 'x-apisports-key': options.apiKey } : {});
    this.baseUrl = (options.baseUrl || 'https://v3.football.api-sports.io').replace(/\/+$/, '');
    this.dailyBudget = options.dailyBudget ?? 96;
    this.minIntervalMs = options.minIntervalMs ?? 6500;
    this.state = options.state;
    this.now = options.now || new Date();
    this.fetchImpl = options.fetchImpl || fetch;
    this.lastRequestAt = 0;
    this.usedToday = this.state?.apiUsedToday ?? 0;
    this.apiDate = this.state?.apiDate ?? null;
    this.resetIfNewDay();
  }

  resetIfNewDay() {
    const today = this.now.toISOString().slice(0, 10);
    if (this.apiDate !== today) {
      this.apiDate = today;
      this.usedToday = 0;
    }
  }

  async request(path, params = {}) {
    if (!this.apiKey) throw new ApiError('API_FOOTBALL_KEY nije podešen.');
    this.resetIfNewDay();
    if (this.usedToday + 1 > this.dailyBudget) throw new BudgetExceededError('Dnevni budžet API poziva je potrošen.');
    const url = new URL(this.baseUrl + path);
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, value);
    });
    await this.throttle();
    let response;
    try {
      response = await this.fetchImpl(url.toString(), {
        headers: { ...this.headers, Accept: 'application/json' },
      });
    } catch (error) {
      this.usedToday += 1;
      throw new ApiError(`Mrežna greška: ${error?.message || error}`);
    }
    this.usedToday += 1;
    let json;
    try {
      json = await response.json();
    } catch {
      throw new ApiError(`Neispravan JSON odgovor (HTTP ${response.status}).`);
    }
    if (!response.ok) {
      throw new ApiError(`HTTP ${response.status}: ${json?.message || 'nepoznata greška'}`);
    }
    if (json?.errors && (Array.isArray(json.errors) ? json.errors.length > 0 : Object.keys(json.errors).length > 0)) {
      throw new ApiError(`API greška: ${JSON.stringify(json.errors)}`);
    }
    return json;
  }

  async throttle() {
    const now = Date.now();
    const wait = this.minIntervalMs - (now - this.lastRequestAt);
    if (wait > 0) await sleep(wait);
    this.lastRequestAt = Date.now();
  }

  toJSON() {
    return { apiDate: this.apiDate, apiUsedToday: this.usedToday };
  }
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function apiDateKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

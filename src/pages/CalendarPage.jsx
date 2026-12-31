import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Search, Filter, Zap, TrendingUp, Clock, KeyRound, ArrowLeftRight } from 'lucide-react';
import { fetchMeta, fetchDay, fetchTips } from '../lib/api.js';
import { BELGRADE_TZ, addDaysKey, dateLabelSr, weekdayLongSr, todayKeyInBelgrade, formatPct, dayKeyInBelgrade, timeSr } from '../lib/format.js';
import { counterForTip } from '../lib/tips.js';
import FixtureCard from '../components/FixtureCard.jsx';
import EmptyState from '../components/EmptyState.jsx';
import TeamLogo from '../components/TeamLogo.jsx';

const FILTERS = [
  { key: 'sve', label: 'Sve' },
  { key: 'srbija', label: 'Srbija' },
  { key: 'top', label: 'Top lige' },
  { key: 'ostalo', label: 'Ostalo' },
];

export default function CalendarPage({ route, go, meta: metaProp }) {
  const initialDate = route.params?.date || todayKeyInBelgrade();
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [meta, setMeta] = useState(metaProp || null);
  const [day, setDay] = useState(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('sve');
  const [onlyAnalyzed, setOnlyAnalyzed] = useState(false);
  const [query, setQuery] = useState('');
  const [tipsData, setTipsData] = useState(null);

  useEffect(() => {
    let cancelled = false;
    fetchTips().then((d) => { if (!cancelled) setTipsData(d); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (route.params?.date && route.params.date !== selectedDate) setSelectedDate(route.params.date);
  }, [route.params?.date]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (metaProp ? Promise.resolve(metaProp) : fetchMeta()).then((m) => {
      if (cancelled) return;
      setMeta(m);
      return fetchDay(selectedDate);
    }).then((d) => {
      if (cancelled) return;
      setDay(d);
      setLoading(false);
    }).catch(() => {
      if (cancelled) return;
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [selectedDate, metaProp]);

  useEffect(() => {
    if (selectedDate) window.location.hash = selectedDate === todayKeyInBelgrade() ? '#/' : `#/dan/${selectedDate}`;
  }, [selectedDate]);

  const planUnavailableDates = meta?.unavailableDates || [];
  const isPlanUnavailable = planUnavailableDates.includes(selectedDate);

  const availableDates = useMemo(() => {
    const dates = [...(meta?.availableDates || []), ...(meta?.unavailableDates || [])].sort();
    if (!dates.includes(selectedDate)) dates.push(selectedDate);
    return [...new Set(dates)].sort();
  }, [meta, selectedDate]);

  const fixtures = day?.fixtures || [];
  const analysesById = useMemo(() => {
    const map = new Map();
    (day?.analyses || []).forEach((a) => map.set(a.fixtureId, a));
    return map;
  }, [day]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return fixtures.filter((f) => {
      if (filter !== 'sve') {
        const g = f.group || 'ostalo';
        if (filter === 'srbija' && g !== 'srbija') return false;
        if (filter === 'top' && g !== 'top') return false;
        if (filter === 'ostalo' && g !== 'ostalo') return false;
      }
      if (onlyAnalyzed && f.analysisStatus !== 'ready') return false;
      if (q) {
        const hay = `${f.teams?.home?.name || ''} ${f.teams?.away?.name || ''} ${f.league?.name || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [fixtures, filter, onlyAnalyzed, query]);

  const groupedCounts = useMemo(() => {
    const counts = { sve: fixtures.length, srbija: 0, top: 0, ostalo: 0 };
    fixtures.forEach((f) => {
      const g = f.group || 'ostalo';
      if (g === 'srbija') counts.srbija += 1;
      else if (g === 'top') counts.top += 1;
      else counts.ostalo += 1;
    });
    return counts;
  }, [fixtures]);

  const topSignals = useMemo(() => {
    return fixtures
      .filter((f) => f.analysisStatus === 'ready')
      .map((f) => ({ fixture: f, analysis: analysesById.get(f.id) }))
      .filter((x) => x.analysis?.probabilities?.over3 !== undefined)
      .sort((a, b) => (b.analysis.probabilities.over3 || 0) - (a.analysis.probabilities.over3 || 0))
      .slice(0, 3);
  }, [fixtures, analysesById]);

  const dailyTips = useMemo(() => {
    const all = (tipsData?.tips || []).filter((t) => t.kickoff && dayKeyInBelgrade(t.kickoff));
    let list = all.filter((t) => dayKeyInBelgrade(t.kickoff) === selectedDate);
    let shownDate = selectedDate;
    if (list.length === 0 && all.length > 0) {
      const dates = [...new Set(all.map((t) => dayKeyInBelgrade(t.kickoff)))].sort();
      const next = dates.find((d) => d >= selectedDate) || dates[dates.length - 1];
      if (next) {
        shownDate = next;
        list = all.filter((t) => dayKeyInBelgrade(t.kickoff) === next);
      }
    }
    const byFixture = new Map();
    for (const tip of list) {
      const id = String(tip.fixtureId);
      if (!byFixture.has(id)) byFixture.set(id, []);
      byFixture.get(id).push(tip);
    }
    const items = [];
    for (const [fixtureId, group] of byFixture) {
      const main = [...group].sort((a, b) => (b.probability || 0) - (a.probability || 0))[0];
      items.push({
        fixtureId,
        dateKey: dayKeyInBelgrade(main.kickoff),
        kickoff: main.kickoff,
        home: main.home,
        away: main.away,
        league: main.league,
        tip: main,
        counter: counterForTip(main),
      });
    }
    items.sort((a, b) => new Date(a.kickoff).getTime() - new Date(b.kickoff).getTime());
    return { items, shownDate };
  }, [tipsData, selectedDate]);

  const analyzedCount = fixtures.filter((f) => f.analysisStatus === 'ready').length;
  const isToday = selectedDate === todayKeyInBelgrade();

  return (
    <div className="page page--calendar">
      {!isPlanUnavailable && (
      <section className="hero-card">
        <div className="hero-card__content">
          <div className="hero-eyebrow">
            <span className="live-dot" aria-hidden="true" />
            <span>{meta?.configured ? 'Sistem aktivan' : meta ? 'API ključ nije podešen' : 'Provera sistema'}</span>
            <span className="free-pill free-pill--soft">Besplatno</span>
          </div>
          <h1 className="hero-title">
            <span className="hero-title__accent">AI</span> FOOTBALL ANALYST
          </h1>
          <p className="hero-subtitle">
            Automatska analiza utakmica iz stvarnih podataka. Kalendar, formula za 3+, predlozi tipova i praćenje uspešnosti — bez ručnog unosa.
          </p>
          <div className="hero-stats">
            <div className="hero-stat">
              <span className="hero-stat__value">{loading ? '—' : fixtures.length}</span>
              <span className="hero-stat__label">Utakmica</span>
            </div>
            <div className="hero-stat">
              <span className="hero-stat__value">{loading ? '—' : analyzedCount}</span>
              <span className="hero-stat__label">Analiza spremno</span>
            </div>
            <div className="hero-stat">
              <span className="hero-stat__value">{meta?.analysisDailyCap ? `${meta.analyzedToday || 0}/${meta.analysisDailyCap}` : '—'}</span>
              <span className="hero-stat__label">Dnevni limit</span>
            </div>
            <div className="hero-stat">
              <span className="hero-stat__value">{meta?.updatedAt ? new Date(meta.updatedAt).toLocaleTimeString('sr-Latn-RS', { timeZone: BELGRADE_TZ, hour: '2-digit', minute: '2-digit' }) : '—'}</span>
              <span className="hero-stat__label">Ažurirano</span>
            </div>
          </div>
          <div className="hero-budget">
            <div className="hero-budget__bar">
              <div style={{ width: `${Math.min(100, ((meta?.apiUsedToday || 0) / (meta?.apiDailyBudget || 96)) * 100)}%` }} />
            </div>
            <span>Dnevni budžet poziva: {meta?.apiUsedToday || 0}/{meta?.apiDailyBudget || 96}</span>
          </div>
        </div>
        <div className="hero-card__art" aria-hidden="true">
          <svg viewBox="0 0 220 220" width="220" height="220">
            <defs>
              <linearGradient id="pitchGrad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#c8f560" stopOpacity="0.9" />
                <stop offset="1" stopColor="#2dd4bf" stopOpacity="0.2" />
              </linearGradient>
            </defs>
            <circle cx="110" cy="110" r="100" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
            <circle cx="110" cy="110" r="42" fill="none" stroke="rgba(200,245,96,0.25)" strokeWidth="1.5" />
            <line x1="10" y1="110" x2="210" y2="110" stroke="rgba(200,245,96,0.18)" strokeWidth="1.5" />
            <rect x="20" y="60" width="40" height="100" fill="none" stroke="rgba(200,245,96,0.18)" strokeWidth="1.5" rx="4" />
            <rect x="160" y="60" width="40" height="100" fill="none" stroke="rgba(200,245,96,0.18)" strokeWidth="1.5" rx="4" />
            <circle cx="110" cy="110" r="4" fill="url(#pitchGrad)" />
            <circle cx="55" cy="80" r="3" fill="#2dd4bf" opacity="0.7" />
            <circle cx="165" cy="140" r="3" fill="#c8f560" opacity="0.7" />
            <circle cx="90" cy="150" r="2.5" fill="#ffb545" opacity="0.8" />
          </svg>
        </div>
      </section>
      )}

      {meta && meta.configured === false && (
        <section className="message-card message-card--limit" role="status">
          <div className="message-card__icon"><KeyRound size={34} /></div>
          <h2>API ključ nije podešen</h2>
          <p>Sajt je objavljen, ali automatski podaci još ne stižu. Sistem čeka ključ API-Footballa u tajni <code>API_FOOTBALL_KEY</code> na GitHubu.</p>
          <p className="message-card__note">Kada ključ bude sačuvan, prvo ažuriranje se pokreće automatski. Do tada su kalendar, analize i uspešnost prazni.</p>
        </section>
      )}

      <section className="date-strip-wrap">
        <div className="date-strip" role="tablist" aria-label="Izbor datuma">
          {availableDates.map((d) => (
            <button
              key={d}
              role="tab"
              aria-selected={d === selectedDate}
              className={d === selectedDate ? 'date-chip is-active' : 'date-chip'}
              onClick={() => setSelectedDate(d)}
            >
              <span className="date-chip__day">{dateLabelSr(d, 'relative')}</span>
              <span className="date-chip__date">{new Date(`${d}T12:00:00Z`).toLocaleDateString('sr-Latn-RS', { day: '2-digit', month: 'short' })}</span>
            </button>
          ))}
        </div>
      </section>

      {!isPlanUnavailable && (
      <section className="toolbar">
        <div className="toolbar__left">
          <div className="filter-chips">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                className={filter === f.key ? 'filter-chip is-active' : 'filter-chip'}
                onClick={() => setFilter(f.key)}
              >
                {f.label}
                <span className="filter-chip__count">{groupedCounts[f.key]}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="toolbar__right">
          <label className="toggle">
            <input type="checkbox" checked={onlyAnalyzed} onChange={(e) => setOnlyAnalyzed(e.target.checked)} />
            <span>Samo analize</span>
          </label>
          <div className="search-box">
            <Search size={16} />
            <input
              type="search"
              placeholder="Pretraži tim ili ligu..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Pretraga utakmica"
            />
          </div>
        </div>
      </section>
      )}

      {topSignals.length > 0 && (
        <section className="signal-strip">
          <div className="section-heading">
            <div>
              <h2>Najjači 3+ signali</h2>
              <p>Utakmice sa najvećom verovatnoćom za 3+ gola po „Mojoj formuli za 3+“.</p>
            </div>
          </div>
          <div className="signal-strip__list">
            {topSignals.map(({ fixture, analysis }) => (
              <a key={fixture.id} className="signal-card" href={`#/utakmica/${selectedDate}/${fixture.id}`}>
                <div className="signal-card__teams">
                  <TeamLogo src={fixture.teams?.home?.logo} name={fixture.teams?.home?.name} size={26} />
                  <span>{fixture.teams?.home?.name}</span>
                  <span className="vs">vs</span>
                  <span>{fixture.teams?.away?.name}</span>
                  <TeamLogo src={fixture.teams?.away?.logo} name={fixture.teams?.away?.name} size={26} />
                </div>
                <div className="signal-card__meter">
                  <div className="signal-ring" style={{ '--value': (analysis.probabilities.over3 * 100).toFixed(0) }}>
                    <span>{formatPct(analysis.probabilities.over3, 0)}</span>
                  </div>
                  <div>
                    <strong>{fixture.league?.name}</strong>
                    <small>{analysis.prediction?.flow?.favoriteLabel || 'Formula za 3+'}</small>
                  </div>
                </div>
              </a>
            ))}
          </div>
        </section>
      )}

      {dailyTips.items.length > 0 && (
        <section className="daily-tips">
          <div className="section-heading">
            <div>
              <h2><ArrowLeftRight size={18} /> Dnevni tipovi — TIP i KONTRA TIP</h2>
              <p>
                {dailyTips.shownDate === selectedDate ? '' : `Tipovi za ${dateLabelSr(dailyTips.shownDate, 'short')}. `}
                Svaki tip je označen pre početka meča. Ishodi se unose automatski iz stvarnih rezultata.
              </p>
            </div>
            <div className="section-heading__meta">
              <span className="analysis-badge analysis-badge--ready"><Zap size={13} /> {dailyTips.items.length} tipova</span>
            </div>
          </div>
          <div className="daily-tips__board">
            <div className="daily-tips__col">
              <div className="daily-tips__head daily-tips__head--tip">TIP</div>
              <div className="daily-tips__scroll" tabIndex={0} aria-label="Lista TIP predloga">
                {dailyTips.items.map((item) => (
                  <DailyTipCard key={`tip-${item.fixtureId}`} item={item} side="tip" dateKey={item.dateKey} />
                ))}
              </div>
            </div>
            <div className="daily-tips__col">
              <div className="daily-tips__head daily-tips__head--counter">KONTRA TIP</div>
              <div className="daily-tips__scroll" tabIndex={0} aria-label="Lista KONTRA TIP predloga">
                {dailyTips.items.map((item) => (
                  <DailyTipCard key={`counter-${item.fixtureId}`} item={item} side="counter" dateKey={item.dateKey} />
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      <section className="match-list-section">
        <div className="section-heading">
          <div>
            <h2>{weekdayLongSr(selectedDate)}</h2>
            <p>
              {loading ? 'Učitavanje utakmica...' : isPlanUnavailable ? 'Ovaj dan nije pokriven besplatnim planom.' : `${filtered.length} od ${fixtures.length} utakmica u izboru`}
              {isToday && ' · danas'}
            </p>
          </div>
          {!isPlanUnavailable && (
          <div className="section-heading__meta">
            <span className="analysis-badge analysis-badge--ready"><Zap size={13} /> {analyzedCount} analiza</span>
          </div>
          )}
        </div>

        {loading && (
          <div className="skeleton-list">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="skeleton-card" />
            ))}
          </div>
        )}

        {!loading && isPlanUnavailable && (
          <section className="message-card message-card--limit" role="status">
            <div className="message-card__icon"><CalendarDays size={34} /></div>
            <h2>Nije dostupno na besplatnom planu</h2>
            <p>Besplatan plan API-Footballa ne pokriva ovaj datum. Podaci za ovaj dan nisu dostupni.</p>
          </section>
        )}

        {!loading && !isPlanUnavailable && filtered.length === 0 && (
          <EmptyState
            icon={<CalendarDays size={42} />}
            title={fixtures.length === 0 ? 'Nema utakmica za ovaj dan' : 'Nema utakmica za ovaj filter'}
            text={
              fixtures.length === 0
                ? meta && meta.configured === false
                  ? 'API ključ još nije podešen, pa automatski podaci nisu stigli. Utakmice se pojavljuju posle prvog ažuriranja.'
                  : 'Još nema podataka za izabrani dan. Utakmice se pojavljuju nakon prvog automatskog ažuriranja.'
                : 'Promenite filter ili pretragu da biste videli više utakmica.'
            }
          />
        )}

        {!loading && filtered.length > 0 && (
          <div className="fixture-grid">
            {filtered.map((fixture) => (
              <FixtureCard
                key={fixture.id}
                fixture={fixture}
                dateKey={selectedDate}
                analysis={analysesById.get(fixture.id)}
              />
            ))}
          </div>
        )}
      </section>

      <section className="info-strip">
        <div className="info-card">
          <h3>Kako radi</h3>
          <p>API-Football daje raspored i rezultate za tekuće dane. Football-Data.org daje podatke za analizu kada je ključ aktivan, a open-matchday popunjava raspored. Sistem računa formu, verovatnoće i automatski prati uspešnost.</p>
        </div>
        <div className="info-card">
          <h3>Formula za 3+</h3>
          <p>Domaćin kod kuće + gost u gostu → λH i λA → Poasonova procena za 3+ i GG. Bez nagađanja, sve je vidljivo u metodologiji.</p>
        </div>
        <div className="info-card">
          <h3>Limiti besplatne verzije</h3>
          <p>Besplatan plan API-Footballa dozvoljava oko 100 poziva dnevno i pristup samo datumima oko današnjeg dana. Zato sve utakmice nemaju detaljnu analizu. Utakmice bez analize ostaju u rasporedu sa pravim rezultatom.</p>
        </div>
      </section>
    </div>
  );
}

function DailyTipCard({ item, side, dateKey }) {
  const data = side === 'tip' ? item.tip : item.counter;
  if (!data) return null;
  const status = data.status || 'pending';
  const isTip = side === 'tip';
  return (
    <a className={isTip ? 'daily-tip-card daily-tip-card--tip' : 'daily-tip-card daily-tip-card--counter'} href={`#/utakmica/${dateKey}/${item.fixtureId}`}>
      <div className="daily-tip-card__top">
        <span className="daily-tip-card__league">{item.league}</span>
        <span className="daily-tip-card__time"><Clock size={11} /> {timeSr(item.kickoff)}</span>
      </div>
      <div className="daily-tip-card__match">{item.home} — {item.away}</div>
      <div className="daily-tip-card__selection">{data.selection}</div>
      <div className="daily-tip-card__meta">
        <span className="daily-tip-card__prob">{formatPct(data.probability, 0)}</span>
        {status === 'won' && <span className="outcome-chip outcome-won">Pogodak</span>}
        {status === 'lost' && <span className="outcome-chip outcome-lost">Promašaj</span>}
        {status === 'void' && <span className="outcome-chip outcome-void">Nevažeće</span>}
        {(status === 'pending' || !status) && <span className="outcome-chip outcome-pending">Čeka</span>}
      </div>
      {data.result && (status === 'won' || status === 'lost') && (
        <div className="daily-tip-card__result">Rezultat 90': {data.result.home90}:{data.result.away90}</div>
      )}
      <div className="daily-tip-card__label">{data.label}</div>
    </a>
  );
}

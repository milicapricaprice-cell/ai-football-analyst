import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Clock, Zap, BarChart3, Target, Shield, Activity, Info, CheckCircle2, XCircle, MinusCircle, TrendingUp } from 'lucide-react';
import { fetchDay, fetchAnalysis } from '../lib/api.js';
import {
  dateLabelSr,
  weekdayLongSr,
  timeSr,
  formatPct,
  formatNumber,
  confidenceLabel,
  confidenceClass,
  statusLabel,
  statusClass,
  sanitizeText,
} from '../lib/format.js';
import TeamLogo from '../components/TeamLogo.jsx';
import ProbabilityBar from '../components/ProbabilityBar.jsx';
import ConfidenceBadge from '../components/ConfidenceBadge.jsx';
import EmptyState from '../components/EmptyState.jsx';

function Section({ title, icon, children, aside }) {
  return (
    <section className="detail-section">
      <div className="detail-section__head">
        <div className="detail-section__title">
          {icon}
          <h2>{title}</h2>
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

function kv(label, value, note) {
  return (
    <div className="kv-row">
      <span className="kv-label">{label}</span>
      <span className="kv-value">{value}</span>
      {note && <span className="kv-note">{note}</span>}
    </div>
  );
}

export default function MatchPage({ route, go, meta }) {
  const { date, id } = route.params || {};
  const fixtureId = Number(id);
  const dateKey = date || '';
  const [day, setDay] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setDay(null);
    setAnalysis(null);
    Promise.all([dateKey ? fetchDay(dateKey) : Promise.resolve(null), fetchAnalysis(fixtureId)])
      .then(([d, a]) => {
        if (cancelled) return;
        setDay(d);
        setAnalysis(a);
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, [dateKey, fixtureId]);

  const fixture = useMemo(() => (day?.fixtures || []).find((f) => Number(f.id) === fixtureId) || null, [day, fixtureId]);
  const home = fixture?.teams?.home || {};
  const away = fixture?.teams?.away || {};
  const league = fixture?.league || {};
  const status = fixture?.status?.short || 'NS';
  const isFinished = ['FT', 'AET', 'PEN', 'AWD', 'WO'].includes(status);
  const isLive = ['1H', 'HT', '2H', 'ET', 'BT', 'P', 'LIVE'].includes(status);

  const probabilities = analysis?.probabilities || {};
  const prediction = analysis?.prediction || {};
  const deep = analysis?.deep || {};
  const formula = analysis?.formula || {};
  const inputs = analysis?.inputs || {};
  const tips = analysis?.tips || [];

  const homeForm = inputs.homeForm || null;
  const awayForm = inputs.awayForm || null;
  const h2h = inputs.h2h || null;
  const odds = inputs.odds || null;
  const injuries = inputs.injuries || null;
  const availability = inputs.availability || null;

  const scoreDisplay = isLive || isFinished
    ? `${fixture?.goals?.home ?? 0} : ${fixture?.goals?.away ?? 0}`
    : timeSr(fixture?.date);

  if (loading) {
    return (
      <div className="page page--match">
        <button className="back-btn" onClick={() => go('calendar', { date: dateKey })}><ArrowLeft size={18} /> Nazad</button>
        <div className="skeleton-list">
          <div className="skeleton-card" />
          <div className="skeleton-card" />
          <div className="skeleton-card" />
        </div>
      </div>
    );
  }

  if (!fixture) {
    return (
      <div className="page page--match">
        <button className="back-btn" onClick={() => go('calendar', { date: dateKey })}><ArrowLeft size={18} /> Nazad</button>
        <EmptyState
          icon={<Zap size={42} />}
          title="Utakmica nije pronađena"
          text="Podaci za ovu utakmicu još nisu dostupni ili je ID neispravan. Pokušajte ponovo nakon ažuriranja."
        />
      </div>
    );
  }

  return (
    <div className="page page--match">
      <button className="back-btn" onClick={() => go('calendar', { date: dateKey })}>
        <ArrowLeft size={18} /> Nazad na kalendar
      </button>

      <section className="match-hero">
        <div className="match-hero__league">
          {league.logo && <img src={league.logo} alt="" loading="lazy" referrerPolicy="no-referrer" />}
          <span>{sanitizeText(league.name)}</span>
          {league.country && <small>{sanitizeText(league.country)}</small>}
          {league.round && <small>· {sanitizeText(league.round)}</small>}
        </div>
        <div className="match-hero__teams">
          <div className="match-team">
            <TeamLogo src={home.logo} name={home.name} size={62} />
            <h1>{sanitizeText(home.name)}</h1>
            <span className="match-team__meta">Domaćin</span>
          </div>
          <div className="match-score-block">
            <span className="match-score">{scoreDisplay}</span>
            <span className={`status-pill ${statusClass(status)}`}>{statusLabel(status)}</span>
            <span className="match-kickoff">{weekdayLongSr(dateKey)} · {timeSr(fixture.date)}</span>
          </div>
          <div className="match-team match-team--away">
            <TeamLogo src={away.logo} name={away.name} size={62} />
            <h1>{sanitizeText(away.name)}</h1>
            <span className="match-team__meta">Gost</span>
          </div>
        </div>
        {isFinished && fixture.score?.fulltime?.home !== null && (
          <div className="match-ht">Poluvreme: {fixture.score?.halftime?.home ?? '—'}:{fixture.score?.halftime?.away ?? '—'}</div>
        )}
      </section>

      {/* Analysis status banner */}
      {!analysis && (
        <div className="info-banner">
          <Info size={18} />
          <div>
            <strong>Analiza nije dostupna</strong>
            <p>
              {fixture.analysisStatus === 'limit'
                ? 'Dnevni limit analiza je iscrpljen. Utakmica ostaje klikabilna, ali bez automatske analize.'
                : fixture.analysisStatus === 'upcoming'
                ? 'Analiza se pokreće na dan utakmice.'
                : fixture.analysisStatus === 'insufficient'
                ? 'Nedovoljno stvarnih podataka za pouzdanu analizu.'
                : 'Ova utakmica nije uključena u automatsku analizu.'}
            </p>
          </div>
        </div>
      )}

      {analysis && (
        <>
          <Section title="Verovatnoće“ i očekivani golovi" icon={<Target size={18} />}>
            <div className="prob-grid">
              <div className="prob-card">
                <div className="prob-card__label">λ Domaćin</div>
                <div className="prob-card__value">{formatNumber(formula.lambdaHome, 3)}</div>
                <div className="prob-card__note">Dati golovi domaćina kod kuće + primljeni gosta u gostu</div>
              </div>
              <div className="prob-card">
                <div className="prob-card__label">λ Gost</div>
                <div className="prob-card__value">{formatNumber(formula.lambdaAway, 3)}</div>
                <div className="prob-card__note">Dati golovi gosta u gostu + primljeni domaćina kod kuće</div>
              </div>
              <div className="prob-card">
                <div className="prob-card__label">λ Ukupno</div>
                <div className="prob-card__value">{formatNumber(formula.lambdaTotal, 3)}</div>
                <div className="prob-card__note">λH + λA</div>
              </div>
            </div>
            <div className="prob-bars">
              <ProbabilityBar value={probabilities.homeWin} label="Pobeda domaćina (1)" tone="home" />
              <ProbabilityBar value={probabilities.draw} label="Nerešeno (X)" tone="neutral" />
              <ProbabilityBar value={probabilities.awayWin} label="Pobeda gosta (2)" tone="away" />
              <ProbabilityBar value={probabilities.over25} label="Preko 2.5 gola" tone="accent" />
              <ProbabilityBar value={probabilities.over3} label="Preko 3.5 gola (3+)" tone="accent" />
              <ProbabilityBar value={probabilities.gg} label="GG (oba daju gol)" tone="accent" />
              <ProbabilityBar value={probabilities.under25} label="Ispod 2.5 gola" tone="muted" />
            </div>
            <div className="prob-extras">
              <div className="prob-extra">
                <span className="prob-extra__label">P(0-1 gol)</span>
                <span className="prob-extra__value">{formatPct(probabilities.under15, 1)}</span>
              </div>
              <div className="prob-extra">
                <span className="prob-extra__label">P(2-3 gola)</span>
                <span className="prob-extra__value">{formatPct(probabilities.twoToThree, 1)}</span>
              </div>
              <div className="prob-extra">
                <span className="prob-extra__label">P(4+ gola)</span>
                <span className="prob-extra__value">{formatPct(probabilities.over35, 1)}</span>
              </div>
            </div>
          </Section>

          <Section title="Moja formula za 3+" icon={<Zap size={18} />} aside={<ConfidenceBadge level={prediction.confidence} />}>
            <div className="formula-box">
              <div className="formula-box__headline">
                <span className="formula-box__score">{formatPct(probabilities.over3, 1)}</span>
                <span className="formula-box__label">verovatnoća za 3+ gola</span>
              </div>
              <p className="formula-box__text">
                {prediction?.summary || 'Verovatnoća se računa iz λH i λA Poasonovom raspodelom.'}
              </p>
              <div className="formula-box__inputs">
                {kv('λH (domaćin)', formatNumber(formula.lambdaHome, 3))}
                {kv('λA (gost)', formatNumber(formula.lambdaAway, 3))}
                {kv('P(3+)', formatPct(probabilities.over3, 2))}
                {kv('P(GG)', formatPct(probabilities.gg, 2))}
                {kv('P(1)', formatPct(probabilities.homeWin, 2))}
                {kv('P(X)', formatPct(probabilities.draw, 2))}
                {kv('P(2)', formatPct(probabilities.awayWin, 2))}
              </div>
            </div>
            {prediction?.reasons?.length > 0 && (
              <div className="reasons-list">
                <h3>Razlozi</h3>
                <ul>
                  {prediction.reasons.map((r, i) => (
                    <li key={i}>{sanitizeText(r)}</li>
                  ))}
                </ul>
              </div>
            )}
            {prediction?.warnings?.length > 0 && (
              <div className="warnings-list">
                <h3>Upozorenja</h3>
                <ul>
                  {prediction.warnings.map((w, i) => (
                    <li key={i}>{sanitizeText(w)}</li>
                  ))}
                </ul>
              </div>
            )}
          </Section>

          {tips.length > 0 && (
            <Section title="Predlozi tipova" icon={<Zap size={18} />}>
              <div className="tips-list">
                {tips.map((tip, i) => (
                  <div key={i} className="tip-card">
                    <div className="tip-card__head">
                      <span className="tip-card__market">{sanitizeText(tip.market)}</span>
                      <span className="tip-card__selection">{sanitizeText(tip.selection)}</span>
                      <span className={`tip-card__confidence ${confidenceClass(tip.confidence)}`}>{confidenceLabel(tip.confidence)}</span>
                    </div>
                    <div className="tip-card__body">
                      <div className="tip-card__prob">
                        <span>Verovatnoća</span>
                        <strong>{formatPct(tip.probability, 1)}</strong>
                      </div>
                      {tip.odds !== null && tip.odds !== undefined && (
                        <div className="tip-card__prob">
                          <span>Kvota</span>
                          <strong>{formatNumber(tip.odds, 2)}</strong>
                        </div>
                      )}
                      {tip.value !== null && tip.value !== undefined && (
                        <div className="tip-card__prob">
                          <span>Value</span>
                          <strong>{formatNumber(tip.value, 3)}</strong>
                        </div>
                      )}
                    </div>
                    {tip.reason && <p className="tip-card__reason">{sanitizeText(tip.reason)}</p>}
                  </div>
                ))}
              </div>
            </Section>
          )}

          <Section title="Forma (poslednjih 5)" icon={<Activity size={18} />}>
            <div className="form-grid">
              <div className="form-card">
                <div className="form-card__head">
                  <TeamLogo src={home.logo} name={home.name} size={28} />
                  <strong>{sanitizeText(home.name)}</strong>
                  <span className="form-card__venue">Kod kuće</span>
                </div>
                {homeForm ? (
                  <>
                    <div className="form-strip">
                      {(homeForm.last5 || []).map((r, i) => (
                        <span key={i} className={`form-dot form-dot--${r.result || r}`}>{r.result || r}</span>
                      ))}
                      {(!homeForm.last5 || homeForm.last5.length === 0) && <span className="muted">Nema podataka</span>}
                    </div>
                    <div className="form-stats">
                      {kv('Golova dati', homeForm.goalsFor ?? 'nije dostupno')}
                      {kv('Golova primljeni', homeForm.goalsAgainst ?? 'nije dostupno')}
                      {kv('Prosek dati', formatNumber(homeForm.avgFor, 2))}
                      {kv('Prosek primljeni', formatNumber(homeForm.avgAgainst, 2))}
                      {kv('Čisti računi', homeForm.cleanSheets ?? 'nije dostupno')}
                      {kv('BTTS %', formatPct(homeForm.bttsPct, 0))}
                      {kv('Over 2.5 %', formatPct(homeForm.over25Pct, 0))}
                      {kv('Over 3.5 %', formatPct(homeForm.over35Pct, 0))}
                    </div>
                  </>
                ) : (
                  <p className="muted">Forma nije dostupna.</p>
                )}
              </div>
              <div className="form-card">
                <div className="form-card__head">
                  <TeamLogo src={away.logo} name={away.name} size={28} />
                  <strong>{sanitizeText(away.name)}</strong>
                  <span className="form-card__venue">U gostu</span>
                </div>
                {awayForm ? (
                  <>
                    <div className="form-strip">
                      {(awayForm.last5 || []).map((r, i) => (
                        <span key={i} className={`form-dot form-dot--${r.result || r}`}>{r.result || r}</span>
                      ))}
                      {(!awayForm.last5 || awayForm.last5.length === 0) && <span className="muted">Nema podataka</span>}
                    </div>
                    <div className="form-stats">
                      {kv('Golova dati', awayForm.goalsFor ?? 'nije dostupno')}
                      {kv('Golova primljeni', awayForm.goalsAgainst ?? 'nije dostupno')}
                      {kv('Prosek dati', formatNumber(awayForm.avgFor, 2))}
                      {kv('Prosek primljeni', formatNumber(awayForm.avgAgainst, 2))}
                      {kv('Čisti računi', awayForm.cleanSheets ?? 'nije dostupno')}
                      {kv('BTTS %', formatPct(awayForm.bttsPct, 0))}
                      {kv('Over 2.5 %', formatPct(awayForm.over25Pct, 0))}
                      {kv('Over 3.5 %', formatPct(awayForm.over35Pct, 0))}
                    </div>
                  </>
                ) : (
                  <p className="muted">Forma nije dostupna.</p>
                )}
              </div>
            </div>
          </Section>

          <Section title="H2H (poslednjih 5–10)" icon={<BarChart3 size={18} />}>
            {h2h && h2h.matches?.length ? (
              <div className="h2h">
                <div className="h2h__summary">
                  <div className="h2h__pill">{home.name}: {h2h.homeWins ?? 0}</div>
                  <div className="h2h__pill">Nerešeno: {h2h.draws ?? 0}</div>
                  <div className="h2h__pill">{away.name}: {h2h.awayWins ?? 0}</div>
                  {h2h.avgGoals !== null && h2h.avgGoals !== undefined && (
                    <div className="h2h__pill">Prosek golova: {formatNumber(h2h.avgGoals, 2)}</div>
                  )}
                  {h2h.over25Pct !== null && h2h.over25Pct !== undefined && (
                    <div className="h2h__pill">Over 2.5: {formatPct(h2h.over25Pct, 0)}</div>
                  )}
                  {h2h.bttsPct !== null && h2h.bttsPct !== undefined && (
                    <div className="h2h__pill">GG: {formatPct(h2h.bttsPct, 0)}</div>
                  )}
                </div>
                <div className="h2h__list">
                  {h2h.matches.map((m, i) => (
                    <div key={i} className="h2h__row">
                      <span className="h2h__date">{m.date}</span>
                      <span className="h2h__teams">{sanitizeText(m.home)} – {sanitizeText(m.away)}</span>
                      <span className="h2h__score">{m.score}</span>
                      <span className="h2h__comp">{sanitizeText(m.competition)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="muted">H2H podaci nisu dostupni.</p>
            )}
          </Section>

          <Section title="Duboko istraživanje dostupnosti“ icon={<Shield size={18} />}>
            <div className="deep-grid">
              <div className="deep-card">
                <h3>Povrede</h3>
                {injuries?.home?.length || injuries?.away?.length ? (
                  <>
                    <div className="deep-side">
                      <strong>{home.name}</strong>
                      <ul>
                        {(injuries.home || []).map((p, i) => (
                          <li key={i}>{sanitizeText(p.name)}{p.reason ? ` — ${sanitizeText(p.reason)}` : ''}{p.type ? ` (${sanitizeText(p.type)})` : ''}</li>
                        ))}
                        {(!injuries.home || injuries.home.length === 0) && <li className="muted">Nema podataka</li>}
                      </ul>
                    </div>
                    <div className="deep-side">
                      <strong>{away.name}</strong>
                      <ul>
                        {(injuries.away || []).map((p, i) => (
                          <li key={i}>{sanitizeText(p.name)}{p.reason ? ` — ${sanitizeText(p.reason)}` : ''}{p.type ? ` (${sanitizeText(p.type)})` : ''}</li>
                        ))}
                        {(!injuries.away || injuries.away.length === 0) && <li className="muted">Nema podataka</li>}
                      </ul>
                    </div>
                  </>
                ) : (
                  <p className="muted">Povrede nisu dostupne (besplatna verzija).</p>
                )}
              </div>

              <div className="deep-card">
                <h3>Dostupnost i opterećenje</h3>
                {availability ? (
                  <div className="form-stats">
                    {kv('Domaćin — odmora', availability.home?.restDays ?? 'nije dostupno')}
                    {kv('Gost — odmora', availability.away?.restDays ?? 'nije dostupno')}
                    {kv('Domaćin — utakmica u 7 dana', availability.home?.matchesLast7 ?? 'nije dostupno')}
                    {kv('Gost — utakmica u 7 dana', availability.away?.matchesLast7 ?? 'nije dostupno')}
                    {kv('Domaćin — putovanje', availability.home?.travelKm !== null && availability.home?.travelKm !== undefined ? `${availability.home.travelKm} km` : 'nije dostupno')}
                    {kv('Gost — putovanje', availability.away?.travelKm !== null && availability.away?.travelKm !== undefined ? `${availability.away.travelKm} km` : 'nije dostupno')}
                  </div>
                ) : (
                  <p className="muted">Dostupnost nije dostupna.</p>
                )}
              </div>

              <div className="deep-card">
                <h3>Ostalo (besplatna verzija)</h3>
                <ul className="deep-na">
                  <li>Transferi: nije dostupno</li>
                  <li>Vesti / motivacija: nije dostupno</li>
                  <li>Trener / taktika: nije dostupno</li>
                  <li>Finansije: nije dostupno</li>
                  <li>LLM obrazloženje: nije dostupno</li>
                </ul>
              </div>
            </div>
          </Section>

          <Section title="Kvota i value" icon={<TrendingUp size={18} />}>
            {odds ? (
              <div className="odds-grid">
                {kv('Domaćin (1)', odds.home !== null && odds.home !== undefined ? formatNumber(odds.home, 2) : 'nije dostupno')}
                {kv('Nerešeno (X)', odds.draw !== null && odds.draw !== undefined ? formatNumber(odds.draw, 2) : 'nije dostupno')}
                {kv('Gost (2)', odds.away !== null && odds.away !== undefined ? formatNumber(odds.away, 2) : 'nije dostupno')}
                {kv('Over 2.5', odds.over25 !== null && odds.over25 !== undefined ? formatNumber(odds.over25, 2) : 'nije dostupno')}
                {kv('Under 2.5', odds.under25 !== null && odds.under25 !== undefined ? formatNumber(odds.under25, 2) : 'nije dostupno')}
                {kv('GG', odds.gg !== null && odds.gg !== undefined ? formatNumber(odds.gg, 2) : 'nije dostupno')}
                {kv('NG', odds.ng !== null && odds.ng !== undefined ? formatNumber(odds.ng, 2) : 'nije dostupno')}
              </div>
            ) : (
              <p className="muted">Kvote nisu dostupne (besplatna verzija može da ih nema).</p>
            )}
          </Section>

          {analysis?.settled && (
            <Section title="Rezultat i ocena" icon={<CheckCircle2 size={18} />}>
              <div className="settled-box">
                <div className="settled-box__score">{fixture.goals?.home ?? 0} : {fixture.goals?.away ?? 0}</div>
                <div className="settled-box__tips">
                  {(analysis.tips || []).map((t, i) => {
                    const outcome = analysis.outcomes?.[i];
                    const Icon = outcome === 'won' ? CheckCircle2 : outcome === 'lost' ? XCircle : MinusCircle;
                    const cls = outcome === 'won' ? 'outcome-won' : outcome === 'lost' ? 'outcome-lost' : 'outcome-void';
                    return (
                      <div key={i} className={`settled-tip ${cls}`}>
                        <Icon size={16} />
                        <span>{sanitizeText(t.market)} — {sanitizeText(t.selection)}</span>
                        <span className="settled-tip__result">{outcome === 'won' ? 'Dobitak' : outcome === 'lost' ? 'Promašaj' : 'Poništeno'}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </Section>
          )}
        </>
      )}

      <section className="method-link">
        <a href="#/metod">Pogledaj metod i formulu →</a>
      </section>
    </div>
  );
}

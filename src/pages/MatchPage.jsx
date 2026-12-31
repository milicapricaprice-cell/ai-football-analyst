import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Zap, Target, Activity, ShieldAlert, CheckCircle2, XCircle, Clock, CircleDot, KeyRound } from 'lucide-react';
import { fetchAnalysis, fetchDay, fetchTips } from '../lib/api.js';
import { timeSr, dateTimeSr, formatPct, formatNumber, statusLabel, statusClass, confidenceLabel, confidenceClass } from '../lib/format.js';
import TeamLogo from '../components/TeamLogo.jsx';
import ProbabilityBar from '../components/ProbabilityBar.jsx';
import ConfidenceBadge from '../components/ConfidenceBadge.jsx';
import EmptyState from '../components/EmptyState.jsx';

function outcomeChip(status) {
  if (status === 'won') return <span className="outcome-chip outcome-won"><CheckCircle2 size={13} /> Pogodak</span>;
  if (status === 'lost') return <span className="outcome-chip outcome-lost"><XCircle size={13} /> Promašaj</span>;
  if (status === 'void') return <span className="outcome-chip outcome-void"><CircleDot size={13} /> Nevažeće</span>;
  return <span className="outcome-chip outcome-pending"><Clock size={13} /> Čeka</span>;
}

export default function MatchPage({ route, go, meta }) {
  const dateKey = route.params?.date;
  const fixtureId = route.params?.id;
  const [analysis, setAnalysis] = useState(null);
  const [day, setDay] = useState(null);
  const [tipsData, setTipsData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([fetchAnalysis(fixtureId), fetchDay(dateKey), fetchTips()]).then(([a, d, t]) => {
      if (cancelled) return;
      setAnalysis(a);
      setDay(d);
      setTipsData(t);
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [fixtureId, dateKey]);

  const fixture = useMemo(() => {
    const fromDay = day?.fixtures?.find((f) => String(f.id) === String(fixtureId));
    return fromDay || analysis?.fixture || null;
  }, [day, analysis, fixtureId]);

  const tipStatusMap = useMemo(() => {
    const map = new Map();
    (tipsData?.tips || []).forEach((tip) => {
      if (tip.fixtureId && tip.key) map.set(`${tip.fixtureId}:${tip.key}`, tip.status);
    });
    return map;
  }, [tipsData]);

  if (loading) {
    return (
      <div className="page page--match">
        <button className="back-link" onClick={() => go('calendar', { date: dateKey })}><ArrowLeft size={18} /> Nazad na kalendar</button>
        <div className="skeleton-card skeleton-card--tall" />
        <div className="skeleton-card" />
        <div className="skeleton-card" />
      </div>
    );
  }

  if (!fixture) {
    return (
      <div className="page page--match">
        <button className="back-link" onClick={() => go('calendar', { date: dateKey })}><ArrowLeft size={18} /> Nazad na kalendar</button>
        <EmptyState
          icon={<Zap size={42} />}
          title="Utakmica nije pronađena"
          text={meta && meta.configured === false
            ? 'API ključ nije podešen, pa podaci još nisu dostupni. Vratite se posle prvog automatskog ažuriranja.'
            : 'Ova utakmica možda više nije u dnevnom pregledu ili link nije ispravan.'}
        />
      </div>
    );
  }

  const home = fixture.teams?.home || {};
  const away = fixture.teams?.away || {};
  const league = fixture.league || {};
  const status = fixture.status?.short || 'NS';
  const isLive = ['1H', 'HT', '2H', 'ET', 'BT', 'P', 'LIVE'].includes(status);
  const isFinished = ['FT', 'AET', 'PEN', 'AWD', 'WO'].includes(status);
  const score = fixture.goals || {};
  const analysisStatus = analysis?.status || fixture.analysisStatus || (analysis ? 'ready' : 'not_eligible');
  const isScheduleOnly = fixture.source === 'open-matchday' || fixture.source === 'api-football' || analysisStatus === 'no_coverage';
  const updated = analysis?.generatedAt ? dateTimeSr(analysis.generatedAt) : null;

  return (
    <div className="page page--match">
      <button className="back-link" onClick={() => go('calendar', { date: dateKey })}><ArrowLeft size={18} /> Nazad na kalendar</button>

      {meta && meta.configured === false && (
        <section className="message-card message-card--limit" role="status">
          <div className="message-card__icon"><KeyRound size={34} /></div>
          <h2>API ključ nije podešen</h2>
          <p>Automatski podaci još ne stižu. Sistem čeka ključ API-Footballa u tajni <code>API_FOOTBALL_KEY</code> na GitHubu.</p>
        </section>
      )}

      <section className="match-hero">
        <div className="match-hero__league">
          {league.logo && <img src={league.logo} alt="" loading="lazy" referrerPolicy="no-referrer" />}
          <span>{league.name}</span>
          {league.round && <small>{league.round}</small>}
        </div>
        <div className="match-hero__teams">
          <div className="match-hero__side">
            <TeamLogo src={home.logo} name={home.name} size={62} />
            <h2>{home.name}</h2>
          </div>
          <div className="match-hero__center">
            {isLive || isFinished ? (
              <div className="match-hero__score">{score.home ?? 0}<span>:</span>{score.away ?? 0}</div>
            ) : (
              <div className="match-hero__time">{timeSr(fixture.date)}</div>
            )}
            <span className={`status-pill ${statusClass(status)}`}>{statusLabel(status)}{isLive && fixture.status?.elapsed ? ` ${fixture.status.elapsed}'` : ''}</span>
            <small>{dateTimeSr(fixture.date)}</small>
          </div>
          <div className="match-hero__side match-hero__side--away">
            <TeamLogo src={away.logo} name={away.name} size={62} />
            <h2>{away.name}</h2>
          </div>
        </div>
        {isFinished && fixture.score?.halftime?.home !== null && (
          <div className="match-hero__ht">Poluvreme: {fixture.score.halftime.home} : {fixture.score.halftime.away}</div>
        )}
        {updated && <div className="match-hero__updated">Analiza napravljena: {updated}</div>}
      </section>

      {!isScheduleOnly && analysisStatus === 'limit' && (
        <section className="message-card message-card--limit">
          <div className="message-card__icon"><LockIcon /></div>
          <h2>Analiza nije dostupna zbog dnevnog limita</h2>
          <p>Besplatan plan dozvoljava oko 100 poziva dnevno, dovoljno za oko 10 kompletnih analiza. Ova utakmica nije ušla u današnji izbor, ali ostaje klikabilna i možete pogledati ostale analize.</p>
          <p className="message-card__note">Prioritet imaju srpska Super Liga, pa Lige petice i Liga šampiona, pa ostale utakmice.</p>
          <div className="message-card__actions">
            <button className="btn btn--primary" onClick={() => go('calendar', { date: dateKey })}>Nazad na kalendar</button>
            <button className="btn btn--ghost" onClick={() => go('performance')}>Uspešnost sistema</button>
          </div>
        </section>
      )}

      {!isScheduleOnly && analysisStatus === 'upcoming' && (
        <section className="message-card message-card--upcoming">
          <div className="message-card__icon"><Clock size={34} /></div>
          <h2>Analiza se priprema na dan utakmice</h2>
          <p>Besplatan plan priprema analize na dan utakmice i dan ranije, po prioritetu. Ova utakmica je još daleko, pa detaljna analiza još nije napravljena.</p>
          <div className="message-card__actions">
            <button className="btn btn--primary" onClick={() => go('calendar', { date: dateKey })}>Nazad na kalendar</button>
          </div>
        </section>
      )}

      {!isScheduleOnly && analysisStatus === 'insufficient' && (
        <section className="message-card message-card--limit">
          <div className="message-card__icon"><CircleDot size={34} /></div>
          <h2>Nedovoljno podataka za pouzdanu analizu</h2>
          <p>{analysis?.reason || 'Nema dovoljno ligaških utakmica za ovu ekipu u tekućoj sezoni.'}</p>
          <p className="message-card__note">Potrebno je najmanje 3 od poslednjih 5 ligaških utakmica kod kuće za domaćina i u gostu za gosta.</p>
          <div className="message-card__actions">
            <button className="btn btn--primary" onClick={() => go('calendar', { date: dateKey })}>Nazad na kalendar</button>
          </div>
        </section>
      )}

      {analysisStatus === 'ready' && analysis && (
        <>
          <QuickSummary analysis={analysis} />
          <FormulaCard analysis={analysis} home={home} away={away} />
          <TipsSection analysis={analysis} tipStatusMap={tipStatusMap} />
          <FormSection analysis={analysis} />
          <H2HSection analysis={analysis} home={home} away={away} />
          <DeepResearchSection analysis={analysis} home={home} away={away} />
          <NotesSection analysis={analysis} />
        </>
      )}

      {isScheduleOnly && (
        <section className="message-card">
          <div className="message-card__icon"><Clock size={34} /></div>
          <h2>Analiza nije dostupna za ovu utakmicu</h2>
          <p>Ova utakmica je u rasporedu iz besplatnog izvora (API-Football ili open-matchday). Detaljna analiza zahteva sezonsku statistiku timova, koju besplatan plan API-Footballa ne daje za ovu sezonu, pa analiza za ovu utakmicu nije dostupna.</p>
          <div className="message-card__actions">
            <button className="btn btn--primary" onClick={() => go('calendar', { date: dateKey })}>Nazad na kalendar</button>
          </div>
        </section>
      )}

      {!isScheduleOnly && !analysis && analysisStatus === 'not_eligible' && (
        <section className="message-card">
          <div className="message-card__icon"><Clock size={34} /></div>
          <h2>Analiza nije napravljena za ovu utakmicu</h2>
          <p>Utakmica je već počela ili je završena pre nego što je sistem stigao da napravi analizu, ili nije ušla u dnevni izbor.</p>
          <div className="message-card__actions">
            <button className="btn btn--primary" onClick={() => go('calendar', { date: dateKey })}>Nazad na kalendar</button>
          </div>
        </section>
      )}
    </div>
  );
}

function LockIcon() {
  return <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>;
}

function QuickSummary({ analysis }) {
  const p = analysis.probabilities || {};
  const pred = analysis.prediction || {};
  return (
    <section className="panel">
      <div className="panel__head">
        <h3><Zap size={18} /> Brzi pregled</h3>
      </div>
      <div className="quick-grid">
        <div className="quick-card">
          <span className="quick-card__label">Očekivani golovi</span>
          <span className="quick-card__value">{formatNumber(pred.expectedGoals?.total, 2)}</span>
          <small>Domaćin {formatNumber(pred.expectedGoals?.home, 2)} : {formatNumber(pred.expectedGoals?.away, 2)} gost</small>
        </div>
        <div className="quick-card">
          <span className="quick-card__label">Najverovatniji rezultat</span>
          <span className="quick-card__value">{pred.score ? `${pred.score.home}:${pred.score.away}` : '—'}</span>
          <small>{pred.score?.prob ? formatPct(pred.score.prob, 1) : 'procena'}</small>
        </div>
        <div className="quick-card">
          <span className="quick-card__label">Tok utakmice</span>
          <span className="quick-card__value quick-card__value--text">{pred.flow?.headline || '—'}</span>
          <small>{pred.flow?.detail || ''}</small>
        </div>
        <div className="quick-card">
          <span className="quick-card__label">3+ verovatnoća</span>
          <span className="quick-card__value">{formatPct(p.over3, 0)}</span>
          <small>GG {formatPct(p.gg, 0)}</small>
        </div>
      </div>
    </section>
  );
}

function FormulaCard({ analysis, home, away }) {
  const f = analysis.formula || {};
  const p = analysis.probabilities || {};
  return (
    <section className="panel panel--formula">
      <div className="panel__head">
        <h3><Target size={18} /> Moja formula za 3+</h3>
        <span className="formula-version">v{analysis.formula?.version || '1.0'}</span>
      </div>
      <div className="formula-layout">
        <div className="formula-ring-wrap">
          <div className="formula-ring" style={{ '--value': ((p.over3 || 0) * 100).toFixed(0) }}>
            <div className="formula-ring__inner">
              <span className="formula-ring__value">{formatPct(p.over3, 0)}</span>
              <span className="formula-ring__label">P(3+)</span>
            </div>
          </div>
          <div className="formula-ring-legend">
            <span><strong>P(GG)</strong> {formatPct(p.gg, 0)}</span>
            <span><strong>λ ukupno</strong> {formatNumber(f.lambdaTotal, 2)}</span>
          </div>
        </div>
        <div className="formula-steps">
          <div className="formula-step">
            <span className="formula-step__label">λ domaćin</span>
            <span className="formula-step__value">{formatNumber(f.lambdaHome, 2)}</span>
            <small>= ({formatNumber(f.homeGoalsFor, 2)} datih kod kuće + {formatNumber(f.awayGoalsAgainst, 2)} primljenih u gostu) / 2</small>
          </div>
          <div className="formula-step">
            <span className="formula-step__label">λ gost</span>
            <span className="formula-step__value">{formatNumber(f.lambdaAway, 2)}</span>
            <small>= ({formatNumber(f.awayGoalsFor, 2)} datih u gostu + {formatNumber(f.homeGoalsAgainst, 2)} primljenih kod kuće) / 2</small>
          </div>
          <div className="formula-step formula-step--wide">
            <span className="formula-step__label">P(3+)</span>
            <span className="formula-step__value">{formatPct(p.over3, 1)}</span>
            <small>= 1 − e<sup>−λ</sup> × (1 + λ + λ²/2), λ = {formatNumber(f.lambdaTotal, 2)}</small>
          </div>
          <div className="formula-step formula-step--wide">
            <span className="formula-step__label">P(GG)</span>
            <span className="formula-step__value">{formatPct(p.gg, 1)}</span>
            <small>= (1 − e<sup>−λH</sup>) × (1 − e<sup>−λA</sup>)</small>
          </div>
        </div>
      </div>
      <p className="formula-note">
        Formula koristi poslednjih {f.homeSample || 5} ligaških utakmica domaćina kod kuće i {f.awaySample || 5} utakmica gosta u gostu. Verovatnoće su statističke procene, ne garancija.
      </p>
    </section>
  );
}

function TipsSection({ analysis, tipStatusMap }) {
  const tips = analysis.tips || [];
  const groups = ['Glavni ishod i golovi', 'Golovi timova', 'Prvo poluvreme', 'Kombinacije'];
  return (
    <section className="panel">
      <div className="panel__head">
        <h3><Activity size={18} /> Predlozi tipova</h3>
        <span className="panel__meta">{tips.length} predloga</span>
      </div>
      {groups.map((group) => {
        const groupTips = tips.filter((t) => t.group === group);
        if (groupTips.length === 0) return null;
        return (
          <div key={group} className="tip-group">
            <h4>{group}</h4>
            <div className="tip-list">
              {groupTips.map((tip) => {
                const status = tipStatusMap.get(`${analysis.fixtureId}:${tip.key}`);
                return (
                  <div key={tip.key} className="tip-row">
                    <div className="tip-row__main">
                      <span className="tip-row__label">{tip.label}</span>
                      <span className="tip-row__selection">{tip.selection}</span>
                    </div>
                    <div className="tip-row__metrics">
                      <ProbabilityBar value={tip.probability} compact tone={tip.probability >= 0.65 ? 'accent' : tip.probability >= 0.5 ? 'amber' : 'muted'} />
                      <ConfidenceBadge level={tip.confidence} compact />
                      {status && outcomeChip(status)}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </section>
  );
}

function FormSection({ analysis }) {
  const form = analysis.form || {};
  return (
    <section className="panel">
      <div className="panel__head">
        <h3>Forma — poslednjih 5 ligaških utakmica</h3>
      </div>
      <div className="form-grid">
        <FormCard title="Domaćin kod kuće" data={form.home} />
        <FormCard title="Gost u gostu" data={form.away} />
      </div>
    </section>
  );
}

function FormCard({ title, data }) {
  if (!data) return null;
  const matches = data.matches || [];
  const avg = data.averages || {};
  return (
    <div className="form-card">
      <div className="form-card__head">
        <h4>{title}</h4>
        <span className="form-card__sample">{data.sampleSize}/{data.required || 5} utakmica</span>
      </div>
      <div className="form-averages">
        <div><span>Daje</span><strong>{formatNumber(avg.goalsFor, 2)}</strong></div>
        <div><span>Prima</span><strong>{formatNumber(avg.goalsAgainst, 2)}</strong></div>
        <div><span>Bodovi/ut.</span><strong>{formatNumber(avg.pointsPerGame, 2)}</strong></div>
      </div>
      <div className="form-matches">
        {matches.map((m) => {
          const isHome = m.home?.id === data.teamId;
          const myGoals = isHome ? m.goals?.home : m.goals?.away;
          const oppGoals = isHome ? m.goals?.away : m.goals?.home;
          const result = myGoals > oppGoals ? 'W' : myGoals < oppGoals ? 'L' : 'D';
          return (
            <div key={m.id} className="form-match">
              <span className={`result-pill result-${result.toLowerCase()}`}>{result}</span>
              <span className="form-match__score">{m.goals?.home ?? '—'}:{m.goals?.away ?? '—'}</span>
              <span className="form-match__opp">{isHome ? m.away?.name : m.home?.name}</span>
              <span className="form-match__date">{m.date ? new Date(m.date).toLocaleDateString('sr-Latn-RS', { day: '2-digit', month: 'short' }) : ''}</span>
            </div>
          );
        })}
        {matches.length === 0 && <p className="muted">Nema dostupnih ligaških utakmica.</p>}
      </div>
    </div>
  );
}

function H2HSection({ analysis, home, away }) {
  const h2h = analysis.h2h || {};
  const matches = h2h.matches || [];
  const summary = h2h.summary || {};
  return (
    <section className="panel">
      <div className="panel__head">
        <h3>Međusobni susreti (H2H)</h3>
        <span className="panel__meta">{h2h.sampleSize || matches.length} od max 10</span>
      </div>
      {matches.length === 0 ? (
        <p className="muted">Međusobni susreti (H2H): nije dostupno za ovu utakmicu.</p>
      ) : (
        <>
          <div className="h2h-summary">
            <div><span>{home.name}</span><strong>{summary.homeWins ?? 0}</strong></div>
            <div><span>Nerešeno</span><strong>{summary.draws ?? 0}</strong></div>
            <div><span>{away.name}</span><strong>{summary.awayWins ?? 0}</strong></div>
          </div>
          <div className="h2h-list">
            {matches.map((m) => (
              <div key={m.id} className="h2h-row">
                <span className="h2h-row__date">{m.date ? new Date(m.date).toLocaleDateString('sr-Latn-RS', { day: '2-digit', month: 'short', year: '2-digit' }) : '—'}</span>
                <span className="h2h-row__league">{m.league?.name || '—'}</span>
                <span className="h2h-row__teams">{m.home?.name} {m.goals?.home ?? '—'} : {m.goals?.away ?? '—'} {m.away?.name}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function DeepResearchSection({ analysis, home, away }) {
  const injuries = analysis.injuries || {};
  const table = analysis.table || {};
  const availability = [
    { label: 'Povrede i suspenzije', value: injuries.available ? 'Dostupno' : 'Nije dostupno', ok: !!injuries.available },
    { label: 'Tabela i bodovi', value: table.available ? 'Dostupno' : 'Nije dostupno', ok: !!table.available },
    { label: 'Transferi', value: 'Nije dostupno', ok: false },
    { label: 'Treneri i taktika', value: 'Nije dostupno', ok: false },
    { label: 'Finansije', value: 'Nije dostupno', ok: false },
    { label: 'Motivacija i značaj bodova', value: 'Nije dostupno', ok: false },
    { label: 'Vesti', value: 'Nije dostupno', ok: false },
  ];
  return (
    <section className="panel">
      <div className="panel__head">
        <h3><ShieldAlert size={18} /> Duboko istraživanje</h3>
      </div>
      <div className="deep-grid">
        <InjuryCard title={`${home.name} — povrede i suspenzije`} items={injuries.home || []} available={injuries.available} />
        <InjuryCard title={`${away.name} — povrede i suspenzije`} items={injuries.away || []} available={injuries.available} />
        <TableCard title={home.name} data={table.home} available={table.available} />
        <TableCard title={away.name} data={table.away} available={table.available} />
      </div>
      <div className="availability-card">
        <h4>Dostupnost podataka u besplatnoj verziji</h4>
        <div className="availability-grid">
          {availability.map((item) => (
            <div key={item.label} className="availability-row">
              <span>{item.label}</span>
              <span className={item.ok ? 'availability-ok' : 'availability-no'}>{item.value}</span>
            </div>
          ))}
        </div>
        <p className="muted small">
          Besplatna verzija koristi strukturisane podatke API-Footballa. Transferi, finansije, treneri, taktika, motivacija i vesti nisu dostupni bez plaćenih izvora.
        </p>
      </div>
    </section>
  );
}

function InjuryCard({ title, items, available }) {
  return (
    <div className="deep-card">
      <h4>{title}</h4>
      {!available ? (
        <p className="muted">Povrede i suspenzije: nije dostupno za ovu utakmicu.</p>
      ) : items.length === 0 ? (
        <p className="muted">Nema prijavljenih povreda ni suspenzija.</p>
      ) : (
        <ul className="injury-list">
          {items.map((item, idx) => (
            <li key={idx}>
              <strong>{item.player?.name || item.player?.id || 'Igrač'}</strong>
              <span>{item.type || 'Nedostupan'}</span>
              {item.reason && <small>{item.reason}</small>}
            </li>
          ))}
        </ul>
      )}
      {available && <small className="muted">Prema API-Football za ovu utakmicu.</small>}
    </div>
  );
}

function TableCard({ title, data, available }) {
  if (!available || !data) {
    return (
      <div className="deep-card">
        <h4>{title} — tabela</h4>
        <p className="muted">Tabela: nije dostupno.</p>
      </div>
    );
  }
  return (
    <div className="deep-card">
      <h4>{title} — tabela</h4>
      <div className="table-stats">
        <div><span>Mesto</span><strong>{data.rank ?? '—'}</strong></div>
        <div><span>Bodovi</span><strong>{data.points ?? '—'}</strong></div>
        <div><span>Utakmice</span><strong>{data.played ?? '—'}</strong></div>
        <div><span>Gol razlika</span><strong>{data.goalsDiff ?? '—'}</strong></div>
      </div>
      {data.form && <div className="table-form">Forma: <span>{data.form}</span></div>}
    </div>
  );
}

function NotesSection() {
  return (
    <section className="panel panel--notes">
      <div className="panel__head">
        <h3>Napomene</h3>
      </div>
      <ul className="notes-list">
        <li>Analiza je napravljena pre početka utakmice na osnovu podataka dostupnih u tom trenutku.</li>
        <li>Prvo poluvreme se procenjuje pretpostavkom da se golovi ravnomerno raspoređuju po poluvremenima; to je model, ne stvarni prvi poluvreme.</li>
        <li>H2H može uključivati različita takmičenja, ne samo ligu.</li>
        <li>Verovatnoće su statističke procene. Nema garancije ishoda.</li>
      </ul>
    </section>
  );
}

import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3, CheckCircle2, XCircle, Clock, CircleDot, TrendingUp } from 'lucide-react';
import { fetchTips } from '../lib/api.js';
import EmptyState from '../components/EmptyState.jsx';
import { dateTimeSr, formatPct } from '../lib/format.js';

export default function PerformancePage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('svi');
  const [visible, setVisible] = useState(30);

  useEffect(() => {
    fetchTips().then((d) => { setData(d); setLoading(false); });
  }, []);

  const summary = data?.summary || {};
  const tips = data?.tips || [];
  const filtered = useMemo(() => {
    const sorted = [...tips].sort((a, b) => new Date(b.kickoff || 0).getTime() - new Date(a.kickoff || 0).getTime());
    if (filter === 'ocenjeni') return sorted.filter((t) => t.status === 'won' || t.status === 'lost');
    if (filter === 'u_toku') return sorted.filter((t) => t.status === 'pending');
    if (filter === 'nevalidni') return sorted.filter((t) => t.status === 'void');
    return sorted;
  }, [tips, filter]);
  const unsettledPast = data?.unsettledPast || null;

  const hitRate = summary.hitRate;
  const totalSettled = (summary.won || 0) + (summary.lost || 0);

  return (
    <div className="page page--performance">
      <section className="hero-card hero-card--compact">
        <div className="hero-card__content">
          <div className="hero-eyebrow">
            <span className="live-dot" aria-hidden="true" />
            <span>Automatsko praćenje</span>
            <span className="free-pill free-pill--soft">Besplatno</span>
          </div>
          <h1 className="hero-title hero-title--small">Uspešnost sistema</h1>
          <p className="hero-subtitle">
            Svaki predlog se ocenjuje po završetku utakmice. Promašaji se ne brišu. Bez kvota, zato je mera procenat pogodaka.
          </p>
        </div>
      </section>

      <section className="stats-grid">
        <div className="stat-card stat-card--highlight">
          <div className="stat-ring" style={{ '--value': (hitRate ? hitRate * 100 : 0).toFixed(0) }}>
            <span>{hitRate !== null && hitRate !== undefined ? formatPct(hitRate, 1) : '—'}</span>
          </div>
          <div>
            <h3>Procenat pogodaka</h3>
            <p>{totalSettled} ocenjenih predloga</p>
          </div>
        </div>
        <div className="stat-card">
          <strong>{summary.total || 0}</strong>
          <span>Ukupno predloga</span>
        </div>
        <div className="stat-card">
          <strong className="text-success">{summary.won || 0}</strong>
          <span>Pogodaka</span>
        </div>
        <div className="stat-card">
          <strong className="text-danger">{summary.lost || 0}</strong>
          <span>Promašaja</span>
        </div>
        <div className="stat-card">
          <strong>{summary.pending || 0}</strong>
          <span>U toku</span>
        </div>
        <div className="stat-card">
          <strong>{summary.void || 0}</strong>
          <span>Nevažećih</span>
        </div>
      </section>

      <section className="panel">
        <div className="panel__head">
          <h3>Po tržištima</h3>
          <span className="panel__meta">{Object.keys(summary.byMarket || {}).length} tržišta</span>
        </div>
        {Object.keys(summary.byMarket || {}).length === 0 ? (
          <p className="muted">Još nema ocenjenih tržišta.</p>
        ) : (
          <div className="market-stats">
            {Object.entries(summary.byMarket).map(([key, value]) => {
              const settled = (value.won || 0) + (value.lost || 0);
              const rate = settled > 0 ? (value.won || 0) / settled : null;
              return (
                <div key={key} className="market-stat">
                  <div className="market-stat__head">
                    <span>{value.label || key}</span>
                    <span>{value.won || 0}/{settled}</span>
                  </div>
                  <div className="market-stat__bar">
                    <div style={{ width: `${rate ? rate * 100 : 0}%` }} />
                  </div>
                  <div className="market-stat__meta">
                    <small>{rate !== null ? formatPct(rate, 1) : '—'}</small>
                    <small>{value.pending || 0} u toku · {value.void || 0} nevažećih</small>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel__head">
          <h3>Poslednji ishodi</h3>
          <div className="filter-chips filter-chips--small">
            {[
              { key: 'svi', label: 'Svi' },
              { key: 'ocenjeni', label: 'Ocenjeni' },
              { key: 'u_toku', label: 'U toku' },
              { key: 'nevalidni', label: 'Nevažeći' },
            ].map((f) => (
              <button key={f.key} className={filter === f.key ? 'filter-chip is-active' : 'filter-chip'} onClick={() => setFilter(f.key)}>
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {loading && <div className="skeleton-card" />}
        {!loading && filtered.length === 0 && (
          <EmptyState
            icon={<BarChart3 size={42} />}
            title="Još nema ocenjenih tipova"
            text="Prvi rezultati se pojavljuju posle prvih utakmica. Sistem automatski ocenjuje svaki predlog."
          />
        )}
        {!loading && filtered.length > 0 && (
          <>
            <div className="result-list">
              {filtered.slice(0, visible).map((tip) => (
                <div key={tip.id || `${tip.fixtureId}-${tip.key}`} className="result-row">
                  <div className="result-row__left">
                    <span className="result-row__date">{tip.kickoff ? dateTimeSr(tip.kickoff) : '—'}</span>
                    <span className="result-row__match">{tip.home} — {tip.away}</span>
                    <span className="result-row__tip">{tip.label}: <strong>{tip.selection}</strong></span>
                  </div>
                  <div className="result-row__right">
                    <span className="result-row__prob">{formatPct(tip.probability, 0)}</span>
                    {tip.status === 'won' && <span className="outcome-chip outcome-won"><CheckCircle2 size={13} /> Pogodak</span>}
                    {tip.status === 'lost' && <span className="outcome-chip outcome-lost"><XCircle size={13} /> Promašaj</span>}
                    {tip.status === 'void' && <span className="outcome-chip outcome-void"><CircleDot size={13} /> Nevažeće</span>}
                    {tip.status === 'pending' && <span className="outcome-chip outcome-pending"><Clock size={13} /> Čeka</span>}
                    {(tip.status === 'won' || tip.status === 'lost' || tip.status === 'void') && tip.result && (
                      <small className="result-row__result">Rezultat 90': {tip.result.home90}:{tip.result.away90}</small>
                    )}
                    {tip.status === 'pending' && tip.kickoff && new Date(tip.kickoff).getTime() < Date.now() - 3 * 60 * 60 * 1000 && (
                      <small className="result-row__result">Rezultat još nije dostupan iz besplatnih izvora</small>
                    )}
                  </div>
                </div>
              ))}
            </div>
            {filtered.length > visible && (
              <button className="btn btn--ghost btn--block" onClick={() => setVisible((v) => v + 30)}>
                Prikaži još
              </button>
            )}
          </>
        )}
      </section>

      {unsettledPast && unsettledPast.count > 0 && (
        <section className="panel message-card--limit">
          <div className="panel__head"><h3>Stari rezultati koji nisu dostupni</h3><span className="panel__meta">{unsettledPast.count} utakmica</span></div>
          <p className="muted small">Ove utakmice su završene, ali besplatni izvori još nemaju pouzdan rezultat. Tipovi ostaju pošteno u statusu „Čeka“ i ne brišu se.</p>
          <ul className="notes-list">
            {(unsettledPast.fixtures || []).map((name) => <li key={name}>{name}</li>)}
          </ul>
        </section>
      )}

      <section className="panel panel--notes">
        <div className="panel__head"><h3>Pravila ocenjivanja</h3></div>
        <ul className="notes-list">
          <li>Ocenjuje se rezultat iz 90 minuta plus nadoknada; produžeci i penali se ne računaju.</li>
          <li>Prvo poluvreme se ocenjuje po poluvremenskom rezultatu.</li>
          <li>Odložena utakmica čeka novi termin; prekinuta je nevažeća.</li>
          <li>Procenat pogodaka = pogodci / (pogodci + promašaji). Nevažeći i utakmice u toku se ne računaju.</li>
          <li>Nema kvota u besplatnoj verziji, pa nema profit/ROI obračuna.</li>
        </ul>
      </section>
    </div>
  );
}

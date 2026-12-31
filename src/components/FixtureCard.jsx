import React from 'react';
import { Clock, Zap, Lock, CircleDot } from 'lucide-react';
import TeamLogo from './TeamLogo.jsx';
import { timeSr, statusLabel, statusClass, formatPct, sanitizeText } from '../lib/format.js';

export default function FixtureCard({ fixture, dateKey, analysis }) {
  const home = fixture.teams?.home || {};
  const away = fixture.teams?.away || {};
  const league = fixture.league || {};
  const score = fixture.goals || {};
  const status = fixture.status?.short || 'NS';
  const isLive = ['1H', 'HT', '2H', 'ET', 'BT', 'P', 'LIVE'].includes(status);
  const isFinished = ['FT', 'AET', 'PEN', 'AWD', 'WO'].includes(status);
  const isProblem = ['PST', 'CANC', 'ABD', 'SUSP', 'INT'].includes(status);
  const statusText = statusLabel(status);
  const kickoff = timeSr(fixture.date);
  const scoreDisplay = isLive || isFinished ? `${score.home ?? 0} : ${score.away ?? 0}` : kickoff;
  const analysisStatus = fixture.analysisStatus || 'not_eligible';
  const isScheduleOnly = fixture.source === 'open-matchday' || fixture.source === 'api-football' || analysisStatus === 'no_coverage';
  const topP3 = analysis?.probabilities?.over3;
  const topTip = analysis?.prediction?.flow?.favoriteLabel;

  return (
    <a className="fixture-card" href={`#/utakmica/${dateKey}/${fixture.id}`} aria-label={`${home.name} protiv ${away.name}`}>
      <div className="fixture-card__league">
        <span className="league-chip">
          {league.logo && <img src={league.logo} alt="" loading="lazy" referrerPolicy="no-referrer" />}
          <span>{sanitizeText(league.name)}</span>
          {league.country && <small>{sanitizeText(league.country)}</small>}
        </span>
        <span className={`status-pill ${statusClass(status)}`}>
          {isLive && <span className="live-dot live-dot--small" aria-hidden="true" />}
          {statusText}
          {isLive && fixture.status?.elapsed ? ` ${fixture.status.elapsed}'` : ''}
        </span>
      </div>

      <div className="fixture-card__teams">
        <div className="fixture-side">
          <TeamLogo src={home.logo} name={home.name} size={34} />
          <span className="fixture-side__name">{sanitizeText(home.name)}</span>
        </div>
        <div className="fixture-center">
          <span className="fixture-score">{scoreDisplay}</span>
          {!isLive && !isFinished && <span className="fixture-time">{kickoff}</span>}
          {isFinished && fixture.score?.fulltime?.home !== null && (
            <span className="fixture-ht">HT {fixture.score?.halftime?.home ?? '—'}:{fixture.score?.halftime?.away ?? '—'}</span>
          )}
        </div>
        <div className="fixture-side fixture-side--away">
          <span className="fixture-side__name">{sanitizeText(away.name)}</span>
          <TeamLogo src={away.logo} name={away.name} size={34} />
        </div>
      </div>

      <div className="fixture-card__footer">
        {analysisStatus === 'ready' && (
          <>
            <span className="analysis-badge analysis-badge--ready">
              <Zap size={13} /> Analiza spremna
            </span>
            {topP3 !== undefined && (
              <span className="signal-chip" title="Verovatnoća za 3+ gola">
                3+ {formatPct(topP3, 0)}
              </span>
            )}
            {analysis?.probabilities?.gg !== undefined && (
              <span className="signal-chip signal-chip--muted">GG {formatPct(analysis.probabilities.gg, 0)}</span>
            )}
            {topTip && <span className="signal-chip signal-chip--muted">{topTip}</span>}
          </>
        )}
        {!isScheduleOnly && analysisStatus === 'limit' && (
          <span className="analysis-badge analysis-badge--limit">
            <Lock size={13} /> Dnevni limit
          </span>
        )}
        {!isScheduleOnly && analysisStatus === 'upcoming' && (
          <span className="analysis-badge analysis-badge--upcoming">
            <Clock size={13} /> Čeka dan utakmice
          </span>
        )}
        {!isScheduleOnly && analysisStatus === 'insufficient' && (
          <span className="analysis-badge analysis-badge--limit">
            <CircleDot size={13} /> Nedovoljno podataka
          </span>
        )}
        {isScheduleOnly && !isProblem && (
          <span className="analysis-badge analysis-badge--muted">
            <Clock size={13} /> Raspored — bez analize
          </span>
        )}
        {!isScheduleOnly && analysisStatus === 'not_eligible' && !isProblem && (
          <span className="analysis-badge analysis-badge--muted">
            <Clock size={13} /> Bez analize
          </span>
        )}
        {isProblem && (
          <span className="analysis-badge analysis-badge--problem">{statusText}</span>
        )}
        <span className="fixture-round">{sanitizeText(league.round)}</span>
      </div>
    </a>
  );
}

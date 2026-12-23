import React from 'react';

export default function ProbabilityBar({ value, label, tone = 'accent', compact = false }) {
  const pct = Math.max(0, Math.min(1, Number(value) || 0)) * 100;
  return (
    <div className={`prob-bar ${compact ? 'is-compact' : ''}`}>
      {label && <div className="prob-bar__label">{label}</div>}
      <div className="prob-bar__track">
        <div className={`prob-bar__fill prob-bar__fill--${tone}`} style={{ width: `${pct}%` }} />
      </div>
      <div className="prob-bar__value">{pct.toFixed(0)}%</div>
    </div>
  );
}

import React from 'react';
import { confidenceLabel } from '../lib/format.js';

export default function ConfidenceBadge({ level, compact = false }) {
  const label = confidenceLabel(level);
  const cls = level === 'high' ? 'conf-high' : level === 'medium' ? 'conf-medium' : level === 'low' ? 'conf-low' : '';
  return (
    <span className={`confidence-badge ${cls} ${compact ? 'is-compact' : ''}`.trim()}>
      {label}
    </span>
  );
}

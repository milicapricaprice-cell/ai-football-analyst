import React from 'react';

export default function TeamLogo({ src, name, size = 34 }) {
  const [failed, setFailed] = React.useState(false);
  const initials = (name || '?')
    .trim()
    .split(/\s+/)
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  if (!src || failed) {
    return (
      <span className="team-logo team-logo--fallback" style={{ width: size, height: size, fontSize: Math.max(10, size * 0.34) }} aria-label={name}>
        {initials}
      </span>
    );
  }

  return (
    <img
      className="team-logo"
      src={src}
      alt={name}
      width={size}
      height={size}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}

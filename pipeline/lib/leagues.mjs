const TIER_0 = new Set([286]); // Serbian Super Liga
const TIER_1 = new Set([2, 3, 848, 39, 140, 135, 78, 61]); // UCL, UEL, UECL, top 5
const TIER_2 = new Set([
  287, 94, 88, 40, 45, 143, 137, 81, 66, 144, 203, 179, 210, 197, 207,
  218, 119, 103, 113, 106, 345, 71, 11, 13, 253, 262, 1, 4, 5, 9,
]);

export function leaguePriority(fixture) {
  const id = fixture?.league?.id;
  if (TIER_0.has(id)) return 0;
  if (TIER_1.has(id)) return 1;
  if (TIER_2.has(id)) return 2;
  if (fixture?.league?.country === 'Serbia') return 2;
  return null;
}

export function groupForFixture(fixture) {
  if (fixture?.league?.country === 'Serbia') return 'srbija';
  const id = fixture?.league?.id;
  if (TIER_1.has(id)) return 'top';
  if (TIER_0.has(id)) return 'srbija';
  return 'ostalo';
}

export function isPriorityFixture(fixture) {
  return leaguePriority(fixture) !== null;
}

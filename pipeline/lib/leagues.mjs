// Football-Data.org free-tier competition ids
export const FREE_TIER = new Set([
  2001, // Champions League
  2021, // Premier League
  2016, // Championship
  2002, // Bundesliga
  2019, // Serie A
  2014, // La Liga
  2015, // Ligue 1
  2003, // Eredivisie
  2017, // Primeira Liga
  2013, // Serie A (Brazil)
  2000, // World Cup
  2018, // European Championship
]);

const TOP_LEAGUES = new Set([2021, 2002, 2019, 2014, 2015, 2003, 2017, 2013, 2001]);

export function leaguePriority(fixture) {
  const id = fixture?.league?.id ?? fixture?.competition?.id;
  if (!FREE_TIER.has(id)) return null;
  if (id === 2021) return 0; // Premier League highest
  if (TOP_LEAGUES.has(id)) return 1;
  return 2;
}

export function groupForFixture(fixture) {
  const id = fixture?.league?.id ?? fixture?.competition?.id;
  if (id === 2021) return 'top';
  if (TOP_LEAGUES.has(id)) return 'top';
  return 'ostalo';
}

export function isPriorityFixture(fixture) {
  const id = fixture?.league?.id ?? fixture?.competition?.id;
  return FREE_TIER.has(id);
}

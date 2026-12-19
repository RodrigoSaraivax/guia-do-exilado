// Browser preview only (#/...?demo=1): the app reads the real list from the author's profile page.
import type { AuthorFilter, AuthorFiltersState } from '../../../../ipc/types';

const PROFILE = 'https://www.pathofexile.com/account/view-profile/Zahduk-0615/item-filters';

const card = (id: string, name: string, tags: AuthorFilter['tags'], followers: number, file: string | null): AuthorFilter => ({
  id,
  name,
  version: '1.0.1a',
  updatedAt: '2026-12-17',
  followers,
  description: '',
  tags,
  url: `https://www.pathofexile.com/item-filter/${id}`,
  file,
});

export function demoAuthorFilters(demo: boolean): AuthorFiltersState {
  if (!demo) return { filters: [], fetchedAt: null, problem: 'login', loggedIn: false, profileUrl: PROFILE };
  return {
    filters: [
      card('demo0001', 'Z - Bow Campanha', ['campaign'], 3, null),
      card('demo0002', 'Z - Daggers Campanha', ['campaign'], 9, null),
      card('demo0003', 'Z - Early Endgame', ['early', 'endgame'], 17, 'Z - Early Endgame.filter'),
      card('demo0004', 'Z - Late Endgame', ['late', 'endgame'], 12, null),
      card('demo0005', 'Z - Uber Endgame', ['uber', 'endgame'], 4, null),
      card('demo0006', 'Z - Service', [], 3, null),
    ],
    fetchedAt: Date.now() - 5 * 60 * 1000,
    problem: null,
    loggedIn: true,
    profileUrl: PROFILE,
  };
}

import type { SiteInfo, SiteSummary } from '../shared/types';

/** What All sites can be sorted by: the name, one of the figures on the cards, or how visitors moved since the period before. */
export const SORTS = ['name', 'visitors', 'change', 'sessions', 'pageviews', 'goals', 'events'] as const;
export type SortBy = (typeof SORTS)[number];
export interface Sort {
  by: SortBy;
  desc: boolean;
}

const byName = (a: SiteSummary, b: SiteSummary) => a.site.domain.localeCompare(b.site.domain);

/** A site without goals ranks below one whose goals nobody reached. */
const figure = (s: SiteSummary, by: Exclude<SortBy, 'name' | 'change'>) => s[by] ?? -1;

/** Visitors now against before, as a ratio; a rise from nothing beats any other. */
const changeOf = (s: SiteSummary) => (s.previous!.visitors === 0 ? (s.visitors > 0 ? Infinity : 0) : s.visitors / s.previous!.visitors - 1);

/** The sites whose domain or name holds the search: the reader's favourites, then the others, each in the order asked; ties go by name, A to Z. */
export function arrange(sites: SiteSummary[], sort: Sort, search: string): SiteSummary[] {
  const wanted = search.trim().toLowerCase();
  const sign = sort.desc ? -1 : 1;
  return sites
    .filter((s) => s.site.domain.includes(wanted) || s.site.name?.toLowerCase().includes(wanted))
    .sort(
      (a, b) =>
        Number(!!b.site.favorite) - Number(!!a.site.favorite) ||
        (sort.by === 'name'
          ? sign * byName(a, b)
          : sort.by === 'change'
            ? // Without a period before to compare with, a site comes last either way.
              Number(!a.previous) - Number(!b.previous) || (a.previous && b.previous ? sign * Math.sign(changeOf(a) - changeOf(b)) || 0 : 0) || byName(a, b)
            : sign * (figure(a, sort.by) - figure(b, sort.by)) || byName(a, b)),
    );
}

/** A site's page: its domain reads better in the address than its number. */
export const pathOf = (site: SiteInfo) => `#/site/${site.domain}`;

/** The site named in the address: by its domain, or by its number for links made before 0.4.2. */
export const siteFromPath = (sites: SiteInfo[], path: string | undefined) =>
  path === undefined ? undefined : sites.find((s) => s.domain === path || String(s.id) === path);

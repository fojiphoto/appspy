/**
 * Types for the Steam Trends page, and the three estimate models it shows.
 *
 * Everything in a row is read from Steam by scripts/steam/collect.mjs. Steam publishes no wishlist,
 * sales or revenue numbers, so those three are estimated below from public numbers (followers and
 * review counts), and the page labels them "Est." wherever they appear.
 *
 * The data is split so a view loads only what it shows (public/data/steam/):
 *   meta.json          date, run report, coverage, division rules
 *   list-<name>.json   SteamRow[] in the list's order
 *   details/<n>.json   appid -> SteamDetail, for floor(appid / 10) % 50 === n
 *   index.json         every upcoming game on Steam (about 62,000) plus every listed game, for search
 * Empty fields are left out of the files, so most fields below are optional.
 */

export type Division = 'AAA' | 'AA' | 'Indie';
export type SteamListName = 'wishlist' | 'comingsoon' | 'upcoming' | 'topsellers' | 'mostplayed' | 'newreleases';

export interface SteamRow {
  appid: number;
  name: string;
  developers?: string[];
  publishers?: string[];
  division: Division;
  /** The release as Steam phrases it: "Feb 23, 2027", "Q2 2027", "2026", "To be announced". */
  releaseText?: string;
  /** "YYYY-MM-DD" when Steam gives an exact day. */
  releaseDate?: string;
  comingSoon?: boolean;
  earlyAccess?: boolean;
  free?: boolean;
  /** Full price in US cents, before any sale. The revenue estimate uses this. */
  priceCents?: number;
  /** Today's price as Steam shows it, sale included. */
  price?: string;
  discountPct?: number;
  tags?: string[];
  reviewCount?: number;
  reviewPct?: number;
  demo?: boolean;
  playtest?: boolean;
  capsule?: string;
  /** Members of the game's Steam community hub, the public count Steam shows as "followers". */
  followers?: number;
  /** The day that follower count was read; earlier than the data date when Steam limited reading. */
  followersOn?: string;
  followersD1?: number;
  followersD7?: number;
  reviewsD1?: number;
  playersNow?: number;
  peakPlayers?: number;
  lastWeekRank?: number;
  /** Position in this list, and in the same list in the previous snapshot. */
  rank: number;
  prevRank?: number;
  /** Position in Steam's Top Wishlisted, the popularity measure for upcoming games. */
  wishlistRank?: number;
}

export interface SteamDetail {
  aaaBy?: string;
  allDevelopers?: string[];
  allPublishers?: string[];
  allTags?: string[];
  fullPrice?: string;
  reviewLabel?: string;
  platforms?: string[];
  deck?: string;
  vr?: boolean;
  languages?: number;
  fullAudio?: number;
  description?: string;
  header?: string;
  screenshots?: string[];
  trailer?: string;
  links?: string[];
  ageRating?: number;
}

export interface SteamMeta {
  date: string;
  generatedAt: string;
  previous: string | null;
  weekAgo: string | null;
  run: {
    games: number;
    lists: Record<SteamListName, number>;
    coverage: Record<string, { read: number; steamTotal: number; asked: number }>;
    followers_read: number;
    followers_carried?: number;
    followers_asked: number;
    seconds: number;
  };
  rules: { aaaPublishers: string[]; indieTag: number };
}

/**
 * appid -> [name, wishlist, upcoming, topsellers, mostplayed, newreleases rank (0 = not on it), last].
 * last is 1 / 0 for "on All upcoming" for a listed game, or, for an upcoming game on no list, its
 * release text as Steam shows it.
 */
export type SteamIndex = Record<string, [string, number, number, number, number, number, number | string]>;

/** Steam's image CDN; image paths in the data are relative to it. */
export const STEAM_CDN = 'https://shared.fastly.steamstatic.com/store_item_assets/';
export const steamImg = (path?: string) => (!path ? undefined : /^https?:/.test(path) ? path : STEAM_CDN + path);

/**
 * Wishlists from followers. A rule of thumb used across the indie industry: a game has roughly
 * 7 to 15 wishlists for every follower of its Steam page. A range, because the ratio varies a lot
 * by genre and by how the game was marketed.
 */
export const WISHLISTS_PER_FOLLOWER = [7, 15] as const;
export function estWishlists(followers: number | null | undefined) {
  if (followers == null) return null;
  return { low: Math.round(followers * WISHLISTS_PER_FOLLOWER[0]), high: Math.round(followers * WISHLISTS_PER_FOLLOWER[1]) };
}

/**
 * Copies sold from reviews: the "Boxleiter method". Steam games sell roughly 20 to 60 copies for
 * every review they get; older and cheaper games sit at the high end. Free games are not sales.
 */
export const SALES_PER_REVIEW = [20, 60] as const;
export function estSales(g: Pick<SteamRow, 'reviewCount' | 'free'>) {
  if (g.free || !g.reviewCount) return null;
  return { low: g.reviewCount * SALES_PER_REVIEW[0], high: g.reviewCount * SALES_PER_REVIEW[1] };
}

/** Gross revenue: estimated copies x the full US price. Before Steam's cut, refunds, discounts and regional prices. */
export function estRevenue(g: Pick<SteamRow, 'reviewCount' | 'free' | 'priceCents'>) {
  const sales = estSales(g);
  if (!sales || !g.priceCents) return null;
  return { low: Math.round((sales.low * g.priceCents) / 100), high: Math.round((sales.high * g.priceCents) / 100) };
}

export function compact(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${(n / 1e6).toFixed(abs >= 1e7 ? 1 : 2)}M`;
  if (abs >= 1e3) return `${(n / 1e3).toFixed(abs >= 1e4 ? 0 : 1)}K`;
  return String(n);
}

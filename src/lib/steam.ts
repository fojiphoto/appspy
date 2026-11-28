/**
 * Types for the Steam Trends page, and the three estimate models it shows.
 *
 * Everything in `SteamGame` is read from Steam by scripts/steam/collect.mjs. Steam publishes no
 * wishlist, sales or revenue numbers, so those three are estimated below from public numbers
 * (followers and review counts), and the page labels them "Est." wherever they appear.
 */

export type Division = 'AAA' | 'AA' | 'Indie';

export interface SteamGame {
  appid: number;
  name: string;
  developers: string[];
  publishers: string[];
  division: Division;
  /** The AAA publisher that put the game in AAA. */
  aaaBy: string | null;
  /** The release as Steam phrases it: "Feb 23, 2027", "Q2 2027", "2026", "To be announced". */
  releaseText: string | null;
  /** "YYYY-MM-DD" when Steam gives an exact day. */
  releaseDate: string | null;
  comingSoon: boolean;
  earlyAccess: boolean;
  free: boolean;
  /** Full price in US cents, before any sale. The revenue estimate uses this. */
  priceCents: number | null;
  /** Today's price as Steam shows it, sale included. */
  price: string | null;
  /** The price before today's sale, when there is one. */
  fullPrice?: string | null;
  discountPct: number;
  tags: string[];
  reviewCount: number;
  reviewPct: number | null;
  reviewLabel: string | null;
  platforms: string[];
  deck: string | null;
  vr: boolean;
  languages: number;
  fullAudio: number;
  demo: boolean;
  playtest: boolean;
  description: string;
  header: string | null;
  capsule: string | null;
  screenshots: string[];
  trailer: string | null;
  links: string[];
  ageRating: number | null;
  /** Members of the game's Steam community hub, the public count Steam shows as "followers". */
  followers?: number | null;
  /** The day that follower count was read; earlier than the data date when Steam limited reading. */
  followersOn?: string;
  followersD1?: number;
  followersD7?: number;
  reviewsD1?: number;
  playersNow?: number | null;
  /** Most Played chart only: the week's peak concurrent players. */
  peakPlayers?: number;
  lastWeekRank?: number | null;
}

export type SteamListName = 'wishlist' | 'upcoming' | 'topsellers' | 'mostplayed' | 'newreleases';

export interface SteamData {
  date: string;
  generatedAt: string;
  previous: string | null;
  weekAgo: string | null;
  run: { games: number; lists: Record<string, number>; followers_read: number; followers_carried?: number; followers_asked: number; seconds: number };
  rules: { aaaPublishers: string[]; indieTag: number };
  lists: Record<SteamListName, number[]>;
  /** Yesterday's appid -> rank for each list. */
  before: Record<string, Record<string, number>> | null;
  games: Record<string, SteamGame>;
}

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
export function estSales(g: Pick<SteamGame, 'reviewCount' | 'free'>) {
  if (g.free || !g.reviewCount) return null;
  return { low: g.reviewCount * SALES_PER_REVIEW[0], high: g.reviewCount * SALES_PER_REVIEW[1] };
}

/** Gross revenue: estimated copies x the full US price. Before Steam's cut, refunds, discounts and regional prices. */
export function estRevenue(g: Pick<SteamGame, 'reviewCount' | 'free' | 'priceCents'>) {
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

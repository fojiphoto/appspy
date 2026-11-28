import type { Metadata } from 'next';
import SteamTrendsClient from './SteamTrendsClient';

export const metadata: Metadata = {
  title: 'Steam Trends: most wishlisted, upcoming, new and top selling games — AppSpy',
  description:
    'The 500 most wishlisted upcoming Steam games, Popular Upcoming, Top Sellers, new releases and Most Played, with followers, players, reviews and tags. Updated from Steam every day.',
};

/**
 * The data (public/data/steam/latest.json, about 1 MB) is loaded by the browser rather than built
 * into the page, so the page itself stays small. The daily workflow commits a new file each
 * morning, which redeploys the site.
 */
export default function SteamTrendsPage() {
  return <SteamTrendsClient />;
}

import type { MetadataRoute } from 'next';

const BASE = 'https://appspy.factorialstudio.com';

/**
 * The pages worth a search result. Left out: /app (one page per app id, reached from the lists)
 * and the five pages that only say "coming soon" (ad-lookup, alerts, aso-tools, availability,
 * statistics). The two tracker pages change every day; the rest are tools.
 */
const DAILY = ['/top-new-games', '/steam-trends'];
const TOOLS = ['/', '/top-charts', '/new-releases', '/trending', '/market', '/explorer', '/keyword', '/compare', '/collections', '/sdks', '/search', '/publisher'];

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  return [
    ...DAILY.map((path) => ({ url: BASE + path, lastModified: now, changeFrequency: 'daily' as const, priority: 1 })),
    ...TOOLS.map((path) => ({ url: BASE + path, lastModified: now, changeFrequency: 'weekly' as const, priority: path === '/' ? 0.9 : 0.6 })),
  ];
}

import type { MetadataRoute } from 'next';

/** Lets search engines crawl the pages, not the data API, and points them at the sitemap. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/api/'] },
    sitemap: 'https://appspy.factorialstudio.com/sitemap.xml',
    host: 'https://appspy.factorialstudio.com',
  };
}

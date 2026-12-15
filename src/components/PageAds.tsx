'use client';

import { usePathname } from 'next/navigation';
import AdSlot from './AdSlot';

/**
 * The two ads every content page carries, placed once in the layout:
 *
 *   top     a responsive banner between the top bar and the page, so it is above the fold
 *           without sitting inside a table or a chart. Not on the home page, whose hero is built
 *           to fill the first screen.
 *   bottom  a native multiplex after the page's last section, where a reader who reached the end
 *           is looking for somewhere to go next.
 *
 * AdSlot itself leaves out the "coming soon" pages (NO_AD_PATHS in src/lib/ads.ts).
 */
export default function PageAds({ position }: { position: 'top' | 'bottom' }) {
  const pathname = usePathname();
  if (position === 'top') {
    if (pathname === '/') return null;
    return <AdSlot placement="banner" minHeight={90} className="px-4 md:px-6 pt-4" />;
  }
  return <AdSlot placement="multiplex" minHeight={280} className="px-4 md:px-6 pt-6 pb-10" />;
}

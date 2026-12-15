'use client';

import { usePathname } from 'next/navigation';
import AdSlot from './AdSlot';

/**
 * The ads every content page carries, placed once in the layout:
 *
 *   top     a responsive banner between the top bar and the page, above the fold without
 *           sitting inside a table. On the home page it goes under the hero instead, whose
 *           design fills the first screen.
 *   bottom  after the page's last section: an in-article unit, two 300x250 rectangles side by
 *           side (stacked on a phone) and a native multiplex.
 *
 * Side rails are in AdRails. AdSlot itself leaves out the "coming soon" pages
 * (NO_AD_PATHS in src/lib/ads.ts).
 */
export default function PageAds({ position }: { position: 'top' | 'bottom' }) {
  const pathname = usePathname();
  if (position === 'top') {
    if (pathname === '/') return null;
    return <AdSlot placement="banner" minHeight={90} className="px-4 md:px-6 pt-4" />;
  }
  return (
    <div className="px-4 md:px-6 pt-8 pb-10 space-y-8">
      {pathname === '/' && <AdSlot placement="banner" minHeight={90} />}
      <AdSlot placement="inArticle" minHeight={200} />
      <div className="flex flex-wrap justify-center gap-6">
        <AdSlot placement="rect" width={300} height={250} />
        <AdSlot placement="rect" width={300} height={250} className="hidden md:flex" />
      </div>
      <AdSlot placement="multiplex" minHeight={280} />
    </div>
  );
}

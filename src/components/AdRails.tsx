'use client';

import AdSlot from './AdSlot';

/**
 * Skyscrapers beside the page content, desktop only, sticky so they stay in view while a long
 * table scrolls (vertical sticky units on desktop are within the Better Ads standard).
 *
 *   right   300x600 from 1536 px wide, 160x600 from 1280 px
 *   left    160x600 from 1800 px, where the page has room for both without squeezing tables
 *
 * Under 1280 px no rail renders at all; the list ads and the bottom stack carry those screens.
 */
export function RightRail() {
  return (
    <aside className="hidden xl:block shrink-0 pr-4 pt-4">
      <div className="sticky top-4">
        <AdSlot placement="rail" width={300} height={600} className="hidden 2xl:flex" />
        <AdSlot placement="rail" width={160} height={600} className="flex 2xl:hidden" />
      </div>
    </aside>
  );
}

export function LeftRail() {
  return (
    <aside className="hidden min-[1800px]:block shrink-0 pl-4 pt-4">
      <div className="sticky top-4">
        <AdSlot placement="rail" width={160} height={600} />
      </div>
    </aside>
  );
}

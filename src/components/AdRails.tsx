'use client';

import AdSlot from './AdSlot';

/**
 * Skyscrapers beside the page content, desktop only, sticky so they stay in view while a long
 * table scrolls (vertical sticky units on desktop are within the Better Ads standard).
 *
 *   right   300x600 from 1536 px wide, 160x600 from 1280 px
 *   left    160x600 from 1536 px
 *
 * A skyscraper Google leaves empty asks once for a different shape in its place (a 300x250, or
 * a 160x600 from another unit), and the column keeps its width either way, so both sides of
 * the page always hold an ad space. Under 1280 px no rail renders; the list ads and the bottom
 * stack carry those screens.
 */
const RAIL_300 = { placement: 'rail', width: 300, height: 600, fallback: { placement: 'rect', width: 300, height: 250 } } as const;
const RAIL_160 = { placement: 'rail', width: 160, height: 600, fallback: { placement: 'banner', width: 160, height: 600 } } as const;

export function RightRail() {
  return (
    <aside className="hidden xl:block shrink-0 pr-4 pt-4">
      <div className="sticky top-4">
        <AdSlot {...RAIL_300} keepSpace className="hidden 2xl:flex" />
        <AdSlot {...RAIL_160} keepSpace className="flex 2xl:hidden" />
      </div>
    </aside>
  );
}

export function LeftRail() {
  return (
    <aside className="hidden 2xl:block shrink-0 pl-4 pt-4">
      <div className="sticky top-4">
        <AdSlot {...RAIL_160} keepSpace />
      </div>
    </aside>
  );
}

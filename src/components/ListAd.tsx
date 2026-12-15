'use client';

import AdSlot from './AdSlot';

/**
 * A banner between rows of a list or grid. Pages call it every LIST_AD_EVERY rows
 * (adAfterRow in src/lib/ads.ts). A display banner, labelled, never a native in-feed unit, so it
 * cannot pass for a row of data.
 *
 *   <ListAd />                 inside a flex/stack list or a grid (spans every column)
 *   <ListAd colSpan={9} />     inside a <tbody>: renders its own table row
 */
export default function ListAd({ colSpan }: { colSpan?: number }) {
  const ad = <AdSlot placement="feed" minHeight={90} className="py-3" />;
  if (colSpan) {
    return (
      <tr className="ad-row">
        <td colSpan={colSpan} className="px-0">
          {ad}
        </td>
      </tr>
    );
  }
  return <div className="col-span-full">{ad}</div>;
}

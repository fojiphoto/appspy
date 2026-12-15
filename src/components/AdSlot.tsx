'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import Script from 'next/script';
import { ADSENSE_CLIENT, ADSENSE_SCRIPT_URL, AD_NATIVE, AD_SLOTS, pageHasAds, type AdPlacement } from '@/lib/ads';

/**
 * One AdSense unit, ported from GameZone's (gameportal components/AdSlot.tsx).
 *
 * Space is reserved up front so the page does not jump when the ad arrives, and the whole slot,
 * label included, collapses if Google has nothing to show or an ad blocker stops the script: an
 * empty "Advertisement" box is worse than no box.
 */

/** No AdSense script by now means an ad blocker stopped it, or it failed. */
const BLOCKED_AFTER_MS = 8000;

const DEV = process.env.NODE_ENV !== 'production';

export default function AdSlot({ placement, minHeight = 90, className = '' }: {
  placement: AdPlacement;
  /** Height reserved before the unit fills. */
  minHeight?: number;
  className?: string;
}) {
  const pathname = usePathname();
  if (!pageHasAds(pathname)) return null;
  // Keyed on the path: client-side navigation reuses the layout, and an <ins> AdSense has
  // already filled is never filled again.
  return <Unit key={pathname} placement={placement} minHeight={minHeight} className={className} />;
}

function Unit({ placement, minHeight, className }: { placement: AdPlacement; minHeight: number; className: string }) {
  const ref = useRef<HTMLModElement>(null);
  const [collapsed, setCollapsed] = useState(false);
  const native = AD_NATIVE[placement];

  useEffect(() => {
    const ins = ref.current;
    if (!ins) return;

    // Strict mode runs effects twice; a second push for the same <ins> throws.
    if (!ins.dataset.adsbygoogleStatus) {
      try {
        ((window as unknown as { adsbygoogle: unknown[] }).adsbygoogle =
          (window as unknown as { adsbygoogle?: unknown[] }).adsbygoogle || []).push({});
      } catch {
        // The slot never gets a status, so the timer below collapses it.
      }
    }

    const check = () => {
      const status = ins.getAttribute('data-ad-status');
      if (status === 'unfilled') setCollapsed(true);
      if (status === 'filled') setCollapsed(false);
    };
    const observer = new MutationObserver(check);
    observer.observe(ins, { attributes: true, attributeFilter: ['data-ad-status'] });
    check();

    // Only a slot the script never touched counts as blocked. One it has taken but not filled
    // is usually below the fold, and AdSense fills those as the reader scrolls near.
    const timer = setTimeout(() => {
      if (!ins.getAttribute('data-adsbygoogle-status')) setCollapsed(true);
    }, BLOCKED_AFTER_MS);

    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  }, []);

  return (
    <div className={`ad-slot ${className}`} hidden={collapsed}>
      <Script id="adsense" src={ADSENSE_SCRIPT_URL} strategy="afterInteractive" crossOrigin="anonymous" />
      <span className="ad-slot__label">Advertisement</span>
      <ins
        ref={ref}
        className="adsbygoogle"
        style={{ display: 'block', width: '100%', minHeight }}
        data-ad-client={ADSENSE_CLIENT}
        data-ad-slot={AD_SLOTS[placement]}
        {...(native ?? { 'data-ad-format': 'horizontal', 'data-full-width-responsive': 'true' })}
        {...(DEV && { 'data-adtest': 'on' })}
      />
    </div>
  );
}

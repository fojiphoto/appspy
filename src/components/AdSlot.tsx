'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import Script from 'next/script';
import { ADSENSE_CLIENT, ADSENSE_SCRIPT_URL, AD_NATIVE, AD_SLOTS, pageHasAds, type AdPlacement } from '@/lib/ads';

/**
 * One AdSense unit, ported from GameZone's (gameportal components/AdSlot.tsx).
 *
 * Either a fixed size (`width` + `height`: rails and rectangles) or full-width responsive
 * (banners and native units). Space is reserved up front so the page does not jump when the ad
 * arrives, and the whole slot, label included, collapses if Google has nothing to show or an ad
 * blocker stops the script: an empty "Advertisement" box is worse than no box.
 */

/** No AdSense script by now means an ad blocker stopped it, or it failed. */
const BLOCKED_AFTER_MS = 8000;

const DEV = process.env.NODE_ENV !== 'production';

interface Props {
  placement: AdPlacement;
  width?: number;
  height?: number;
  /** Height reserved for a responsive unit before it fills. */
  minHeight?: number;
  className?: string;
  /**
   * Asked for in this slot's place when Google returns no ad for it, once. The rails use it: a
   * 300x600 has far fewer bidders than a 300x250, so an unfilled skyscraper asks for a
   * rectangle instead of leaving the side of the page empty.
   */
  fallback?: { placement: AdPlacement; width?: number; height?: number; minHeight?: number };
  /** Keep the slot's space when it stays empty, so the page does not shift (the rails). */
  keepSpace?: boolean;
}

export default function AdSlot(props: Props) {
  const pathname = usePathname();
  if (!pageHasAds(pathname)) return null;
  // Keyed on the path: client-side navigation reuses the layout, and an <ins> AdSense has
  // already filled is never filled again.
  return <Unit key={pathname} {...props} />;
}

function parseStyle(css: string): React.CSSProperties {
  return Object.fromEntries(
    css.split(';').filter(Boolean).map((d) => {
      const [k, v] = d.split(':');
      return [k.trim().replace(/-([a-z])/g, (_, c) => c.toUpperCase()), v.trim()];
    })
  );
}

function Unit({ placement, width, height, minHeight = 90, className = '', fallback, keepSpace }: Props) {
  const ref = useRef<HTMLModElement>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [unfilled, setUnfilled] = useState(false);
  const fixed = !!(width && height);
  const { style: nativeStyle, ...native } = AD_NATIVE[placement] ?? {};

  useEffect(() => {
    const ins = ref.current;
    if (!ins) return;
    // A unit hidden by a breakpoint (a rail on a narrow screen) has no width, and AdSense
    // rejects it. It is simply not requested.
    if (ins.offsetWidth === 0) return;

    // Strict mode runs effects twice; a second push for the same <ins> throws.
    if (!ins.dataset.adsbygoogleStatus) {
      try {
        const w = window as unknown as { adsbygoogle?: unknown[] };
        (w.adsbygoogle = w.adsbygoogle || []).push({});
      } catch {
        // The slot never gets a status, so the timer below collapses it.
      }
    }

    const check = () => {
      const status = ins.getAttribute('data-ad-status');
      if (status === 'unfilled') { setUnfilled(true); setCollapsed(true); }
      if (status === 'filled') { setUnfilled(false); setCollapsed(false); }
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

  const style: React.CSSProperties = fixed
    ? { display: 'inline-block', width, height }
    : { display: 'block', width: '100%', minHeight, ...(nativeStyle ? parseStyle(nativeStyle) : {}) };

  if (unfilled && fallback) {
    return <Unit {...fallback} className={className} keepSpace={keepSpace} />;
  }
  if (collapsed && keepSpace) {
    return <div className={`ad-slot ${className}`} style={{ width, minHeight: height }} aria-hidden="true" />;
  }

  return (
    <div className={`ad-slot ${className}`} hidden={collapsed}>
      <Script id="adsense" src={ADSENSE_SCRIPT_URL} strategy="afterInteractive" crossOrigin="anonymous" />
      <span className="ad-slot__label">Advertisement</span>
      <ins
        ref={ref}
        className="adsbygoogle"
        style={style}
        data-ad-client={ADSENSE_CLIENT}
        data-ad-slot={AD_SLOTS[placement]}
        {...(Object.keys(native).length
          ? native
          : !fixed && { 'data-ad-format': 'horizontal', 'data-full-width-responsive': 'true' })}
        {...(DEV && { 'data-adtest': 'on' })}
      />
    </div>
  );
}

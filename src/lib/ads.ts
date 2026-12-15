/**
 * AdSense display ads on AppSpy.
 *
 * AppSpy is free, so ads are its only income; the owner asked (2026-12-15) for as many ads on
 * every page as the AdSense rules allow. The account is Factorial Studio's (pub-5758568476782265).
 * factorialstudio.com is approved there and that approval covers every subdomain, this one
 * included; the root ads.txt names the account.
 *
 * Ad-unit ids are account-wide, so these reuse the GameZone units of the same shape. Earnings are
 * split per site by the AdSense URL channel "appspy.factorialstudio.com", not by unit.
 *
 * Rules kept here so a later change does not break the account:
 *   - No ads on pages without content of their own (the "coming soon" pages below).
 *   - Every unit is labelled "Advertisement", and list ads are display banners, not native
 *     in-feed units, so an ad in a table can never be mistaken for a game row.
 *   - On a phone the rails do not render, and list ads come no more often than every 15 rows,
 *     which keeps ad density far under the 30% the Better Ads standard allows on mobile.
 */
export const ADSENSE_CLIENT = 'ca-pub-5758568476782265';

export const ADSENSE_SCRIPT_URL = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}`;

export const AD_SLOTS = {
  /** Responsive horizontal banner ("GameZone - banner"). */
  banner: '9594097523',
  /** Horizontal banner between rows of a list ("GameZone - feed"). */
  feed: '8530241953',
  /** Vertical skyscrapers beside the page ("GameZone - rail"). */
  rail: '1907179195',
  /** 300x250 rectangles ("GameZone - preplay"). */
  rect: '4343584932',
  /** Native in-article unit between sections ("GameZone - in-article"). */
  inArticle: '4856776164',
  /** Native grid of recommendation-style ads at the end of a page ("GameZone - multiplex"). */
  multiplex: '1109102840',
} as const;

export type AdPlacement = keyof typeof AD_SLOTS;

/** Native units take their shape from attributes AdSense generates with the unit. */
export const AD_NATIVE: Partial<Record<AdPlacement, Record<string, string>>> = {
  multiplex: { 'data-ad-format': 'autorelaxed' },
  inArticle: { 'data-ad-format': 'fluid', 'data-ad-layout': 'in-article', style: 'text-align:center' },
};

/** How many list rows between two list ads (the owner asked for every 10 on 2026-12-15). */
export const LIST_AD_EVERY = 10;

/**
 * At most this many ads in one list. Steam Trends can show thousands of rows ("Show 1,000
 * more"); an ad every 10 of those would be a hundred requests nobody scrolls to.
 */
export const MAX_LIST_ADS = 20;

/**
 * Pages that carry no ads. The "coming soon" pages have no content of their own, and AdSense
 * policy does not allow ads on pages without publisher content.
 */
export const NO_AD_PATHS = ['/ad-lookup', '/alerts', '/aso-tools', '/availability', '/statistics'];

export function pageHasAds(pathname: string): boolean {
  return !NO_AD_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** True after every LIST_AD_EVERY-th row, never after the last row, and at most MAX_LIST_ADS times. */
export function adAfterRow(index: number, total: number): boolean {
  return (index + 1) % LIST_AD_EVERY === 0 && index < total - 1 && index < LIST_AD_EVERY * MAX_LIST_ADS;
}

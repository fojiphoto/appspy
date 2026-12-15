/**
 * AdSense display ads on AppSpy.
 *
 * The account is Factorial Studio's (pub-5758568476782265). factorialstudio.com is approved there
 * and that approval covers every subdomain, this one included; the root ads.txt names the account.
 *
 * Ad-unit ids are account-wide, so these reuse the GameZone units of the same shape. Give AppSpy
 * its own units here if its earnings ever need reporting apart from GameZone's.
 */
export const ADSENSE_CLIENT = 'ca-pub-5758568476782265';

export const ADSENSE_SCRIPT_URL = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}`;

export const AD_SLOTS = {
  /** Responsive horizontal banner at the top of a page ("GameZone - banner"). */
  banner: '9594097523',
  /** Native grid of recommendation-style ads at the end of a page ("GameZone - multiplex"). */
  multiplex: '1109102840',
} as const;

export type AdPlacement = keyof typeof AD_SLOTS;

/** Native units take their shape from attributes AdSense generates with the unit. */
export const AD_NATIVE: Partial<Record<AdPlacement, Record<string, string>>> = {
  multiplex: { 'data-ad-format': 'autorelaxed' },
};

/**
 * Pages that carry no ads. The "coming soon" pages have no content of their own, and AdSense
 * policy does not allow ads on pages without publisher content.
 */
export const NO_AD_PATHS = ['/ad-lookup', '/alerts', '/aso-tools', '/availability', '/statistics'];

export function pageHasAds(pathname: string): boolean {
  return !NO_AD_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

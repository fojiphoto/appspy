import Script from 'next/script';

/**
 * Google Analytics 4, on every page, loaded at once with no consent banner (owner's decision,
 * 2026-11-30). The same property as factorialstudio.com and GameZone (G-BT9PWTTM6P); filter the
 * reports by hostname to see AppSpy alone. GA4's enhanced measurement records the page views of
 * client-side navigation, so no route listener is needed.
 *
 * Consent defaults match GameZone's: ad and analytics storage are denied in the EEA, the UK and
 * Switzerland, where consent is required, and granted elsewhere. AdSense reads these signals, so
 * a blanket "denied" (as before ads, 2026-12-15) would have limited every visitor to
 * non-personalised ads. AdSense's own consent message, once set up, updates the same signals.
 */
const CONSENT_REGIONS = [
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE',
  'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE',
  'IS', 'LI', 'NO', 'GB', 'CH',
];
const GA_ID = 'G-BT9PWTTM6P';

export default function Analytics() {
  return (
    <>
      <Script src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`} strategy="afterInteractive" />
      <Script id="ga4" strategy="afterInteractive">
        {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied', wait_for_update: 500, region: ${JSON.stringify(CONSENT_REGIONS)} });
gtag('consent', 'default', { ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted', analytics_storage: 'granted' });
gtag('js', new Date());
gtag('config', '${GA_ID}', { anonymize_ip: true });`}
      </Script>
    </>
  );
}

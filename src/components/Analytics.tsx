import Script from 'next/script';

/**
 * Google Analytics 4, on every page, loaded at once with no consent banner (owner's decision,
 * 2026-11-30). The same property as factorialstudio.com and GameZone (G-BT9PWTTM6P); filter the
 * reports by hostname to see AppSpy alone. GA4's enhanced measurement records the page views of
 * client-side navigation, so no route listener is needed. Ad storage stays denied: no ads here.
 */
const GA_ID = 'G-BT9PWTTM6P';

export default function Analytics() {
  return (
    <>
      <Script src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`} strategy="afterInteractive" />
      <Script id="ga4" strategy="afterInteractive">
        {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
gtag('js', new Date());
gtag('config', '${GA_ID}', { anonymize_ip: true });`}
      </Script>
    </>
  );
}

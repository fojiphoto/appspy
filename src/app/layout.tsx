import type { Metadata } from "next";
import { Geist } from "next/font/google";
import "./globals.css";
import Sidebar from "@/components/Sidebar";
import Topbar from "@/components/Topbar";
import Analytics from "@/components/Analytics";
import PageAds from "@/components/PageAds";
import { LeftRail, RightRail } from "@/components/AdRails";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });

export const metadata: Metadata = {
  // Makes the og:image and twitter:image URLs absolute. Link-preview crawlers ignore relative ones.
  metadataBase: new URL("https://appspy.factorialstudio.com"),
  title: "AppSpy by Factorial Studio — App Market Intelligence",
  description: "Free app intelligence platform by Factorial Studio Private Limited. Top charts, download estimates, revenue insights from Google Play & App Store.",
  // The image tags themselves come from opengraph-image.tsx and twitter-image.tsx.
  openGraph: { siteName: "AppSpy by Factorial Studio", type: "website" },
  twitter: { card: "summary_large_image" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geistSans.variable} h-full antialiased`}>
      <body className="h-full bg-[#0d0f14] text-white">
        <div className="flex h-screen overflow-hidden">
          <Sidebar />
          <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
            <Topbar />
            <main className="flex-1 overflow-y-auto">
              <div className="flex min-h-full">
                <LeftRail />
                <div className="flex-1 min-w-0">
                  <PageAds position="top" />
                  {children}
                  <PageAds position="bottom" />
                </div>
                <RightRail />
              </div>
            </main>
          </div>
        </div>
        <Analytics />
      </body>
    </html>
  );
}

import "@fontsource-variable/archivo/wdth.css";
import "./globals.css";
import type { Metadata } from "next";

const description = "Earnest holds a market maker's fee in escrow on Solana and releases it only for liquidity that was really there, measured with CoinGecko data.";

export const metadata: Metadata = {
  // Absolute links for the preview card. Override with NEXT_PUBLIC_SITE_URL once there is a custom domain.
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://earnest-rust.vercel.app"),
  title: "Earnest — market making, paid on proof",
  description,
  openGraph: { title: "Earnest — market making, paid on proof", description, siteName: "Earnest", type: "website" },
  twitter: { card: "summary_large_image", title: "Earnest — market making, paid on proof", description },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

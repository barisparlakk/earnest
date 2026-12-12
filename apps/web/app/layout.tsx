import "@fontsource-variable/archivo/wdth.css";
import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Earnest — market making, paid on proof",
  description: "Earnest holds a market maker's fee in escrow on Solana and releases it only for liquidity that was really there, measured with CoinGecko data.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

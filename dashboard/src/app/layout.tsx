import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "OmniQuant Agent Matrix | Cross-Chain Multi-Agent Execution Hub",
  description: "OmniQuant hackathon dashboard for cross-chain multi-agent yield execution.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="antialiased">{children}</body>
    </html>
  );
}

import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/plus-jakarta-sans";
import "@fontsource/cinzel/700.css";
import "@fontsource/cinzel/900.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Desk Rivals — Flick. Knock. Rule the desk.",
  description:
    "The competitive school-desk pen-fighting game. Flick ballpoint pens across the desk, knock your rivals off the edge and climb the ranked ladder.",
  applicationName: "Desk Rivals",
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = {
  themeColor: "#121110",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-bg text-ink antialiased">{children}</body>
    </html>
  );
}

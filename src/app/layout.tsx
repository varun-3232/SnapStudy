import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/next";
import { PwaRegistrar } from "@/components/PwaRegistrar";
import "./globals.css";

export const metadata: Metadata = {
  title: "SnapStudy — Classroom Notes, PYQ Memory & Exam Prep",
  description:
    "AI study companion for your class: digitized handwritten notes, auto-sorted PYQs with repeat frequency, and grounded exam prep.",
  applicationName: "SnapStudy",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      {
        url: "/icons/apple-touch-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "SnapStudy",
  },
};

export const viewport: Viewport = {
  themeColor: "#c96442",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <PwaRegistrar />
        {children}
        <Analytics />
      </body>
    </html>
  );
}

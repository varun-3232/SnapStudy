import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ClassMind AI — Classroom Notes, PYQ Memory & Exam Prep",
  description:
    "AI study companion for your class: digitized handwritten notes, auto-sorted PYQs with repeat frequency, and grounded exam prep.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}

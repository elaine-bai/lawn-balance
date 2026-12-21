import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "LawnBALANCE — Irrigation & Nitrogen Budget Planner",
  description:
    "Science-backed homeowner lawn irrigation and nitrogen-budget planner built to prevent nitrogen leaching.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Figtree:wght@400;500;600;700&family=Sora:wght@500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}

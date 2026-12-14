import type { Metadata } from "next";
import { headers } from "next/headers";
import "./globals.css";

export const metadata: Metadata = {
  title: "CAMPUSLY — College Community & Campus Operating System",
  description:
    "Private, college-scoped platform for campus administration, departments, clubs, events, opportunities, and student community.",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>): Promise<React.JSX.Element> {
  // Reading incoming request headers ensures dynamic SSR so Next.js injects the per-request CSP nonce.
  const requestHeaders = await headers();
  void requestHeaders.get("x-nonce");

  return (
    <html lang="en">
      <body className="min-h-screen bg-background text-foreground antialiased">{children}</body>
    </html>
  );
}

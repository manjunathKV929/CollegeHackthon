import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CAMPUSLY — College Community & Campus Operating System",
  description:
    "Private, college-scoped platform for campus administration, departments, clubs, events, opportunities, and student community.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>): React.JSX.Element {
  return (
    <html lang="en">
      <body className="min-h-screen bg-background text-foreground antialiased">{children}</body>
    </html>
  );
}

import type { Metadata } from "next";

import { Navbar } from "@/components/site/navbar";
import "./globals.css";

export const metadata: Metadata = {
  title: "MileStack — Code & Design Escrow",
  description:
    "Milestone-based escrow for freelancers and clients. Funds locked on deposit, released on verified delivery — GitHub PRs, Figma approvals, or manual review.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-background font-sans text-foreground">
        <Navbar />
        {children}
      </body>
    </html>
  );
}

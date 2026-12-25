import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"] });

// Pinch-to-zoom stays available. Inputs are all 16px or larger, so iPhone
// doesn't auto-zoom when you tap into one.
export const viewport: Viewport = {
  themeColor: "#FFFFFF",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover", // lets the Save bar sit above the iPhone home indicator
};

// Tells Apple to treat this as a real app and hides the Safari URL bar
export const metadata: Metadata = {
  title: "Gym Tracker",
  description: "A minimalist, private workout and progression tracker.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "GymTracker",
  },
  icons: { apple: "/icon-192.png" },
  formatDetection: {
    telephone: false, // Stops iOS from turning "3 x 10" into clickable phone numbers
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={inter.className}>{children}</body>
    </html>
  );
}

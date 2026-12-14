import type { Metadata } from "next";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./globals.css";
import "./calendar.css";
import { AuthProvider } from "@descope/nextjs-sdk";

export const metadata: Metadata = {
  title: "Agentic Calendar | AI Executive Assistant",
  description:
    "Find time together, prepare meeting agendas and review invitations before they go out.",
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const projectId = process.env.NEXT_PUBLIC_DESCOPE_PROJECT_ID;
  const options = {
    sameSite: "Lax" as const,
    secure: process.env.NODE_ENV !== "development",
  };
  return (
    <html lang="en">
      <body className="antialiased">
        {projectId ? (
          <AuthProvider
            projectId={projectId}
            sessionTokenViaCookie={options}
            refreshTokenViaCookie={options}
          >
            {children}
          </AuthProvider>
        ) : (
          children
        )}
      </body>
    </html>
  );
}

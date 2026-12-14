"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useDescope, useSession, useUser } from "@descope/nextjs-sdk/client";
import ChatPanel from "@/components/dashboard/chat-panel";
import Link from "next/link";

function SignedIn() {
  const { sessionToken, isAuthenticated, isSessionLoading } = useSession();
  const { user } = useUser();
  const sdk = useDescope();
  const router = useRouter();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!isSessionLoading && !isAuthenticated) router.replace("/sign-in");
  }, [isSessionLoading, isAuthenticated, router]);
  if (!sessionToken || !isAuthenticated)
    return <main className="auth-shell">Checking session…</main>;
  return (
    <>
      {error && (
        <p role="alert" className="notice">
          {error}
        </p>
      )}
      <ChatPanel
        key={user?.userId}
        sessionToken={sessionToken}
        name={user?.name || user?.email || "My account"}
        onLogout={async () => {
          try {
            await sdk.logout();
            router.replace("/sign-in");
            router.refresh();
          } catch {
            setError("Sign out failed. Please try again.");
          }
        }}
      />
    </>
  );
}
export default function Dashboard() {
  return process.env.NEXT_PUBLIC_DESCOPE_PROJECT_ID ? (
    <SignedIn />
  ) : (
    <main className="auth-shell">
      <Link className="primary" href="/sign-in">
        Set up sign-in
      </Link>
    </main>
  );
}

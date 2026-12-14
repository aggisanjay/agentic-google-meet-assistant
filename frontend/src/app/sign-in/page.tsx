"use client";
import { RedirectIfAuthenticated } from "@/components/auth/RedirectIfAuthenticated";
import SignInComponent from "@/components/auth/sign-in";
import { Brand } from "@/components/brand";
import { Landscape } from "@/components/landscape";
import Link from "next/link";

export default function SignInPage() {
  return (
    <main className="auth-shell">
      <Landscape />
      <section>
        <Brand />
        <h1>Welcome back</h1>
        <p>Sign in to open your calendar workspace.</p>
        {process.env.NEXT_PUBLIC_DESCOPE_PROJECT_ID ? (
          <RedirectIfAuthenticated>
            <SignInComponent />
          </RedirectIfAuthenticated>
        ) : (
          <p className="notice" role="alert">
            Sign-in needs a Descope project. Set NEXT_PUBLIC_DESCOPE_PROJECT_ID
            and restart the frontend.
          </p>
        )}
        <Link href="/">← Back to home</Link>
      </section>
    </main>
  );
}

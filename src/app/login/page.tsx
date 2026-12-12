"use client";

import { Suspense, useState } from "react";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { InstallAppButton } from "@/components/InstallAppButton";
import { BookOpen, Flame, Sparkles } from "lucide-react";

function LoginForm() {
  const searchParams = useSearchParams();
  const urlError = searchParams.get("error") ?? "";
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const displayError = error || urlError;

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setError("");
    const supabase = createClient();
    const { error: authErr } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    if (authErr) {
      setError(authErr.message);
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#faf9f5] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl border border-[#e5e2d9] bg-white p-8 shadow-sm space-y-6">
        <div className="text-center space-y-2">
          <Image
            src="/icons/icon-192.png"
            alt="SnapStudy"
            width={56}
            height={56}
            className="mx-auto h-14 w-14 rounded-2xl object-cover shadow-sm"
          />
          <h1 className="text-2xl font-semibold text-[#1f1e1b]">
            SnapStudy
          </h1>
          <p className="text-sm text-[#636058]">
            Your class&apos;s shared AI study brain for daily handwritten notes,
            auto-sorted PYQs, and exam prep.
          </p>
        </div>

        <div className="space-y-2.5 rounded-2xl bg-[#faf9f5] border border-[#e5e2d9] p-4 text-xs text-[#636058]">
          <div className="flex items-center gap-2.5">
            <BookOpen className="h-4 w-4 text-[#c96442] shrink-0" />
            <span>Catch up on missed classes with structured note summaries</span>
          </div>
          <div className="flex items-center gap-2.5">
            <Flame className="h-4 w-4 text-[#c96442] shrink-0" />
            <span>See most frequently repeated PYQs ranked across years</span>
          </div>
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-4 w-4 text-[#c96442] shrink-0" />
            <span>Ask the Claude-style AI tutor grounded in class material</span>
          </div>
        </div>

        {displayError && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 break-words">
            {displayError}
          </div>
        )}

        <button
          onClick={handleGoogleSignIn}
          disabled={loading}
          className="w-full flex items-center justify-center gap-2.5 rounded-xl bg-[#1f1e1b] px-4 py-3 text-sm font-medium text-white hover:bg-[#33312c] disabled:opacity-50 transition-colors cursor-pointer"
        >
          {loading ? "Redirecting to Google..." : "Continue with Google"}
        </button>

        <InstallAppButton className="w-full" />

        <p className="text-center text-[11px] text-[#8a867c]">
          Requires your class invite code after sign-in.
        </p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}

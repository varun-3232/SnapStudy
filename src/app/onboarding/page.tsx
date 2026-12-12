"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Loader2 } from "lucide-react";

export default function OnboardingPage() {
  const router = useRouter();
  const [inviteCode, setInviteCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    try {
      const res = await fetch("/api/invite/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inviteCode }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Invalid invite code");
      }
      router.push("/");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verification failed");
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#faf9f5] flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-3xl border border-[#e5e2d9] bg-white p-8 shadow-sm space-y-5"
      >
        <div className="space-y-1.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#f7eae4] text-[#c96442]">
            <KeyRound className="h-5 w-5" />
          </div>
          <h1 className="text-xl font-semibold text-[#1f1e1b]">
            Enter Class Invite Code
          </h1>
          <p className="text-sm text-[#636058]">
            Ask your Class Rep or Note-Taker for the batch invite code to unlock
            class notes, PYQs, and the AI tutor.
          </p>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-[#636058] mb-1">
            Invite Code
          </label>
          <input
            type="text"
            value={inviteCode}
            onChange={(e) => setInviteCode(e.target.value)}
            placeholder="e.g. CLASS2026"
            required
            className="w-full rounded-xl border border-[#e5e2d9] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#c96442]/30"
          />
        </div>

        <button
          type="submit"
          disabled={loading || !inviteCode.trim()}
          className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#c96442] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#b45333] disabled:opacity-50 cursor-pointer"
        >
          {loading && <Loader2 className="h-4 w-4 animate-spin" />}
          Verify & Join Class
        </button>
      </form>
    </div>
  );
}

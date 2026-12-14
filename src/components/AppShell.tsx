"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BookOpen,
  Flame,
  Loader2,
  LogOut,
  Menu,
  MessageSquarePlus,
  Sparkles,
  UploadCloud,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { InstallAppButton } from "./InstallAppButton";
import type { ChatSession, Profile } from "@/types/database";

interface AppShellProps {
  profile: Profile;
  sessions?: ChatSession[];
  activeSessionId?: string | null;
  onSelectSession?: (id: string) => void;
  onNewChat?: () => void;
  children: React.ReactNode;
}

export function AppShell({
  profile,
  sessions = [],
  activeSessionId,
  onSelectSession,
  onNewChat,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [navigatingHref, setNavigatingHref] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    setNavigatingHref(null);
  }, [pathname]);

  const isAdmin = profile.role === "admin";
  const isNoteTaker = profile.role === "note_taker" || isAdmin;

  const roleLabel =
    profile.role === "admin"
      ? "Admin"
      : profile.role === "note_taker"
        ? "Editor"
        : "Student";

  const handleSignOut = async () => {
    setSigningOut(true);
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  };

  const navItems = [
    { href: "/", label: "AI Tutor Chat", icon: Sparkles },
    { href: "/notes", label: "Class Notes", icon: BookOpen },
    { href: "/exam-prep", label: "Exam Prep & PYQs", icon: Flame },
    ...(isNoteTaker
      ? [
          {
            href: "/studio",
            label: isAdmin ? "Admin & Studio" : "Editor Studio",
            icon: UploadCloud,
          },
        ]
      : []),
  ];

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-[#f3f1ea] border-r border-[#e5e2d9] w-68">
      <div className="flex flex-col min-h-0 flex-1">
        <div className="flex items-center justify-between px-4 py-4 border-b border-[#e5e2d9]">
          <Link href="/" className="flex items-center gap-2.5">
            <Image
              src="/icons/icon-192.png"
              alt="SnapStudy"
              width={32}
              height={32}
              className="h-8 w-8 rounded-lg object-cover shrink-0"
            />
            <div>
              <p className="text-sm font-semibold text-[#1f1e1b] leading-tight">
                SnapStudy
              </p>
              <p className="text-[11px] text-[#636058]">Shared Study Brain</p>
            </div>
          </Link>
          <button
            onClick={() => setMobileOpen(false)}
            className="lg:hidden p-1 text-[#636058] hover:text-[#1f1e1b]"
            aria-label="Close sidebar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-3 space-y-1">
          {onNewChat ? (
            <button
              onClick={() => {
                onNewChat();
                setMobileOpen(false);
              }}
              className="w-full flex items-center gap-2 rounded-lg bg-[#c96442] px-3 py-2 text-sm font-medium text-white hover:bg-[#b45333] transition-colors mb-2 cursor-pointer"
            >
              <MessageSquarePlus className="h-4 w-4" />
              New Study Chat
            </button>
          ) : (
            <Link
              href="/"
              onClick={() => {
                if (pathname !== "/") setNavigatingHref("/");
                setMobileOpen(false);
              }}
              className="w-full flex items-center gap-2 rounded-lg bg-[#c96442] px-3 py-2 text-sm font-medium text-white hover:bg-[#b45333] transition-colors mb-2"
            >
              <MessageSquarePlus className="h-4 w-4" />
              New Study Chat
            </Link>
          )}

          {navItems.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href);
            const isPending = navigatingHref === item.href && !active;

            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => {
                  if (!active) setNavigatingHref(item.href);
                  setMobileOpen(false);
                }}
                className={`flex items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  active || isPending
                    ? "bg-[#e7e4da] text-[#1f1e1b]"
                    : "text-[#636058] hover:bg-[#eae7de] hover:text-[#1f1e1b]"
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {isPending && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#c96442] shrink-0" />
                )}
              </Link>
            );
          })}
        </div>

        {sessions.length > 0 && onSelectSession && (
          <div className="mt-2 px-3 flex-1 overflow-y-auto">
            <p className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#636058]">
              Your Recent Chats
            </p>
            <div className="space-y-0.5 pb-4">
              {sessions.map((s) => (
                <button
                  key={s.id}
                  onClick={() => {
                    onSelectSession(s.id);
                    setMobileOpen(false);
                  }}
                  className={`w-full text-left truncate rounded-lg px-2.5 py-1.5 text-xs transition-colors cursor-pointer ${
                    activeSessionId === s.id
                      ? "bg-[#e7e4da] text-[#1f1e1b] font-medium"
                      : "text-[#636058] hover:bg-[#eae7de] hover:text-[#1f1e1b]"
                  }`}
                  title={s.title}
                >
                  {s.title}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="border-t border-[#e5e2d9] p-3 space-y-2">
        <InstallAppButton className="w-full" />
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-[#1f1e1b]">
              {profile.full_name || profile.email}
            </p>
            <span className="inline-block mt-0.5 rounded bg-[#e5e2d9] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-[#636058]">
              {roleLabel}
            </span>
          </div>
          <button
            onClick={handleSignOut}
            disabled={signingOut}
            title="Sign out"
            className="p-2 rounded-lg text-[#636058] hover:bg-[#e5e2d9] hover:text-[#1f1e1b] disabled:opacity-50 transition-colors cursor-pointer"
          >
            {signingOut ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <LogOut className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-[#faf9f5]">
      <div className="hidden lg:block shrink-0">{sidebarContent}</div>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/30"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 h-full">{sidebarContent}</div>
        </div>
      )}

      <div className="flex flex-1 flex-col min-w-0 overflow-hidden">
        <header className="flex items-center gap-3 border-b border-[#e5e2d9] bg-[#faf9f5] px-4 py-2.5 lg:hidden">
          <button
            onClick={() => setMobileOpen(true)}
            className="p-1.5 rounded-lg text-[#636058] hover:bg-[#f3f1ea]"
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="text-sm font-semibold text-[#1f1e1b]">
            SnapStudy
          </span>
        </header>
        <main className="flex-1 min-h-0 overflow-y-auto">{children}</main>
      </div>
    </div>
  );
}

import { cache } from "react";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerSupabase } from "./server";
import { createAdminSupabase } from "./admin";
import type { Profile, UserRole } from "@/types/database";

export function getAdminEmails(): string[] {
  return (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Resolves the role and verification status for an email from ADMIN_EMAILS
 * and the admin-managed email_role_assignments table (if present).
 */
export async function resolveEmailRole(
  admin: SupabaseClient,
  email: string
): Promise<{ role: UserRole; isVerified: boolean } | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;

  if (getAdminEmails().includes(normalized)) {
    return { role: "admin", isVerified: true };
  }

  const { data, error } = await admin
    .from("email_role_assignments")
    .select("role")
    .eq("email", normalized)
    .maybeSingle();

  // Ignore missing-table errors so sign-in still works before running 004_role_assignments.sql
  if (error || !data) return null;

  return {
    role: data.role as UserRole,
    isVerified: true,
  };
}

export const getCurrentProfile = cache(async (): Promise<Profile | null> => {
  const supabase = await createServerSupabase();

  // Parse local session cookie first (0ms) so getUser() and profile select can run in parallel.
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.user) {
    return null;
  }

  const [
    {
      data: { user },
    },
    { data: profile, error },
  ] = await Promise.all([
    supabase.auth.getUser(),
    supabase
      .from("profiles")
      .select("*")
      .eq("id", session.user.id)
      .maybeSingle(),
  ]);

  if (!user || user.id !== session.user.id) return null;

  if (error) {
    throw new Error(
      `Failed to load user profile (${error.code ?? "error"}): ${error.message}`
    );
  }

  if (profile) {
    return profile as Profile;
  }

  const admin = createAdminSupabase();
  const assigned = await resolveEmailRole(admin, user.email ?? "");

  const { data: created, error: insertError } = await admin
    .from("profiles")
    .upsert(
      {
        id: user.id,
        email: user.email ?? "",
        full_name:
          (user.user_metadata?.full_name as string | undefined) ??
          (user.user_metadata?.name as string | undefined) ??
          "",
        avatar_url:
          (user.user_metadata?.avatar_url as string | undefined) ??
          (user.user_metadata?.picture as string | undefined) ??
          "",
        role: assigned?.role ?? "student",
        is_verified: assigned?.isVerified ?? false,
      },
      { onConflict: "id" }
    )
    .select("*")
    .single();

  if (insertError) {
    throw new Error(
      `Failed to create missing user profile (${insertError.code ?? "error"}): ${insertError.message}`
    );
  }

  return (created as Profile) ?? null;
});

export async function requireVerifiedPage(): Promise<Profile> {
  const profile = await getCurrentProfile();
  if (!profile) {
    redirect("/login");
  }
  if (!profile.is_verified) {
    redirect("/onboarding");
  }
  return profile;
}

export async function requireVerifiedApi(): Promise<
  { profile: Profile; error?: never } | { profile?: never; error: Response }
> {
  const profile = await getCurrentProfile();
  if (!profile) {
    return { error: Response.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  if (!profile.is_verified) {
    return {
      error: Response.json(
        { error: "Account not verified with class invite code" },
        { status: 403 }
      ),
    };
  }
  return { profile };
}

export async function requireNoteTakerApi(): Promise<
  { profile: Profile; error?: never } | { profile?: never; error: Response }
> {
  const res = await requireVerifiedApi();
  if (res.error) return res;

  if (res.profile.role !== "note_taker" && res.profile.role !== "admin") {
    return {
      error: Response.json(
        { error: "Editor or Admin privileges required" },
        { status: 403 }
      ),
    };
  }
  return res;
}

export async function requireAdminApi(): Promise<
  { profile: Profile; error?: never } | { profile?: never; error: Response }
> {
  const res = await requireVerifiedApi();
  if (res.error) return res;

  if (res.profile.role !== "admin") {
    return {
      error: Response.json(
        { error: "Admin privileges required" },
        { status: 403 }
      ),
    };
  }
  return res;
}

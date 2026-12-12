import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { resolveEmailRole } from "@/lib/supabase/auth-helpers";

function redirectWithError(origin: string, message: string) {
  const url = new URL("/login", origin);
  url.searchParams.set("error", message);
  return NextResponse.redirect(url);
}

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const oauthError =
    searchParams.get("error_description") ?? searchParams.get("error");
  if (oauthError) {
    return redirectWithError(origin, oauthError);
  }

  const code = searchParams.get("code");
  const rawNext = searchParams.get("next") ?? "/";
  const next = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/";

  if (!code) {
    return redirectWithError(origin, "Missing authorization code from Google sign-in.");
  }

  const cookieStore = await cookies();
  const pendingCookies: {
    name: string;
    value: string;
    options?: CookieOptions;
  }[] = [];

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(
          cookiesToSet: { name: string; value: string; options?: CookieOptions }[]
        ) {
          cookiesToSet.forEach(({ name, value, options }) => {
            pendingCookies.push({ name, value, options });
            try {
              cookieStore.set(name, value, options);
            } catch {
              // Cookies will also be applied to the redirect response below.
            }
          });
        },
      },
    }
  );

  const { data, error: exchangeError } =
    await supabase.auth.exchangeCodeForSession(code);

  if (exchangeError || !data.user) {
    return redirectWithError(
      origin,
      exchangeError?.message ?? "Failed to exchange Google sign-in session."
    );
  }

  const userEmail = (data.user.email ?? "").trim().toLowerCase();
  const admin = createAdminSupabase();
  const assigned = await resolveEmailRole(admin, userEmail);

  const { data: existing, error: selectError } = await admin
    .from("profiles")
    .select("id, role, is_verified")
    .eq("id", data.user.id)
    .maybeSingle();

  if (selectError) {
    return redirectWithError(
      origin,
      `Database error reading profile (${selectError.code ?? "error"}): ${selectError.message}`
    );
  }

  let isVerified = existing?.is_verified ?? false;

  if (!existing) {
    const fullName =
      (data.user.user_metadata?.full_name as string | undefined) ??
      (data.user.user_metadata?.name as string | undefined) ??
      "";
    const avatarUrl =
      (data.user.user_metadata?.avatar_url as string | undefined) ??
      (data.user.user_metadata?.picture as string | undefined) ??
      "";

    const { error: insertError } = await admin.from("profiles").insert({
      id: data.user.id,
      email: data.user.email ?? "",
      full_name: fullName,
      avatar_url: avatarUrl,
      role: assigned?.role ?? "student",
      is_verified: assigned?.isVerified ?? false,
    });

    if (insertError) {
      return redirectWithError(
        origin,
        `Database error creating profile (${insertError.code ?? "error"}): ${insertError.message}`
      );
    }
    isVerified = assigned?.isVerified ?? false;
  } else if (
    assigned &&
    (existing.role !== assigned.role || (!existing.is_verified && assigned.isVerified))
  ) {
    const { error: updateError } = await admin
      .from("profiles")
      .update({
        role: assigned.role,
        is_verified: existing.is_verified || assigned.isVerified,
      })
      .eq("id", data.user.id);

    if (updateError) {
      return redirectWithError(
        origin,
        `Database error updating user role (${updateError.code ?? "error"}): ${updateError.message}`
      );
    }
    isVerified = existing.is_verified || assigned.isVerified;
  }

  const targetPath = isVerified ? next : "/onboarding";
  const response = NextResponse.redirect(`${origin}${targetPath}`);
  pendingCookies.forEach(({ name, value, options }) => {
    response.cookies.set(name, value, options);
  });
  return response;
}

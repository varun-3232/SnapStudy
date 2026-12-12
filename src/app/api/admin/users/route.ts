import { createAdminSupabase } from "@/lib/supabase/admin";
import { getAdminEmails, requireAdminApi } from "@/lib/supabase/auth-helpers";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeAssignableRole(
  rawRole: string | undefined
): "student" | "note_taker" | null {
  const val = (rawRole ?? "").trim().toLowerCase();
  if (val === "student") return "student";
  if (val === "editor" || val === "note_taker") return "note_taker";
  return null;
}

export async function GET() {
  const auth = await requireAdminApi();
  if (auth.error) return auth.error;

  const admin = createAdminSupabase();
  const [{ data: users, error: usersErr }, { data: assignments, error: assignErr }] =
    await Promise.all([
      admin
        .from("profiles")
        .select("id, email, full_name, role, is_verified, created_at")
        .order("created_at", { ascending: false }),
      admin
        .from("email_role_assignments")
        .select("*")
        .order("updated_at", { ascending: false }),
    ]);

  if (usersErr) {
    return Response.json({ error: usersErr.message }, { status: 500 });
  }

  const missingAssignmentsTable =
    Boolean(assignErr) &&
    (assignErr?.code === "42P01" || assignErr?.code === "PGRST205");

  if (assignErr && !missingAssignmentsTable) {
    return Response.json({ error: assignErr.message }, { status: 500 });
  }

  return Response.json({
    users: users ?? [],
    assignments: assignments ?? [],
    migrationRequired: missingAssignmentsTable,
  });
}

export async function POST(request: Request) {
  const auth = await requireAdminApi();
  if (auth.error) return auth.error;

  const body = (await request.json().catch(() => ({}))) as {
    email?: string;
    role?: string;
  };

  const email = (body.email ?? "").trim().toLowerCase();
  const role = normalizeAssignableRole(body.role);

  if (!email || !EMAIL_RE.test(email)) {
    return Response.json(
      { error: "Please enter a valid login email address" },
      { status: 400 }
    );
  }

  if (!role) {
    return Response.json(
      { error: "Role must be either Editor or Student" },
      { status: 400 }
    );
  }

  if (getAdminEmails().includes(email) || email === auth.profile.email.toLowerCase()) {
    return Response.json(
      { error: "Admin accounts cannot be reassigned to Editor or Student" },
      { status: 400 }
    );
  }

  const admin = createAdminSupabase();

  const { data: existingProfile, error: findErr } = await admin
    .from("profiles")
    .select("id, email, role")
    .ilike("email", email)
    .maybeSingle();

  if (findErr) {
    return Response.json({ error: findErr.message }, { status: 500 });
  }

  if (existingProfile?.role === "admin") {
    return Response.json(
      { error: "Another admin account cannot be reassigned here" },
      { status: 400 }
    );
  }

  let updatedUser = null;
  if (existingProfile) {
    const { data: updated, error: updateErr } = await admin
      .from("profiles")
      .update({
        role,
        is_verified: true,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existingProfile.id)
      .select("id, email, full_name, role, is_verified, created_at")
      .single();

    if (updateErr) {
      return Response.json({ error: updateErr.message }, { status: 500 });
    }
    updatedUser = updated;
  }

  const { error: upsertErr } = await admin
    .from("email_role_assignments")
    .upsert(
      {
        email,
        role,
        assigned_by: auth.profile.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "email" }
    );

  const missingAssignmentsTable =
    Boolean(upsertErr) &&
    (upsertErr?.code === "42P01" || upsertErr?.code === "PGRST205");

  if (upsertErr && !missingAssignmentsTable) {
    return Response.json({ error: upsertErr.message }, { status: 500 });
  }

  if (missingAssignmentsTable && !updatedUser) {
    return Response.json(
      {
        error:
          "Run supabase/migrations/004_role_assignments.sql in Supabase SQL Editor to pre-assign roles before a user signs in.",
      },
      { status: 400 }
    );
  }

  return Response.json({
    updatedUser,
    email,
    role,
    migrationRequired: missingAssignmentsTable,
  });
}

export async function DELETE(request: Request) {
  const auth = await requireAdminApi();
  if (auth.error) return auth.error;

  const { searchParams } = new URL(request.url);
  const email = (searchParams.get("email") ?? "").trim().toLowerCase();
  if (!email) {
    return Response.json({ error: "Email is required" }, { status: 400 });
  }

  const admin = createAdminSupabase();
  const { error } = await admin
    .from("email_role_assignments")
    .delete()
    .eq("email", email);

  if (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }

  return Response.json({ deleted: true });
}

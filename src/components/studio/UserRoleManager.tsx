"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, ShieldCheck, Trash2, UserPlus } from "lucide-react";
import type { EmailRoleAssignment, UserRole } from "@/types/database";

interface ManagedUser {
  id: string;
  email: string;
  full_name: string | null;
  role: UserRole;
  is_verified: boolean;
  created_at: string;
}

interface UserRoleManagerProps {
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
}

const ROLE_LABELS: Record<UserRole, string> = {
  admin: "Admin",
  note_taker: "Editor",
  student: "Student",
};

export function UserRoleManager({ onError, onSuccess }: UserRoleManagerProps) {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [assignments, setAssignments] = useState<EmailRoleAssignment[]>([]);
  const [migrationRequired, setMigrationRequired] = useState(false);
  const [loading, setLoading] = useState(true);

  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"note_taker" | "student">("note_taker");
  const [submitting, setSubmitting] = useState(false);
  const [updatingEmail, setUpdatingEmail] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/users");
      const data = (await res.json()) as {
        users?: ManagedUser[];
        assignments?: EmailRoleAssignment[];
        migrationRequired?: boolean;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Failed to load users");
      }
      setUsers(data.users ?? []);
      setAssignments(data.assignments ?? []);
      setMigrationRequired(Boolean(data.migrationRequired));
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to load users");
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const assignEmailRole = async (
    targetEmail: string,
    targetRole: "note_taker" | "student"
  ) => {
    onError("");
    onSuccess("");
    const res = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: targetEmail, role: targetRole }),
    });
    const data = (await res.json()) as {
      error?: string;
      updatedUser?: ManagedUser | null;
    };
    if (!res.ok) {
      throw new Error(data.error || "Failed to assign role");
    }
    await loadUsers();
    onSuccess(
      `Assigned ${targetEmail.trim().toLowerCase()} as ${ROLE_LABELS[targetRole]}${
        data.updatedUser ? "." : " (will apply automatically when they sign in)."
      }`
    );
  };

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setSubmitting(true);
    try {
      await assignEmailRole(email, role);
      setEmail("");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to assign role");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRoleToggle = async (
    targetEmail: string,
    nextRole: "note_taker" | "student"
  ) => {
    setUpdatingEmail(targetEmail);
    try {
      await assignEmailRole(targetEmail, nextRole);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to update role");
    } finally {
      setUpdatingEmail(null);
    }
  };

  const handleRemoveAssignment = async (targetEmail: string) => {
    setUpdatingEmail(targetEmail);
    onError("");
    onSuccess("");
    try {
      const res = await fetch(
        `/api/admin/users?email=${encodeURIComponent(targetEmail)}`,
        { method: "DELETE" }
      );
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to remove assignment");
      await loadUsers();
      onSuccess(`Removed pending assignment for ${targetEmail}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to remove assignment");
    } finally {
      setUpdatingEmail(null);
    }
  };

  const registeredEmails = new Set(users.map((u) => u.email.toLowerCase()));
  const pendingAssignments = assignments.filter(
    (a) => !registeredEmails.has(a.email.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleAssignSubmit}
        className="rounded-2xl border border-[#e5e2d9] bg-white p-5 space-y-4"
      >
        <div>
          <h2 className="text-base font-semibold text-[#1f1e1b]">
            Assign User Access by Login Email
          </h2>
          <p className="text-xs text-[#636058] mt-0.5">
            <strong>Editor</strong> can upload handwritten notes and PYQ papers
            only. <strong>Student</strong> can access AI Tutor Chat and view
            uploaded notes &amp; PYQs only.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-12">
          <div className="sm:col-span-6">
            <label className="block text-xs font-medium text-[#636058] mb-1">
              Google Login Email ID
            </label>
            <input
              type="email"
              placeholder="classmate@nitk.edu.in"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="w-full rounded-xl border border-[#e5e2d9] bg-[#faf9f5] px-3 py-2 text-sm"
            />
          </div>

          <div className="sm:col-span-4">
            <label className="block text-xs font-medium text-[#636058] mb-1">
              Role
            </label>
            <select
              value={role}
              onChange={(e) =>
                setRole(e.target.value as "note_taker" | "student")
              }
              className="w-full rounded-xl border border-[#e5e2d9] bg-[#faf9f5] px-3 py-2 text-sm"
            >
              <option value="note_taker">
                Editor (Add Notes &amp; PYQs only)
              </option>
              <option value="student">
                Student (AI Chat &amp; View Notes/PYQs only)
              </option>
            </select>
          </div>

          <div className="sm:col-span-2 flex items-end">
            <button
              type="submit"
              disabled={submitting || !email.trim()}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#c96442] px-4 py-2 text-sm font-medium text-white hover:bg-[#b45333] disabled:opacity-50 cursor-pointer"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <UserPlus className="h-4 w-4" />
              )}
              Assign
            </button>
          </div>
        </div>
      </form>

      {migrationRequired && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          To pre-assign roles for classmates who haven&apos;t signed in yet, run{" "}
          <code>supabase/migrations/004_role_assignments.sql</code> in your
          Supabase SQL Editor. You can still update roles for already signed-in
          users below.
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-[#636058] py-6">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading users...
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-7 rounded-2xl border border-[#e5e2d9] bg-white p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#1f1e1b]">
              Signed-In Users ({users.length})
            </h3>
            {users.length === 0 ? (
              <p className="text-xs text-[#636058]">No signed-in users yet.</p>
            ) : (
              <div className="divide-y divide-[#e5e2d9]">
                {users.map((u) => (
                  <div
                    key={u.id}
                    className="py-3 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#1f1e1b] truncate">
                        {u.full_name || u.email}
                      </p>
                      <p className="text-xs text-[#636058] truncate">
                        {u.email}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      {u.role === "admin" ? (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-[#f7eae4] px-2.5 py-1 text-xs font-semibold text-[#c96442]">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          Admin
                        </span>
                      ) : (
                        <select
                          value={u.role === "note_taker" ? "note_taker" : "student"}
                          disabled={updatingEmail === u.email}
                          onChange={(e) =>
                            handleRoleToggle(
                              u.email,
                              e.target.value as "note_taker" | "student"
                            )
                          }
                          className="rounded-lg border border-[#e5e2d9] bg-[#faf9f5] px-2.5 py-1 text-xs font-medium text-[#1f1e1b]"
                        >
                          <option value="note_taker">Editor</option>
                          <option value="student">Student</option>
                        </select>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 rounded-2xl border border-[#e5e2d9] bg-white p-5 space-y-3 self-start">
            <h3 className="text-sm font-semibold text-[#1f1e1b]">
              Pre-Assigned Emails ({pendingAssignments.length})
            </h3>
            <p className="text-xs text-[#636058]">
              Role &amp; verification apply automatically as soon as they sign in
              with Google.
            </p>
            {pendingAssignments.length === 0 ? (
              <p className="text-xs text-[#8a867c]">
                No pending pre-assignments.
              </p>
            ) : (
              <div className="divide-y divide-[#e5e2d9]">
                {pendingAssignments.map((a) => (
                  <div
                    key={a.email}
                    className="py-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#1f1e1b] truncate">
                        {a.email}
                      </p>
                      <span className="inline-block mt-0.5 rounded bg-[#f3f1ea] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[#636058]">
                        {ROLE_LABELS[a.role]}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={updatingEmail === a.email}
                      onClick={() => handleRemoveAssignment(a.email)}
                      className="p-1.5 rounded-lg text-[#9a968c] hover:text-red-600 hover:bg-red-50 cursor-pointer"
                      title="Remove pre-assignment"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

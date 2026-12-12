"use client";

import { useState } from "react";
import { Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
import type { Subject } from "@/types/database";

interface UnitDraft {
  id?: string;
  unit_number: number;
  title: string;
  topicsText: string;
}

interface SubjectManagerProps {
  subjects: Subject[];
  onSubjectsUpdated: (subjects: Subject[]) => void;
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
}

const emptyUnit = (num = 1): UnitDraft => ({
  unit_number: num,
  title: "",
  topicsText: "",
});

export function SubjectManager({
  subjects,
  onSubjectsUpdated,
  onError,
  onSuccess,
}: SubjectManagerProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [subjCode, setSubjCode] = useState("");
  const [subjName, setSubjName] = useState("");
  const [subjSemester, setSubjSemester] = useState("");
  const [subjDescription, setSubjDescription] = useState("");
  const [units, setUnits] = useState<UnitDraft[]>([emptyUnit(1)]);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const resetForm = () => {
    setEditingId(null);
    setSubjCode("");
    setSubjName("");
    setSubjSemester("");
    setSubjDescription("");
    setUnits([emptyUnit(1)]);
  };

  const startEdit = (subject: Subject) => {
    onError("");
    onSuccess("");
    setEditingId(subject.id);
    setSubjCode(subject.code);
    setSubjName(subject.name);
    setSubjSemester(subject.semester ?? "");
    setSubjDescription(subject.description ?? "");
    const existingUnits = [...(subject.syllabus_units ?? [])].sort(
      (a, b) => a.unit_number - b.unit_number
    );
    setUnits(
      existingUnits.length > 0
        ? existingUnits.map((u) => ({
            id: u.id,
            unit_number: u.unit_number,
            title: u.title,
            topicsText: (u.topics ?? []).join(", "),
          }))
        : [emptyUnit(1)]
    );
  };

  const refreshSubjects = async () => {
    const listRes = await fetch("/api/subjects");
    if (listRes.ok) {
      const listData = (await listRes.json()) as { subjects: Subject[] };
      onSubjectsUpdated(listData.subjects);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subjCode.trim() || !subjName.trim()) return;
    setSaving(true);
    onError("");
    onSuccess("");

    try {
      const cleanedUnits = units
        .filter((u) => u.title.trim())
        .map((u) => ({
          ...(u.id ? { id: u.id } : {}),
          unit_number: Number(u.unit_number) || 1,
          title: u.title.trim(),
          topics: u.topicsText
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean),
        }));

      const isEditing = Boolean(editingId);
      const res = await fetch(
        isEditing ? `/api/subjects/${editingId}` : "/api/subjects",
        {
          method: isEditing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            code: subjCode,
            name: subjName,
            semester: subjSemester,
            description: subjDescription,
            units: cleanedUnits,
          }),
        }
      );

      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(
          data.error || `Failed to ${isEditing ? "update" : "create"} subject`
        );
      }

      await refreshSubjects();
      onSuccess(
        isEditing
          ? `Updated subject ${subjCode.trim().toUpperCase()}.`
          : `Added subject ${subjCode.trim().toUpperCase()}.`
      );
      resetForm();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to save subject");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (subject: Subject) => {
    const confirmed = window.confirm(
      `Delete "${subject.code} — ${subject.name}"? This will also delete all notes and PYQs under this subject.`
    );
    if (!confirmed) return;

    setDeletingId(subject.id);
    onError("");
    onSuccess("");
    try {
      const res = await fetch(`/api/subjects/${subject.id}`, {
        method: "DELETE",
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to delete subject");

      if (editingId === subject.id) {
        resetForm();
      }
      await refreshSubjects();
      onSuccess(`Deleted subject ${subject.code}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to delete subject");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-6 rounded-2xl border border-[#e5e2d9] bg-white p-5 space-y-4 self-start"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-[#1f1e1b]">
            {editingId ? "Modify Subject & Syllabus" : "Add Subject & Syllabus Units"}
          </h2>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1 rounded-lg border border-[#e5e2d9] px-2.5 py-1 text-xs font-medium text-[#636058] hover:text-[#1f1e1b] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              Cancel
            </button>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-[#636058] mb-1">
              Subject Code
            </label>
            <input
              type="text"
              placeholder="e.g. CS301"
              value={subjCode}
              onChange={(e) => setSubjCode(e.target.value)}
              required
              className="w-full rounded-xl border border-[#e5e2d9] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#636058] mb-1">
              Semester (optional)
            </label>
            <input
              type="text"
              placeholder="e.g. Sem 5"
              value={subjSemester}
              onChange={(e) => setSubjSemester(e.target.value)}
              className="w-full rounded-xl border border-[#e5e2d9] px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#636058] mb-1">
            Subject Name
          </label>
          <input
            type="text"
            placeholder="e.g. Operating Systems"
            value={subjName}
            onChange={(e) => setSubjName(e.target.value)}
            required
            className="w-full rounded-xl border border-[#e5e2d9] px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-[#636058] mb-1">
            Description (optional)
          </label>
          <input
            type="text"
            placeholder="Short course overview or professor name"
            value={subjDescription}
            onChange={(e) => setSubjDescription(e.target.value)}
            className="w-full rounded-xl border border-[#e5e2d9] px-3 py-2 text-sm"
          />
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-[#636058]">
              Syllabus Units (helps AI auto-tag notes & PYQs)
            </label>
            <button
              type="button"
              onClick={() =>
                setUnits((prev) => {
                  const nextNum =
                    prev.reduce(
                      (max, u) => Math.max(max, Number(u.unit_number) || 0),
                      0
                    ) + 1;
                  return [...prev, emptyUnit(nextNum)];
                })
              }
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#c96442] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Unit
            </button>
          </div>

          {units.map((u, idx) => (
            <div
              key={u.id ?? `new-${idx}`}
              className="rounded-xl border border-[#e5e2d9] bg-[#faf9f5] p-3 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-[#636058]">
                    Unit
                  </span>
                  <input
                    type="number"
                    min={1}
                    value={u.unit_number}
                    onChange={(e) =>
                      setUnits((prev) =>
                        prev.map((item, i) =>
                          i === idx
                            ? { ...item, unit_number: Number(e.target.value) || 1 }
                            : item
                        )
                      )
                    }
                    className="w-14 rounded-md border border-[#e5e2d9] bg-white px-2 py-0.5 text-xs font-semibold text-[#1f1e1b]"
                  />
                </div>
                {units.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setUnits((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="text-[#9a968c] hover:text-red-600 cursor-pointer"
                    title="Remove unit"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <input
                type="text"
                placeholder="Unit title (e.g. Process Synchronization)"
                value={u.title}
                onChange={(e) =>
                  setUnits((prev) =>
                    prev.map((item, i) =>
                      i === idx ? { ...item, title: e.target.value } : item
                    )
                  )
                }
                className="w-full rounded-lg border border-[#e5e2d9] bg-white px-2.5 py-1.5 text-xs"
              />
              <input
                type="text"
                placeholder="Comma-separated topics (e.g. Semaphores, Deadlocks, Banker's Algorithm)"
                value={u.topicsText}
                onChange={(e) =>
                  setUnits((prev) =>
                    prev.map((item, i) =>
                      i === idx ? { ...item, topicsText: e.target.value } : item
                    )
                  )
                }
                className="w-full rounded-lg border border-[#e5e2d9] bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
          ))}
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-xl bg-[#c96442] px-4 py-2 text-sm font-medium text-white hover:bg-[#b45333] disabled:opacity-50 cursor-pointer"
        >
          {saving && <Loader2 className="h-4 w-4 animate-spin" />}
          {editingId ? "Update Subject" : "Save Subject"}
        </button>
      </form>

      <div className="lg:col-span-6 space-y-3">
        <h2 className="text-base font-semibold text-[#1f1e1b]">
          Configured Class Subjects ({subjects.length})
        </h2>
        {subjects.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#e5e2d9] bg-white p-6 text-center text-sm text-[#636058]">
            No subjects added yet. Use the form on the left to add your first subject.
          </div>
        ) : (
          subjects.map((s) => (
            <div
              key={s.id}
              className={`rounded-2xl border bg-white p-4 space-y-2 ${
                editingId === s.id
                  ? "border-[#c96442] ring-1 ring-[#c96442]/30"
                  : "border-[#e5e2d9]"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="text-sm font-semibold text-[#1f1e1b]">
                    {s.code} — {s.name}
                  </span>
                  {s.semester && (
                    <span className="ml-2 rounded bg-[#f3f1ea] px-1.5 py-0.5 text-[11px] text-[#636058]">
                      {s.semester}
                    </span>
                  )}
                  {s.description && (
                    <p className="text-xs text-[#636058] mt-0.5">{s.description}</p>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => startEdit(s)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#e5e2d9] px-2.5 py-1 text-xs font-medium text-[#1f1e1b] hover:bg-[#f3f1ea] cursor-pointer"
                  >
                    <Pencil className="h-3 w-3" />
                    Edit
                  </button>
                  <button
                    type="button"
                    disabled={deletingId === s.id}
                    onClick={() => handleDelete(s)}
                    className="rounded-lg border border-[#e5e2d9] p-1.5 text-[#9a968c] hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:opacity-50 cursor-pointer"
                    title="Delete subject"
                  >
                    {deletingId === s.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>

              {(s.syllabus_units ?? []).length > 0 && (
                <ul className="space-y-1 text-xs text-[#636058] pt-1">
                  {(s.syllabus_units ?? []).map((u) => (
                    <li key={u.id}>
                      <strong className="text-[#1f1e1b]">
                        Unit {u.unit_number}:
                      </strong>{" "}
                      {u.title}
                      {(u.topics ?? []).length > 0 && (
                        <span className="text-[#8a867c]">
                          {" "}
                          ({(u.topics ?? []).join(", ")})
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

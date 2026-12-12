"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { BookOpen, Calendar, ChevronRight, Search } from "lucide-react";
import { AppShell } from "./AppShell";
import type { Lecture, Profile, Subject } from "@/types/database";

interface NotesBrowserProps {
  profile: Profile;
  subjects: Subject[];
  initialLectures: Lecture[];
}

export function NotesBrowser({
  profile,
  subjects,
  initialLectures,
}: NotesBrowserProps) {
  const [selectedSubject, setSelectedSubject] = useState<string>("");
  const [selectedUnit, setSelectedUnit] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");

  const activeSubjectObj = useMemo(
    () => subjects.find((s) => s.id === selectedSubject),
    [subjects, selectedSubject]
  );

  const filtered = useMemo(() => {
    return initialLectures.filter((l) => {
      if (selectedSubject && l.subject_id !== selectedSubject) return false;
      if (selectedUnit && l.unit_id !== selectedUnit) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          l.title.toLowerCase().includes(q) ||
          l.summary_md.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [initialLectures, selectedSubject, selectedUnit, searchQuery]);

  return (
    <AppShell profile={profile}>
      <div className="mx-auto max-w-5xl px-4 sm:px-6 py-8">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-[#1f1e1b]">
              Daily Class Notes
            </h1>
            <p className="text-sm text-[#636058] mt-1">
              Digitized summaries, LaTeX formulas, and original handwritten pages
              for every lecture.
            </p>
          </div>
          {(profile.role === "note_taker" || profile.role === "admin") && (
            <Link
              href="/studio"
              className="inline-flex items-center justify-center rounded-xl bg-[#c96442] px-4 py-2 text-sm font-medium text-white hover:bg-[#b45333] transition-colors"
            >
              Upload Lecture Notes
            </Link>
          )}
        </div>

        {/* Filters */}
        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          <div className="relative">
            <Search className="h-4 w-4 text-[#8a867c] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search lecture titles or notes..."
              className="w-full rounded-xl border border-[#e5e2d9] bg-white pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#c96442]/30"
            />
          </div>

          <select
            value={selectedSubject}
            onChange={(e) => {
              setSelectedSubject(e.target.value);
              setSelectedUnit("");
            }}
            className="rounded-xl border border-[#e5e2d9] bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#c96442]/30"
          >
            <option value="">All Subjects</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} — {s.name}
              </option>
            ))}
          </select>

          <select
            value={selectedUnit}
            onChange={(e) => setSelectedUnit(e.target.value)}
            disabled={!activeSubjectObj?.syllabus_units?.length}
            className="rounded-xl border border-[#e5e2d9] bg-white px-3 py-2 text-sm disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-[#c96442]/30"
          >
            <option value="">All Syllabus Units</option>
            {(activeSubjectObj?.syllabus_units ?? []).map((u) => (
              <option key={u.id} value={u.id}>
                Unit {u.unit_number}: {u.title}
              </option>
            ))}
          </select>
        </div>

        {/* Lecture Cards */}
        <div className="mt-6 space-y-3">
          {filtered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#d8d4c8] bg-white p-10 text-center">
              <BookOpen className="mx-auto h-8 w-8 text-[#9a968c]" />
              <p className="mt-3 text-sm font-medium text-[#1f1e1b]">
                No published lecture notes match your filters yet.
              </p>
              <p className="mt-1 text-xs text-[#636058]">
                Once a Note-Taker uploads and publishes handwritten notes, they
                appear here for the whole class.
              </p>
            </div>
          ) : (
            filtered.map((lecture) => (
              <Link
                key={lecture.id}
                href={`/notes/${lecture.id}`}
                className="group flex items-center justify-between gap-4 rounded-2xl border border-[#e5e2d9] bg-white p-5 hover:border-[#c96442]/60 transition-colors"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded-md bg-[#f7eae4] px-2 py-0.5 font-semibold text-[#c96442]">
                      {lecture.subject?.code ?? "CLASS"}
                    </span>
                    {lecture.unit && (
                      <span className="rounded-md bg-[#f3f1ea] px-2 py-0.5 text-[#636058]">
                        Unit {lecture.unit.unit_number}: {lecture.unit.title}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 text-[#636058]">
                      <Calendar className="h-3.5 w-3.5" />
                      {lecture.lecture_date}
                    </span>
                    {lecture.status === "draft" && (
                      <span className="rounded-md bg-amber-100 px-2 py-0.5 font-medium text-amber-800">
                        Draft
                      </span>
                    )}
                  </div>
                  <h2 className="text-base font-semibold text-[#1f1e1b] group-hover:text-[#c96442] transition-colors truncate">
                    {lecture.title}
                  </h2>
                  <p className="text-xs text-[#636058] line-clamp-2">
                    {lecture.summary_md.replace(/[#*$`]/g, "").slice(0, 180)}...
                  </p>
                </div>

                <ChevronRight className="h-5 w-5 shrink-0 text-[#9a968c] group-hover:text-[#c96442]" />
              </Link>
            ))
          )}
        </div>
      </div>
    </AppShell>
  );
}

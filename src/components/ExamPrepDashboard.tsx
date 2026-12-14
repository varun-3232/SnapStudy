"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ChevronDown,
  ChevronUp,
  FileText,
  Flame,
  Loader2,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { AppShell } from "./AppShell";
import { MarkdownMath } from "./MarkdownMath";
import type { ExamPrepData, HighYieldUnit, PyqPaperItem } from "@/lib/exam-prep";
import type { Profile, QuestionCluster, Subject } from "@/types/database";

interface ExamPrepDashboardProps {
  profile: Profile;
  subjects: Subject[];
  initialSubjectId: string;
  initialData: ExamPrepData;
}

export function ExamPrepDashboard({
  profile,
  subjects,
  initialSubjectId,
  initialData,
}: ExamPrepDashboardProps) {
  const [selectedSubjectId, setSelectedSubjectId] =
    useState<string>(initialSubjectId);
  const [clusters, setClusters] = useState<QuestionCluster[]>(
    initialData.clusters
  );
  const [papers, setPapers] = useState<PyqPaperItem[]>(initialData.papers);
  const [highYieldUnits, setHighYieldUnits] = useState<HighYieldUnit[]>(
    initialData.highYieldUnits
  );
  const [loading, setLoading] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const cacheRef = useRef<Map<string, ExamPrepData>>(
    new Map([[initialSubjectId, initialData]])
  );
  const skipInitialFetchRef = useRef(true);

  useEffect(() => {
    if (skipInitialFetchRef.current) {
      skipInitialFetchRef.current = false;
      return;
    }

    const cached = cacheRef.current.get(selectedSubjectId);
    if (cached) {
      setClusters(cached.clusters);
      setPapers(cached.papers);
      setHighYieldUnits(cached.highYieldUnits);
      return;
    }

    let cancelled = false;
    const load = async () => {
      setLoading(true);
      try {
        const qs = selectedSubjectId
          ? `?subjectId=${encodeURIComponent(selectedSubjectId)}`
          : "";
        const res = await fetch(`/api/exam-prep${qs}`);
        if (res.ok && !cancelled) {
          const data = (await res.json()) as ExamPrepData;
          cacheRef.current.set(selectedSubjectId, data);
          setClusters(data.clusters);
          setPapers(data.papers);
          setHighYieldUnits(data.highYieldUnits);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [selectedSubjectId]);

  const maxAppearances = Math.max(
    1,
    ...highYieldUnits.map((u) => u.appearances)
  );

  return (
    <AppShell profile={profile}>
      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-[#1f1e1b]">
              Exam Prep & PYQ Intelligence
            </h1>
            <p className="text-sm text-[#636058] mt-1">
              Most frequently repeated questions, high-yield syllabus units, and
              one-click explanations from class notes.
            </p>
          </div>

          <select
            value={selectedSubjectId}
            onChange={(e) => setSelectedSubjectId(e.target.value)}
            className="rounded-xl border border-[#e5e2d9] bg-white px-3.5 py-2 text-sm font-medium text-[#1f1e1b] focus:outline-none focus:ring-2 focus:ring-[#c96442]/30"
          >
            <option value="">All Subjects</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} — {s.name}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-16 text-sm text-[#636058]">
            <Loader2 className="h-5 w-5 animate-spin text-[#c96442] mr-2" />
            Analyzing PYQ memory...
          </div>
        ) : (
          <>
            {/* High-Yield Syllabus Units */}
            {highYieldUnits.length > 0 && (
              <section className="rounded-2xl border border-[#e5e2d9] bg-white p-5">
                <div className="flex items-center gap-2 mb-4">
                  <TrendingUp className="h-4 w-4 text-[#c96442]" />
                  <h2 className="text-sm font-semibold text-[#1f1e1b]">
                    High-Yield Syllabus Units (by PYQ Frequency)
                  </h2>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {highYieldUnits.map((unit) => (
                    <div
                      key={unit.unit_id}
                      className="rounded-xl border border-[#e5e2d9] bg-[#faf9f5] p-3.5"
                    >
                      <div className="flex items-center justify-between text-xs font-medium text-[#636058]">
                        <span>Unit {unit.unit_number}</span>
                        <span className="text-[#c96442] font-semibold">
                          {unit.appearances} question appearances
                        </span>
                      </div>
                      <p className="mt-1 text-sm font-semibold text-[#1f1e1b] truncate">
                        {unit.title}
                      </p>
                      <div className="mt-2.5 h-1.5 w-full rounded-full bg-[#e5e2d9] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#c96442]"
                          style={{
                            width: `${Math.round(
                              (unit.appearances / maxAppearances) * 100
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Most Repeated Questions Leaderboard */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Flame className="h-4 w-4 text-[#c96442]" />
                  <h2 className="text-base font-semibold text-[#1f1e1b]">
                    Most Frequently Repeated Questions ({clusters.length})
                  </h2>
                </div>
                <span className="text-xs text-[#636058]">
                  Across {papers.length} uploaded question paper
                  {papers.length === 1 ? "" : "s"}
                </span>
              </div>

              {clusters.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#d8d4c8] bg-white p-10 text-center">
                  <FileText className="mx-auto h-8 w-8 text-[#9a968c]" />
                  <p className="mt-3 text-sm font-medium text-[#1f1e1b]">
                    No PYQ papers uploaded for this subject yet.
                  </p>
                  <p className="mt-1 text-xs text-[#636058]">
                    Note-Takers can upload previous year question papers in the
                    Studio to automatically sort and track repeated questions.
                  </p>
                </div>
              ) : (
                clusters.map((cluster) => {
                  const isExpanded = expandedId === cluster.id;
                  const explainHref = `/?subjectId=${encodeURIComponent(
                    cluster.subject_id
                  )}&prompt=${encodeURIComponent(
                    `Explain this repeated exam question in detail using our class notes (and flag if anything is missing from notes): "${cluster.canonical_question}"`
                  )}`;

                  return (
                    <div
                      key={cluster.id}
                      className="rounded-2xl border border-[#e5e2d9] bg-white p-5 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold ${
                              cluster.frequency_count >= 3
                                ? "bg-[#c96442] text-white"
                                : cluster.frequency_count === 2
                                ? "bg-[#f7eae4] text-[#c96442]"
                                : "bg-[#f3f1ea] text-[#636058]"
                            }`}
                          >
                            <Flame className="h-3 w-3" />
                            Asked {cluster.frequency_count}x
                          </span>
                          <span className="rounded-md bg-[#f3f1ea] px-2 py-0.5 font-medium text-[#1f1e1b]">
                            {cluster.topic_tag}
                          </span>
                          {cluster.unit && (
                            <span className="text-[#636058]">
                              Unit {cluster.unit.unit_number}: {cluster.unit.title}
                            </span>
                          )}
                          <span className="text-[#636058]">
                            Years: {cluster.years_appeared.join(", ")}
                          </span>
                          {cluster.avg_marks != null && (
                            <span className="text-[#636058]">
                              ~{cluster.avg_marks} marks
                            </span>
                          )}
                        </div>

                        <Link
                          href={explainHref}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#f7eae4] px-3 py-1.5 text-xs font-semibold text-[#c96442] hover:bg-[#c96442] hover:text-white transition-colors"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          Explain from Notes
                        </Link>
                      </div>

                      <MarkdownMath content={cluster.canonical_question} />

                      {cluster.examples && cluster.examples.length > 0 && (
                        <div>
                          <button
                            onClick={() =>
                              setExpandedId(isExpanded ? null : cluster.id)
                            }
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#636058] hover:text-[#1f1e1b] cursor-pointer"
                          >
                            {isExpanded ? (
                              <>
                                Hide exact past paper wordings
                                <ChevronUp className="h-3.5 w-3.5" />
                              </>
                            ) : (
                              <>
                                Show {cluster.examples.length} exact past paper
                                appearance{cluster.examples.length > 1 ? "s" : ""}
                                <ChevronDown className="h-3.5 w-3.5" />
                              </>
                            )}
                          </button>

                          {isExpanded && (
                            <div className="mt-2 space-y-2 border-t border-[#e5e2d9] pt-2.5">
                              {cluster.examples.map((ex) => (
                                <div
                                  key={ex.id}
                                  className="rounded-xl bg-[#faf9f5] px-3 py-2 text-xs text-[#1f1e1b]"
                                >
                                  <span className="font-semibold text-[#c96442] mr-2">
                                    [{ex.year} {ex.exam_type.toUpperCase()} Q
                                    {ex.question_number}
                                    {ex.marks ? ` • ${ex.marks}m` : ""}]
                                  </span>
                                  <span>{ex.raw_question_text}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}

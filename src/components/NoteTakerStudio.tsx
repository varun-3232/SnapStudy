"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BookPlus,
  CheckCircle2,
  FileUp,
  Flame,
  Loader2,
  Save,
  Send,
  Users,
} from "lucide-react";
import { AppShell } from "./AppShell";
import { MarkdownMath } from "./MarkdownMath";
import { SubjectManager } from "./studio/SubjectManager";
import { UserRoleManager } from "./studio/UserRoleManager";
import {
  pollUntilCompleted,
  readJsonResponse,
  uploadFilesDirect,
} from "@/lib/supabase/upload-client";
import type { Lecture, Profile, Subject } from "@/types/database";

interface NoteTakerStudioProps {
  profile: Profile;
  initialSubjects: Subject[];
  initialDrafts: Lecture[];
}

export function NoteTakerStudio({
  profile,
  initialSubjects,
  initialDrafts,
}: NoteTakerStudioProps) {
  const router = useRouter();
  const isAdmin = profile.role === "admin";
  const [tab, setTab] = useState<"notes" | "pyqs" | "subjects" | "users">("notes");
  const [subjects, setSubjects] = useState<Subject[]>(initialSubjects);
  const [drafts, setDrafts] = useState<Lecture[]>(initialDrafts);

  // --- Tab 1: Handwritten Notes Upload & Draft Editor ---
  const [noteSubjectId, setNoteSubjectId] = useState<string>(
    initialSubjects[0]?.id ?? ""
  );
  const [lectureDate, setLectureDate] = useState<string>(
    new Date().toISOString().slice(0, 10)
  );
  const [noteFiles, setNoteFiles] = useState<File[]>([]);
  const [noteInputKey, setNoteInputKey] = useState(0);
  const [ingestingNote, setIngestingNote] = useState(false);
  const [noteProgress, setNoteProgress] = useState<string>("");
  const [processingDrafts, setProcessingDrafts] = useState<Record<string, string>>({});
  const [activeDraft, setActiveDraft] = useState<Lecture | null>(null);
  const [openingDraftId, setOpeningDraftId] = useState<string | null>(null);
  const activeDraftRef = useRef<Lecture | null>(null);
  activeDraftRef.current = activeDraft;
  const [savingDraft, setSavingDraft] = useState(false);
  const [publishingDraft, setPublishingDraft] = useState(false);
  const [noteMessage, setNoteMessage] = useState<string>("");

  // --- Tab 2: PYQ Upload ---
  const [pyqSubjectId, setPyqSubjectId] = useState<string>("");
  const [pyqYear, setPyqYear] = useState<string>("");
  const [pyqExamType, setPyqExamType] = useState<string>("");
  const [pyqFiles, setPyqFiles] = useState<File[]>([]);
  const [pyqInputKey, setPyqInputKey] = useState(0);
  const [ingestingPyq, setIngestingPyq] = useState(false);
  const [pyqProgress, setPyqProgress] = useState<string>("");
  const [pyqQueueJobs, setPyqQueueJobs] = useState<Record<string, string>>({});
  const [pyqResult, setPyqResult] = useState<{
    subjectName: string;
    year: number;
    totalQuestions: number;
    matchedRepeated: number;
    newClusters: number;
  } | null>(null);

  const [errorMsg, setErrorMsg] = useState<string>("");

  const pollDraftInBackground = async (params: {
    interactionId: string;
    lectureId: string;
    geminiFileNames: string[];
  }) => {
    try {
      const done = await pollUntilCompleted<{
        status?: string;
        lecture?: Lecture;
      }>(
        "/api/notes/ingest/status",
        params,
        (secs) =>
          setProcessingDrafts((prev) => ({
            ...prev,
            [params.lectureId]: `AI reading notes in background (${secs}s)...`,
          }))
      );

      setProcessingDrafts((prev) => {
        const next = { ...prev };
        delete next[params.lectureId];
        return next;
      });

      if (done.lecture) {
        const finalized = done.lecture;
        setDrafts((prev) =>
          prev.some((d) => d.id === finalized.id)
            ? prev.map((d) => (d.id === finalized.id ? finalized : d))
            : [finalized, ...prev]
        );
        if (!activeDraftRef.current) {
          setActiveDraft(finalized);
        }
        setNoteMessage(
          `AI draft ready: "${finalized.title}". Review below and click Publish when ready.`
        );
      }
    } catch (err) {
      setProcessingDrafts((prev) => {
        const next = { ...prev };
        delete next[params.lectureId];
        return next;
      });
      setDrafts((prev) => prev.filter((d) => d.id !== params.lectureId));
      setErrorMsg(
        err instanceof Error ? err.message : "Background note processing failed"
      );
    }
  };

  const handleIngestNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteSubjectId || noteFiles.length === 0) return;

    setErrorMsg("");
    setNoteMessage("");
    setIngestingNote(true);
    setNoteProgress("Compressing & uploading files...");

    try {
      const uploadedFiles = await uploadFilesDirect("notes-media", noteFiles);

      setNoteProgress("Queueing AI draft job...");
      const res = await fetch("/api/notes/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subjectId: noteSubjectId,
          lectureDate,
          uploadedFiles,
        }),
      });

      const data = await readJsonResponse<{
        status?: string;
        interactionId?: string;
        lectureId?: string;
        geminiFileNames?: string[];
        lecture?: Lecture;
      }>(res);

      // Clear upload form immediately so the next upload can be queued right away
      setNoteFiles([]);
      setNoteInputKey((k) => k + 1);
      setIngestingNote(false);
      setNoteProgress("");

      if (data.status === "processing" && data.interactionId && data.lectureId) {
        const placeholder: Lecture = {
          id: data.lectureId,
          subject_id: noteSubjectId,
          unit_id: null,
          uploaded_by: profile.id,
          lecture_date: lectureDate,
          title: "Processing handwritten notes...",
          summary_md: "",
          transcript_md: "",
          key_formulas: [],
          diagram_descriptions: [],
          status: "draft",
          published_at: null,
          created_at: new Date().toISOString(),
        };

        setDrafts((prev) => [placeholder, ...prev]);
        setProcessingDrafts((prev) => ({
          ...prev,
          [data.lectureId!]: "Queued — Gemini AI reading notes...",
        }));
        setNoteMessage(
          "Files uploaded! AI is generating the draft in the background — you can queue another lecture now."
        );

        void pollDraftInBackground({
          interactionId: data.interactionId,
          lectureId: data.lectureId,
          geminiFileNames: data.geminiFileNames ?? [],
        });
        return;
      }

      if (!data.lecture) {
        throw new Error("Failed to process handwritten notes");
      }

      setDrafts((prev) => [data.lecture!, ...prev]);
      if (!activeDraftRef.current) {
        setActiveDraft(data.lecture);
      }
      setNoteMessage(
        "AI draft generated! Review/fix any handwriting typos below, then click Publish."
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Upload failed");
      setIngestingNote(false);
      setNoteProgress("");
    }
  };

  const openExistingDraft = async (draftId: string) => {
    setErrorMsg("");
    setOpeningDraftId(draftId);
    try {
      const res = await fetch(`/api/notes/${draftId}`);
      const data = await readJsonResponse<{ lecture: Lecture }>(res);
      setActiveDraft(data.lecture);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to open draft");
    } finally {
      setOpeningDraftId(null);
    }
  };

  const handleSaveDraft = async () => {
    if (!activeDraft) return;
    setSavingDraft(true);
    setErrorMsg("");
    try {
      const res = await fetch(`/api/notes/${activeDraft.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: activeDraft.title,
          unit_id: activeDraft.unit_id,
          lecture_date: activeDraft.lecture_date,
          summary_md: activeDraft.summary_md,
          transcript_md: activeDraft.transcript_md,
        }),
      });
      await readJsonResponse(res);
      setNoteMessage("Draft saved.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSavingDraft(false);
    }
  };

  const handlePublishDraft = async () => {
    if (!activeDraft) return;
    setPublishingDraft(true);
    setErrorMsg("");
    try {
      const res = await fetch(`/api/notes/${activeDraft.id}/publish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: activeDraft.title,
          unit_id: activeDraft.unit_id,
          lecture_date: activeDraft.lecture_date,
          summary_md: activeDraft.summary_md,
          transcript_md: activeDraft.transcript_md,
        }),
      });
      const data = await readJsonResponse<{ indexedChunks?: number }>(res);

      setDrafts((prev) => prev.filter((d) => d.id !== activeDraft.id));
      const publishedId = activeDraft.id;
      setActiveDraft(null);
      setNoteMessage(
        `Published to class and indexed ${data.indexedChunks ?? 0} RAG chunks!`
      );
      router.push(`/notes/${publishedId}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Publish failed");
    } finally {
      setPublishingDraft(false);
    }
  };

  const pollPyqInBackground = async (params: {
    jobId: string;
    label: string;
    interactionId: string;
    uploadedFiles: unknown[];
    overrideSubjectId: string | null;
    overrideYear: number | null;
    overrideExamType: string | null;
    geminiFileNames: string[];
  }) => {
    try {
      const done = await pollUntilCompleted<{
        status?: string;
        paper?: { year: number };
        subject?: { code: string; name: string };
        stats?: {
          totalQuestions: number;
          matchedRepeated: number;
          newClusters: number;
        };
      }>(
        "/api/pyqs/ingest/status",
        {
          interactionId: params.interactionId,
          uploadedFiles: params.uploadedFiles,
          overrideSubjectId: params.overrideSubjectId,
          overrideYear: params.overrideYear,
          overrideExamType: params.overrideExamType,
          geminiFileNames: params.geminiFileNames,
        },
        (secs) =>
          setPyqQueueJobs((prev) => ({
            ...prev,
            [params.jobId]: `${params.label} — extracting & clustering (${secs}s)...`,
          }))
      );

      setPyqQueueJobs((prev) => {
        const next = { ...prev };
        delete next[params.jobId];
        return next;
      });

      if (done.stats) {
        setPyqResult({
          subjectName: `${done.subject?.code ?? ""} ${done.subject?.name ?? ""}`,
          year: done.paper?.year ?? new Date().getFullYear(),
          totalQuestions: done.stats.totalQuestions,
          matchedRepeated: done.stats.matchedRepeated,
          newClusters: done.stats.newClusters,
        });
      }
    } catch (err) {
      setPyqQueueJobs((prev) => {
        const next = { ...prev };
        delete next[params.jobId];
        return next;
      });
      setErrorMsg(err instanceof Error ? err.message : "PYQ processing failed");
    }
  };

  const handleIngestPyq = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pyqFiles.length === 0) return;
    setErrorMsg("");
    setPyqResult(null);
    setIngestingPyq(true);
    setPyqProgress("Compressing & uploading PYQ files...");
    const label = pyqFiles[0]?.name ?? "PYQ Paper";

    try {
      const uploadedFiles = await uploadFilesDirect("pyq-pdfs", pyqFiles);

      setPyqProgress("Queueing Gemini PYQ extraction...");
      const res = await fetch("/api/pyqs/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subjectId: pyqSubjectId || null,
          year: pyqYear || null,
          examType: pyqExamType || null,
          uploadedFiles,
        }),
      });
      const data = await readJsonResponse<{
        status?: string;
        interactionId?: string;
        uploadedFiles?: unknown[];
        overrideSubjectId?: string | null;
        overrideYear?: number | null;
        overrideExamType?: string | null;
        geminiFileNames?: string[];
        paper?: { year: number };
        subject?: { code: string; name: string };
        stats?: {
          totalQuestions: number;
          matchedRepeated: number;
          newClusters: number;
        };
      }>(res);

      setPyqFiles([]);
      setPyqInputKey((k) => k + 1);
      setIngestingPyq(false);
      setPyqProgress("");

      if (data.status === "processing" && data.interactionId) {
        const jobId = data.interactionId;
        setPyqQueueJobs((prev) => ({
          ...prev,
          [jobId]: `${label} — extracting & clustering in background...`,
        }));
        void pollPyqInBackground({
          jobId,
          label,
          interactionId: data.interactionId,
          uploadedFiles: data.uploadedFiles ?? uploadedFiles,
          overrideSubjectId: data.overrideSubjectId ?? null,
          overrideYear: data.overrideYear ?? null,
          overrideExamType: data.overrideExamType ?? null,
          geminiFileNames: data.geminiFileNames ?? [],
        });
        return;
      }

      if (!data.stats) {
        throw new Error("PYQ ingestion failed");
      }

      setPyqResult({
        subjectName: `${data.subject?.code ?? ""} ${data.subject?.name ?? ""}`,
        year: data.paper?.year ?? new Date().getFullYear(),
        totalQuestions: data.stats.totalQuestions,
        matchedRepeated: data.stats.matchedRepeated,
        newClusters: data.stats.newClusters,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "PYQ upload failed");
      setIngestingPyq(false);
      setPyqProgress("");
    }
  };

  const draftSubjectUnits =
    subjects.find((s) => s.id === activeDraft?.subject_id)?.syllabus_units ?? [];

  return (
    <AppShell profile={profile}>
      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-8 space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-[#1f1e1b]">
            {isAdmin ? "Admin & Note-Taker Studio" : "Editor Studio"}
          </h1>
          <p className="text-sm text-[#636058] mt-1">
            {isAdmin
              ? "Upload handwritten notes, auto-sort PYQs, add or modify subjects, and assign Editor or Student roles."
              : "Upload handwritten notes (with draft review before publishing) and auto-sort PYQ papers."}
          </p>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-[#e5e2d9]">
          <button
            onClick={() => setTab("notes")}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
              tab === "notes"
                ? "border-[#c96442] text-[#c96442]"
                : "border-transparent text-[#636058] hover:text-[#1f1e1b]"
            }`}
          >
            <FileUp className="h-4 w-4" />
            Handwritten Notes
          </button>
          <button
            onClick={() => setTab("pyqs")}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
              tab === "pyqs"
                ? "border-[#c96442] text-[#c96442]"
                : "border-transparent text-[#636058] hover:text-[#1f1e1b]"
            }`}
          >
            <Flame className="h-4 w-4" />
            PYQ Auto-Sort & Clustering
          </button>
          {isAdmin && (
            <>
              <button
                onClick={() => setTab("subjects")}
                className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
                  tab === "subjects"
                    ? "border-[#c96442] text-[#c96442]"
                    : "border-transparent text-[#636058] hover:text-[#1f1e1b]"
                }`}
              >
                <BookPlus className="h-4 w-4" />
                Subjects & Syllabus ({subjects.length})
              </button>
              <button
                onClick={() => setTab("users")}
                className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
                  tab === "users"
                    ? "border-[#c96442] text-[#c96442]"
                    : "border-transparent text-[#636058] hover:text-[#1f1e1b]"
                }`}
              >
                <Users className="h-4 w-4" />
                Users & Roles
              </button>
            </>
          )}
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {errorMsg}
          </div>
        )}

        {noteMessage && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{noteMessage}</span>
          </div>
        )}

        {/* TAB 1: NOTES */}
        {tab === "notes" && (
          <div className="space-y-6">
            {subjects.length === 0 ? (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
                {isAdmin ? (
                  <>
                    Add at least one subject in the{" "}
                    <button
                      onClick={() => setTab("subjects")}
                      className="font-semibold underline cursor-pointer"
                    >
                      Subjects & Syllabus
                    </button>{" "}
                    tab first so notes can be organized by subject.
                  </>
                ) : (
                  "Ask an Admin to add at least one subject before uploading notes."
                )}
              </div>
            ) : (
              <form
                onSubmit={handleIngestNote}
                className="rounded-2xl border border-[#e5e2d9] bg-white p-5 space-y-4"
              >
                <h2 className="text-base font-semibold text-[#1f1e1b]">
                  Upload Daily Handwritten Class Notes
                </h2>
                <div className="grid gap-4 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-medium text-[#636058] mb-1">
                      Subject
                    </label>
                    <select
                      value={noteSubjectId}
                      onChange={(e) => setNoteSubjectId(e.target.value)}
                      required
                      className="w-full rounded-xl border border-[#e5e2d9] bg-[#faf9f5] px-3 py-2 text-sm"
                    >
                      {subjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.code} — {s.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#636058] mb-1">
                      Lecture Date
                    </label>
                    <input
                      type="date"
                      value={lectureDate}
                      onChange={(e) => setLectureDate(e.target.value)}
                      required
                      className="w-full rounded-xl border border-[#e5e2d9] bg-[#faf9f5] px-3 py-2 text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#636058] mb-1">
                      Photos or PDF (multiple pages OK)
                    </label>
                    <input
                      key={noteInputKey}
                      type="file"
                      multiple
                      accept="image/*,application/pdf"
                      onChange={(e) =>
                        setNoteFiles(Array.from(e.target.files ?? []))
                      }
                      required
                      className="w-full text-xs text-[#636058] file:mr-3 file:rounded-lg file:border-0 file:bg-[#f7eae4] file:px-3 file:py-2 file:text-xs file:font-semibold file:text-[#c96442] cursor-pointer"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={ingestingNote || noteFiles.length === 0}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#c96442] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#b45333] disabled:opacity-50 cursor-pointer"
                >
                  {ingestingNote ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      {noteProgress || "Reading handwriting with Gemini Vision..."}
                    </>
                  ) : (
                    <>
                      <FileUp className="h-4 w-4" />
                      Generate AI Draft ({noteFiles.length} file
                      {noteFiles.length === 1 ? "" : "s"})
                    </>
                  )}
                </button>
              </form>
            )}

            {/* Pending Drafts & Background Queue */}
            {drafts.length > 0 && (
              <div className="rounded-2xl border border-[#e5e2d9] bg-white p-5 space-y-3">
                <h3 className="text-sm font-semibold text-[#1f1e1b]">
                  Pending Drafts &amp; Background Queue ({drafts.length})
                </h3>
                <div className="space-y-2">
                  {drafts.map((d) => {
                    const jobStatus = processingDrafts[d.id];
                    const isOpen = activeDraft?.id === d.id;
                    return (
                      <div
                        key={d.id}
                        className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 ${
                          isOpen
                            ? "border-[#c96442]/60 bg-[#fdf7f4]"
                            : "border-[#e5e2d9] bg-[#faf9f5]"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#1f1e1b] truncate">
                            {d.title}
                          </p>
                          <p className="text-xs text-[#636058]">
                            {d.lecture_date}
                          </p>
                        </div>
                        {jobStatus ? (
                          <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 border border-amber-200 px-3 py-1.5 text-xs font-medium text-amber-800 shrink-0">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            {jobStatus}
                          </span>
                        ) : (
                          <button
                            onClick={() => openExistingDraft(d.id)}
                            disabled={openingDraftId === d.id}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#f7eae4] px-3 py-1.5 text-xs font-semibold text-[#c96442] hover:bg-[#c96442] hover:text-white disabled:opacity-60 transition-colors cursor-pointer shrink-0"
                          >
                            {openingDraftId === d.id && (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            )}
                            {isOpen
                              ? "Editing"
                              : openingDraftId === d.id
                                ? "Opening..."
                                : "Review & Publish"}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Side-by-Side Draft Review Editor */}
            {activeDraft && (
              <div className="rounded-2xl border border-[#c96442]/40 bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e5e2d9] pb-3">
                  <div>
                    <span className="rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                      DRAFT PREVIEW
                    </span>
                    <h3 className="mt-1 text-base font-semibold text-[#1f1e1b]">
                      Review & Edit Before Publishing
                    </h3>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleSaveDraft}
                      disabled={savingDraft}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#e5e2d9] px-3 py-2 text-xs font-medium text-[#1f1e1b] hover:bg-[#f3f1ea] cursor-pointer"
                    >
                      {savingDraft ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Save className="h-3.5 w-3.5" />
                      )}
                      Save Draft
                    </button>
                    <button
                      onClick={handlePublishDraft}
                      disabled={publishingDraft}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#c96442] px-4 py-2 text-xs font-semibold text-white hover:bg-[#b45333] cursor-pointer"
                    >
                      {publishingDraft ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                      Publish to Class & Index
                    </button>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-[#636058] mb-1">
                      Lecture Title
                    </label>
                    <input
                      type="text"
                      value={activeDraft.title}
                      onChange={(e) =>
                        setActiveDraft({ ...activeDraft, title: e.target.value })
                      }
                      className="w-full rounded-xl border border-[#e5e2d9] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#636058] mb-1">
                      Syllabus Unit
                    </label>
                    <select
                      value={activeDraft.unit_id ?? ""}
                      onChange={(e) =>
                        setActiveDraft({
                          ...activeDraft,
                          unit_id: e.target.value || null,
                        })
                      }
                      className="w-full rounded-xl border border-[#e5e2d9] px-3 py-2 text-sm"
                    >
                      <option value="">Unassigned</option>
                      {draftSubjectUnits.map((u) => (
                        <option key={u.id} value={u.id}>
                          Unit {u.unit_number}: {u.title}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid gap-5 lg:grid-cols-12">
                  <div className="lg:col-span-7 space-y-4">
                    <div>
                      <label className="block text-xs font-medium text-[#636058] mb-1">
                        Summary (Markdown + LaTeX)
                      </label>
                      <textarea
                        rows={10}
                        value={activeDraft.summary_md}
                        onChange={(e) =>
                          setActiveDraft({
                            ...activeDraft,
                            summary_md: e.target.value,
                          })
                        }
                        className="w-full rounded-xl border border-[#e5e2d9] p-3 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#636058] mb-1">
                        Full Transcript (Markdown + LaTeX)
                      </label>
                      <textarea
                        rows={8}
                        value={activeDraft.transcript_md}
                        onChange={(e) =>
                          setActiveDraft({
                            ...activeDraft,
                            transcript_md: e.target.value,
                          })
                        }
                        className="w-full rounded-xl border border-[#e5e2d9] p-3 font-mono text-xs"
                      />
                    </div>
                  </div>

                  <div className="lg:col-span-5 space-y-4">
                    <div className="rounded-xl border border-[#e5e2d9] bg-[#faf9f5] p-3.5 max-h-80 overflow-y-auto">
                      <p className="text-xs font-semibold text-[#636058] mb-2">
                        Rendered Summary Preview
                      </p>
                      <MarkdownMath content={activeDraft.summary_md} />
                    </div>

                    {(activeDraft.assets ?? []).length > 0 && (
                      <div className="space-y-2">
                        <p className="text-xs font-semibold text-[#636058]">
                          Uploaded Original Pages
                        </p>
                        <div className="max-h-80 overflow-y-auto space-y-2">
                          {(activeDraft.assets ?? []).map((a) =>
                            a.signed_url && a.mime_type !== "application/pdf" ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                key={a.id}
                                src={a.signed_url}
                                alt={a.file_name}
                                className="w-full rounded-lg border border-[#e5e2d9]"
                              />
                            ) : null
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: PYQ UPLOAD */}
        {tab === "pyqs" && (
          <div className="space-y-4">
            <form
              onSubmit={handleIngestPyq}
              className="rounded-2xl border border-[#e5e2d9] bg-white p-5 space-y-4"
            >
              <div>
                <h2 className="text-base font-semibold text-[#1f1e1b]">
                  Upload Previous Year Question Paper (PYQ)
                </h2>
                <p className="text-xs text-[#636058] mt-0.5">
                  Leave Subject/Year blank to let Gemini automatically detect the
                  subject, sort questions by syllabus unit, and cluster repeated
                  questions across years.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-medium text-[#636058] mb-1">
                    Subject (optional — AI auto-detects)
                  </label>
                  <select
                    value={pyqSubjectId}
                    onChange={(e) => setPyqSubjectId(e.target.value)}
                    className="w-full rounded-xl border border-[#e5e2d9] bg-[#faf9f5] px-3 py-2 text-sm"
                  >
                    <option value="">Auto-detect Subject</option>
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} — {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#636058] mb-1">
                    Year (optional)
                  </label>
                  <input
                    type="number"
                    placeholder="Auto-detect (e.g. 2024)"
                    value={pyqYear}
                    onChange={(e) => setPyqYear(e.target.value)}
                    className="w-full rounded-xl border border-[#e5e2d9] bg-[#faf9f5] px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#636058] mb-1">
                    Exam Type (optional)
                  </label>
                  <select
                    value={pyqExamType}
                    onChange={(e) => setPyqExamType(e.target.value)}
                    className="w-full rounded-xl border border-[#e5e2d9] bg-[#faf9f5] px-3 py-2 text-sm"
                  >
                    <option value="">Auto-detect</option>
                    <option value="endsem">End-Sem</option>
                    <option value="midsem">Mid-Sem</option>
                    <option value="quiz">Quiz / Internal</option>
                    <option value="other">Other</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#636058] mb-1">
                  PYQ PDF or Question Paper Photos
                </label>
                <input
                  key={pyqInputKey}
                  type="file"
                  multiple
                  accept="application/pdf,image/*"
                  onChange={(e) => setPyqFiles(Array.from(e.target.files ?? []))}
                  required
                  className="w-full text-xs text-[#636058] file:mr-3 file:rounded-lg file:border-0 file:bg-[#f7eae4] file:px-3 file:py-2 file:text-xs file:font-semibold file:text-[#c96442] cursor-pointer"
                />
              </div>

              <button
                type="submit"
                disabled={ingestingPyq || pyqFiles.length === 0}
                className="inline-flex items-center gap-2 rounded-xl bg-[#c96442] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#b45333] disabled:opacity-50 cursor-pointer"
              >
                {ingestingPyq ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {pyqProgress || "Extracting, auto-sorting & clustering questions..."}
                  </>
                ) : (
                  <>
                    <Flame className="h-4 w-4" />
                    Auto-Sort & Store in PYQ Memory
                  </>
                )}
              </button>
            </form>

            {Object.entries(pyqQueueJobs).length > 0 && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 space-y-2">
                {Object.entries(pyqQueueJobs).map(([jobId, statusText]) => (
                  <div
                    key={jobId}
                    className="flex items-center gap-2 text-xs font-medium text-amber-900"
                  >
                    <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                    <span>{statusText}</span>
                  </div>
                ))}
              </div>
            )}

            {pyqResult && (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 space-y-2 text-sm text-emerald-900">
                <p className="font-semibold">
                  PYQ Sorted & Stored: {pyqResult.subjectName} ({pyqResult.year})
                </p>
                <ul className="list-disc ml-5 text-xs space-y-1">
                  <li>{pyqResult.totalQuestions} questions extracted and indexed</li>
                  <li>
                    {pyqResult.matchedRepeated} matched existing repeated-question
                    clusters (frequency incremented!)
                  </li>
                  <li>{pyqResult.newClusters} new question topics added</li>
                </ul>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: SUBJECTS & SYLLABUS (Admin Only) */}
        {isAdmin && tab === "subjects" && (
          <SubjectManager
            subjects={subjects}
            onSubjectsUpdated={(next) => {
              setSubjects(next);
              if (!next.some((s) => s.id === noteSubjectId)) {
                setNoteSubjectId(next[0]?.id ?? "");
              }
            }}
            onError={setErrorMsg}
            onSuccess={setNoteMessage}
          />
        )}

        {/* TAB 4: USERS & ROLES (Admin Only) */}
        {isAdmin && tab === "users" && (
          <UserRoleManager onError={setErrorMsg} onSuccess={setNoteMessage} />
        )}
      </div>
    </AppShell>
  );
}

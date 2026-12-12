"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Calendar, Image as ImageIcon, Sparkles } from "lucide-react";
import { AppShell } from "./AppShell";
import { MarkdownMath } from "./MarkdownMath";
import type { Lecture, Profile } from "@/types/database";

interface LectureDetailViewProps {
  profile: Profile;
  lecture: Lecture;
}

export function LectureDetailView({ profile, lecture }: LectureDetailViewProps) {
  const [tab, setTab] = useState<"summary" | "transcript">("summary");
  const [activeAssetIdx, setActiveAssetIdx] = useState(0);

  const assets = lecture.assets ?? [];
  const activeAsset = assets[activeAssetIdx];

  const askInChatHref = `/?subjectId=${encodeURIComponent(lecture.subject_id)}&prompt=${encodeURIComponent(
    `Explain the key concepts and exam-relevant points from the lecture "${lecture.title}" (${lecture.lecture_date}).`
  )}`;

  return (
    <AppShell profile={profile}>
      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/notes"
            className="inline-flex items-center gap-1.5 text-sm text-[#636058] hover:text-[#1f1e1b]"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Class Notes
          </Link>

          <Link
            href={askInChatHref}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#c96442] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#b45333] transition-colors"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Ask AI Tutor about this lecture
          </Link>
        </div>

        <div className="mt-4">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-md bg-[#f7eae4] px-2 py-0.5 font-semibold text-[#c96442]">
              {lecture.subject?.code} — {lecture.subject?.name}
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
          </div>
          <h1 className="mt-2 text-2xl font-semibold text-[#1f1e1b]">
            {lecture.title}
          </h1>
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-12">
          {/* Left: Summary / Transcript */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex gap-2 border-b border-[#e5e2d9]">
              <button
                onClick={() => setTab("summary")}
                className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
                  tab === "summary"
                    ? "border-[#c96442] text-[#c96442]"
                    : "border-transparent text-[#636058] hover:text-[#1f1e1b]"
                }`}
              >
                Structured Summary
              </button>
              <button
                onClick={() => setTab("transcript")}
                className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
                  tab === "transcript"
                    ? "border-[#c96442] text-[#c96442]"
                    : "border-transparent text-[#636058] hover:text-[#1f1e1b]"
                }`}
              >
                Full Transcript
              </button>
            </div>

            <div className="rounded-2xl border border-[#e5e2d9] bg-white p-5">
              <MarkdownMath
                content={
                  tab === "summary"
                    ? lecture.summary_md || "_No summary available._"
                    : lecture.transcript_md || "_No transcript available._"
                }
              />
            </div>

            {lecture.diagram_descriptions &&
              lecture.diagram_descriptions.length > 0 && (
                <div className="rounded-2xl border border-[#e5e2d9] bg-white p-5 space-y-2.5">
                  <h2 className="text-sm font-semibold text-[#1f1e1b]">
                    Diagrams & Figures Index
                  </h2>
                  {lecture.diagram_descriptions.map((diag, i) => (
                    <div
                      key={i}
                      className="rounded-xl bg-[#faf9f5] p-3 text-xs border border-[#e5e2d9]"
                    >
                      <p className="font-semibold text-[#1f1e1b]">
                        Page {diag.page_number}: {diag.title}
                      </p>
                      <p className="mt-1 text-[#636058]">{diag.description}</p>
                    </div>
                  ))}
                </div>
              )}
          </div>

          {/* Right: Original Handwritten Pages */}
          <div className="lg:col-span-5">
            <div className="sticky top-6 rounded-2xl border border-[#e5e2d9] bg-white p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#1f1e1b]">
                  <ImageIcon className="h-4 w-4 text-[#c96442]" />
                  Original Handwritten Pages ({assets.length})
                </span>
              </div>

              {assets.length === 0 ? (
                <p className="text-xs text-[#636058] py-8 text-center">
                  No original page scans attached.
                </p>
              ) : (
                <>
                  <div className="overflow-hidden rounded-xl border border-[#e5e2d9] bg-[#faf9f5]">
                    {activeAsset?.signed_url ? (
                      activeAsset.mime_type === "application/pdf" ? (
                        <iframe
                          src={activeAsset.signed_url}
                          className="h-[460px] w-full"
                          title={activeAsset.file_name}
                        />
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={activeAsset.signed_url}
                          alt={`Page ${activeAsset.page_order}`}
                          className="max-h-[520px] w-full object-contain"
                        />
                      )
                    ) : (
                      <div className="p-8 text-center text-xs text-[#636058]">
                        Preview unavailable
                      </div>
                    )}
                  </div>

                  {assets.length > 1 && (
                    <div className="flex flex-wrap gap-1.5">
                      {assets.map((asset, idx) => (
                        <button
                          key={asset.id}
                          onClick={() => setActiveAssetIdx(idx)}
                          className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                            idx === activeAssetIdx
                              ? "bg-[#c96442] text-white"
                              : "bg-[#f3f1ea] text-[#636058] hover:text-[#1f1e1b]"
                          }`}
                        >
                          Page {asset.page_order}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}

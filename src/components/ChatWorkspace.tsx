"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowUp,
  BookOpen,
  ExternalLink,
  FileText,
  Flame,
  Loader2,
  Sparkles,
  X,
} from "lucide-react";
import { AppShell } from "./AppShell";
import { MarkdownMath } from "./MarkdownMath";
import type {
  ChatCitation,
  ChatMessage,
  ChatSession,
  Profile,
  Subject,
} from "@/types/database";

interface ChatWorkspaceProps {
  profile: Profile;
  subjects: Subject[];
  initialSessions: ChatSession[];
  initialPrompt?: string;
  initialSubjectId?: string;
}

export function ChatWorkspace({
  profile,
  subjects,
  initialSessions,
  initialPrompt = "",
  initialSubjectId = "",
}: ChatWorkspaceProps) {
  const [sessions, setSessions] = useState<ChatSession[]>(initialSessions);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [subjectId, setSubjectId] = useState<string>(initialSubjectId);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingSession, setLoadingSession] = useState(false);
  const [input, setInput] = useState<string>(initialPrompt);
  const [streaming, setStreaming] = useState(false);
  const [activeCitation, setActiveCitation] = useState<ChatCitation | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streaming]);

  const loadSession = async (sessionId: string) => {
    setActiveSessionId(sessionId);
    setActiveCitation(null);
    setLoadingSession(true);
    try {
      const res = await fetch(`/api/chat?sessionId=${encodeURIComponent(sessionId)}`);
      if (res.ok) {
        const data = (await res.json()) as { messages: ChatMessage[] };
        setMessages(data.messages);
      }
    } finally {
      setLoadingSession(false);
    }
  };

  const handleNewChat = () => {
    setActiveSessionId(null);
    setMessages([]);
    setActiveCitation(null);
  };

  const sendMessage = async (textOverride?: string) => {
    const trimmed = (textOverride ?? input).trim();
    if (!trimmed || streaming) return;

    setInput("");
    setStreaming(true);

    const tempUserMsg: ChatMessage = {
      id: `temp-user-${Date.now()}`,
      session_id: activeSessionId ?? "pending",
      role: "user",
      content_md: trimmed,
      citations: [],
      created_at: new Date().toISOString(),
    };

    const tempAiId = `temp-ai-${Date.now()}`;
    const tempAiMsg: ChatMessage = {
      id: tempAiId,
      session_id: activeSessionId ?? "pending",
      role: "assistant",
      content_md: "",
      citations: [],
      created_at: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, tempUserMsg, tempAiMsg]);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: activeSessionId,
          subjectId: subjectId || null,
          message: trimmed,
        }),
      });

      if (!res.ok || !res.body) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || "Failed to connect to AI tutor");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split("\n\n");
        buffer = lines.pop() ?? "";

        for (const chunk of lines) {
          if (!chunk.startsWith("data: ")) continue;
          const payload = JSON.parse(chunk.slice(6)) as {
            type: string;
            sessionId?: string;
            citations?: ChatCitation[];
            text?: string;
            message?: string;
          };

          if (payload.type === "meta") {
            if (payload.sessionId && !activeSessionId) {
              const newSessionId = payload.sessionId;
              const autoTitle =
                trimmed.length > 52 ? `${trimmed.slice(0, 52)}...` : trimmed;
              const nowIso = new Date().toISOString();
              setActiveSessionId(newSessionId);
              setSessions((prev) => [
                {
                  id: newSessionId,
                  user_id: profile.id,
                  subject_id: subjectId || null,
                  title: autoTitle,
                  created_at: nowIso,
                  updated_at: nowIso,
                },
                ...prev.filter((s) => s.id !== newSessionId),
              ]);
            }
            if (payload.citations) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === tempAiId ? { ...m, citations: payload.citations! } : m
                )
              );
            }
          } else if (payload.type === "delta" && payload.text) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAiId
                  ? { ...m, content_md: m.content_md + payload.text }
                  : m
              )
            );
          } else if (payload.type === "error") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAiId
                  ? {
                      ...m,
                      content_md: `**Error:** ${payload.message ?? "Unknown error"}`,
                    }
                  : m
              )
            );
          }
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Something went wrong";
      setMessages((prev) =>
        prev.map((m) =>
          m.id === tempAiId ? { ...m, content_md: `**Error:** ${msg}` } : m
        )
      );
    } finally {
      setStreaming(false);
    }
  };

  const starterPrompts = [
    "What are the most frequently repeated questions for the upcoming exam?",
    "Summarize the key topics and formulas from our recent class notes.",
    "Which syllabus units carry the highest PYQ weightage and how should I revise them?",
    "Explain the hardest repeated PYQ topic using our class notes.",
  ];

  return (
    <AppShell
      profile={profile}
      sessions={sessions}
      activeSessionId={activeSessionId}
      onSelectSession={loadSession}
      onNewChat={handleNewChat}
    >
      <div className="flex h-full">
        <div className="flex flex-1 flex-col min-w-0 h-full">
          {/* Top Subject Scope Bar */}
          <div className="flex items-center justify-between gap-3 border-b border-[#e5e2d9] bg-[#faf9f5]/90 px-4 sm:px-6 py-2.5">
            <div className="flex items-center gap-2 text-xs text-[#636058]">
              <Sparkles className="h-3.5 w-3.5 text-[#c96442]" />
              <span>Grounded in class notes & PYQ memory</span>
            </div>
            <select
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              className="rounded-lg border border-[#e5e2d9] bg-white px-3 py-1.5 text-xs font-medium text-[#1f1e1b] focus:outline-none focus:ring-2 focus:ring-[#c96442]/30"
            >
              <option value="">All Subjects</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} — {s.name}
                </option>
              ))}
            </select>
          </div>

          {/* Message Feed */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
            <div className="mx-auto max-w-3xl space-y-6">
              {loadingSession ? (
                <div className="py-16 flex items-center justify-center gap-2 text-sm text-[#636058]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#c96442]" />
                  <span>Loading chat history...</span>
                </div>
              ) : messages.length === 0 ? (
                <div className="py-12 text-center">
                  <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f7eae4] text-[#c96442]">
                    <Sparkles className="h-6 w-6" />
                  </div>
                  <h1 className="text-2xl font-semibold text-[#1f1e1b]">
                    Ask anything about your class notes & PYQs
                  </h1>
                  <p className="mt-2 text-sm text-[#636058] max-w-lg mx-auto">
                    Catch up on missed lectures, check most frequently repeated
                    exam questions, or get step-by-step explanations grounded in
                    your classmates&apos; uploaded notes.
                  </p>

                  <div className="mt-8 grid gap-2.5 sm:grid-cols-2 text-left">
                    {starterPrompts.map((prompt) => (
                      <button
                        key={prompt}
                        onClick={() => sendMessage(prompt)}
                        className="rounded-xl border border-[#e5e2d9] bg-white p-3.5 text-sm text-[#1f1e1b] hover:border-[#c96442]/50 hover:bg-[#fdfcfa] transition-colors cursor-pointer"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex ${
                      msg.role === "user" ? "justify-end" : "justify-start"
                    }`}
                  >
                    {msg.role === "user" ? (
                      <div className="max-w-[85%] rounded-2xl bg-[#efeae0] px-4 py-3 text-[15px] text-[#1f1e1b]">
                        {msg.content_md}
                      </div>
                    ) : (
                      <div className="w-full space-y-3">
                        <div className="rounded-2xl border border-[#e5e2d9] bg-white px-5 py-4 shadow-2xs">
                          {msg.content_md ? (
                            <MarkdownMath content={msg.content_md} />
                          ) : (
                            <div className="flex items-center gap-2 text-sm text-[#636058]">
                              <Loader2 className="h-4 w-4 animate-spin text-[#c96442]" />
                              <span>Searching class notes & PYQ memory...</span>
                            </div>
                          )}
                        </div>

                        {msg.citations && msg.citations.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 px-1">
                            {msg.citations.map((cite) => (
                              <button
                                key={`${msg.id}-${cite.index}`}
                                onClick={() => setActiveCitation(cite)}
                                className="inline-flex items-center gap-1.5 rounded-full border border-[#e5e2d9] bg-[#f3f1ea] px-2.5 py-1 text-xs text-[#636058] hover:border-[#c96442] hover:text-[#1f1e1b] transition-colors cursor-pointer"
                              >
                                <span className="font-semibold text-[#c96442]">
                                  [{cite.index}]
                                </span>
                                {cite.source_type === "lecture" ? (
                                  <BookOpen className="h-3 w-3" />
                                ) : cite.source_type === "pyq" ? (
                                  <Flame className="h-3 w-3" />
                                ) : (
                                  <FileText className="h-3 w-3" />
                                )}
                                <span className="max-w-44 truncate">
                                  {cite.label}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))
              )}
              <div ref={bottomRef} />
            </div>
          </div>

          {/* Input Composer */}
          <div className="border-t border-[#e5e2d9] bg-[#faf9f5] px-4 sm:px-6 py-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage();
              }}
              className="mx-auto max-w-3xl"
            >
              <div className="flex items-end gap-2 rounded-2xl border border-[#dedad0] bg-white p-2 shadow-sm focus-within:border-[#c96442]">
                <textarea
                  rows={1}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      sendMessage();
                    }
                  }}
                  placeholder="Ask about a missed lecture, repeated PYQs, or exam topic..."
                  className="flex-1 resize-none bg-transparent px-2.5 py-2 text-sm text-[#1f1e1b] placeholder:text-[#9a968c] focus:outline-none max-h-40"
                />
                <button
                  type="submit"
                  disabled={!input.trim() || streaming}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#c96442] text-white hover:bg-[#b45333] disabled:opacity-40 transition-colors cursor-pointer"
                  aria-label="Send message"
                >
                  {streaming ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ArrowUp className="h-4 w-4" />
                  )}
                </button>
              </div>
              <p className="mt-1.5 text-center text-[11px] text-[#8a867c]">
                Answers cite uploaded class notes & PYQs first and flag any missing topics.
              </p>
            </form>
          </div>
        </div>

        {/* Source Citation Drawer */}
        {activeCitation && (
          <aside className="hidden md:flex w-80 flex-col border-l border-[#e5e2d9] bg-[#f7f5ef] p-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#e5e2d9]">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#636058]">
                Source [{activeCitation.index}]
              </span>
              <button
                onClick={() => setActiveCitation(null)}
                className="p-1 text-[#636058] hover:text-[#1f1e1b] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div>
                <p className="text-sm font-semibold text-[#1f1e1b]">
                  {activeCitation.label}
                </p>
                {activeCitation.subject_name && (
                  <p className="text-xs text-[#636058] mt-0.5">
                    {activeCitation.subject_name}
                  </p>
                )}
              </div>

              <div className="rounded-xl border border-[#e5e2d9] bg-white p-3 text-xs leading-relaxed text-[#1f1e1b]">
                {activeCitation.snippet}...
              </div>

              {activeCitation.source_type === "lecture" && (
                <Link
                  href={`/notes/${activeCitation.source_id}`}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#c96442] hover:underline"
                >
                  Open full lecture note & original photos
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              )}

              {activeCitation.source_type === "pyq" && (
                <Link
                  href="/exam-prep"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#c96442] hover:underline"
                >
                  View in Exam Prep & PYQ Dashboard
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              )}
            </div>
          </aside>
        )}
      </div>
    </AppShell>
  );
}

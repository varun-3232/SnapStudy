import { createServerSupabase } from "@/lib/supabase/server";
import { requireVerifiedApi } from "@/lib/supabase/auth-helpers";
import { buildRagContext, streamExamPrepChat } from "@/lib/gemini/chat-rag";

export async function GET(request: Request) {
  const auth = await requireVerifiedApi();
  if (auth.error) return auth.error;

  const { searchParams } = new URL(request.url);
  const sessionId = searchParams.get("sessionId");
  if (!sessionId) {
    return Response.json({ error: "sessionId is required" }, { status: 400 });
  }

  const supabase = await createServerSupabase();
  const { data: session } = await supabase
    .from("chat_sessions")
    .select("id")
    .eq("id", sessionId)
    .eq("user_id", auth.profile.id)
    .single();

  if (!session) {
    return Response.json({ error: "Chat session not found" }, { status: 404 });
  }

  const { data: messages, error } = await supabase
    .from("chat_messages")
    .select("*")
    .eq("session_id", sessionId)
    .order("created_at", { ascending: true });

  if (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }

  return Response.json({ messages: messages ?? [] });
}

export async function POST(request: Request) {
  const auth = await requireVerifiedApi();
  if (auth.error) return auth.error;

  const body = (await request.json()) as {
    sessionId?: string | null;
    subjectId?: string | null;
    message: string;
  };

  const userMessage = body.message?.trim();
  if (!userMessage) {
    return Response.json({ error: "Message cannot be empty" }, { status: 400 });
  }

  const supabase = await createServerSupabase();
  let sessionId = body.sessionId ?? null;

  if (!sessionId) {
    const autoTitle =
      userMessage.length > 52 ? `${userMessage.slice(0, 52)}...` : userMessage;
    const { data: newSession, error: sessErr } = await supabase
      .from("chat_sessions")
      .insert({
        user_id: auth.profile.id,
        subject_id: body.subjectId || null,
        title: autoTitle,
      })
      .select("*")
      .single();

    if (sessErr || !newSession) {
      return Response.json(
        { error: sessErr?.message ?? "Failed to create session" },
        { status: 500 }
      );
    }
    sessionId = newSession.id;
  }

  // Fetch recent history before saving new turn
  const { data: historyRows } = await supabase
    .from("chat_messages")
    .select("role, content_md")
    .eq("session_id", sessionId)
    .order("created_at", { ascending: true })
    .limit(12);

  await supabase.from("chat_messages").insert({
    session_id: sessionId,
    role: "user",
    content_md: userMessage,
    citations: [],
  });

  let subjectLabel = "All Class Subjects";
  if (body.subjectId) {
    const { data: subj } = await supabase
      .from("subjects")
      .select("code, name")
      .eq("id", body.subjectId)
      .single();
    if (subj) {
      subjectLabel = `${subj.code} - ${subj.name}`;
    }
  }

  const { citations, retrievedContextText, pyqFrequencyText } =
    await buildRagContext({
      query: userMessage,
      subjectId: body.subjectId,
    });

  const geminiStream = await streamExamPrepChat({
    history: (historyRows as { role: "user" | "assistant"; content_md: string }[]) ?? [],
    userMessage,
    subjectLabel,
    retrievedContextText,
    pyqFrequencyText,
  });

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let fullText = "";

      const sendEvent = (payload: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
      };

      try {
        sendEvent({ type: "meta", sessionId, citations });

        for await (const event of geminiStream) {
          if (
            event.event_type === "step.delta" &&
            event.delta?.type === "text" &&
            event.delta.text
          ) {
            fullText += event.delta.text;
            sendEvent({ type: "delta", text: event.delta.text });
          }
        }

        await supabase.from("chat_messages").insert({
          session_id: sessionId,
          role: "assistant",
          content_md: fullText,
          citations,
        });

        await supabase
          .from("chat_sessions")
          .update({ updated_at: new Date().toISOString() })
          .eq("id", sessionId);

        sendEvent({ type: "done", sessionId });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Streaming failed";
        sendEvent({ type: "error", message });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}

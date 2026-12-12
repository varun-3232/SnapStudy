import { createAdminSupabase } from "@/lib/supabase/admin";
import { requireNoteTakerApi } from "@/lib/supabase/auth-helpers";
import { getGeminiClient } from "@/lib/gemini/client";
import {
  finalizeLectureFromOutput,
  TERMINAL_FAILURE_STATUSES,
} from "@/lib/gemini/ingest-notes";
import { cleanupGeminiFiles } from "@/lib/gemini/media";

export const maxDuration = 60;

export async function POST(request: Request) {
  const auth = await requireNoteTakerApi();
  if (auth.error) return auth.error;

  const body = (await request.json().catch(() => ({}))) as {
    interactionId?: string;
    lectureId?: string;
    geminiFileNames?: string[];
  };

  if (!body.interactionId || !body.lectureId) {
    return Response.json(
      { error: "Missing interactionId or lectureId" },
      { status: 400 }
    );
  }

  const ai = getGeminiClient();
  const admin = createAdminSupabase();
  const interaction = await ai.interactions.get(body.interactionId);

  if (interaction.status === "completed") {
    try {
      const lecture = await finalizeLectureFromOutput(
        admin,
        body.lectureId,
        interaction.output_text
      );
      return Response.json({ status: "completed", lecture });
    } finally {
      await cleanupGeminiFiles(body.geminiFileNames);
    }
  }

  if (TERMINAL_FAILURE_STATUSES.has(interaction.status ?? "")) {
    await cleanupGeminiFiles(body.geminiFileNames);
    await admin.from("lectures").delete().eq("id", body.lectureId);
    return Response.json(
      { error: `Gemini processing failed (${interaction.status})` },
      { status: 500 }
    );
  }

  return Response.json({ status: "processing" });
}

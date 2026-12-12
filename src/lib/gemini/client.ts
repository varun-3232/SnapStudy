import { GoogleGenAI } from "@google/genai";

export const GEMINI_CHAT_MODEL = "gemini-4-hydrogen";
export const GEMINI_FAST_MODEL = "gemini-3.5-flash-lite";
export const GEMINI_EMBEDDING_MODEL = "gemini-embedding-2";
export const EMBEDDING_DIM = 768;

let _client: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI {
  if (_client) return _client;

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("Missing GEMINI_API_KEY environment variable");
  }

  _client = new GoogleGenAI({ apiKey });
  return _client;
}

export async function embedText(text: string): Promise<number[]> {
  const ai = getGeminiClient();
  const clean = text.trim().slice(0, 8000);
  const response = await ai.models.embedContent({
    model: GEMINI_EMBEDDING_MODEL,
    contents: clean,
    config: {
      outputDimensionality: EMBEDDING_DIM,
    },
  });

  const values = response.embeddings?.[0]?.values;
  if (!values || values.length === 0) {
    throw new Error("Gemini returned an empty embedding vector");
  }
  return values;
}

export function chunkMarkdown(text: string, maxChars = 1200): string[] {
  const normalized = text.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];
  if (normalized.length <= maxChars) return [normalized];

  const paragraphs = normalized.split(/\n{2,}/);
  const chunks: string[] = [];
  let current = "";

  for (const para of paragraphs) {
    if (para.length > maxChars) {
      if (current) {
        chunks.push(current.trim());
        current = "";
      }
      for (let i = 0; i < para.length; i += maxChars) {
        chunks.push(para.slice(i, i + maxChars).trim());
      }
      continue;
    }

    if (current.length + para.length + 2 > maxChars) {
      chunks.push(current.trim());
      current = para;
    } else {
      current = current ? `${current}\n\n${para}` : para;
    }
  }

  if (current.trim()) {
    chunks.push(current.trim());
  }

  return chunks;
}

export function parseStructuredOutput<T>(outputText: string | null | undefined): T {
  if (!outputText) {
    throw new Error("Empty model output when JSON was expected");
  }
  const cleaned = outputText
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  return JSON.parse(cleaned) as T;
}

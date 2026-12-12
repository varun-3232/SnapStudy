# ClassMind AI

A Claude-style AI study platform built for university classmates with **Next.js (TypeScript)**, **Supabase (Auth, Postgres, `pgvector`, Storage)**, and the **Google Gemini API (`@google/genai`)**.

## Core Features (Phase 1 MVP)
1. **Daily Handwritten Notes Digitizer & Summarizer:**
   - Note-Takers upload multi-page handwritten lecture photos or PDFs.
   - Gemini Vision reads handwriting, equations (rendered with LaTeX/KaTeX), and diagrams, matches the syllabus unit, and produces a structured summary + full transcript draft.
   - Note-Takers review/edit the draft side-by-side with the original photos before publishing to the class.
2. **PYQ Auto-Sorting & Repeat-Frequency Memory:**
   - Upload previous year question papers (PDFs/images).
   - Gemini auto-detects the subject, year, exam type, and syllabus units, extracts individual questions, and clusters semantically similar questions across years using `pgvector` + Gemini verification.
3. **Claude-Style Exam Prep Chat:**
   - Grounded RAG over published class notes, syllabus units, and PYQ frequency rankings.
   - Cites exact sources (`[Note: Title (Date)]`, `[PYQ: Year]`) with a side drawer to inspect snippets or jump to the original handwritten pages.
   - Explicitly flags when a PYQ topic is missing from uploaded class notes before providing a general explanation.
4. **Role-Based Access Control:**
   - Google OAuth + Class Invite Code (`CLASS_INVITE_CODE`) keeps outsiders off your Gemini API quota.
   - Separate `student` and `note_taker`/`admin` permissions via Supabase Row-Level Security (RLS).

---

## Setup Guide

### 1. Create a Supabase Project
1. Go to [supabase.com](https://supabase.com) and create a new project (free tier works).
2. Open the **SQL Editor** in Supabase and run:
   - `supabase/migrations/001_initial_schema.sql`
   - *(Optional, for future Phase 2 tables)* `supabase/migrations/002_phase2_future_hooks.sql`
3. Enable **Google OAuth** under **Authentication → Providers → Google**:
   - Add redirect URL: `http://localhost:3000/auth/callback` (and your Vercel production URL later).

### 2. Get a Free Gemini API Key
1. Go to [aistudio.google.com/apikey](https://aistudio.google.com/apikey) and create an API key.

### 3. Configure Environment Variables
Copy `.env.example` to `.env.local` and fill in your values:
```bash
cp .env.example .env.local
```
- `GEMINI_API_KEY`
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `CLASS_INVITE_CODE` (share this with your classmates)
- `ADMIN_EMAILS` (comma-separated Google emails that auto-receive `admin` + `note_taker` access)

> **Tip:** To promote another classmate to `note_taker` later, update their row in Supabase `profiles`:
> `UPDATE public.profiles SET role = 'note_taker' WHERE email = 'classmate@gmail.com';`

### 4. Run Locally
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000), sign in with your `ADMIN_EMAILS` Google account, open **Note-Taker Studio**, add your semester subjects & syllabus units, and upload your first lecture notes or PYQs!

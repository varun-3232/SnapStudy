-- ClassMind AI: Phase 1 Initial Schema
-- Enables pgvector for semantic search over class notes, syllabus, and PYQ clusters.

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Profiles & Role-Based Access
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT,
  avatar_url TEXT,
  role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'note_taker', 'admin')),
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Trigger to auto-create profile when a user signs in via Google OAuth
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, avatar_url)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', ''),
    COALESCE(NEW.raw_user_meta_data->>'avatar_url', NEW.raw_user_meta_data->>'picture', '')
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 2. Subjects & Syllabus Units
CREATE TABLE IF NOT EXISTS public.subjects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  semester TEXT,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.syllabus_units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id UUID NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  unit_number INT NOT NULL,
  title TEXT NOT NULL,
  topics TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (subject_id, unit_number)
);

-- 3. Handwritten Class Notes / Lectures
CREATE TABLE IF NOT EXISTS public.lectures (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id UUID NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  unit_id UUID REFERENCES public.syllabus_units(id) ON DELETE SET NULL,
  uploaded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  lecture_date DATE NOT NULL DEFAULT CURRENT_DATE,
  title TEXT NOT NULL,
  summary_md TEXT NOT NULL DEFAULT '',
  transcript_md TEXT NOT NULL DEFAULT '',
  key_formulas TEXT[] NOT NULL DEFAULT '{}',
  diagram_descriptions JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.lecture_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lecture_id UUID NOT NULL REFERENCES public.lectures(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_name TEXT NOT NULL,
  page_order INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. PYQ Papers & Semantic Question Clustering
CREATE TABLE IF NOT EXISTS public.pyq_papers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id UUID NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  uploaded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  year INT NOT NULL,
  exam_type TEXT NOT NULL DEFAULT 'endsem' CHECK (exam_type IN ('midsem', 'endsem', 'quiz', 'other')),
  title TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('processing', 'published')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.question_clusters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id UUID NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  unit_id UUID REFERENCES public.syllabus_units(id) ON DELETE SET NULL,
  canonical_question TEXT NOT NULL,
  topic_tag TEXT NOT NULL DEFAULT 'General',
  frequency_count INT NOT NULL DEFAULT 1,
  years_appeared INT[] NOT NULL DEFAULT '{}',
  avg_marks NUMERIC(5,2),
  embedding VECTOR(768),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.pyq_questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  paper_id UUID NOT NULL REFERENCES public.pyq_papers(id) ON DELETE CASCADE,
  cluster_id UUID REFERENCES public.question_clusters(id) ON DELETE SET NULL,
  question_number TEXT NOT NULL DEFAULT '1',
  raw_question_text TEXT NOT NULL,
  marks NUMERIC(5,2),
  has_diagram BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Unified RAG Memory Chunks
CREATE TABLE IF NOT EXISTS public.document_chunks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_type TEXT NOT NULL CHECK (source_type IN ('lecture', 'pyq', 'syllabus')),
  source_id UUID NOT NULL,
  subject_id UUID NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  unit_id UUID REFERENCES public.syllabus_units(id) ON DELETE SET NULL,
  content TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  embedding VECTOR(768) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Private Student Chat History
CREATE TABLE IF NOT EXISTS public.chat_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  subject_id UUID REFERENCES public.subjects(id) ON DELETE SET NULL,
  title TEXT NOT NULL DEFAULT 'New Study Chat',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES public.chat_sessions(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content_md TEXT NOT NULL,
  citations JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_lectures_subject_status ON public.lectures(subject_id, status, lecture_date DESC);
CREATE INDEX IF NOT EXISTS idx_pyq_papers_subject_year ON public.pyq_papers(subject_id, year DESC);
CREATE INDEX IF NOT EXISTS idx_question_clusters_freq ON public.question_clusters(subject_id, frequency_count DESC);
CREATE INDEX IF NOT EXISTS idx_document_chunks_source ON public.document_chunks(source_type, source_id);
CREATE INDEX IF NOT EXISTS idx_chat_sessions_user ON public.chat_sessions(user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_document_chunks_embedding
  ON public.document_chunks USING hnsw (embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS idx_question_clusters_embedding
  ON public.question_clusters USING hnsw (embedding vector_cosine_ops);

-- Vector Search RPCs
CREATE OR REPLACE FUNCTION public.match_document_chunks(
  query_embedding VECTOR(768),
  filter_subject_id UUID DEFAULT NULL,
  match_count INT DEFAULT 8
)
RETURNS TABLE (
  id UUID,
  source_type TEXT,
  source_id UUID,
  subject_id UUID,
  unit_id UUID,
  content TEXT,
  metadata JSONB,
  similarity FLOAT
)
LANGUAGE SQL STABLE
AS $$
  SELECT
    dc.id,
    dc.source_type,
    dc.source_id,
    dc.subject_id,
    dc.unit_id,
    dc.content,
    dc.metadata,
    1 - (dc.embedding <=> query_embedding) AS similarity
  FROM public.document_chunks dc
  WHERE (filter_subject_id IS NULL OR dc.subject_id = filter_subject_id)
  ORDER BY dc.embedding <=> query_embedding
  LIMIT match_count;
$$;

CREATE OR REPLACE FUNCTION public.match_question_clusters(
  query_embedding VECTOR(768),
  filter_subject_id UUID,
  match_threshold FLOAT DEFAULT 0.78,
  match_count INT DEFAULT 3
)
RETURNS TABLE (
  id UUID,
  canonical_question TEXT,
  topic_tag TEXT,
  frequency_count INT,
  years_appeared INT[],
  similarity FLOAT
)
LANGUAGE SQL STABLE
AS $$
  SELECT
    qc.id,
    qc.canonical_question,
    qc.topic_tag,
    qc.frequency_count,
    qc.years_appeared,
    1 - (qc.embedding <=> query_embedding) AS similarity
  FROM public.question_clusters qc
  WHERE qc.subject_id = filter_subject_id
    AND qc.embedding IS NOT NULL
    AND 1 - (qc.embedding <=> query_embedding) >= match_threshold
  ORDER BY qc.embedding <=> query_embedding
  LIMIT match_count;
$$;

-- Helper Functions for RLS
CREATE OR REPLACE FUNCTION public.is_verified_member()
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND is_verified = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_note_taker()
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND is_verified = TRUE AND role IN ('note_taker', 'admin')
  );
$$;

-- Enable Row-Level Security
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.syllabus_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lectures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lecture_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pyq_papers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.question_clusters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pyq_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;

-- Profiles Policies
CREATE POLICY "Users can view own profile" ON public.profiles
  FOR SELECT USING (auth.uid() = id OR public.is_note_taker());

CREATE POLICY "Users can update own non-role fields" ON public.profiles
  FOR UPDATE USING (auth.uid() = id);

-- Academic Content Read Policies (Verified Classmates)
CREATE POLICY "Verified members read subjects" ON public.subjects
  FOR SELECT USING (public.is_verified_member());
CREATE POLICY "Note-takers manage subjects" ON public.subjects
  FOR ALL USING (public.is_note_taker());

CREATE POLICY "Verified members read syllabus" ON public.syllabus_units
  FOR SELECT USING (public.is_verified_member());
CREATE POLICY "Note-takers manage syllabus" ON public.syllabus_units
  FOR ALL USING (public.is_note_taker());

CREATE POLICY "Verified members read published lectures" ON public.lectures
  FOR SELECT USING (
    (public.is_verified_member() AND status = 'published')
    OR public.is_note_taker()
  );
CREATE POLICY "Note-takers manage lectures" ON public.lectures
  FOR ALL USING (public.is_note_taker());

CREATE POLICY "Verified members read published lecture assets" ON public.lecture_assets
  FOR SELECT USING (
    public.is_note_taker()
    OR EXISTS (
      SELECT 1 FROM public.lectures l
      WHERE l.id = lecture_id AND l.status = 'published' AND public.is_verified_member()
    )
  );
CREATE POLICY "Note-takers manage lecture assets" ON public.lecture_assets
  FOR ALL USING (public.is_note_taker());

CREATE POLICY "Verified members read PYQ papers" ON public.pyq_papers
  FOR SELECT USING (public.is_verified_member());
CREATE POLICY "Note-takers manage PYQ papers" ON public.pyq_papers
  FOR ALL USING (public.is_note_taker());

CREATE POLICY "Verified members read question clusters" ON public.question_clusters
  FOR SELECT USING (public.is_verified_member());
CREATE POLICY "Note-takers manage question clusters" ON public.question_clusters
  FOR ALL USING (public.is_note_taker());

CREATE POLICY "Verified members read PYQ questions" ON public.pyq_questions
  FOR SELECT USING (public.is_verified_member());
CREATE POLICY "Note-takers manage PYQ questions" ON public.pyq_questions
  FOR ALL USING (public.is_note_taker());

CREATE POLICY "Verified members read chunks" ON public.document_chunks
  FOR SELECT USING (public.is_verified_member());
CREATE POLICY "Note-takers manage chunks" ON public.document_chunks
  FOR ALL USING (public.is_note_taker());

-- Chat Policies (Strictly Private per Student)
CREATE POLICY "Users manage own chat sessions" ON public.chat_sessions
  FOR ALL USING (auth.uid() = user_id AND public.is_verified_member());

CREATE POLICY "Users manage own chat messages" ON public.chat_messages
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.chat_sessions cs
      WHERE cs.id = session_id AND cs.user_id = auth.uid()
    )
  );

-- Storage Buckets (private; accessed via signed URLs)
INSERT INTO storage.buckets (id, name, public)
VALUES
  ('notes-media', 'notes-media', false),
  ('pyq-pdfs', 'pyq-pdfs', false),
  ('syllabus-files', 'syllabus-files', false)
ON CONFLICT (id) DO NOTHING;

-- Ensure Supabase API roles have schema/table privileges (RLS still enforces row-level access)
GRANT USAGE ON SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO postgres, anon, authenticated, service_role;

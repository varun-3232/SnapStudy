-- ClassMind AI: Admin Email-to-Role Assignments (Editor / Student)
-- Run this in Supabase SQL Editor to allow pre-assigning roles by email before a user's first sign-in.

CREATE TABLE IF NOT EXISTS public.email_role_assignments (
  email TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('student', 'note_taker')),
  assigned_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.email_role_assignments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins manage email role assignments" ON public.email_role_assignments
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid() AND is_verified = TRUE AND role = 'admin'
    )
  );

GRANT ALL PRIVILEGES ON TABLE public.email_role_assignments TO postgres, anon, authenticated, service_role;

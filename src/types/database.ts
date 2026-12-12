export type UserRole = "student" | "note_taker" | "admin";

export interface EmailRoleAssignment {
  email: string;
  role: "student" | "note_taker";
  assigned_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  role: UserRole;
  is_verified: boolean;
  created_at: string;
}

export interface Subject {
  id: string;
  code: string;
  name: string;
  description: string | null;
  semester: string | null;
  created_at: string;
  syllabus_units?: SyllabusUnit[];
}

export interface SyllabusUnit {
  id: string;
  subject_id: string;
  unit_number: number;
  title: string;
  topics: string[];
}

export interface DiagramDescription {
  page_number: number;
  title: string;
  description: string;
}

export interface Lecture {
  id: string;
  subject_id: string;
  unit_id: string | null;
  uploaded_by: string | null;
  lecture_date: string;
  title: string;
  summary_md: string;
  transcript_md: string;
  key_formulas: string[];
  diagram_descriptions: DiagramDescription[];
  status: "draft" | "published";
  published_at: string | null;
  created_at: string;
  subject?: Subject;
  unit?: SyllabusUnit | null;
  assets?: LectureAssetWithUrl[];
}

export interface LectureAssetWithUrl {
  id: string;
  lecture_id: string;
  storage_path: string;
  mime_type: string;
  file_name: string;
  page_order: number;
  signed_url?: string;
}

export interface QuestionCluster {
  id: string;
  subject_id: string;
  unit_id: string | null;
  canonical_question: string;
  topic_tag: string;
  frequency_count: number;
  years_appeared: number[];
  avg_marks: number | null;
  unit?: SyllabusUnit | null;
  examples?: {
    id: string;
    raw_question_text: string;
    marks: number | null;
    question_number: string;
    year: number;
    exam_type: string;
  }[];
}

export interface ChatCitation {
  index: number;
  source_type: "lecture" | "pyq" | "syllabus";
  source_id: string;
  label: string;
  snippet: string;
  subject_name?: string;
  date_or_year?: string;
}

export interface ChatSession {
  id: string;
  user_id: string;
  subject_id: string | null;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface ChatMessage {
  id: string;
  session_id: string;
  role: "user" | "assistant";
  content_md: string;
  citations: ChatCitation[];
  created_at: string;
}

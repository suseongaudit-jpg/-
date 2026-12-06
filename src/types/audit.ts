import type { Timestamp } from 'firebase/firestore';

export const AUDIT_CATEGORIES = [
  '운영',
  '채용',
  '복무',
  '계약',
  '회계·지출',
  '주민등록',
  '사회복지',
  '물품',
  '기타',
] as const;

export type AuditCategory = (typeof AUDIT_CATEGORIES)[number];

export type CaseStatus = 'published' | 'draft' | 'archived';
export type FileStatus = 'active' | 'archived';
export type QuizType = 'ox';

export interface AuditCaseQuiz {
  type: QuizType;
  question: string;
  options: string[];
  answerIndex: number;
  explanation: string;
}

export interface RichTableCell {
  t: string;
  cs?: number;
  rs?: number;
  h?: boolean;
  bg?: boolean;
  al?: 'l' | 'c' | 'r';
}

export interface RichTableData {
  cols: number;
  w?: number[];
  rows: RichTableCell[][];
}

export interface AuditSubItem {
  subtitle: string;
  legalBasis: string;
  findingDetails: string;
}

export interface AuditFootnote {
  marker: string;
  text: string;
}

export interface AuditFileRecord {
  id: string;
  fileName: string;
  fileSize: number;
  documentTitle: string;
  auditYear: number;
  sectionCount: number;
  caseCount: number;
  rawTextLength: number;
  status: FileStatus;
  uploadedBy: string;
  createdAt: Timestamp | null;
}

export interface AuditCaseRecord {
  id: string;
  fileId: string;
  fileName: string;
  caseNumber: string;
  title: string;
  auditYear: number;
  category: AuditCategory;
  legalBasis: string;
  findingDetails: string;
  subItems: AuditSubItem[];
  footnotes: AuditFootnote[];
  keywords: string[];
  searchText: string;
  aiSummary?: string;
  quiz?: AuditCaseQuiz;
  status: CaseStatus;
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface AdminUserRecord {
  uid: string;
  label: string;
  grantedBy: string;
  createdAt: Timestamp | null;
}

export interface DraftAuditCase {
  tempId: string;
  caseNumber: string;
  title: string;
  auditYear: number;
  category: AuditCategory;
  legalBasis: string;
  findingDetails: string;
  subItems: AuditSubItem[];
  footnotes: AuditFootnote[];
  keywords: string[];
  aiSummary?: string;
  status: CaseStatus;
  selected: boolean;
}

export interface ParsedHwpxResult {
  fileName: string;
  fileSize: number;
  documentTitle: string;
  auditYear: number;
  sectionCount: number;
  tableCount: number;
  footnoteCount: number;
  rawText: string;
  cases: DraftAuditCase[];
}

export const BOOTSTRAP_ADMIN_EMAIL = 'suseongaudit@gmail.com';

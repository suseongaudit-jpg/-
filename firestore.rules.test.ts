/**
 * Security Rules Verification Suite (Dirty Dozen Specification)
 * Reference verification cases corresponding to security_spec.md and firestore.rules.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  collection: 'auditFiles' | 'auditCases' | 'admins' | 'userFavorites' | 'userQuizStats';
  operation: 'create' | 'update' | 'delete' | 'get' | 'list';
  actor: 'anonymous' | 'unverified_admin_email' | 'regular_user' | 'admin' | 'bootstrap_admin';
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED' | 'ALLOW';
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Case Creation',
    collection: 'auditCases',
    operation: 'create',
    actor: 'anonymous',
    payload: { title: 'Unauthorized Case', status: 'published' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified Email Admin Spoof',
    collection: 'auditFiles',
    operation: 'create',
    actor: 'unverified_admin_email',
    payload: { fileName: 'spoof.hwpx', status: 'active' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Non-Admin Case Modification',
    collection: 'auditCases',
    operation: 'update',
    actor: 'regular_user',
    payload: { title: 'Tampered Title' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Self-Assigned Admin Escalation',
    collection: 'admins',
    operation: 'create',
    actor: 'regular_user',
    payload: { uid: 'user_123', label: 'Self Admin', grantedBy: 'user_123' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Shadow / Ghost Field Injection',
    collection: 'auditCases',
    operation: 'create',
    actor: 'admin',
    payload: { title: 'Valid Title', isApproved: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Oversized / Invalid ID Poisoning',
    collection: 'auditCases',
    operation: 'create',
    actor: 'admin',
    payload: { docId: '../invalid_id_' + 'a'.repeat(150) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Orphaned Audit Case (Missing Parent AuditFile)',
    collection: 'auditCases',
    operation: 'create',
    actor: 'admin',
    payload: { fileId: 'non_existent_file_id', title: 'Orphan Case' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Client Timestamp Forgery',
    collection: 'auditCases',
    operation: 'create',
    actor: 'admin',
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Immutable Field Tampering (createdBy / fileId)',
    collection: 'auditCases',
    operation: 'update',
    actor: 'admin',
    payload: { createdBy: 'other_uid', fileId: 'other_file' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Keyword Array Overflow / Type Poisoning',
    collection: 'auditCases',
    operation: 'create',
    actor: 'admin',
    payload: { keywords: Array.from({ length: 20 }, (_, i) => `kw_${i}`) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Draft Scraping List Query by Non-Admin',
    collection: 'auditCases',
    operation: 'list',
    actor: 'regular_user',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'AuditFile Unauthorized Read by Non-Admin',
    collection: 'auditFiles',
    operation: 'get',
    actor: 'regular_user',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 13,
    name: 'Cross-User Favorite Creation Spoof',
    collection: 'userFavorites',
    operation: 'create',
    actor: 'regular_user',
    payload: { userId: 'victim_uid', caseId: 'case_published_1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 14,
    name: 'Draft Case Favorite Probing by Regular User',
    collection: 'userFavorites',
    operation: 'create',
    actor: 'regular_user',
    payload: { userId: 'regular_uid', caseId: 'case_draft_1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 15,
    name: 'Cross-User Favorite Read / Delete',
    collection: 'userFavorites',
    operation: 'delete',
    actor: 'regular_user',
    payload: { ownerUid: 'victim_uid' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 16,
    name: 'Invalid Quiz Payload / Out-of-Range Answer Index',
    collection: 'auditCases',
    operation: 'update',
    actor: 'admin',
    payload: {
      quiz: {
        type: 'ox',
        question: 'Malformed quiz',
        options: ['O', 'X'],
        answerIndex: 3,
        explanation: 'Invalid index for OX quiz',
      },
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 17,
    name: 'Non-Admin Quiz Injection on Published Case',
    collection: 'auditCases',
    operation: 'update',
    actor: 'regular_user',
    payload: {
      quiz: {
        type: 'ox',
        question: 'Tampered question',
        options: ['O (적정)', 'X (부적정)'],
        answerIndex: 1,
        explanation: 'Unauthorized edit',
      },
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 18,
    name: 'Cross-User Quiz Stats Read/Write Spoof',
    collection: 'userQuizStats',
    operation: 'create',
    actor: 'regular_user',
    payload: {
      userId: 'victim_uid',
      totalAnswered: 5,
      totalCorrect: 5,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 19,
    name: 'Quiz Stats Ghost Field & Invalid Counter Ratio Injection',
    collection: 'userQuizStats',
    operation: 'update',
    actor: 'regular_user',
    payload: {
      totalAnswered: 2,
      totalCorrect: 99,
      isMaster: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 20,
    name: 'Quiz Stats Collection Listing Scrape',
    collection: 'userQuizStats',
    operation: 'list',
    actor: 'regular_user',
    expected: 'PERMISSION_DENIED',
  },
];

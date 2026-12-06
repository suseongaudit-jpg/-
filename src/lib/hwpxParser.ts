import {
  AUDIT_CATEGORIES,
  type AuditCategory,
  type AuditFootnote,
  type AuditSubItem,
  type DraftAuditCase,
  type ParsedHwpxResult,
  type RichTableCell,
  type RichTableData,
} from '../types/audit';

const CATEGORY_RULES: Array<{ category: AuditCategory; terms: string[] }> = [
  {
    category: '운영',
    terms: [
      '운영', '근무성적', '집단대출', '자체점검', '징계', '규정', '운영규정', '개정', '통장',
      '개인정보', '지도', '감독', '사무편람', '운영계획', '주민자치위원', '대여운영', '음주운전',
      '점검', '호봉', '특수직급', '심사위원구성',
    ],
  },
  {
    category: '채용',
    terms: [
      '채용', '채용업무', '임용', '서류전형', '서류심사', '면접', '면접전형', '면접심사',
      '응시자격', '기간제', '기간제근로자', '공무직', '인사위원회', '합격자', '결격사유', '범죄경력',
    ],
  },
  {
    category: '복무',
    terms: [
      '복무', '출장', '연가', '연가저축', '병가', '진단서', '공가', '휴가', '특별휴가',
      '육아시간', '가족돌봄휴가', '지각', '조퇴', '결근', '겸직', '영리업무', '근태',
      '유연근무', '외부강의', '건강검진',
    ],
  },
  {
    category: '계약',
    terms: [
      '계약', '수의계약', '용역계약', '공사계약', '입찰', '입찰공고', '2인견적', '낙찰',
      '분할계약', '조달', '설계변경', '선금', '준공', '검수', '과업지시서', '과업내역서',
      '원가계산', '산업안전보건', '일상감사', '수입인지', '개발공채', '하자검사', '협상에',
    ],
  },
  {
    category: '회계·지출',
    terms: [
      '회계', '지출', '예산', '세출', '세입', '계좌', '예금', '업무추진비', '사무관리비',
      '행사운영비', '여비', '출장여비', '증빙', '지출결의', '이월', '전용', '결산', '수당',
      '카드', '신용카드', '포인트', '집행', '지급', '구입', '집행과목', '가족수당', '대금',
      '대가', '공공요금', '전기요금', '보조금', '부가가치세', '비교견적', '수입증지', '연가보상비',
      '초과근무수당', '시간외근무수당', '급량비', '전입금', '수익금', '수입금', '후원금', '소득세',
      '원천징수', '퇴직적립금', '급식비', '현금영수증', '증거서류',
    ],
  },
  {
    category: '주민등록',
    terms: [
      '주민등록', '가족관계', '전입신고', '거주불명', '초본', '등본', '인감', '인감증명',
      '본인서명', '주민등록번호', '주민등록증', '사실조사', '말소', '전출', '민방위',
      '이륜', '이륜자동차', '신고사항', '신고지연', '과태료',
    ],
  },
  {
    category: '사회복지',
    terms: [
      '사회복지', '기초생활', '수급자', '복지급여', '아동수당', '아동급식', '보육', '노인',
      '장애인', '장애인등록', '장애인자동차', '요양', '자활', '긴급복지', '차상위', '사회보장',
      '사례', '사례관리', '기초연금', '양곡', '양곡대금', '청소년', '청소년증',
    ],
  },
  {
    category: '물품',
    terms: [
      '물품', '물품관리', '자산등록', '차량', '공용차량', '차량관리', '차량운행', '재물조사', '장서', '종량제봉투',
    ],
  },
];

const DOMAIN_GLOSSARY = [
  // 운영
  '위원회운영', '시설운영', '보조금', '정산검사', '지도점검', '주민자치위원', '민간위탁',
  '운영규정', '사무편람', '자체점검', '통장', '개인정보', '운영계획', '회계운영',
  // 채용
  '채용공고', '공고기간', '서류전형', '서류심사', '면접전형', '면접심사', '결격사유',
  '응시자격', '구비서류', '기간제근로자', '공무직', '인사위원회', '범죄경력', '회의록',
  // 복무
  '복무관리', '초과근무', '시간외근무', '출장여비', '겸직허가', '유연근무', '연가보상',
  '연가일수', '외부강의', '건강검진', '병가', '진단서', '특별휴가', '육아시간',
  '가족돌봄휴가', '공가', '시간외', '증빙서류',
  // 계약
  '수의계약', '용역계약', '공사계약', '시설공사', '분할발주', '분할계약', '일반경쟁입찰',
  '입찰공고', '협상', '설계변경', '준공검사', '하자검사', '원가계산', '예정가격',
  '과업지시서', '과업내역서', '산업안전보건관리비', '산업안전보건비', '2인견적',
  '일상감사', '정부수입인지', '지역개발공채', '수입인지', '공고기간',
  // 회계·지출
  '예산집행', '예산편성', '지출결의', '지출품의', '업무추진비', '증빙서류', '예산전용',
  '회계처리', '세입세출', '가족수당', '공공요금', '보조금', '부가가치세', '비교견적',
  '집행과목', '수입증지', '시간외근무수당', '초과근무수당', '신용카드', '연가보상비',
  '보통예금계좌', '참석수당', '일상경비', '출장여비', '소득세', '원천징수',
  '법인전입금', '통장수당', '대가지급', '수입금', '회계관직',
  // 주민등록
  '주민등록', '주민등록증', '주민등록번호', '주민등록법', '전입신고', '사실조사',
  '거주불명등록', '인감증명', '본인서명', '민방위대', '이륜자동차', '과태료', '가족관계등록', '신고사항',
  // 사회복지
  '사회복지', '복지급여', '기초생활수급', '부정수급', '환수조치', '긴급복지', '사례관리',
  '기초연금', '장애인등록', '장애인등록증', '장애인자동차', '청소년증', '정부관리양곡',
  // 물품
  '물품관리', '물품구매', '물품출납', '물품검수', '재물조사', '불용결정', '자산취득',
  '자산등록', '비품관리', '공유재산', '운행일지', '공용차량',
  // 기타
  '정보공개', '개인정보', '보안관리', '민원처리', '문서관리', '기록물관리', '종량제봉투',
  '비밀문서', '소방안전', '피난기구',
];

const KOREAN_STOPWORDS = new Set([
  '대한', '관한', '위한', '따른', '통한', '있는', '없는', '같은', '해당', '관련', '사항', '내용', '결과',
  '감사', '기관', '부서', '경우', '필요', '확인', '검토', '조치', '요구', '기준', '규정', '처리', '업무',
  '적정', '부적정', '미흡', '소홀', '시행', '추진', '운영', '관리', '계획', '현황', '문제점', '사례',
  '연도', '대상', '실시', '이후', '이전', '현재', '전체', '일부', '기타', '등의', '및', '또는', '판단기준',
  '관계법령', '확인된', '감사결과', '일련번호', '제목', '소제목', '업무개요', '개요', '그런데', '사실이', '있습니다',
  '따르면', '합니다', '한다', '이내', '있으며', '재단법인', '한다고', '명시되어', '출연기관', '별표',
  '대구', '대구광역시', '이상', '이하', '따라', '있다', '하고', '하며', '의한', '수성구보건소',
  '개월', '정당한', '공무원', '누계', '연간', '규정하고', '정한', '사실상', '센터장', '마치고',
  '사실', '지방자치단체', '아니할', '경우에', '만원', '천만원', '포함',
]);

type TextAlign = 'l' | 'c' | 'r';

type ContentBlock =
  | { type: 'paragraph'; text: string; isBold?: boolean; align?: TextAlign }
  | { type: 'table'; table: RichTableData };

interface StoredFootnote {
  uid: number;
  marker: string;
  text: string;
}

interface WalkContext {
  footnotesByUid: Map<number, StoredFootnote>;
  nextUid: number;
  nextNoteNum: number;
  boldCharPrIds: Set<string>;
  boldStyleIds: Set<string>;
  paraAlignById: Map<string, TextAlign>;
  styleParaPrById: Map<string, string>;
  shadedBorderFillIds: Set<string>;
}

const FN_TOKEN_REGEX = /⟪FN:(\d+):(\d+)⟫/g;
const RICH_TABLE_PREFIX = '⟪TBL:';
const RICH_TABLE_SUFFIX = '⟫';

function resolveFootnoteTokens(text: string): string {
  return text.replace(FN_TOKEN_REGEX, '[주$2]');
}

export function parseRichTableToken(line: string): RichTableData | null {
  const trimmed = (line || '').trim();
  if (!trimmed.startsWith(RICH_TABLE_PREFIX) || !trimmed.endsWith(RICH_TABLE_SUFFIX)) {
    return null;
  }
  try {
    const jsonStr = trimmed.slice(RICH_TABLE_PREFIX.length, -RICH_TABLE_SUFFIX.length);
    const parsed = JSON.parse(jsonStr) as RichTableData;
    if (parsed && Array.isArray(parsed.rows) && typeof parsed.cols === 'number') {
      return parsed;
    }
  } catch {
    // Ignore malformed table token
  }
  return null;
}

export function richTableToPlainText(table: RichTableData): string {
  return (table.rows || [])
    .map((row) =>
      row
        .map((cell) => (cell.t || '').replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .join(' ')
    )
    .filter(Boolean)
    .join(' ');
}

export function richTableToReadableText(table: RichTableData): string {
  return (table.rows || [])
    .map((row) => {
      const cells = row.map((c) => (c.t || '').replace(/\r?\n+/g, ' / ').trim());
      return `| ${cells.join(' | ')} |`;
    })
    .join('\n');
}

export function stripRichTableTokensForSearch(text: string): string {
  if (!text || !text.includes(RICH_TABLE_PREFIX)) return text || '';
  return text
    .split('\n')
    .map((line) => {
      const parsed = parseRichTableToken(line);
      return parsed ? richTableToPlainText(parsed) : line;
    })
    .join(' ');
}

export function convertRichTableTokensToReadableText(text: string): string {
  if (!text || !text.includes(RICH_TABLE_PREFIX)) return text || '';
  return text
    .split('\n')
    .map((line) => {
      const parsed = parseRichTableToken(line);
      return parsed ? richTableToReadableText(parsed) : line;
    })
    .join('\n');
}

export function clampString(value: string, maxLen: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= maxLen) return trimmed;
  return trimmed.slice(0, maxLen);
}

export function blocksToText(blocks: ContentBlock[]): string {
  const parts: string[] = [];
  for (const b of blocks) {
    if (b.type === 'paragraph') {
      if (b.text.trim()) parts.push(b.text.trim());
    } else if (b.type === 'table') {
      if (b.table.rows.length > 0) {
        parts.push(`${RICH_TABLE_PREFIX}${JSON.stringify(b.table)}${RICH_TABLE_SUFFIX}`);
      }
    }
  }
  return parts.join('\n\n').trim();
}

export function buildSearchText(parts: {
  caseNumber?: string;
  title: string;
  auditYear: number;
  category: string;
  legalBasis: string;
  findingDetails: string;
  subItems: AuditSubItem[];
  footnotes: AuditFootnote[];
  keywords: string[];
  fileName: string;
}): string {
  const subText = (parts.subItems || [])
    .map(
      (s) =>
        `${s.subtitle} ${stripRichTableTokensForSearch(s.legalBasis)} ${stripRichTableTokensForSearch(
          s.findingDetails
        )}`
    )
    .join(' ');
  const noteText = (parts.footnotes || [])
    .map((n) => `${n.marker} ${stripRichTableTokensForSearch(n.text)}`)
    .join(' ');

  const combined = [
    parts.caseNumber || '',
    parts.title,
    String(parts.auditYear),
    parts.category,
    stripRichTableTokensForSearch(parts.legalBasis),
    stripRichTableTokensForSearch(parts.findingDetails),
    subText,
    noteText,
    parts.keywords.join(' '),
    parts.fileName,
  ]
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

  return clampString(combined, 50000);
}

export function inferCategory(text: string, titleAndSubtitles = ''): AuditCategory {
  let bestCategory: AuditCategory = '기타';
  let bestScore = 0;
  const lowerBody = text.toLowerCase();
  const lowerTitle = titleAndSubtitles.toLowerCase();

  for (const rule of CATEGORY_RULES) {
    let score = 0;
    for (const term of rule.terms) {
      const termLower = term.toLowerCase();
      if (lowerTitle && lowerTitle.includes(termLower)) {
        score += 5;
      } else if (lowerBody.includes(termLower)) {
        score += 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestCategory = rule.category;
    }
  }
  return AUDIT_CATEGORIES.includes(bestCategory) ? bestCategory : '기타';
}

export function extractKeywords(text: string, title = '', maxKeywords = 6): string[] {
  const found: string[] = [];
  const seen = new Set<string>();

  const addKw = (kw: string) => {
    const clean = kw.trim();
    if (!clean || clean.length < 2 || clean.length > 30) return;
    if (KOREAN_STOPWORDS.has(clean)) return;
    if (!seen.has(clean)) {
      seen.add(clean);
      found.push(clean);
    }
  };

  const combined = `${title} ${text}`;
  for (const term of DOMAIN_GLOSSARY) {
    if (combined.includes(term)) {
      addKw(term);
      if (found.length >= maxKeywords) return found;
    }
  }

  const tokenFreq = new Map<string, number>();
  const rawTokens = combined.match(/[가-힣]{2,10}/g) || [];
  for (const token of rawTokens) {
    const stripped = token.replace(/(은|는|이|가|을|를|의|에|에서|으로|로|와|과|도|만|부터|까지)$/, '');
    if (stripped.length >= 2 && stripped.length <= 10 && !KOREAN_STOPWORDS.has(stripped)) {
      const weight = title.includes(stripped) ? 3 : 1;
      tokenFreq.set(stripped, (tokenFreq.get(stripped) || 0) + weight);
    }
  }

  const sortedTokens = Array.from(tokenFreq.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([word]) => word);

  for (const word of sortedTokens) {
    addKw(word);
    if (found.length >= maxKeywords) break;
  }

  return found;
}

function parseHeaderStyles(headerXml: string): {
  boldCharPrIds: Set<string>;
  boldStyleIds: Set<string>;
  paraAlignById: Map<string, TextAlign>;
  styleParaPrById: Map<string, string>;
  shadedBorderFillIds: Set<string>;
} {
  const boldCharPrIds = new Set<string>();
  const boldStyleIds = new Set<string>();
  const paraAlignById = new Map<string, TextAlign>();
  const styleParaPrById = new Map<string, string>();
  const shadedBorderFillIds = new Set<string>();
  const boldHangulFontIds = new Set<string>();

  try {
    const doc = new DOMParser().parseFromString(headerXml, 'application/xml');
    const allEls = Array.from(doc.getElementsByTagName('*'));

    for (const el of allEls) {
      if (el.localName === 'fontface' && (el.getAttribute('lang') || '').toUpperCase() === 'HANGUL') {
        const fontEls = Array.from(el.getElementsByTagName('*')).filter(
          (sub) => sub.localName === 'font'
        );
        for (const f of fontEls) {
          const id = f.getAttribute('id');
          const face = (f.getAttribute('face') || '').toLowerCase();
          if (
            id &&
            /(?:bold|semibold|demibold|heavy|extrabold|black|헤드라인|견고딕|태고딕|굵은|제목|엑스포)/i.test(face)
          ) {
            boldHangulFontIds.add(id);
          }
        }
      }
    }

    for (const el of allEls) {
      if (el.localName === 'charPr') {
        const id = el.getAttribute('id');
        if (!id) continue;
        const boldAttr = el.getAttribute('bold');
        if (boldAttr === '1' || boldAttr === 'true') {
          boldCharPrIds.add(id);
          continue;
        }
        const boldChild = Array.from(el.childNodes).find(
          (c) => c.nodeType === Node.ELEMENT_NODE && (c as Element).localName === 'bold'
        ) as Element | undefined;
        if (boldChild) {
          const val = boldChild.getAttribute('val');
          if (val !== '0' && val !== 'false') {
            boldCharPrIds.add(id);
            continue;
          }
        }
        const fontRefChild = Array.from(el.childNodes).find(
          (c) => c.nodeType === Node.ELEMENT_NODE && (c as Element).localName === 'fontRef'
        ) as Element | undefined;
        const hangulFontId = fontRefChild?.getAttribute('hangul') || '';
        if (hangulFontId && boldHangulFontIds.has(hangulFontId)) {
          boldCharPrIds.add(id);
        }
      } else if (el.localName === 'paraPr') {
        const id = el.getAttribute('id');
        if (!id) continue;
        const alignEl = Array.from(el.childNodes).find(
          (c) => c.nodeType === Node.ELEMENT_NODE && (c as Element).localName === 'align'
        ) as Element | undefined;
        const horz = (alignEl?.getAttribute('horizontal') || '').toUpperCase();
        if (horz === 'CENTER') {
          paraAlignById.set(id, 'c');
        } else if (horz === 'RIGHT') {
          paraAlignById.set(id, 'r');
        } else if (horz) {
          paraAlignById.set(id, 'l');
        }
      } else if (el.localName === 'borderFill') {
        const id = el.getAttribute('id');
        if (!id) continue;
        const winBrushes = Array.from(el.getElementsByTagName('*')).filter(
          (sub) => sub.localName === 'winBrush'
        );
        for (const wb of winBrushes) {
          const fc = (wb.getAttribute('faceColor') || '').trim();
          const lowerFc = fc.toLowerCase();
          if (
            fc &&
            lowerFc !== 'none' &&
            lowerFc !== '#ffffff' &&
            lowerFc !== 'ffffff' &&
            lowerFc !== '4294967295'
          ) {
            shadedBorderFillIds.add(id);
            break;
          }
        }
      }
    }

    for (const el of allEls) {
      if (el.localName === 'style') {
        const id = el.getAttribute('id');
        if (!id) continue;
        const charPrIdRef = el.getAttribute('charPrIDRef');
        if (charPrIdRef && boldCharPrIds.has(charPrIdRef)) {
          boldStyleIds.add(id);
        }
        const paraPrIdRef = el.getAttribute('paraPrIDRef');
        if (paraPrIdRef) {
          styleParaPrById.set(id, paraPrIdRef);
        }
      }
    }
  } catch {
    // Ignore optional style parsing issues
  }
  return {
    boldCharPrIds,
    boldStyleIds,
    paraAlignById,
    styleParaPrById,
    shadedBorderFillIds,
  };
}

function extractTextFromTNode(tNode: Element): string {
  let out = '';
  for (const child of Array.from(tNode.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE || child.nodeType === Node.CDATA_SECTION_NODE) {
      out += child.nodeValue || '';
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      const el = child as Element;
      const name = el.localName;
      if (name === 'lineBreak') {
        out += '\n';
      } else if (name === 'tab' || name === 'nbSpace' || name === 'fwSpace') {
        out += ' ';
      } else {
        out += extractTextFromTNode(el);
      }
    }
  }
  return out;
}

function extractNoteElement(noteNode: Element, ctx: WalkContext): string {
  const numAttr = noteNode.getAttribute('number');
  let numStr = numAttr && /^[1-9]\d*$/.test(numAttr) ? numAttr : '';
  if (!numStr) {
    const autoNum = Array.from(noteNode.getElementsByTagName('*')).find(
      (el) => el.localName === 'autoNum'
    );
    const autoAttr = autoNum?.getAttribute('num');
    if (autoAttr && /^[1-9]\d*$/.test(autoAttr)) {
      numStr = autoAttr;
    }
  }
  const resolvedNum = numStr ? Number(numStr) : ctx.nextNoteNum++;
  if (numStr && Number(numStr) >= ctx.nextNoteNum) {
    ctx.nextNoteNum = Number(numStr) + 1;
  }
  const marker = `${resolvedNum})`;

  const subList = Array.from(noteNode.childNodes).find(
    (c) => c.nodeType === Node.ELEMENT_NODE && (c as Element).localName === 'subList'
  ) as Element | undefined;

  const noteBlocks: ContentBlock[] = [];
  if (subList) {
    walkContainer(subList, noteBlocks, ctx);
  } else {
    walkContainer(noteNode, noteBlocks, ctx);
  }

  const noteText = resolveFootnoteTokens(blocksToText(noteBlocks))
    .replace(new RegExp(`^${resolvedNum}\\)\\s*`), '')
    .trim();

  const uid = ctx.nextUid++;
  if (noteText) {
    ctx.footnotesByUid.set(uid, {
      uid,
      marker,
      text: clampString(noteText, 5000),
    });
  }

  return `⟪FN:${uid}:${resolvedNum}⟫`;
}

function pushNormalizedParagraphText(
  text: string,
  isBold: boolean,
  align: TextAlign,
  blocks: ContentBlock[]
): void {
  const normalized = text
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .trim();
  if (!normalized) return;

  const rawLines = normalized.split('\n').map((s) => s.trim()).filter(Boolean);
  const containsStructuredBoundary = rawLines.some(
    (l) =>
      SERIAL_REGEX.test(l) ||
      TITLE_LINE_REGEX.test(l) ||
      OVERVIEW_HEADER_REGEX.test(l) ||
      LEGAL_HEADER_REGEX.test(l) ||
      FINDING_HEADER_REGEX.test(l) ||
      ACTION_HEADER_REGEX.test(l) ||
      TABLE_CAPTION_REGEX.test(l) ||
      UNIT_OR_NOTE_LINE_REGEX.test(l)
  );
  if (
    isBold &&
    rawLines.length > 1 &&
    !containsStructuredBoundary &&
    normalized.length <= 160 &&
    !isSentenceEnding(normalized)
  ) {
    blocks.push({ type: 'paragraph', text: rawLines.join(' '), isBold, align });
  } else {
    for (const subLine of rawLines) {
      blocks.push({ type: 'paragraph', text: subLine, isBold, align });
    }
  }
}

function walkParagraphInOrder(
  pNode: Element,
  blocks: ContentBlock[],
  ctx: WalkContext
): void {
  const pStyleId = pNode.getAttribute('styleIDRef') || '';
  const pStyleIsBold = Boolean(pStyleId && ctx.boldStyleIds.has(pStyleId));

  const directParaPrId = pNode.getAttribute('paraPrIDRef') || '';
  const styleParaPrId = pStyleId ? ctx.styleParaPrById.get(pStyleId) || '' : '';
  const align: TextAlign =
    ctx.paraAlignById.get(directParaPrId) ||
    ctx.paraAlignById.get(styleParaPrId) ||
    'l';

  let buf = '';
  let boldChars = 0;
  let totalVisibleChars = 0;

  const appendTextSegment = (seg: string, segmentBold: boolean) => {
    if (!seg) return;
    buf += seg;
    const visibleLen = seg
      .replace(/⟪FN:\d+:\d+⟫|\[주\d+\]/g, '')
      .replace(/\s+/g, '').length;
    if (visibleLen > 0) {
      totalVisibleChars += visibleLen;
      if (segmentBold) {
        boldChars += visibleLen;
      }
    }
  };

  const flushBuffer = () => {
    if (!buf) return;
    const isBold = totalVisibleChars > 0 && boldChars >= totalVisibleChars * 0.75;
    pushNormalizedParagraphText(buf, isBold, align, blocks);
    buf = '';
    boldChars = 0;
    totalVisibleChars = 0;
  };

  const walkNestedContainersInElement = (containerEl: Element) => {
    const nestedContainers = Array.from(containerEl.getElementsByTagName('*')).filter(
      (sub) => sub.localName === 'tbl' || sub.localName === 'subList'
    );
    for (const sub of nestedContainers) {
      let parent = sub.parentElement;
      let insideHandledContainer = false;
      while (parent && parent !== containerEl) {
        if (
          parent.localName === 'tbl' ||
          parent.localName === 'subList' ||
          parent.localName === 'footNote' ||
          parent.localName === 'endNote' ||
          parent.localName === 'header' ||
          parent.localName === 'footer'
        ) {
          insideHandledContainer = true;
          break;
        }
        parent = parent.parentElement;
      }
      if (!insideHandledContainer) {
        if (sub.localName === 'tbl') {
          blocks.push(...extractTableNode(sub, ctx));
        } else if (sub.localName === 'subList') {
          walkContainer(sub, blocks, ctx);
        }
      }
    }
  };

  for (const child of Array.from(pNode.childNodes)) {
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as Element;
    if (el.localName === 'run') {
      const charPrId = el.getAttribute('charPrIDRef') || '';
      const runIsBold = ctx.boldCharPrIds.has(charPrId) || (!charPrId && pStyleIsBold);
      for (const rChild of Array.from(el.childNodes)) {
        if (rChild.nodeType !== Node.ELEMENT_NODE) continue;
        const rEl = rChild as Element;
        const name = rEl.localName;
        if (name === 't') {
          appendTextSegment(extractTextFromTNode(rEl), runIsBold);
        } else if (name === 'lineBreak') {
          buf += '\n';
        } else if (name === 'tab' || name === 'nbSpace' || name === 'fwSpace') {
          buf += ' ';
        } else if (name === 'footNote' || name === 'endNote') {
          buf += extractNoteElement(rEl, ctx);
        } else if (name === 'tbl') {
          flushBuffer();
          blocks.push(...extractTableNode(rEl, ctx));
        } else if (name === 'ctrl') {
          for (const ctrlChild of Array.from(rEl.childNodes)) {
            if (ctrlChild.nodeType !== Node.ELEMENT_NODE) continue;
            const cEl = ctrlChild as Element;
            if (cEl.localName === 'footNote' || cEl.localName === 'endNote') {
              buf += extractNoteElement(cEl, ctx);
            }
          }
        } else if (name !== 'secPr') {
          const hasContainerSub = Array.from(rEl.getElementsByTagName('*')).some(
            (sub) => sub.localName === 'tbl' || sub.localName === 'subList'
          );
          if (hasContainerSub) {
            flushBuffer();
            walkNestedContainersInElement(rEl);
          } else {
            const hasNoteSub = Array.from(rEl.getElementsByTagName('*')).some(
              (sub) => sub.localName === 'footNote' || sub.localName === 'endNote'
            );
            if (!hasNoteSub && rEl.textContent) {
              appendTextSegment(rEl.textContent, runIsBold);
            }
          }
        }
      }
    } else if (el.localName === 't') {
      appendTextSegment(extractTextFromTNode(el), pStyleIsBold);
    } else if (el.localName === 'tbl') {
      flushBuffer();
      blocks.push(...extractTableNode(el, ctx));
    }
  }

  flushBuffer();
}

function cellBlocksToCellString(blocks: ContentBlock[]): { text: string; align: TextAlign } {
  const parts: string[] = [];
  const alignCounts: Record<TextAlign, number> = { l: 0, c: 0, r: 0 };

  for (const b of blocks) {
    if (b.type === 'paragraph') {
      if (b.text.trim()) {
        parts.push(b.text.trim());
        alignCounts[b.align || 'l'] += 1;
      }
    } else if (b.type === 'table') {
      const readable = richTableToReadableText(b.table);
      if (readable) parts.push(readable);
    }
  }

  let dominantAlign: TextAlign = 'l';
  if (alignCounts.c > alignCounts.l && alignCounts.c >= alignCounts.r) {
    dominantAlign = 'c';
  } else if (alignCounts.r > alignCounts.l && alignCounts.r > alignCounts.c) {
    dominantAlign = 'r';
  }

  return {
    text: parts.join('\n').trim(),
    align: dominantAlign,
  };
}

interface ParsedRawCell {
  blocks: ContentBlock[];
  text: string;
  align: TextAlign;
  colAddr: number;
  colSpan: number;
  rowSpan: number;
  width: number;
  isHeaderAttr: boolean;
  isShaded: boolean;
}

function extractTableNode(tblNode: Element, ctx: WalkContext): ContentBlock[] {
  const formFlattenedBlocks: ContentBlock[] = [];
  const topCaptionBlocks: ContentBlock[] = [];
  const bottomCaptionBlocks: ContentBlock[] = [];

  const captionNode = Array.from(tblNode.childNodes).find(
    (c) => c.nodeType === Node.ELEMENT_NODE && (c as Element).localName === 'caption'
  ) as Element | undefined;
  if (captionNode) {
    const capSubList = Array.from(captionNode.childNodes).find(
      (c) => c.nodeType === Node.ELEMENT_NODE && (c as Element).localName === 'subList'
    ) as Element | undefined;
    const parsedCaptionBlocks: ContentBlock[] = [];
    walkContainer(capSubList || captionNode, parsedCaptionBlocks, ctx);
    const captionSide = (captionNode.getAttribute('side') || '').trim().toUpperCase();
    const firstCaptionText =
      parsedCaptionBlocks.find((b) => b.type === 'paragraph')?.text.trim() || '';
    const isBottomNoteWithoutSide =
      !captionSide && /^(?:※|주\s*\d*\s*[:：)]|출처\s*[:：]|비고\s*[:：])/.test(firstCaptionText);
    if (captionSide === 'BOTTOM' || isBottomNoteWithoutSide) {
      bottomCaptionBlocks.push(...parsedCaptionBlocks);
    } else {
      topCaptionBlocks.push(...parsedCaptionBlocks);
    }
  }

  const tblColCntAttr = Number(tblNode.getAttribute('colCnt') || 0);
  const trNodes = Array.from(tblNode.childNodes).filter(
    (c) => c.nodeType === Node.ELEMENT_NODE && (c as Element).localName === 'tr'
  ) as Element[];

  const rawRows: ParsedRawCell[][] = [];

  for (const tr of trNodes) {
    const tcNodes = Array.from(tr.childNodes).filter(
      (c) => c.nodeType === Node.ELEMENT_NODE && (c as Element).localName === 'tc'
    ) as Element[];

    const rowCells: ParsedRawCell[] = [];
    for (const tc of tcNodes) {
      const children = Array.from(tc.childNodes).filter(
        (c) => c.nodeType === Node.ELEMENT_NODE
      ) as Element[];

      const subList = children.find((el) => el.localName === 'subList');
      const cellAddrEl = children.find((el) => el.localName === 'cellAddr');
      const cellSpanEl = children.find((el) => el.localName === 'cellSpan');
      const cellSzEl = children.find((el) => el.localName === 'cellSz');

      const colAddrRaw = cellAddrEl?.getAttribute('colAddr');
      const colAddr =
        colAddrRaw !== null && colAddrRaw !== undefined && /^\d+$/.test(colAddrRaw)
          ? Number(colAddrRaw)
          : -1;
      const colSpan = Math.max(1, Number(cellSpanEl?.getAttribute('colSpan')) || 1);
      const rowSpan = Math.max(1, Number(cellSpanEl?.getAttribute('rowSpan')) || 1);
      const width = Math.max(0, Number(cellSzEl?.getAttribute('width')) || 0);
      const isHeaderAttr = tc.getAttribute('header') === '1';
      const borderFillId = tc.getAttribute('borderFillIDRef') || '';
      const isShaded = Boolean(borderFillId && ctx.shadedBorderFillIds.has(borderFillId));

      const cellBlocks: ContentBlock[] = [];
      walkContainer(subList || tc, cellBlocks, ctx);
      const { text, align } = cellBlocksToCellString(cellBlocks);

      rowCells.push({
        blocks: cellBlocks,
        text,
        align,
        colAddr,
        colSpan,
        rowSpan,
        width,
        isHeaderAttr,
        isShaded,
      });
    }

    if (rowCells.length > 0) {
      if (rowCells.every((c) => c.colAddr >= 0)) {
        rowCells.sort((a, b) => a.colAddr - b.colAddr);
      }
      rawRows.push(rowCells);
    }
  }

  // Filter trailing completely empty rows if table has other content
  while (rawRows.length > 1 && rawRows[rawRows.length - 1].every((c) => !c.text)) {
    rawRows.pop();
  }

  if (rawRows.length === 0) {
    return [...topCaptionBlocks, ...bottomCaptionBlocks];
  }

  // Handle 1x1 single-cell box (often used for boxed/shaded bold sub-titles or titles in Hangul)
  if (
    rawRows.length === 1 &&
    rawRows[0].length === 1 &&
    rawRows[0][0].blocks.length >= 1 &&
    rawRows[0][0].blocks.every((b) => b.type === 'paragraph')
  ) {
    const cellParas = rawRows[0][0].blocks as Array<{
      type: 'paragraph';
      text: string;
      isBold?: boolean;
      align?: TextAlign;
    }>;
    if (cellParas.length === 1 && cellParas[0].text.length <= 200) {
      return [...topCaptionBlocks, cellParas[0], ...bottomCaptionBlocks];
    }
    const joinedText = cellParas.map((p) => p.text.trim()).filter(Boolean).join(' ');
    if (
      cellParas.length <= 2 &&
      joinedText.length > 0 &&
      joinedText.length <= 150 &&
      !cellParas.some((p) => isSentenceEnding(p.text))
    ) {
      return [
        ...topCaptionBlocks,
        {
          type: 'paragraph',
          text: joinedText,
          isBold: cellParas.every((p) => Boolean(p.isBold)),
          align: cellParas[0].align,
        },
        ...bottomCaptionBlocks,
      ];
    }
  }

  // Handle 1-row '조치할 사항' box or 1-row [marker | subtitle] box
  if (rawRows.length === 1 && rawRows[0].length === 2) {
    const col0Text = rawRows[0][0].text.replace(/\s+/g, ' ').trim();
    const col1Text = rawRows[0][1].text.replace(/\s+/g, ' ').trim();
    if (ACTION_HEADER_REGEX.test(col0Text)) {
      return [
        ...topCaptionBlocks,
        { type: 'paragraph', text: col0Text, isBold: true },
        ...(rawRows[0][1]?.blocks || []),
        ...bottomCaptionBlocks,
      ];
    }
    if (
      !rawRows[0][0].isHeaderAttr &&
      !rawRows[0][1].isHeaderAttr &&
      col0Text.length > 0 &&
      col0Text.length <= 20 &&
      col1Text.length > 0 &&
      col1Text.length <= 150 &&
      rawRows[0][1].blocks.every((b) => b.type === 'paragraph') &&
      !isSentenceEnding(col1Text) &&
      (/^(?:\d+\.?|\(\d+\)|\d+\)|[가-힣]\.|\([가-힣]\)|[가-힣]\)|[□■▶◆○◦▪▫●◇◈▷▸•‣⁃☞①-⑳]|소제목\s*\d*\s*[:：]?)$/.test(col0Text))
    ) {
      return [
        ...topCaptionBlocks,
        {
          type: 'paragraph',
          text: `${col0Text} ${col1Text}`,
          isBold: rawRows[0][1].blocks.some((b) => b.type === 'paragraph' && Boolean(b.isBold)),
        },
        ...bottomCaptionBlocks,
      ];
    }
  } else if (rawRows.length === 1 && rawRows[0].length === 1) {
    const col0Text = rawRows[0][0].text.replace(/\s+/g, ' ').trim();
    if (ACTION_HEADER_REGEX.test(col0Text)) {
      return [...topCaptionBlocks, { type: 'paragraph', text: col0Text, isBold: true }, ...bottomCaptionBlocks];
    }
  }

  // Detect if this outer table is an Audit Case Form Template (requires strong form signals)
  let hasSerialSignal = false;
  let formSignalCount = 0;
  for (const rowCells of rawRows) {
    const firstCellText = (rowCells[0]?.text || '').replace(/\s+/g, ' ').trim();
    if (SERIAL_REGEX.test(firstCellText)) {
      hasSerialSignal = true;
      formSignalCount += 1;
    } else if (
      /^제\s*목(?:\s*[:：]?.*)?$/.test(firstCellText) ||
      TITLE_LINE_REGEX.test(firstCellText) ||
      FORM_CONTENT_LABEL_REGEX.test(firstCellText) ||
      OVERVIEW_HEADER_REGEX.test(firstCellText) ||
      LEGAL_HEADER_REGEX.test(firstCellText) ||
      FINDING_HEADER_REGEX.test(firstCellText) ||
      ACTION_HEADER_REGEX.test(firstCellText)
    ) {
      formSignalCount += 1;
    }
  }
  const isFormLayoutTable =
    rawRows.length >= 2 && (hasSerialSignal || formSignalCount >= 2);

  if (isFormLayoutTable) {
    for (const rowCells of rawRows) {
      const col0Text = (rowCells[0]?.text || '').replace(/\s+/g, ' ').trim();
      const col1Blocks = rowCells[1]?.blocks || [];
      const col1Text = (rowCells[1]?.text || '').trim();

      if (SERIAL_REGEX.test(col0Text)) {
        if (rowCells.length === 1 && rowCells[0].blocks.length > 1) {
          formFlattenedBlocks.push(...rowCells[0].blocks);
        } else {
          formFlattenedBlocks.push({ type: 'paragraph', text: col0Text, isBold: true });
          if (col1Text) {
            formFlattenedBlocks.push(...col1Blocks);
          }
        }
      } else if (/^제\s*목(?:\s*[:：]?\s*(.*))?$/.test(col0Text)) {
        const inlineVal = col0Text.replace(/^제\s*목\s*[:：]?\s*/, '').trim();
        const titleVal = inlineVal || col1Text;
        if (titleVal) {
          formFlattenedBlocks.push({ type: 'paragraph', text: `제 목 ${titleVal}`, isBold: true });
        }
      } else if (
        OVERVIEW_HEADER_REGEX.test(col0Text) ||
        LEGAL_HEADER_REGEX.test(col0Text) ||
        FINDING_HEADER_REGEX.test(col0Text) ||
        ACTION_HEADER_REGEX.test(col0Text)
      ) {
        if (rowCells.length === 1 && rowCells[0].blocks.length > 1) {
          formFlattenedBlocks.push(...rowCells[0].blocks);
        } else {
          formFlattenedBlocks.push({ type: 'paragraph', text: col0Text, isBold: true });
          formFlattenedBlocks.push(...col1Blocks);
        }
      } else if (FORM_LABEL_LINE_REGEX.test(col0Text)) {
        // Skip left-column form labels like '내 용', '구 분', '관련부서' (and header row '| 구 분 | 내 용 |')
        for (const c of rowCells.slice(1)) {
          const cellTrimmed = (c.text || '').replace(/\s+/g, ' ').trim();
          if (!FORM_LABEL_LINE_REGEX.test(cellTrimmed)) {
            formFlattenedBlocks.push(...c.blocks);
          }
        }
      } else {
        for (const c of rowCells) {
          formFlattenedBlocks.push(...c.blocks);
        }
      }
    }
    return [...topCaptionBlocks, ...formFlattenedBlocks, ...bottomCaptionBlocks];
  }

  // Otherwise, preserve full grid structure (colSpan, rowSpan, widths, header, shading, alignment)!
  let maxCols = tblColCntAttr > 0 ? tblColCntAttr : 0;
  for (const rowCells of rawRows) {
    let cursor = 0;
    for (const c of rowCells) {
      const start = c.colAddr >= 0 ? c.colAddr : cursor;
      const end = start + c.colSpan;
      if (end > maxCols) maxCols = end;
      cursor = end;
    }
  }
  maxCols = Math.max(1, maxCols);

  // Derive proportional column widths from <hp:cellSz>
  const rawColWidths = new Array<number>(maxCols).fill(0);
  for (const rowCells of rawRows) {
    let cursor = 0;
    for (const c of rowCells) {
      const start = c.colAddr >= 0 ? c.colAddr : cursor;
      if (c.width > 0 && c.colSpan === 1 && start < maxCols && rawColWidths[start] === 0) {
        rawColWidths[start] = c.width;
      }
      cursor = start + c.colSpan;
    }
  }
  // Fallback: split spanning cell widths evenly for any column still 0
  if (rawColWidths.some((w) => w === 0)) {
    for (const rowCells of rawRows) {
      let cursor = 0;
      for (const c of rowCells) {
        const start = c.colAddr >= 0 ? c.colAddr : cursor;
        if (c.width > 0 && c.colSpan > 1) {
          const perCol = c.width / c.colSpan;
          for (let k = 0; k < c.colSpan && start + k < maxCols; k++) {
            if (rawColWidths[start + k] === 0) {
              rawColWidths[start + k] = perCol;
            }
          }
        }
        cursor = start + c.colSpan;
      }
    }
  }
  const totalWidth = rawColWidths.reduce((acc, w) => acc + w, 0);
  const wPct =
    totalWidth > 0 && rawColWidths.every((w) => w > 0)
      ? rawColWidths.map((w) => Math.round((w / totalWidth) * 1000) / 10)
      : undefined;

  // Determine header rows cleanly
  let headerRowCount = 0;
  const hasExplicitHeaderAttr = rawRows.some((r) => r.some((c) => c.isHeaderAttr));
  if (hasExplicitHeaderAttr) {
    for (let rIdx = 0; rIdx < rawRows.length; rIdx++) {
      for (const c of rawRows[rIdx]) {
        if (c.isHeaderAttr) {
          headerRowCount = Math.max(headerRowCount, rIdx + c.rowSpan);
        }
      }
    }
    if (headerRowCount >= rawRows.length) {
      headerRowCount = 0;
    }
  } else if (rawRows.length >= 2) {
    const row0MaxSpan = Math.max(1, ...rawRows[0].map((c) => c.rowSpan));
    let shadedTopRows = 0;
    for (let rIdx = 0; rIdx < rawRows.length - 1; rIdx++) {
      if (rawRows[rIdx].some((c) => c.isShaded)) {
        shadedTopRows = rIdx + 1;
      } else {
        break;
      }
    }
    headerRowCount = Math.min(rawRows.length - 1, Math.max(row0MaxSpan, shadedTopRows, 1));
  }

  const richRows: RichTableCell[][] = rawRows.map((rowCells, rIdx) =>
    rowCells.map((c) => {
      const isHeader = hasExplicitHeaderAttr
        ? headerRowCount > 0
          ? rIdx < headerRowCount
          : c.isHeaderAttr
        : rIdx < headerRowCount;

      const cellObj: RichTableCell = { t: c.text };
      if (c.colSpan > 1) cellObj.cs = c.colSpan;
      if (c.rowSpan > 1) cellObj.rs = c.rowSpan;
      if (isHeader) cellObj.h = true;
      if (!isHeader && c.isShaded) cellObj.bg = true;
      if (c.align !== 'l') cellObj.al = c.align;
      return cellObj;
    })
  );

  const tableData: RichTableData = {
    cols: maxCols,
    ...(wPct ? { w: wPct } : {}),
    rows: richRows,
  };

  return [...topCaptionBlocks, { type: 'table', table: tableData }, ...bottomCaptionBlocks];
}

function walkContainer(
  node: Element,
  blocks: ContentBlock[],
  ctx: WalkContext
): void {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as Element;
    if (el.localName === 'p') {
      walkParagraphInOrder(el, blocks, ctx);
    } else if (el.localName === 'tbl') {
      blocks.push(...extractTableNode(el, ctx));
    } else if (el.localName !== 'secPr' && el.localName !== 'ctrl') {
      walkContainer(el, blocks, ctx);
    }
  }
}

const HEADER_PREFIX_PATTERN =
  '(?:[□■○●◎◇◈▪▫▶▷◆▸‣⁃☞※•◦\\-*ㅇ①-⑳]|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+\\.|\\d+\\.|\\(\\d+\\)|\\d+\\)|[가-힣]\\.|\\([가-힣]\\)|[가-힣]\\))';
const SERIAL_REGEX = /\[\s*일련번호\s*[:：]\s*(\d+(?:-\d+)?)\s*\]/;
const TITLE_LINE_REGEX = /^(?:제\s+목\s*[:：]?\s*(.+)|제목\s*[:：]\s*(.+))$/;
const OVERVIEW_HEADER_REGEX = new RegExp(
  `^(?:${HEADER_PREFIX_PATTERN}\\s*)?(?:\\[|【|<|\\(|「|『)?\\s*업\\s*무\\s*개\\s*요\\s*(?:\\]|】|>|\\)|」|』)?(?:\\s*[:：\\-–—].*|\\s*)$`
);
const LEGAL_HEADER_REGEX = new RegExp(
  `^(?:(${HEADER_PREFIX_PATTERN})\\s*)?(?:\\[|【|<|\\(|「|『)?\\s*관\\s*[계련]\\s*법\\s*령\\s*(?:(?:및|·|,)\\s*판\\s*단\\s*기\\s*준|\\(\\s*판\\s*단\\s*기\\s*준\\s*\\))\\s*(?:\\]|】|>|\\)|」|』)?\\s*\\d*(?:\\s*[:：\\-–—]\\s*(.*)|(?:\\s*\\([^)]*\\))?(?:\\s*(?:⟪FN:\\d+:\\d+⟫|\\[주\\d+\\]))*\\s*)$`
);
const FINDING_HEADER_REGEX = new RegExp(
  `^(?:(${HEADER_PREFIX_PATTERN})\\s*)?(?:\\[|【|<|\\(|「|『)?\\s*감\\s*사\\s*결\\s*과\\s*확\\s*인\\s*된\\s*문\\s*제\\s*점\\s*(?:\\]|】|>|\\)|」|』)?\\s*\\d*(?:\\s*[:：\\-–—]\\s*(.*)|(?:\\s*\\([^)]*\\))?(?:\\s*(?:⟪FN:\\d+:\\d+⟫|\\[주\\d+\\]))*\\s*)$`
);
const ACTION_HEADER_REGEX = new RegExp(
  `^(?:${HEADER_PREFIX_PATTERN}\\s*)?(?:\\[|【|<|\\(|「|『)?\\s*조\\s*치\\s*할\\s*사\\s*항\\s*(?:\\]|】|>|\\)|」|』)?(?:\\s|$|[:：(\\[\\-·ㆍ])`
);
const EXPLICIT_SUBTITLE_REGEX = /^(?:소제목\s*\d*\s*[:：]\s*(.+)|【\s*소제목\s*\d*\s*】\s*(.+))$/;
const NUMBERED_OR_BULLETED_HEADING_REGEX =
  /^(?:([1-9]\d?)\.(?!\d)\s*|([1-9]\d?)\)\s*|\(([1-9]\d?)\)\s*|([가-하])\.\s*|([가-하])\)\s*|\(([가-하])\)\s*|([①-⑳])\s*|([□■▶◆○◦▪▫●◇◈▷▸])\s*|[•‣⁃☞\-]\s+)(.+)$/;
const STRONG_HEADING_PREFIX_REGEX =
  /^(?:([1-9]\d?)\.(?!\d)\s*|([1-9]\d?)\)\s*|\(([1-9]\d?)\)\s*|([가-하])\.\s*|([가-하])\)\s*|\(([가-하])\)\s*|([①-⑳])\s*|([□■▶◆○●◇◈▷▸])\s*)\S/;
const BARE_SUBTITLE_MARKER_REGEX =
  /^(?:소제목\s*\d*\s*[:：]?|【\s*소제목\s*\d*\s*】|\[\s*소제목\s*\d*\s*\]|\d+\.(?!\d)|\d+\)|\(\d+\)|[가-하]\.|[가-하]\)|\([가-하]\)|[①-⑳]|[□■▶◆○●◇◈▷▸])$/;
const HANGING_PHRASE_END_REGEX = /(?:시|및|관한|대한|따른|위한|관련|등의|,|\([^)]*)$/;
const TABLE_CAPTION_REGEX = /^(?:\[\s*(?:표|그림|붙임|참고|별표)(?:\s*\d+)?[^\]]*\]|<\s*(?:표|그림)[^>]*>|【\s*(?:표|그림)[^】]*】|\(\s*표\s*\d+[^)]*\)|표\s*\d+\s*[:：.>])/;
const UNIT_OR_NOTE_LINE_REGEX = /^(?:[\(\[]\s*(?:단위\s*[:：]|(?:\d{4}\s*[.\-년]\s*\d{1,2}\s*[.\-월]\s*(?:\d{1,2}\s*[.\-일]?)?|기준일\s*[:：]).*(?:기준|현재))\s*.*[\)\]]|(?:단위|출처|참고|비고)\s*[:：]\s*[^\n]{1,60}|※|주\s*\d*\s*[:：)])/;
const SENTENCE_ENDING_REGEX = /(?:다|요|음|함|임|됨|니다)\.?(?:\s*(?:⟪FN:\d+:\d+⟫|\[주\d+\]))*$/;
const NOUN_ENDING_FALSE_SENTENCE_REGEX =
  /(?:포함|미포함|불포함|결함|책임|위임|재위임|선임|해임|겸임|전임|연임|부임|신임|모임|다짐|처음|다음)(?:\s*(?:⟪FN:\d+:\d+⟫|\[주\d+\]))*$/;
const METADATA_LABEL_REGEX = /^(?:대상|기간|일시|장소|인원|예산|금액|근거|비고|출처|참고|소속|부서|기관)\s*[:：]/;
const FORM_CONTENT_LABEL_REGEX =
  /^(?:내\s*용|세\s*부\s*내\s*용|감\s*사\s*내\s*용|지\s*적\s*내\s*용|처\s*분\s*(?:요\s*구\s*)?내\s*용)$/;
const FORM_LABEL_LINE_REGEX =
  /^(?:\[|【|\()?\s*(?:구\s*분|내\s*용|세\s*부\s*내\s*용|감\s*사\s*내\s*용|지\s*적\s*내\s*용|처\s*분\s*(?:요\s*구\s*)?내\s*용|처\s*분\s*종\s*류|관\s*련\s*부\s*서|대\s*상\s*부\s*서|대\s*상\s*기\s*관|소\s*관\s*부\s*서|일\s*련\s*번\s*호|비\s*고)\s*(?:\]|】|\))?\s*[:：]?$/;

function isSentenceEnding(line: string): boolean {
  const trimmed = line.trim();
  if (!SENTENCE_ENDING_REGEX.test(trimmed)) return false;
  if (/\.(?:\s*(?:⟪FN:\d+:\d+⟫|\[주\d+\]))*$/.test(trimmed)) return true;
  return !NOUN_ENDING_FALSE_SENTENCE_REGEX.test(trimmed);
}

function stripHeadingPrefix(line: string): string {
  const m = line.match(NUMBERED_OR_BULLETED_HEADING_REGEX);
  if (m) {
    const content = m[m.length - 1];
    if (content) return content.trim();
  }
  return line.trim();
}

function isDisqualifiedAsSubtitle(line: string): boolean {
  if (!line || line.length > 160) return true;
  if (
    TITLE_LINE_REGEX.test(line) ||
    OVERVIEW_HEADER_REGEX.test(line) ||
    LEGAL_HEADER_REGEX.test(line) ||
    FINDING_HEADER_REGEX.test(line) ||
    ACTION_HEADER_REGEX.test(line) ||
    TABLE_CAPTION_REGEX.test(line) ||
    UNIT_OR_NOTE_LINE_REGEX.test(line) ||
    SERIAL_REGEX.test(line) ||
    FORM_LABEL_LINE_REGEX.test(line.replace(/\s+/g, ' ').trim())
  ) {
    return true;
  }
  return isSentenceEnding(line);
}

function matchesHeaderImmediatelyAfter(
  blocks: ContentBlock[],
  idx: number,
  currentMode: 'none' | 'overview' | 'legal' | 'finding' | 'ignored'
): boolean {
  const block = blocks[idx];
  if (!block || block.type !== 'paragraph') return false;
  const line = block.text.trim();
  if (isDisqualifiedAsSubtitle(line)) return false;

  const hasPrefix = NUMBERED_OR_BULLETED_HEADING_REGEX.test(line);
  const hasStrongPrefix = STRONG_HEADING_PREFIX_REGEX.test(line);
  const isBold = Boolean(block.isBold);

  // Reject non-bold dash/bullet detail lines (e.g. "- 제한 연령: 만 60세 미만")
  if (!isBold && !hasStrongPrefix && /^[-•‣⁃☞*※]\s*/.test(line)) {
    return false;
  }

  for (let j = idx + 1; j < blocks.length; j++) {
    const next = blocks[j];
    if (next.type === 'table') return false;
    const nextLine = next.text.trim();
    if (!nextLine) continue;

    const legalMatch = nextLine.match(LEGAL_HEADER_REGEX);
    if (legalMatch) {
      const nextPrefix = (legalMatch[1] || '').trim();
      if (nextPrefix === '2.') return false;
      if (nextPrefix === '1.' && !isBold && !hasPrefix) return false;
      return (
        isBold ||
        hasPrefix ||
        (line.length <= 120 && !line.endsWith('.') && !METADATA_LABEL_REGEX.test(line))
      );
    }

    const findingMatch = nextLine.match(FINDING_HEADER_REGEX);
    if (findingMatch) {
      if (currentMode === 'legal') return false;
      const nextPrefix = (findingMatch[1] || '').trim();
      if (nextPrefix === '3.') return false;
      if (nextPrefix === '2.' && currentMode === 'overview' && !isBold && !hasPrefix) return false;
      return (
        isBold ||
        hasPrefix ||
        (line.length <= 120 && !line.endsWith('.') && !METADATA_LABEL_REGEX.test(line))
      );
    }

    return false;
  }
  return false;
}

/**
 * Lookahead helper: checks whether `blocks[idx]` is a sub-title heading.
 * Guarded against both:
 *  - trailing bullets/captions at the end of a preceding finding, and
 *  - inner legal bullets right before '감사결과 확인된 문제점',
 * while still supporting an inner '업무 개요' or short 1-2 line intro between a subtitle and '관계법령 및 판단기준'.
 */
function isSubtitleParagraph(
  blocks: ContentBlock[],
  idx: number,
  currentMode: 'none' | 'overview' | 'legal' | 'finding' | 'ignored',
  hasSubtitleInEmptySection: boolean
): { isSub: boolean; cleanSubtitle: string; consumeCount?: number } {
  const block = blocks[idx];
  if (block.type !== 'paragraph') return { isSub: false, cleanSubtitle: '' };
  const line = block.text.trim();
  if (!line || line.length > 160) return { isSub: false, cleanSubtitle: '' };

  if (
    TITLE_LINE_REGEX.test(line) ||
    OVERVIEW_HEADER_REGEX.test(line) ||
    LEGAL_HEADER_REGEX.test(line) ||
    FINDING_HEADER_REGEX.test(line) ||
    ACTION_HEADER_REGEX.test(line) ||
    TABLE_CAPTION_REGEX.test(line) ||
    UNIT_OR_NOTE_LINE_REGEX.test(line) ||
    SERIAL_REGEX.test(line) ||
    FORM_LABEL_LINE_REGEX.test(line.replace(/\s+/g, ' ').trim())
  ) {
    return { isSub: false, cleanSubtitle: '' };
  }

  // Explicit "소제목: ..." syntax
  const explicitMatch = line.match(EXPLICIT_SUBTITLE_REGEX);
  if (explicitMatch) {
    return {
      isSub: true,
      cleanSubtitle: (explicitMatch[1] || explicitMatch[2] || '').trim(),
    };
  }

  // If this section already captured a subtitle and hasn't reached legal/finding yet
  // (e.g. inside an inner '업무 개요' or intro), don't let inner lines overwrite it.
  if (hasSubtitleInEmptySection) {
    return { isSub: false, cleanSubtitle: '' };
  }

  // Check bare standalone marker (e.g. "2." or "[소제목 2]") followed by subtitle text on next line
  if (BARE_SUBTITLE_MARKER_REGEX.test(line)) {
    for (let j = idx + 1; j < blocks.length; j++) {
      const next = blocks[j];
      if (next.type !== 'paragraph') break;
      const nextLine = next.text.trim();
      if (!nextLine) continue;
      if (matchesHeaderImmediatelyAfter(blocks, j, currentMode)) {
        return {
          isSub: true,
          cleanSubtitle: stripHeadingPrefix(nextLine),
          consumeCount: j - idx + 1,
        };
      }
      break;
    }
    return { isSub: false, cleanSubtitle: '' };
  }

  // Reject normal prose sentences (e.g. "...사실이 있습니다.", "...추진하였다.")
  if (isSentenceEnding(line)) {
    return { isSub: false, cleanSubtitle: '' };
  }

  const hasPrefix = NUMBERED_OR_BULLETED_HEADING_REGEX.test(line);
  const hasStrongPrefix = STRONG_HEADING_PREFIX_REGEX.test(line);
  const isBold = Boolean(block.isBold);

  // 1. Immediate match: next non-empty block is '관계법령 및 판단기준' or '감사결과 확인된 문제점'
  if (matchesHeaderImmediatelyAfter(blocks, idx, currentMode)) {
    return { isSub: true, cleanSubtitle: stripHeadingPrefix(line) };
  }

  // 2. Check for 2-line split bold/hanging heading immediately followed by header
  if (
    (isBold || hasStrongPrefix) &&
    !METADATA_LABEL_REGEX.test(line) &&
    idx + 1 < blocks.length &&
    blocks[idx + 1].type === 'paragraph'
  ) {
    const nextP = blocks[idx + 1] as { type: 'paragraph'; text: string; isBold?: boolean };
    const nextLine = nextP.text.trim();
    const canJoinTwoParaHeading =
      nextLine &&
      !NUMBERED_OR_BULLETED_HEADING_REGEX.test(nextLine) &&
      !isDisqualifiedAsSubtitle(nextLine) &&
      (HANGING_PHRASE_END_REGEX.test(line) || (isBold && Boolean(nextP.isBold))) &&
      line.length + nextLine.length <= 130 &&
      matchesHeaderImmediatelyAfter(blocks, idx + 1, currentMode);
    if (canJoinTwoParaHeading) {
      return {
        isSub: true,
        cleanSubtitle: `${stripHeadingPrefix(line)} ${nextLine}`.trim(),
        consumeCount: 2,
      };
    }
  }

  // 3. Strong heading followed by either:
  //    (a) an inner '업무 개요' header + up to 6 overview blocks before '관계법령 및 판단기준', OR
  //    (b) up to 2 short non-subtitle intro paragraphs (e.g. 1-sentence context) before '관계법령 및 판단기준'
  // Strictly aborted if any intervening block is itself an immediate subtitle candidate.
  if (
    (isBold || hasStrongPrefix) &&
    !METADATA_LABEL_REGEX.test(line) &&
    !line.endsWith('.')
  ) {
    let sawOverview = false;
    let skipped = 0;
    for (let j = idx + 1; j < blocks.length; j++) {
      const next = blocks[j];
      if (next.type === 'table') {
        if (sawOverview && skipped < 6) {
          skipped += 1;
          continue;
        }
        return { isSub: false, cleanSubtitle: '' };
      }
      const nextLine = next.text.trim();
      if (!nextLine) continue;

      if (
        SERIAL_REGEX.test(nextLine) ||
        TITLE_LINE_REGEX.test(nextLine) ||
        ACTION_HEADER_REGEX.test(nextLine)
      ) {
        return { isSub: false, cleanSubtitle: '' };
      }

      if (OVERVIEW_HEADER_REGEX.test(nextLine)) {
        if (sawOverview) return { isSub: false, cleanSubtitle: '' };
        sawOverview = true;
        continue;
      }

      const legalMatch = nextLine.match(LEGAL_HEADER_REGEX);
      if (legalMatch) {
        const nextPrefix = (legalMatch[1] || '').trim();
        if (nextPrefix === '2.') return { isSub: false, cleanSubtitle: '' };
        return { isSub: true, cleanSubtitle: stripHeadingPrefix(line) };
      }

      const findingMatch = nextLine.match(FINDING_HEADER_REGEX);
      if (findingMatch) {
        if (currentMode === 'legal') return { isSub: false, cleanSubtitle: '' };
        const nextPrefix = (findingMatch[1] || '').trim();
        if (nextPrefix === '3.') return { isSub: false, cleanSubtitle: '' };
        return { isSub: true, cleanSubtitle: stripHeadingPrefix(line) };
      }

      // Guard: if this intervening line is itself a valid immediate subtitle (even after an overview
      // header, when j is a strong numbered/bold heading right before '관계법령'), NEVER steal its header!
      const isNextStrongSubtitle =
        (Boolean(next.isBold) || STRONG_HEADING_PREFIX_REGEX.test(nextLine)) &&
        !METADATA_LABEL_REGEX.test(nextLine);
      if (
        (!sawOverview || isNextStrongSubtitle) &&
        matchesHeaderImmediatelyAfter(blocks, j, currentMode)
      ) {
        return { isSub: false, cleanSubtitle: '' };
      }

      // Also abort if we hit another strong heading before any legal/finding header
      if (!sawOverview && isNextStrongSubtitle) {
        return { isSub: false, cleanSubtitle: '' };
      }

      skipped += 1;
      const maxSkip = sawOverview ? 6 : 2;
      if (skipped > maxSkip) {
        return { isSub: false, cleanSubtitle: '' };
      }
    }
  }

  return { isSub: false, cleanSubtitle: '' };
}

function parseSingleCaseBlock(
  caseNumber: string,
  blocks: ContentBlock[],
  footnotesByUid: Map<number, StoredFootnote>,
  auditYear: number,
  fallbackTitle: string
): DraftAuditCase {
  let extractedTitle = '';
  let seenTitle = false;

  interface TempSection {
    subtitle: string;
    legalBlocks: ContentBlock[];
    findingBlocks: ContentBlock[];
  }

  const sections: TempSection[] = [];
  let currentSection: TempSection = {
    subtitle: '',
    legalBlocks: [],
    findingBlocks: [],
  };
  let mode: 'none' | 'overview' | 'legal' | 'finding' | 'ignored' = 'none';

  const pushCurrentIfNotEmpty = () => {
    if (
      currentSection.legalBlocks.length > 0 ||
      currentSection.findingBlocks.length > 0
    ) {
      sections.push(currentSection);
    }
  };

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];

    if (block.type === 'table') {
      if (mode === 'legal') {
        currentSection.legalBlocks.push(block);
      } else if (mode === 'finding') {
        currentSection.findingBlocks.push(block);
      }
      continue;
    }

    const line = block.text.trim();
    if (!line) continue;

    // 1. Title: strictly text next to '제 목' / '제목:'
    if (!seenTitle) {
      const titleMatch = line.match(TITLE_LINE_REGEX);
      if (titleMatch) {
        extractedTitle = (titleMatch[1] || titleMatch[2] || '').trim();
        seenTitle = true;
        continue;
      }
      const midMatch = line.match(/제\s+목\s*[:：]?\s*(.+)$/);
      if (midMatch) {
        extractedTitle = midMatch[1].trim();
        seenTitle = true;
        continue;
      }
    }

    // 2. '1. 업무 개요' -> skip its body until '2. ...' or '가. ...' starts
    if (OVERVIEW_HEADER_REGEX.test(line)) {
      mode = 'overview';
      continue;
    }

    // 3. Check for Sub-title BEFORE checking legal/finding/action
    const hasSubtitleInEmptySection =
      Boolean(currentSection.subtitle) &&
      currentSection.legalBlocks.length === 0 &&
      currentSection.findingBlocks.length === 0;
    const subCheck = isSubtitleParagraph(blocks, i, mode, hasSubtitleInEmptySection);
    if (subCheck.isSub) {
      pushCurrentIfNotEmpty();
      currentSection = {
        subtitle: subCheck.cleanSubtitle,
        legalBlocks: [],
        findingBlocks: [],
      };
      mode = 'none';
      if (subCheck.consumeCount && subCheck.consumeCount > 1) {
        i += subCheck.consumeCount - 1;
      }
      continue;
    }

    // 4. '조치할 사항' -> strip this header and everything below it (until next case or subtitle)
    if (ACTION_HEADER_REGEX.test(line)) {
      mode = 'ignored';
      continue;
    }

    // 5. '관계법령 및 판단기준'
    const legalMatch = line.match(LEGAL_HEADER_REGEX);
    if (legalMatch) {
      if (
        currentSection.legalBlocks.length > 0 ||
        currentSection.findingBlocks.length > 0
      ) {
        pushCurrentIfNotEmpty();
        currentSection = {
          subtitle: '',
          legalBlocks: [],
          findingBlocks: [],
        };
      }
      mode = 'legal';
      const remainder = (legalMatch[2] || '').trim();
      if (remainder) {
        currentSection.legalBlocks.push({ type: 'paragraph', text: remainder });
      }
      continue;
    }

    // 6. '감사결과 확인된 문제점'
    const findingMatch = line.match(FINDING_HEADER_REGEX);
    if (findingMatch) {
      if (currentSection.findingBlocks.length > 0) {
        pushCurrentIfNotEmpty();
        currentSection = {
          subtitle: '',
          legalBlocks: [],
          findingBlocks: [],
        };
      }
      mode = 'finding';
      const remainder = (findingMatch[2] || '').trim();
      if (remainder) {
        currentSection.findingBlocks.push({ type: 'paragraph', text: remainder });
      }
      continue;
    }

    // 7. Body content routing (blocks in 'none', 'overview', or 'ignored' are excluded)
    if (mode === 'legal') {
      currentSection.legalBlocks.push(block);
    } else if (mode === 'finding') {
      currentSection.findingBlocks.push(block);
    }
  }

  pushCurrentIfNotEmpty();

  // Distinguish Sub-title cases vs Standard cases
  const isSubtitleCase =
    sections.length > 1 || (sections.length === 1 && Boolean(sections[0].subtitle));

  let rawTitle = extractedTitle || fallbackTitle;
  let rawLegalBasis = '';
  let rawFindingDetails = '';
  let rawSubItems: AuditSubItem[] = [];

  if (isSubtitleCase) {
    rawSubItems = sections.slice(0, 20).map((sec, idx) => ({
      subtitle: sec.subtitle || `소제목 ${idx + 1}`,
      legalBasis: blocksToText(sec.legalBlocks),
      findingDetails: blocksToText(sec.findingBlocks),
    }));
  } else if (sections.length === 1) {
    rawLegalBasis = blocksToText(sections[0].legalBlocks);
    rawFindingDetails = blocksToText(sections[0].findingBlocks);
  }

  if (!rawLegalBasis && !rawFindingDetails && rawSubItems.length === 0) {
    rawFindingDetails = blocksToText(blocks);
  }

  // Collect ONLY the unique footnote UIDs actually referenced inside this case's kept content
  const rawCombined = [
    rawTitle,
    rawLegalBasis,
    rawFindingDetails,
    ...rawSubItems.map((s) => `${s.subtitle} ${s.legalBasis} ${s.findingDetails}`),
  ].join('\n');

  const caseFootnotes: AuditFootnote[] = [];
  const seenNoteUids = new Set<number>();
  const tokenScanRegex = /⟪FN:(\d+):(\d+)⟫/g;
  let m: RegExpExecArray | null;
  while ((m = tokenScanRegex.exec(rawCombined)) !== null) {
    const uid = Number(m[1]);
    if (seenNoteUids.has(uid)) continue;
    seenNoteUids.add(uid);
    const stored = footnotesByUid.get(uid);
    if (stored) {
      caseFootnotes.push({
        marker: stored.marker,
        text: stored.text,
      });
      if (caseFootnotes.length >= 30) break;
    }
  }

  // Resolve internal footnote tokens -> visible [주N] markers, then clamp to schema limits
  const title = clampString(resolveFootnoteTokens(rawTitle), 300);
  const legalBasis = clampString(resolveFootnoteTokens(rawLegalBasis), 15000);
  const findingDetails = clampString(resolveFootnoteTokens(rawFindingDetails), 30000);
  const subItems: AuditSubItem[] = rawSubItems.map((s) => ({
    subtitle: clampString(resolveFootnoteTokens(s.subtitle), 300),
    legalBasis: clampString(resolveFootnoteTokens(s.legalBasis), 15000),
    findingDetails: clampString(resolveFootnoteTokens(s.findingDetails), 25000),
  }));

  const caseCombined = [
    title,
    legalBasis,
    findingDetails,
    ...subItems.map((s) => `${s.subtitle} ${s.legalBasis} ${s.findingDetails}`),
  ].join('\n');

  const titleAndSubtitles = [title, ...subItems.map((s) => s.subtitle)]
    .filter(Boolean)
    .join('\n');
  const category = inferCategory(caseCombined, titleAndSubtitles);
  const keywords = extractKeywords(caseCombined, title);

  return {
    tempId: `draft_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    caseNumber: clampString(caseNumber, 80),
    title,
    auditYear,
    category,
    legalBasis,
    findingDetails,
    subItems,
    footnotes: caseFootnotes,
    keywords,
    status: 'published',
    selected: true,
  };
}

export async function parseHwpxFile(
  file: File | Blob,
  fileNameOverride?: string
): Promise<ParsedHwpxResult> {
  const fileName = fileNameOverride || (file instanceof File ? file.name : 'audit_result.hwpx');
  const fileSize = file.size;

  const buffer = await file.arrayBuffer();
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(buffer);

  let hpfTitle = '';
  const contentHpfEntry = zip.file('Contents/content.hpf') || zip.file('contents/content.hpf');
  if (contentHpfEntry) {
    try {
      const hpfXml = await contentHpfEntry.async('text');
      const hpfDoc = new DOMParser().parseFromString(hpfXml, 'application/xml');
      const titleEls = Array.from(hpfDoc.getElementsByTagName('*')).filter(
        (el) => el.localName === 'title'
      );
      if (titleEls[0]?.textContent?.trim()) {
        hpfTitle = titleEls[0].textContent.trim();
      }
    } catch {
      // Ignore optional metadata
    }
  }

  let boldCharPrIds = new Set<string>();
  let boldStyleIds = new Set<string>();
  let paraAlignById = new Map<string, TextAlign>();
  let styleParaPrById = new Map<string, string>();
  let shadedBorderFillIds = new Set<string>();

  const headerEntry = zip.file('Contents/header.xml') || zip.file('contents/header.xml');
  if (headerEntry) {
    try {
      const headerXml = await headerEntry.async('text');
      const parsedStyles = parseHeaderStyles(headerXml);
      boldCharPrIds = parsedStyles.boldCharPrIds;
      boldStyleIds = parsedStyles.boldStyleIds;
      paraAlignById = parsedStyles.paraAlignById;
      styleParaPrById = parsedStyles.styleParaPrById;
      shadedBorderFillIds = parsedStyles.shadedBorderFillIds;
    } catch {
      // Ignore optional header parsing error
    }
  }

  const sectionPaths = Object.keys(zip.files)
    .filter((name) => /^contents\/section\d+\.xml$/i.test(name) && !zip.files[name].dir)
    .sort((a, b) => {
      const numA = Number(a.match(/section(\d+)\.xml/i)?.[1] || 0);
      const numB = Number(b.match(/section(\d+)\.xml/i)?.[1] || 0);
      return numA - numB;
    });

  const allBlocks: ContentBlock[] = [];
  const walkCtx: WalkContext = {
    footnotesByUid: new Map<number, StoredFootnote>(),
    nextUid: 1,
    nextNoteNum: 1,
    boldCharPrIds,
    boldStyleIds,
    paraAlignById,
    styleParaPrById,
    shadedBorderFillIds,
  };
  const parser = new DOMParser();

  for (const path of sectionPaths) {
    const xmlStr = await zip.file(path)!.async('text');
    const doc = parser.parseFromString(xmlStr, 'application/xml');
    if (doc.documentElement) {
      walkContainer(doc.documentElement, allBlocks, walkCtx);
    }
  }

  if (allBlocks.length === 0) {
    const prvEntry = zip.file('Preview/PrvText.txt') || zip.file('preview/prvtext.txt');
    if (prvEntry) {
      const rawPrv = await prvEntry.async('text');
      for (const line of rawPrv.split(/\r?\n/)) {
        if (line.trim()) {
          allBlocks.push({ type: 'paragraph', text: line.trim() });
        }
      }
    }
  }

  const rawText = convertRichTableTokensToReadableText(resolveFootnoteTokens(blocksToText(allBlocks)));
  if (!rawText) {
    throw new Error(
      'HWPX 파일에서 추출 가능한 본문 텍스트를 찾지 못했습니다. 유효한 HWPX 문서인지 확인해 주세요.'
    );
  }

  const baseName = fileName.replace(/\.hwpx$/i, '').trim();
  const yearMatch =
    `${baseName}\n${rawText.slice(0, 600)}`.match(/(20\d{2})\s*(?:년|년도|-)/) ||
    baseName.match(/(20\d{2})/);
  const auditYear = yearMatch
    ? Math.min(2100, Math.max(2000, Number(yearMatch[1])))
    : new Date().getFullYear();

  const firstParagraph = allBlocks.find((b) => b.type === 'paragraph') as
    | { type: 'paragraph'; text: string }
    | undefined;
  const documentTitle = clampString(
    baseName || resolveFootnoteTokens(hpfTitle || firstParagraph?.text || '감사 결과 보고서'),
    300
  );

  // Split blocks by [일련번호: 숫자]
  interface CaseGroup {
    caseNumber: string;
    blocks: ContentBlock[];
  }

  const groups: CaseGroup[] = [];
  let currentGroup: CaseGroup | null = null;

  for (const block of allBlocks) {
    if (block.type === 'paragraph') {
      const serialMatch = block.text.match(SERIAL_REGEX);
      if (serialMatch) {
        if (currentGroup) groups.push(currentGroup);
        currentGroup = {
          caseNumber: `일련번호: ${serialMatch[1]}`,
          blocks: [],
        };
        const remainder = block.text.replace(SERIAL_REGEX, '').trim();
        if (remainder) {
          currentGroup.blocks.push({
            type: 'paragraph',
            text: remainder,
            isBold: block.isBold,
          });
        }
        continue;
      }
    }

    if (currentGroup) {
      currentGroup.blocks.push(block);
    }
  }
  if (currentGroup) groups.push(currentGroup);

  let cases: DraftAuditCase[] = [];
  if (groups.length > 0) {
    cases = groups.map((g, i) =>
      parseSingleCaseBlock(
        g.caseNumber,
        g.blocks,
        walkCtx.footnotesByUid,
        auditYear,
        `${documentTitle} (${i + 1})`
      )
    );
  } else {
    cases = [
      parseSingleCaseBlock(
        '일련번호: 1',
        allBlocks,
        walkCtx.footnotesByUid,
        auditYear,
        documentTitle
      ),
    ];
  }

  const tableCount = allBlocks.filter((b) => b.type === 'table').length;

  return {
    fileName,
    fileSize,
    documentTitle,
    auditYear,
    sectionCount: sectionPaths.length || 1,
    tableCount,
    footnoteCount: walkCtx.footnotesByUid.size,
    rawText,
    cases,
  };
}


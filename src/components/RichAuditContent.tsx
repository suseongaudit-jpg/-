import React, { useMemo } from 'react';
import { parseRichTableToken } from '../lib/hwpxParser';
import type { RichTableCell, RichTableData } from '../types/audit';
import { HighlightedText } from './HighlightedText';

interface RichAuditContentProps {
  text: string;
  terms: string[];
}

type Segment =
  | { type: 'text'; lines: string[] }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'richTable'; table: RichTableData };

const COL_WIDTH_CLASSES: readonly string[] = [
  'w-[2%]', 'w-[4%]', 'w-[6%]', 'w-[8%]', 'w-[10%]',
  'w-[12%]', 'w-[14%]', 'w-[16%]', 'w-[18%]', 'w-[20%]',
  'w-[22%]', 'w-[24%]', 'w-[26%]', 'w-[28%]', 'w-[30%]',
  'w-[32%]', 'w-[34%]', 'w-[36%]', 'w-[38%]', 'w-[40%]',
  'w-[42%]', 'w-[44%]', 'w-[46%]', 'w-[48%]', 'w-[50%]',
  'w-[52%]', 'w-[54%]', 'w-[56%]', 'w-[58%]', 'w-[60%]',
  'w-[62%]', 'w-[64%]', 'w-[66%]', 'w-[68%]', 'w-[70%]',
  'w-[72%]', 'w-[74%]', 'w-[76%]', 'w-[78%]', 'w-[80%]',
  'w-[82%]', 'w-[84%]', 'w-[86%]', 'w-[88%]', 'w-[90%]',
  'w-[92%]', 'w-[94%]', 'w-[96%]', 'w-[98%]', 'w-[100%]',
];

function getColWidthClass(pct: number): string {
  if (!Number.isFinite(pct) || pct <= 0) return 'w-auto';
  const clamped = Math.min(100, Math.max(2, Math.round(pct / 2) * 2));
  return COL_WIDTH_CLASSES[clamped / 2 - 1] ?? 'w-auto';
}

function isPipeRow(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.startsWith('|') && trimmed.endsWith('|') && trimmed.length >= 3;
}

function isSeparatorRow(line: string): boolean {
  const trimmed = line.trim();
  if (!isPipeRow(trimmed)) return false;
  const inner = trimmed.slice(1, -1);
  return inner.split('|').every((cell) => /^[\s:-]+$/.test(cell));
}

function parsePipeCells(line: string): string[] {
  const trimmed = line.trim();
  return trimmed
    .slice(1, -1)
    .split('|')
    .map((c) => c.trim().replace(/｜/g, '|'));
}

function parseSegments(raw: string): Segment[] {
  const lines = (raw || '').split('\n');
  const segments: Segment[] = [];
  let i = 0;

  while (i < lines.length) {
    const richTable = parseRichTableToken(lines[i]);
    if (richTable) {
      segments.push({ type: 'richTable', table: richTable });
      i++;
      continue;
    }

    if (isPipeRow(lines[i])) {
      const tableLines: string[] = [];
      while (i < lines.length && isPipeRow(lines[i])) {
        tableLines.push(lines[i]);
        i++;
      }

      if (tableLines.length >= 2 && isSeparatorRow(tableLines[1])) {
        const headers = parsePipeCells(tableLines[0]);
        const rows = tableLines.slice(2).map(parsePipeCells);
        segments.push({ type: 'table', headers, rows });
      } else if (tableLines.length >= 1) {
        const headers = parsePipeCells(tableLines[0]);
        const rows = tableLines.slice(1).filter((l) => !isSeparatorRow(l)).map(parsePipeCells);
        segments.push({ type: 'table', headers, rows });
      }
      continue;
    }

    const textLines: string[] = [];
    while (i < lines.length && !isPipeRow(lines[i]) && !parseRichTableToken(lines[i])) {
      textLines.push(lines[i]);
      i++;
    }
    const joined = textLines.join('\n').trim();
    if (joined) {
      segments.push({ type: 'text', lines: textLines });
    }
  }

  return segments;
}

function renderInlineWithFootnotes(line: string, terms: string[]): React.ReactNode {
  const parts = line.split(/(\[주\d+\])/g);
  return parts.map((part, idx) => {
    const fnMatch = part.match(/^\[주(\d+)\]$/);
    if (fnMatch) {
      return (
        <sup
          key={idx}
          className="ml-0.5 text-[11px] font-semibold text-blue-900 tabular-nums select-none"
          title={`주석 ${fnMatch[1]})`}
        >
          {fnMatch[1]})
        </sup>
      );
    }
    return <HighlightedText key={idx} text={part} terms={terms} />;
  });
}

function renderMultilineCellContent(text: string, terms: string[]): React.ReactNode {
  const lines = (text || '').split('\n');
  if (lines.length <= 1) {
    return renderInlineWithFootnotes(text || '', terms);
  }
  return (
    <div className="space-y-0.5">
      {lines.map((line, idx) => (
        <div key={idx}>{line ? renderInlineWithFootnotes(line, terms) : '\u00A0'}</div>
      ))}
    </div>
  );
}

const TABLE_CAPTION_LINE_REGEX =
  /^(?:\[\s*표\s*\d+[^\]]*\]|<\s*표\s*\d+[^>]*>|\(\s*표\s*\d+[^)]*\)|표\s*\d+\s*[:：.>])/;
const RIGHT_ALIGN_META_REGEX =
  /^(?:[\(\[]\s*(?:단위\s*[:：]|(?:\d{4}\s*[.\-년]\s*\d{1,2}\s*[.\-월]\s*(?:\d{1,2}\s*[.\-일]?)?|기준일\s*[:：]).*(?:기준|현재))\s*.*[\)\]]|단위\s*[:：]\s*[^\n]{1,40})$/;

function getParagraphAlignmentClass(line: string): string {
  const cleaned = line
    .trim()
    .replace(/(?:\s*\[주\d+\])+$/, '')
    .trim();
  if (TABLE_CAPTION_LINE_REGEX.test(cleaned)) {
    return 'text-center font-semibold text-slate-800 pt-2';
  }
  if (RIGHT_ALIGN_META_REGEX.test(cleaned)) {
    return 'text-right text-xs text-slate-600 tabular-nums';
  }
  return '';
}

function getCellAlignClass(cell: RichTableCell, defaultIsHeader: boolean): string {
  if (cell.al === 'c') return 'text-center';
  if (cell.al === 'r') return 'text-right';
  if (cell.al === 'l') return 'text-left';
  return defaultIsHeader ? 'text-center' : 'text-left';
}

const RichAuditContentInner: React.FC<RichAuditContentProps> = ({ text, terms }) => {
  const hasContent = Boolean(text && text.trim());
  const segments = useMemo(() => (hasContent ? parseSegments(text) : []), [hasContent, text]);

  if (!hasContent) {
    return <p className="text-sm text-slate-400">내용 없음</p>;
  }

  return (
    <div className="space-y-3">
      {segments.map((seg, sIdx) => {
        if (seg.type === 'text') {
          return (
            <div key={sIdx} className="space-y-1.5 text-sm text-slate-700 leading-7">
              {seg.lines.map((line, lIdx) =>
                line.trim() ? (
                  <p
                    key={lIdx}
                    className={`break-words ${getParagraphAlignmentClass(line)}`.trim()}
                  >
                    {renderInlineWithFootnotes(line, terms)}
                  </p>
                ) : null
              )}
            </div>
          );
        }

        if (seg.type === 'richTable') {
          const { table } = seg;
          const headerRows: RichTableCell[][] = [];
          const bodyRows: RichTableCell[][] = [];

          let inHeader = true;
          for (const row of table.rows) {
            if (inHeader && row.length > 0 && row.every((c) => Boolean(c.h))) {
              headerRows.push(row);
            } else {
              inHeader = false;
              bodyRows.push(row);
            }
          }

          const hasColWidths =
            Array.isArray(table.w) && table.w.length === table.cols && table.cols > 0;

          return (
            <div
              key={sIdx}
              className="overflow-x-auto border border-slate-300 rounded-lg bg-white"
            >
              <table className="w-full border-collapse text-xs leading-relaxed">
                {hasColWidths && (
                  <colgroup>
                    {table.w!.map((pct, wIdx) => (
                      <col key={wIdx} className={getColWidthClass(pct)} />
                    ))}
                  </colgroup>
                )}
                {headerRows.length > 0 && (
                  <thead>
                    {headerRows.map((row, rIdx) => (
                      <tr key={rIdx} className="bg-slate-100/90">
                        {row.map((cell, cIdx) => (
                          <th
                            key={cIdx}
                            colSpan={cell.cs && cell.cs > 1 ? cell.cs : undefined}
                            rowSpan={cell.rs && cell.rs > 1 ? cell.rs : undefined}
                            className={`py-2 px-2.5 font-semibold text-slate-800 border border-slate-300 align-middle tabular-nums break-words ${getCellAlignClass(
                              cell,
                              true
                            )}`}
                          >
                            {renderMultilineCellContent(cell.t, terms)}
                          </th>
                        ))}
                      </tr>
                    ))}
                  </thead>
                )}
                {bodyRows.length > 0 && (
                  <tbody>
                    {bodyRows.map((row, rIdx) => (
                      <tr key={rIdx} className="hover:bg-slate-50/50">
                        {row.map((cell, cIdx) => {
                          const CellTag = cell.h ? 'th' : 'td';
                          return (
                            <CellTag
                              key={cIdx}
                              colSpan={cell.cs && cell.cs > 1 ? cell.cs : undefined}
                              rowSpan={cell.rs && cell.rs > 1 ? cell.rs : undefined}
                              className={`py-2 px-2.5 border border-slate-300 align-middle tabular-nums break-words ${
                                cell.h
                                  ? 'bg-slate-100/90 font-semibold text-slate-800'
                                  : cell.bg
                                  ? 'bg-slate-50 font-medium text-slate-800'
                                  : 'text-slate-700'
                              } ${getCellAlignClass(cell, Boolean(cell.h))}`}
                            >
                              {renderMultilineCellContent(cell.t, terms)}
                            </CellTag>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                )}
              </table>
            </div>
          );
        }

        return (
          <div
            key={sIdx}
            className="overflow-x-auto border border-slate-200 rounded-lg bg-white"
          >
            <table className="w-full text-left border-collapse text-xs leading-relaxed">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200">
                  {seg.headers.map((h, hIdx) => (
                    <th
                      key={hIdx}
                      className="py-2.5 px-3 font-semibold text-slate-800 border-r last:border-r-0 border-slate-200 whitespace-pre-wrap"
                    >
                      {renderInlineWithFootnotes(h, terms)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {seg.rows.map((row, rIdx) => (
                  <tr key={rIdx} className="hover:bg-slate-50/60">
                    {seg.headers.map((_, cIdx) => (
                      <td
                        key={cIdx}
                        className="py-2 px-3 text-slate-700 border-r last:border-r-0 border-slate-200 align-top tabular-nums whitespace-pre-wrap"
                      >
                        {renderInlineWithFootnotes(row[cIdx] || '', terms)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
};

export const RichAuditContent = React.memo(RichAuditContentInner);

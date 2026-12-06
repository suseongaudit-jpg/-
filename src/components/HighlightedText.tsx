import React, { useMemo } from 'react';

interface HighlightedTextProps {
  text: string;
  terms: string[];
  className?: string;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const HighlightedTextInner: React.FC<HighlightedTextProps> = ({
  text,
  terms,
  className = '',
}) => {
  const { seenCompactLower, parts } = useMemo(() => {
    const seen = new Set<string>();
    if (!text || terms.length === 0) {
      return { seenCompactLower: seen, parts: null as string[] | null };
    }

    const cleanTerms = terms
      .map((t) => t.replace(/\s+/g, '').trim())
      .filter((t) => t.length >= 1)
      .sort((a, b) => b.length - a.length)
      .filter((t) => {
        const lower = t.toLowerCase();
        if (seen.has(lower)) return false;
        seen.add(lower);
        return true;
      });

    if (cleanTerms.length === 0) {
      return { seenCompactLower: seen, parts: null as string[] | null };
    }

    const patternSource = cleanTerms
      .map((term) => Array.from(term).map(escapeRegExp).join('\\s*'))
      .join('|');
    const pattern = new RegExp(`(${patternSource})`, 'gi');
    return { seenCompactLower: seen, parts: text.split(pattern) };
  }, [text, terms]);

  if (!text || !parts) {
    return <span className={className}>{text}</span>;
  }

  return (
    <span className={className}>
      {parts.map((part, idx) => {
        const lowerCompactPart = part.replace(/\s+/g, '').toLowerCase();
        const isMatch = part.length > 0 && seenCompactLower.has(lowerCompactPart);
        return isMatch ? (
          <mark
            key={`${idx}-${lowerCompactPart}`}
            className="audit-highlight px-0.5 rounded-[2px] font-semibold"
          >
            {part}
          </mark>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        );
      })}
    </span>
  );
};

export const HighlightedText = React.memo(HighlightedTextInner);

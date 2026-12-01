import DOMPurify from "dompurify";
import { resolveSolutionLine } from "./question-review.mjs";

export type ListeningEvidence = {
  line: number;
  quotes: string[];
  answer: string;
  kind: "correct" | "distractor";
  explanation: string;
};

export type ListeningReview = {
  evidence: ListeningEvidence[];
  unmentioned: string[];
};

type QuoteRange = { start: number; end: number };

export function savedListeningLines(
  solution: { sentenceList?: unknown; positionSentence?: unknown },
  lines: { text: string }[],
) {
  const anchor = resolveSolutionLine(solution, lines);
  const numbers: unknown[] = Array.isArray(solution.sentenceList)
    ? solution.sentenceList
    : [];
  return [
    anchor,
    ...numbers.map((number) =>
      resolveSolutionLine({ sentenceList: [number] }, lines),
    ),
  ].filter((index) => index >= 0);
}

export function savedListeningQuotes(
  explanation: unknown,
  lines: { text: string }[],
  indices: number[],
) {
  const matches = new Map<number, QuoteRange[]>();
  if (!indices.length || typeof explanation !== "string") return matches;
  const text =
    DOMPurify.sanitize(explanation, {
      RETURN_DOM_FRAGMENT: true,
    }).textContent ?? "";
  const phrases = new Set<string>();
  for (const [, curly, straight, parenthetical] of text.matchAll(
    /“([^”]+)”|"([^"]+)"|[（(]([^）)]+)[）)]/g,
  )) {
    const phrase = (curly ?? straight ?? parenthetical).trim();
    if (/^[A-Za-z][\x20-\x7e’–—]*$/.test(phrase)) {
      phrases.add(phrase.toLowerCase());
    }
  }
  const patterns = [...phrases].map(
    (phrase) =>
      new RegExp(
        `(?<![a-z0-9])${phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+")}(?![a-z0-9])`,
        "i",
      ),
  );
  const first = Math.min(...indices);
  const last = Math.max(...indices);
  for (let index = first; index <= last; index++) {
    const quotes = patterns.flatMap((pattern) => {
      const match = pattern.exec(lines[index].text);
      return match
        ? [{ start: match.index, end: match.index + match[0].length }]
        : [];
    });
    const distinct = quotes.filter(
      ({ start, end }) =>
        !quotes.some(
          (other) =>
            other.start <= start &&
            other.end >= end &&
            (other.start < start || other.end > end),
        ),
    );
    if (distinct.length) matches.set(index, distinct);
  }
  return matches;
}

export function TranscriptEvidence({
  text,
  evidence,
  sourceQuotes = [],
}: {
  text: string;
  evidence: ListeningEvidence[];
  sourceQuotes?: QuoteRange[];
}) {
  const ranges = [
    ...evidence.flatMap(({ quotes, kind }) =>
      quotes.flatMap((quote) => {
        const start = text.indexOf(quote);
        return start >= 0 && quote.length > 0
          ? [{ start, end: start + quote.length, kind }]
          : [];
      }),
    ),
    ...sourceQuotes.map((range) => ({ ...range, kind: "source" as const })),
  ];
  if (!ranges.length) return text;
  const edges = [
    ...new Set([
      0,
      text.length,
      ...ranges.flatMap(({ start, end }) => [start, end]),
    ]),
  ].sort((a, b) => a - b);
  return edges.slice(0, -1).map((start, i) => {
    const end = edges[i + 1];
    const matches = ranges.filter(
      (range) => range.start <= start && range.end >= end,
    );
    const content = text.slice(start, end);
    if (!matches.length) return content;
    const kind = matches.some((range) => range.kind === "correct")
      ? "correct"
      : matches[0].kind;
    return (
      <u key={start} className={`exam-evidence-quote ${kind}`}>
        {content}
      </u>
    );
  });
}

import DOMPurify from "dompurify";
import { marked } from "marked";
import type { StudyItem } from "../types";
export function textOf(value: unknown): string {
  if (value == null) return "";
  return String(value)
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
export function mediaUrl(item: StudyItem, source?: string): string {
  if (!source) return "";
  const mapped = item.localMedia?.[source];
  if (mapped) return mapped;
  return source.startsWith("/media/") || source.startsWith("data:audio/")
    ? source
    : "";
}
const STUDY_HTML_POLICY = {
  FORBID_TAGS: [
    "script",
    "style",
    "iframe",
    "object",
    "embed",
    "form",
    "input",
    "button",
    "audio",
    "video",
    "source",
  ],
  FORBID_ATTR: ["style", "srcset"],
  ALLOWED_URI_REGEXP: /^(?:\/(?!\/)|#|data:image\/(?:png|jpeg|webp);base64,)/i,
};

/** Single sanitization policy for all study, exam, and writing prompt HTML. */
export function sanitizeStudyHtml(html: unknown): string {
  return DOMPurify.sanitize(String(html || ""), STUDY_HTML_POLICY);
}

export function RichText({
  html,
  className = "",
}: {
  html: unknown;
  className?: string;
}) {
  return (
    <div
      className={"rich-text " + className}
      dangerouslySetInnerHTML={{
        __html: sanitizeStudyHtml(html),
      }}
    />
  );
}

export function MarkdownText({ text }: { text: string }) {
  return (
    <div
      className="listening-markdown"
      dangerouslySetInnerHTML={{
        __html: DOMPurify.sanitize(
          marked.parse(text, { async: false, breaks: true }),
          {
            ALLOWED_TAGS: [
              "p",
              "strong",
              "em",
              "code",
              "ul",
              "ol",
              "li",
              "br",
              "blockquote",
            ],
            ALLOWED_ATTR: [],
          },
        ),
      }}
    />
  );
}

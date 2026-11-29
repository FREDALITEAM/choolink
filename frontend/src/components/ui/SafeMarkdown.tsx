import type { ReactNode } from "react";

function inline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const pattern = /(\[([^\]]+)\]\(([^)]+)\)|\*\*([^*]+)\*\*|`([^`]+)`|\*([^*]+)\*)/g;
  let start = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = pattern.exec(text))) {
    if (match.index > start) parts.push(text.slice(start, match.index));
    if (match[2] && match[3]) {
      const href = match[3].trim();
      parts.push(
        /^https?:\/\//i.test(href) ? (
          <a
            key={key++}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-navy underline"
          >
            {match[2]}
          </a>
        ) : (
          match[2]
        ),
      );
    } else if (match[4]) {
      parts.push(<strong key={key++}>{match[4]}</strong>);
    } else if (match[5]) {
      parts.push(
        <code key={key++} className="rounded bg-navy-50 px-1 py-0.5 text-[0.9em]">
          {match[5]}
        </code>,
      );
    } else if (match[6]) {
      parts.push(<em key={key++}>{match[6]}</em>);
    }
    start = pattern.lastIndex;
  }
  if (start < text.length) parts.push(text.slice(start));
  return parts;
}

/** Renders the policy's common Markdown blocks without interpreting raw HTML. */
export function SafeMarkdown({ source }: { source: string }) {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let paragraph: string[] = [];
  let list: string[] = [];
  let listType: "ul" | "ol" | null = null;
  let key = 0;

  const flushParagraph = () => {
    if (paragraph.length) {
      blocks.push(
        <p key={key++} className="whitespace-pre-line">
          {inline(paragraph.join("\n"))}
        </p>,
      );
      paragraph = [];
    }
  };
  const flushList = () => {
    if (listType && list.length) {
      const Tag = listType;
      blocks.push(
        <Tag
          key={key++}
          className={`list-inside space-y-1 ${listType === "ol" ? "list-decimal" : "list-disc"}`}
        >
          {list.map((item, index) => (
            <li key={index}>{inline(item)}</li>
          ))}
        </Tag>,
      );
    }
    list = [];
    listType = null;
  };

  lines.forEach((line) => {
    const heading = /^(#{1,4})\s+(.+)$/.exec(line);
    const item = /^\s*(?:[-*+]|\d+[.)])\s+(.+)$/.exec(line);
    if (line.trim() === "") {
      flushParagraph();
      flushList();
    } else if (heading) {
      flushParagraph();
      flushList();
      const level = heading[1].length;
      const Tag = `h${Math.min(level + 1, 5)}` as "h2" | "h3" | "h4" | "h5";
      blocks.push(
        <Tag key={key++} className="pt-2 text-[17px] font-bold text-navy">
          {inline(heading[2])}
        </Tag>,
      );
    } else if (item) {
      flushParagraph();
      const type = /^\s*\d+[.)]\s+/.test(line) ? "ol" : "ul";
      if (listType && listType !== type) flushList();
      listType = type;
      list.push(item[1]);
    } else {
      flushList();
      paragraph.push(line);
    }
  });
  flushParagraph();
  flushList();

  return <div className="flex flex-col gap-3 text-[15px] leading-6 text-ink">{blocks}</div>;
}

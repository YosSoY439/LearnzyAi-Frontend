"use client";

import { Fragment, ReactNode } from "react";
import { cleanLatexMath } from "@/lib/formatMath";

function renderInline(text: string): ReactNode[] {
  // Parse inline `code` before running cleanLatexMath so code braces/symbols/snake_case stay intact.
  const tokens: ReactNode[] = [];
  const codeSplit = text.split(/(`[^`]+?`)/g);
  let key = 0;

  for (const part of codeSplit) {
    if (!part) continue;
    if (part.startsWith("`") && part.endsWith("`") && part.length >= 2) {
      tokens.push(
        <code key={key++} className="break-all rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-[0.9em] text-indigo-800 sm:break-words">
          {part.slice(1, -1)}
        </code>,
      );
      continue;
    }
    const cleaned = cleanLatexMath(part);
    const pattern = /\*\*([^*]+?)\*\*|\*([^*\n]+?)\*/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(cleaned)) !== null) {
      if (match.index > lastIndex) {
        tokens.push(<Fragment key={key++}>{cleaned.slice(lastIndex, match.index)}</Fragment>);
      }
      if (match[1] !== undefined) {
        tokens.push(<strong key={key++} className="font-bold text-slate-900">{match[1]}</strong>);
      } else if (match[2] !== undefined) {
        tokens.push(<em key={key++} className="font-medium text-indigo-800 not-italic">{match[2]}</em>);
      }
      lastIndex = match.index + match[0].length;
    }
    if (lastIndex < cleaned.length) {
      tokens.push(<Fragment key={key++}>{cleaned.slice(lastIndex)}</Fragment>);
    }
  }
  return tokens;
}

function stripOuterBold(text: string): string {
  return text.trim().replace(/^\*\*([^*]+)\*\*$/, "$1").trim();
}

export function RichMarkdown({ content }: { content: string }) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let listItems: Array<{ ordered: boolean; num?: string; text: string }> = [];
  let inCodeBlock = false;
  let codeLines: string[] = [];
  let key = 0;

  const flushCodeBlock = () => {
    if (codeLines.length === 0) return;
    blocks.push(
      <pre key={key++} className="my-2 max-w-full overflow-x-auto rounded-xl border border-slate-200 bg-slate-900 px-3.5 py-2.5 text-xs leading-relaxed text-slate-100 [overflow-wrap:normal]">
        <code className="font-mono">{codeLines.join("\n")}</code>
      </pre>,
    );
    codeLines = [];
  };

  const flushList = () => {
    if (listItems.length === 0) return;
    const isOrdered = listItems[0].ordered;
    if (isOrdered) {
      blocks.push(
        <ol key={key++} className="my-2 space-y-2 pl-1">
          {listItems.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2.5 leading-7 text-slate-700">
              <span className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-[11px] font-bold text-indigo-700">
                {item.num || idx + 1}
              </span>
              <span className="min-w-0 flex-1">{renderInline(item.text)}</span>
            </li>
          ))}
        </ol>,
      );
    } else {
      blocks.push(
        <ul key={key++} className="my-2 space-y-1.5 pl-1">
          {listItems.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2 leading-7 text-slate-700">
              <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-violet-500" />
              <span className="min-w-0 flex-1">{renderInline(item.text)}</span>
            </li>
          ))}
        </ul>,
      );
    }
    listItems = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    if (trimmed.startsWith("```")) {
      flushList();
      if (inCodeBlock) {
        flushCodeBlock();
        inCodeBlock = false;
      } else {
        inCodeBlock = true;
      }
      continue;
    }
    if (inCodeBlock) {
      codeLines.push(rawLine);
      continue;
    }

    if (!trimmed) {
      flushList();
      continue;
    }

    // เส้นคั่น --- หรือ ***
    if (/^[-*_]{3,}$/.test(trimmed)) {
      flushList();
      blocks.push(<hr key={key++} className="my-4 border-indigo-100" />);
      continue;
    }

    // หัวข้อ #, ##, ###, ####
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      flushList();
      const level = headingMatch[1].length;
      const headingText = stripOuterBold(headingMatch[2]);
      const isQuestionHeading = /^ข้อ(?:ที่)?\s*\d+/.test(headingText);

      if (isQuestionHeading) {
        blocks.push(
          <div key={key++} className="mt-5 mb-2 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <span className="h-2 w-2 shrink-0 rounded-full bg-blue-600" />
            <h4 className="min-w-0 flex-1 text-sm font-bold text-slate-900">{renderInline(headingText)}</h4>
          </div>,
        );
      } else if (level <= 2) {
        blocks.push(
          <h3 key={key++} className="mt-4 mb-2 text-base font-extrabold text-indigo-950">
            {renderInline(headingText)}
          </h3>,
        );
      } else {
        blocks.push(
          <h4 key={key++} className="mt-4 mb-1.5 text-sm font-bold text-indigo-900">
            {renderInline(headingText)}
          </h4>,
        );
      }
      continue;
    }

    // รายการลำดับเลข 1. ...
    const orderedMatch = trimmed.match(/^(\d+)[.)]\s+(.+)$/);
    if (orderedMatch) {
      if (listItems.length > 0 && !listItems[0].ordered) flushList();
      listItems.push({ ordered: true, num: orderedMatch[1], text: orderedMatch[2] });
      continue;
    }

    // รายการ Bullet * ... หรือ - ... หรือ • ...
    const bulletMatch = trimmed.match(/^[*\-•]\s+(.+)$/);
    if (bulletMatch) {
      if (listItems.length > 0 && listItems[0].ordered) flushList();
      listItems.push({ ordered: false, text: bulletMatch[1] });
      continue;
    }

    flushList();

    // ข้อความบล็อกอ้างอิง / คำถามชวนคิด (> ...)
    const quoteMatch = trimmed.match(/^>\s+(.+)$/);
    if (quoteMatch) {
      blocks.push(
        <blockquote key={key++} className="my-1.5 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-sm leading-7 text-slate-800">
          {renderInline(quoteMatch[1])}
        </blockquote>,
      );
      continue;
    }

    // ข้อความคำพูดในเครื่องหมายคำพูด "..." (เช่น คำถามปากเปล่าที่ครูใช้ถาม)
    if ((trimmed.startsWith("\"") && trimmed.endsWith("\"")) || (trimmed.startsWith("“") && trimmed.endsWith("”"))) {
      blocks.push(
        <blockquote key={key++} className="my-2 rounded-2xl border-l-4 border-violet-400 bg-violet-50/60 px-4 py-2.5 text-sm leading-7 font-medium text-indigo-950">
          {renderInline(trimmed)}
        </blockquote>,
      );
      continue;
    }

    blocks.push(
      <p key={key++} className="my-1.5 text-sm leading-7 text-slate-700">
        {renderInline(trimmed)}
      </p>,
    );
  }

  flushList();
  flushCodeBlock();

  return <div className="min-w-0 max-w-full space-y-0.5 break-words text-sm [overflow-wrap:anywhere] [&_table]:block [&_table]:max-w-full [&_table]:overflow-x-auto [&_td]:[overflow-wrap:normal] [&_th]:[overflow-wrap:normal]">{blocks}</div>;
}

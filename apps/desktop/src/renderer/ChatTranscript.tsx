import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import rehypeHighlight from "rehype-highlight";
import "highlight.js/styles/github-dark.css";
import { AnswerMarkdown } from "@tomverse/chat-ui";
import type { ExtraProps } from "react-markdown";
import { splitLinkText } from "../link-text";
import { linkViewUrl } from "../web-view-contract";
import { openLink } from "./WebViewer";
import { getModelBrand } from "../../../../lib/modelBranding";
import { getModel } from "../../../../lib/models";
import { splitInlineCode, splitUserMessageSegments } from "../../../../lib/userMessageSegments";
import type { Language } from "../../../../lib/language";
import { en } from "../../../../locales/en";
import { ko } from "../../../../locales/ko";
import { zh } from "../../../../locales/zh";
import { zhHant } from "../../../../locales/zhHant";
import { fr } from "../../../../locales/fr";
import { de } from "../../../../locales/de";
import { es } from "../../../../locales/es";
import { pt } from "../../../../locales/pt";

const locales = { en, ko, zh, "zh-Hant": zhHant, fr, de, es, pt };
const TranscriptLanguage = createContext<Language>("en");
const providerImages = import.meta.glob<string>("../../../../public/model-icons/*.png", {
  eager: true, import: "default", query: "?url&no-inline",
});

function CopyText({ text, code = false, name }: { text(): string; code?: boolean; name?: string }) {
  const copy = locales[useContext(TranscriptLanguage)].chat;
  const [copied, setCopied] = useState(false);
  const reset = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(reset.current), []);
  const label = copied ? copy.responseCopied : name ?? (code ? copy.copyCode : copy.copyResponse);
  return <button className="chat-copy-text" type="button" title={label} aria-label={label} onClick={async () => {
    const value = text();
    if (!value) return;
    try {
      await window.desktop.copyChatText(value);
      clearTimeout(reset.current);
      setCopied(true);
      reset.current = setTimeout(() => setCopied(false), 1500);
    } catch {}
  }}>{copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}</button>;
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const ref = useRef<HTMLPreElement>(null);
  const copy = locales[useContext(TranscriptLanguage)].chat;
  return <div className="chat-code-block">
    <pre ref={ref} tabIndex={0} role="region" aria-label={copy.markdownCodeRegion}>{children}</pre>
    <CopyText code text={() => (ref.current?.textContent ?? "").replace(/\r?\n$/, "")} />
  </div>;
}

type MarkdownLinkProps = { href?: string; children?: ReactNode } & ExtraProps;

function MarkdownLink({ href, children }: MarkdownLinkProps) {
  const target = href ? linkViewUrl(href) : null;
  return target ? <a className="chat-answer-link" href={target.href} title={target.host}
    onClick={(event) => { event.preventDefault(); void openLink(target.href).catch(() => {}); }}>{children}</a> : <span>{children}</span>;
}

const markdownComponents = {
  pre: CodeBlock,
  a: MarkdownLink,
  img: ({ alt }: { alt?: string }) => <span>{alt}</span>,
};

export function ChatMarkdown({ content, language = "en", preserveBareLinkText = false }: {
  content: string; language?: Language; preserveBareLinkText?: boolean;
}) {
  const components = preserveBareLinkText ? {
    ...markdownComponents,
    a: ({ node, href, children }: MarkdownLinkProps) => {
      const start = node?.position?.start.offset;
      const end = node?.position?.end.offset;
      // A bare URL can run into a Korean particle. Explicit Markdown links keep their supplied destination.
      if (typeof children === "string" && start !== undefined && end !== undefined &&
          content.slice(start, end) === children && /^https:\/\//i.test(children)) {
        return <>{splitLinkText(children).map((part, index) => part.url
          ? <MarkdownLink key={index} href={part.url}>{part.text}</MarkdownLink> : part.text)}</>;
      }
      return <MarkdownLink href={href}>{children}</MarkdownLink>;
    },
  } : markdownComponents;
  return <TranscriptLanguage.Provider value={language}>
    <div className="chat-message-markdown">
      <AnswerMarkdown components={components} rehypePlugins={[rehypeHighlight]}>{content}</AnswerMarkdown>
    </div>
  </TranscriptLanguage.Provider>;
}

export function UserMessageContent({ content, language }: { content: string; language: Language }) {
  return <div className="chat-message-markdown chat-user-content">
    {splitUserMessageSegments(content).map((segment, index) => {
      if (segment.kind === "text") {
        return <p key={index}>{splitInlineCode(segment.text).map((part, partIndex) =>
          part.kind === "code" ? <code key={partIndex}>{part.text}</code> : part.text)}</p>;
      }
      const longestRun = (segment.code.match(/`+/g) ?? []).reduce((max, run) => Math.max(max, run.length), 2);
      const fence = "`".repeat(longestRun + 1);
      const block = fence + (segment.language ?? "") + "\n" + segment.code + "\n" + fence;
      return <ChatMarkdown key={index} content={block} language={language} />;
    })}
  </div>;
}

export function AnswerModel({ id, provider }: { id?: string | null; provider?: string | null }) {
  if (!id) return null;
  const model = getModel(id);
  const brand = getModelBrand(model?.provider ?? provider ?? id);
  const image = brand.image ? providerImages["../../../../public" + brand.image] : undefined;
  return <div className="chat-answer-model" data-testid="desktop-chat-answer-model">
    {image ? <img src={image} alt="" width={23} height={23} />
      : <span aria-hidden="true">{brand.mark}</span>}
    <span>{model?.name ?? id}</span>
  </div>;
}

/** A copy button for one message; `label` names what it copies when that is not an answer (a person's own prompt). */
export function CopyAnswer({ content, language, label }: { content: string; language: Language; label?: string }) {
  return <TranscriptLanguage.Provider value={language}>
    <CopyText text={() => content} name={label} />
  </TranscriptLanguage.Provider>;
}

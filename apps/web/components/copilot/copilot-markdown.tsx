"use client";

/**
 * Renderização segura de markdown pt-BR para o corpo principal do Copiloto.
 * Sem rehype-raw: HTML cru é ignorado; rehype-sanitize reforça o allowlist.
 */
import type { Components } from "react-markdown";
import ReactMarkdown from "react-markdown";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import { isExternalHref } from "@/lib/copilot/markdown-links.js";

type Props = {
  content: string;
};

const markdownComponents: Components = {
  h1: ({ children }) => (
    <h1 className="mb-2 text-base font-semibold text-[var(--netops-text)]">{children}</h1>
  ),
  h2: ({ children }) => (
    <h2 className="mb-2 text-sm font-semibold text-[var(--netops-text)]">{children}</h2>
  ),
  h3: ({ children }) => (
    <h3 className="mb-1 text-sm font-medium text-[var(--netops-text)]">{children}</h3>
  ),
  p: ({ children }) => <p className="break-words text-sm text-[var(--netops-text)]">{children}</p>,
  ul: ({ children }) => (
    <ul className="list-disc space-y-1 break-words pl-5 text-sm text-[var(--netops-text)]">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="list-decimal space-y-1 break-words pl-5 text-sm text-[var(--netops-text)]">{children}</ol>
  ),
  li: ({ children }) => <li className="break-words">{children}</li>,
  a: ({ href, children }) => {
    const external = isExternalHref(href);
    return (
      <a
        href={href}
        className="break-words text-[var(--netops-accent-soft)] underline hover:text-[var(--netops-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)]"
        {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      >
        {children}
      </a>
    );
  },
  code: ({ className, children }) => {
    const inline = !className;
    if (inline) {
      return (
        <code className="rounded bg-[var(--netops-card)] px-1 font-mono text-xs text-[var(--netops-text)]">
          {children}
        </code>
      );
    }
    return (
      <code className={`block font-mono text-xs text-[var(--netops-text)] ${className ?? ""}`}>
        {children}
      </code>
    );
  },
  pre: ({ children }) => (
    <pre className="overflow-x-auto rounded bg-[var(--netops-card)] p-2 text-xs">{children}</pre>
  ),
  blockquote: ({ children }) => (
    <blockquote className="border-l-2 border-[var(--netops-border)] pl-3 text-sm text-[var(--netops-muted)]">
      {children}
    </blockquote>
  ),
  strong: ({ children }) => <strong className="font-semibold text-[var(--netops-text)]">{children}</strong>,
  em: ({ children }) => <em className="italic text-[var(--netops-text)]">{children}</em>,
};

export function CopilotMarkdown({ content }: Props) {
  return (
    <div className="copilot-markdown space-y-2 break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeSanitize]}
        components={markdownComponents}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

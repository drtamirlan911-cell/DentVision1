import React, { useEffect, useState } from 'react';
import { Scale } from 'lucide-react';
import { PageHeader } from '@/components/ui/ds/StatCard';
import * as api from '@/utils/api';

export interface LegalDocSection {
  heading: string;
  paragraphs?: string[];
  list?: string[];
}

interface PublishedLegalDocument {
  type: string;
  templateType: string;
  title: string;
  version: string;
  locale: 'ru' | 'kk';
  content: string;
  sha256: string;
  publishedAt: string | null;
}

interface LegalDocLayoutProps {
  title: string;
  updatedAt: string;
  sections: LegalDocSection[];
  consentType?: string;
}

function renderInlineMarkdown(value: string, keyPrefix: string): React.ReactNode[] {
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g;
  return value.split(pattern).filter(Boolean).map((token, index) => {
    const key = `${keyPrefix}-inline-${index}`;
    if (token.startsWith('**') && token.endsWith('**')) {
      return <strong key={key} className="font-semibold text-txt-primary">{token.slice(2, -2)}</strong>;
    }
    if (token.startsWith('`') && token.endsWith('`')) {
      return <code key={key} className="rounded bg-surface-2 px-1 py-0.5">{token.slice(1, -1)}</code>;
    }
    if (token.startsWith('*') && token.endsWith('*')) {
      return <em key={key}>{token.slice(1, -1)}</em>;
    }
    const link = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (link) {
      const href = link[2].trim();
      if (/^(https?:\/\/|\/)/i.test(href)) {
        return <a key={key} href={href} target={href.startsWith('/') ? undefined : '_blank'} rel={href.startsWith('/') ? undefined : 'noopener noreferrer'} className="text-dv-gold underline underline-offset-2">{link[1]}</a>;
      }
    }
    return token;
  });
}

/** Minimal safe Markdown renderer: never interprets raw HTML from legal content. */
function renderLegalMarkdown(markdown: string): React.ReactNode[] {
  const body = markdown.replace(/^---\s*\r?\n[\s\S]*?\r?\n---\s*\r?\n/, '');
  const lines = body.split(/\r?\n/);
  const result: React.ReactNode[] = [];
  let paragraph: string[] = [];
  let list: string[] = [];
  let ordered = false;

  const flushParagraph = () => {
    if (!paragraph.length) return;
    const text = paragraph.join(' ').trim();
    result.push(<p key={`p-${result.length}`} className="text-sm leading-7 text-txt-secondary">{renderInlineMarkdown(text, `p-${result.length}`)}</p>);
    paragraph = [];
  };
  const flushList = () => {
    if (!list.length) return;
    const items = list;
    const isOrdered = ordered;
    const key = `list-${result.length}`;
    const children = items.map((item, index) => <li key={index} className="text-sm leading-7 text-txt-secondary">{renderInlineMarkdown(item, `${key}-${index}`)}</li>);
    result.push(isOrdered
      ? <ol key={key} className="list-decimal space-y-1 pl-6">{children}</ol>
      : <ul key={key} className="list-disc space-y-1 pl-6">{children}</ul>);
    list = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) { flushParagraph(); flushList(); continue; }
    if (/^---+$/.test(line)) { flushParagraph(); flushList(); result.push(<hr key={`hr-${result.length}`} className="border-bdr-subtle" />); continue; }
    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      flushParagraph(); flushList();
      const level = heading[1].length;
      const text = heading[2];
      if (level === 1) result.push(<h1 key={`h-${result.length}`} className="text-xl font-semibold text-txt-primary">{renderInlineMarkdown(text, `h-${result.length}`)}</h1>);
      else if (level === 2) result.push(<h2 key={`h-${result.length}`} className="text-lg font-semibold text-txt-primary">{renderInlineMarkdown(text, `h-${result.length}`)}</h2>);
      else result.push(<h3 key={`h-${result.length}`} className="text-base font-semibold text-txt-primary">{renderInlineMarkdown(text, `h-${result.length}`)}</h3>);
      continue;
    }
    const bullet = line.match(/^[-*]\s+(.+)$/);
    const numbered = line.match(/^\d+[.)]\s+(.+)$/);
    if (bullet || numbered) {
      flushParagraph();
      const nextOrdered = Boolean(numbered);
      if (list.length && ordered !== nextOrdered) flushList();
      ordered = nextOrdered;
      list.push((bullet || numbered)![1]);
      continue;
    }
    flushList();
    paragraph.push(line);
  }
  flushParagraph();
  flushList();
  return result;
}

/**
 * Public legal page. When a complete, legally approved template exists in the
 * Legal Engine, render that exact immutable text; otherwise keep the clearly
 * marked preliminary copy below. A failed lookup never enables acceptance.
 */
export default function LegalDocLayout({ title, updatedAt, sections, consentType }: LegalDocLayoutProps) {
  const [publishedDocument, setPublishedDocument] = useState<PublishedLegalDocument | null>(null);
  const requestedVersion = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('version') || undefined : undefined;

  useEffect(() => {
    let cancelled = false;
    setPublishedDocument(null);
    if (!consentType) return undefined;
    api.getPublishedLegalConsentDocument(consentType, requestedVersion)
      .then((document) => { if (!cancelled) setPublishedDocument(document); })
      .catch(() => { if (!cancelled) setPublishedDocument(null); });
    return () => { cancelled = true; };
  }, [consentType, requestedVersion]);

  return (
    <div className="min-h-screen bg-surface-0 max-w-full overflow-x-hidden">
      <div className="max-w-3xl mx-auto px-4 py-12">
        <PageHeader
          title={title}
          subtitle={publishedDocument
            ? `Опубликованная редакция · версия ${publishedDocument.version} · ${publishedDocument.locale.toUpperCase()}`
            : `Обновлено: ${updatedAt}`}
          icon={<Scale size={20} />}
        />
        {publishedDocument ? (
          <div className="mb-7 rounded-xl border border-dv-gold/30 bg-dv-gold/5 p-4 text-xs leading-6 text-txt-secondary" role="note">
            <strong className="text-txt-primary">Текст из юридического реестра DentVision.</strong>
            <p className="mt-1">SHA-256: <span className="break-all font-mono">{publishedDocument.sha256}</span></p>
          </div>
        ) : (
          <div role="note" className="mb-7 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm leading-6 text-txt-secondary">
            <strong className="text-txt-primary">Предварительная редакция — не утверждена.</strong> Полный текст из Legal Engine ещё не опубликован как проверенная и заполненная редакция. Эта страница не является основанием для принятия согласия или запуска обработки.
          </div>
        )}
        <div className="space-y-5">
          {publishedDocument
            ? renderLegalMarkdown(publishedDocument.content)
            : sections.map((section) => (
              <section key={section.heading} className="space-y-2">
                <h2 className="text-lg font-semibold text-txt-primary">{section.heading}</h2>
                {section.paragraphs?.map((paragraph, index) => (
                  <p key={index} className="text-sm text-txt-secondary leading-relaxed">{paragraph}</p>
                ))}
                {section.list && (
                  <ul className="list-disc pl-5 text-sm text-txt-secondary space-y-1.5">
                    {section.list.map((item, index) => <li key={index}>{item}</li>)}
                  </ul>
                )}
              </section>
            ))}
        </div>
      </div>
    </div>
  );
}

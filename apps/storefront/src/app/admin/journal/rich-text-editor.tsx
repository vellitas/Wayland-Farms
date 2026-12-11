"use client";

import { useEffect, useRef, useState } from "react";
import { marked } from "marked";
import TurndownService from "turndown";

/**
 * Markdown body editor. The post stores/serves HTML (public pages unchanged), but you
 * edit plain Markdown here, which Grammarly round-trips cleanly (copy/paste or its
 * browser extension working right in the field). On load we convert the post's HTML to
 * Markdown; on every edit we convert back to HTML and hand that to the form.
 */
marked.setOptions({ gfm: true, breaks: false });
const td = new TurndownService({ headingStyle: "atx", bulletListMarker: "-", emDelimiter: "*", codeBlockStyle: "fenced" });
const toMd = (html: string) => td.turndown(html || "");
const toHtml = (md: string) => marked.parse(md || "", { async: false }) as string;

export function RichTextEditor({ value, onChange }: { value: string; onChange: (html: string) => void }) {
  const [md, setMd] = useState("");
  const [preview, setPreview] = useState(false);
  const [copied, setCopied] = useState(false);
  const lastHtml = useRef<string | undefined>(undefined);

  const copy = async () => {
    try { await navigator.clipboard.writeText(md); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard blocked */ }
  };

  // Load Markdown from the incoming HTML only when a different post loads (not on our
  // own round-tripped output), so the cursor and text never get reset while editing.
  useEffect(() => {
    if (value !== lastHtml.current) { setMd(toMd(value)); lastHtml.current = value; }
  }, [value]);

  const edit = (next: string) => {
    setMd(next);
    const html = toHtml(next);
    lastHtml.current = html;
    onChange(html);
  };

  return (
    <div className="rounded-lg border border-sand bg-white">
      <div className="flex items-center justify-between border-b border-sand px-2.5 py-1.5 text-xs text-stone">
        <span>Markdown · <code>## Heading</code> · <code>**bold**</code> · <code>- list</code> · <code>[text](/shop)</code> · <code>&gt; quote</code></span>
        <span className="flex items-center gap-1">
          <button type="button" onClick={copy} title="Copy the Markdown to paste into Grammarly"
            className="rounded px-2 py-1 font-medium text-ink hover:bg-sand/60">{copied ? "Copied ✓" : "Copy"}</button>
          <button type="button" onClick={() => setPreview(!preview)}
            className={`rounded px-2 py-1 font-medium ${preview ? "bg-forest text-cream" : "text-ink hover:bg-sand/60"}`}>{preview ? "Edit" : "Preview"}</button>
        </span>
      </div>
      {preview ? (
        <div className="max-h-[30rem] overflow-y-auto px-4 py-3 text-sm leading-relaxed [&_a]:text-moss [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:border-moss [&_blockquote]:pl-3 [&_blockquote]:italic [&_h2]:mt-4 [&_h2]:font-display [&_h2]:text-lg [&_h2]:font-semibold [&_li]:ml-5 [&_li]:list-disc [&_p]:mt-2"
          dangerouslySetInnerHTML={{ __html: toHtml(md) }} />
      ) : (
        <textarea value={md} onChange={(e) => edit(e.target.value)} rows={18} spellCheck
          className="w-full resize-y rounded-b-lg px-3 py-2 text-sm leading-relaxed outline-none" />
      )}
    </div>
  );
}

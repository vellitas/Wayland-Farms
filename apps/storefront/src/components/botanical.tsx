/** Botanical line-art accents — decorative, editorial flourishes. */

export function Sprig({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.3" className={className} aria-hidden>
      <path d="M24 44V12" strokeLinecap="round" />
      <path d="M24 30c-6 0-11-3-12-10 7 0 12 3 12 10Z" />
      <path d="M24 22c6 0 11-3 12-10-7 0-12 3-12 10Z" />
      <path d="M24 15c-5 0-8-2-9-7 6 0 9 2 9 7Z" />
    </svg>
  );
}

/** A thin centered rule with a sprig in the middle — section divider. */
export function BotanicalRule({ className }: { className?: string }) {
  return (
    <div className={`flex items-center justify-center gap-4 ${className ?? ""}`} aria-hidden>
      <span className="h-px w-16 bg-sand" />
      <Sprig className="h-5 w-5 text-sage" />
      <span className="h-px w-16 bg-sand" />
    </div>
  );
}

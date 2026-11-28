export function PolicyPage({
  title,
  eyebrow = "Policies",
  updated,
  children,
}: {
  title: string;
  eyebrow?: string;
  updated?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-16">
      <p className="eyebrow">{eyebrow}</p>
      <h1 className="mt-2 font-display text-4xl font-semibold md:text-5xl">{title}</h1>
      {updated && <p className="mt-3 text-sm text-stone">Last updated {updated}</p>}
      <div className="prose mt-8">{children}</div>
    </div>
  );
}

import { getLatestReport } from "@/lib/competitor";

export const dynamic = "force-dynamic";

export default async function TrendsPage() {
  const report = await getLatestReport();

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold text-forest">Trends</h1>
          <p className="mt-1 max-w-prose text-sm text-stone">
            A monthly market digest: what is selling and trending across the seed world, gaps worth
            sourcing, pricing signals, and seasonal moves. Researched from Amazon best-sellers, leading
            seed companies, and the gardening press.
          </p>
        </div>
        {report && (
          <span className="text-sm text-stone">
            {report.createdAt.toLocaleDateString("en-US", { dateStyle: "medium" })}
          </span>
        )}
      </div>

      <div className="mt-6">
        {!report ? (
          <p className="rounded-xl border border-sand bg-white p-8 text-center text-sm text-stone">
            No digest yet. The watcher runs on the 1st of each month; the first report will appear here.
          </p>
        ) : (
          <article
            className="prose max-w-none rounded-xl border border-sand bg-white p-6"
            dangerouslySetInnerHTML={{ __html: report.html }}
          />
        )}
      </div>
    </div>
  );
}

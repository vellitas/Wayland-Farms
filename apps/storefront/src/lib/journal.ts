/**
 * Journal (blog) content. Fact-based gardening guidance written to be genuinely
 * useful AND citable by AI answer engines, each post carries structured FAQs
 * that become FAQPage schema. The original posts live in this file; posts
 * authored in the admin live in the journal_posts table. The accessors below
 * merge the two, with database posts taking precedence on a slug clash.
 */
import { db, schema, eq, and } from "@wayland/db";

export type JournalPost = {
  slug: string;
  title: string;
  dek: string; // standfirst / excerpt
  date: string; // ISO
  readingMinutes: number;
  category: string;
  bodyHtml: string;
  faqs: { q: string; a: string }[];
};

export const JOURNAL: JournalPost[] = [
  {
    slug: "year-of-the-hot-pepper-2026",
    title: "2026 Is the Year of the Hot Pepper, How to Grow It From Seed",
    dek: "The garden world has crowned 2026 the Year of the Hot Pepper. Here's why chiles are having their moment, and how to grow them well from seed.",
    date: "2026-11-28",
    readingMinutes: 6,
    category: "Peppers",
    bodyHtml: `
<p>Each year the gardening world puts a single crop in the spotlight, and for 2026 that crop is the hot pepper. It's a fitting choice: few plants give a home grower so much character from so little space. A single chile plant can carry dozens of fruits, hold them for weeks, and range in flavor from bright and grassy to smoky, fruity, or ferociously hot.</p>
<p>For a seed house built on rare and heirloom chiles, this is a year worth leaning into, and a good excuse to grow something you can't buy as a transplant. Our <a href="/collections/year-of-the-hot-pepper">2026 hot-pepper collection</a> gathers the varieties our growers reach for most.</p>

<h2>Why grow chiles from seed</h2>
<p>The peppers worth growing are rarely the ones at the garden center. Regional landraces, family heirlooms carried across generations, and the superhots bred by obsessive hobbyists almost never appear as nursery starts. Seed is the only door to them, and starting your own also lets you grow far more plants, and healthier ones, than a tray of transplants ever could.</p>

<h2>Start early: chiles are the tortoises of the seed tray</h2>
<p>Peppers germinate slowly and grow slowly, so they need a long runway indoors. Sow about <strong>8 weeks before your average last spring frost</strong>, earlier still for the superhots, which can take three weeks or more just to sprout.</p>
<ul>
<li><strong>Warmth is everything.</strong> Chile seed germinates best at a soil temperature of 80–85°F. A seedling heat mat makes the difference between a week and a month.</li>
<li><strong>Light, then pot up.</strong> Once sprouted, give seedlings bright light to keep them stocky, and move them to larger pots before they become rootbound.</li>
<li><strong>Harden off.</strong> Over 7–10 days, ease plants into outdoor sun and wind before transplanting, and wait until nights are reliably warm, since cold soil stalls peppers.</li>
</ul>

<h2>Match the pepper to your kitchen and your climate</h2>
<p>"Hot pepper" spans an enormous range. Choose for how you'll cook, and for the season you actually have:</p>
<ul>
<li><strong>Mild &amp; culinary:</strong> shishito, padrón, poblano, and sweet frying types like Jimmy Nardello, quick to the table and forgiving.</li>
<li><strong>Classic heat:</strong> jalapeño, serrano, cayenne, and the fruity habaneros and Scotch bonnets that define Caribbean and Mexican cooking.</li>
<li><strong>Superhot:</strong> ghost (bhut jolokia), fatalii, and the Carolina Reaper, long-season showpieces that need the earliest start and the most patience.</li>
</ul>
<blockquote>Short season? Favor earlier-maturing varieties and start them at the front of your calendar. A little season extension, a cloche, a wall that holds heat, goes a long way with peppers.</blockquote>

<p>Ready to plan? Count backward from your frost date with our <a href="/journal/when-to-start-seeds-indoors">seed-starting guide</a>, then browse the <a href="/collections/year-of-the-hot-pepper">collection</a> and pick your heat.</p>
`,
    faqs: [
      {
        q: "What does \"Year of the Hot Pepper\" mean?",
        a: "Each year the gardening industry spotlights a specific crop to celebrate and encourage growing it. For 2026 that crop is the hot pepper, putting chiles front and center for home gardeners.",
      },
      {
        q: "When should I start hot pepper seeds indoors?",
        a: "Sow hot pepper seeds about 8 weeks before your average last spring frost, and even earlier for superhot varieties, which germinate very slowly. Keep the soil at 80–85°F for best germination.",
      },
      {
        q: "Why are my pepper seeds taking so long to germinate?",
        a: "Peppers need warmth. At cool room temperature they can take weeks or fail entirely; on a heat mat at 80–85°F most sprout within one to two weeks, with superhots sometimes taking three or more.",
      },
      {
        q: "Which hot peppers are easiest for beginners or short seasons?",
        a: "Jalapeño, serrano, shishito, and padrón are productive, fast, and forgiving. For short seasons, favor earlier-maturing varieties and start them at the very front of your seed-starting calendar.",
      },
    ],
  },
  {
    slug: "when-to-start-seeds-indoors",
    title: "When to Start Seeds Indoors: A Zone-by-Zone Guide",
    dek: "The single most useful number in seed starting is your last spring frost date. Here's how to count backward from it for every crop.",
    date: "2026-11-20",
    readingMinutes: 6,
    category: "Seed Starting",
    bodyHtml: `
<p>Starting seeds indoors gives warm-season crops the head start they need in short-season climates, but timing is everything. Start too early and seedlings become leggy and rootbound; too late and you lose weeks of harvest. The method is simple: <strong>count backward from your average last spring frost date.</strong></p>
<h2>Step 1: Find your last frost date</h2>
<p>Your average last spring frost date depends on your location and USDA hardiness zone. As a rough guide: zone 4 falls around mid-May, zone 5 late April to early May, zone 6 mid-to-late April, zone 7 early April, and zones 8–9 in March. Your local extension office publishes a precise date for your ZIP code.</p>
<h2>Step 2: Count backward by crop</h2>
<p>Each crop has a window: the number of weeks before last frost that it should be sown indoors:</p>
<ul>
<li><strong>10–12 weeks before:</strong> onions, leeks, celery.</li>
<li><strong>8 weeks before:</strong> peppers and chiles, eggplant. Chiles in particular germinate slowly and appreciate bottom heat around 80–85°F.</li>
<li><strong>6 weeks before:</strong> tomatoes, basil, and most warm-season herbs.</li>
<li><strong>4 weeks before:</strong> cucumbers, squash, and melons, these grow fast and resent root disturbance, so start them close to transplant time.</li>
</ul>
<h2>Step 3: Harden off before transplanting</h2>
<p>Over 7–10 days, gradually expose seedlings to outdoor conditions before planting them out. Skipping this step is the most common cause of transplant shock.</p>
<blockquote>Rule of thumb: slow-to-germinate, slow-to-grow crops (onions, peppers) get the earliest start; fast, frost-tender crops (squash, cucumbers) go in last.</blockquote>
`,
    faqs: [
      {
        q: "How many weeks before the last frost should I start tomato seeds indoors?",
        a: "Start tomato seeds indoors about 6 weeks before your average last spring frost date. This produces a sturdy transplant without becoming rootbound.",
      },
      {
        q: "Why do pepper and chile seeds need to be started so early?",
        a: "Peppers and chiles germinate slowly and grow slowly, so they need 8 weeks indoors before last frost, ideally with soil warmth of 80–85°F to speed germination.",
      },
      {
        q: "What is the most important factor in seed-starting timing?",
        a: "Your average last spring frost date. Nearly every indoor sowing date is calculated by counting a set number of weeks backward from it.",
      },
    ],
  },
  {
    slug: "heirloom-hybrid-open-pollinated",
    title: "Heirloom, Hybrid, or Open-Pollinated: What the Labels Actually Mean",
    dek: "These three terms describe how a variety reproduces, not whether it's organic or GMO. Here's the real difference and when each matters.",
    date: "2026-11-10",
    readingMinutes: 5,
    category: "Seed Knowledge",
    bodyHtml: `
<p>Seed labels can be confusing because the common terms describe different things. Three of them, open-pollinated, heirloom, and hybrid, all describe <strong>how a variety reproduces and whether it comes true from saved seed.</strong></p>
<h2>Open-pollinated (OP)</h2>
<p>Open-pollinated varieties are pollinated naturally by insects, wind, or self-pollination, and they grow "true to type", seed saved from the plant produces the same variety next year. This makes OP seed ideal for seed savers and for building regionally adapted strains over time.</p>
<h2>Heirloom</h2>
<p>An heirloom is an open-pollinated variety with history, typically passed down for 50 years or more, often with a story attached. Every heirloom is open-pollinated, but not every open-pollinated variety is old enough to be called an heirloom. Heirlooms are prized for flavor and diversity.</p>
<h2>Hybrid (F1)</h2>
<p>A hybrid, labeled F1, is the first-generation cross of two distinct parent lines, bred for specific traits like disease resistance, uniformity, or yield. Hybrids are not GMO, they're made through controlled cross-pollination. The tradeoff: seed saved from an F1 hybrid will not grow true to type, so you buy fresh seed each year.</p>
<h2>What about organic and GMO?</h2>
<p>Those are separate labels. "Organic" describes how the seed crop was grown; "non-GMO" means no genetic engineering was used. An heirloom tomato and an F1 hybrid tomato can both be organic and non-GMO.</p>
`,
    faqs: [
      {
        q: "Is a hybrid seed the same as a GMO?",
        a: "No. A hybrid (F1) is created by cross-pollinating two parent varieties, a natural breeding technique. GMO refers to laboratory genetic engineering, which is not used in home-garden seed.",
      },
      {
        q: "Can I save seeds from heirloom tomatoes?",
        a: "Yes. Heirlooms are open-pollinated, so seed saved from them grows true to type next season, provided they didn't cross-pollinate with a nearby different variety.",
      },
      {
        q: "What is the difference between heirloom and open-pollinated?",
        a: "All heirlooms are open-pollinated, but heirlooms are specifically older varieties (usually 50+ years) with a history. A newer open-pollinated variety is not yet an heirloom.",
      },
    ],
  },
];

export function getPost(slug: string): JournalPost | undefined {
  return JOURNAL.find((p) => p.slug === slug);
}

type JournalRow = typeof schema.journalPosts.$inferSelect;

function fromRow(r: JournalRow): JournalPost {
  return {
    slug: r.slug,
    title: r.title,
    dek: r.dek,
    category: r.category,
    bodyHtml: r.bodyHtml,
    faqs: r.faqs ?? [],
    readingMinutes: r.readingMinutes,
    date: (r.publishedAt ?? r.createdAt).toISOString(),
  };
}

/** All published posts (database + static), newest first. */
export async function getPublishedPosts(): Promise<JournalPost[]> {
  let rows: JournalRow[] = [];
  try {
    rows = await db.select().from(schema.journalPosts).where(eq(schema.journalPosts.status, "published"));
  } catch {
    // If the table is unavailable, fall back to the static posts alone.
  }
  const bySlug = new Map<string, JournalPost>();
  for (const p of JOURNAL) bySlug.set(p.slug, p);
  for (const r of rows) bySlug.set(r.slug, fromRow(r));
  return [...bySlug.values()].sort((a, b) => b.date.localeCompare(a.date));
}

/** A single published post by slug, database first then static. */
export async function getPostBySlug(slug: string): Promise<JournalPost | undefined> {
  try {
    const row = await db.query.journalPosts.findFirst({
      where: and(eq(schema.journalPosts.slug, slug), eq(schema.journalPosts.status, "published")),
    });
    if (row) return fromRow(row);
  } catch {
    // Fall through to static.
  }
  return JOURNAL.find((p) => p.slug === slug);
}

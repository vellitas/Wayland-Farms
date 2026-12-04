"use client";

import { useState } from "react";
import Link from "next/link";
import type { NavGroup } from "@/lib/types";

/** Desktop-only nav row: a "Shop" mega-menu + Journal. */
export function ShopNav({ groups }: { groups: NavGroup[] }) {
  const [open, setOpen] = useState(false);
  return (
    <nav className="hidden border-t border-sand md:block">
      <div className="mx-auto max-w-7xl px-4">
        <ul className="flex items-center gap-6 py-2.5 text-sm font-medium text-ink/80">
          <li
            className="relative"
            onMouseEnter={() => setOpen(true)}
            onMouseLeave={() => setOpen(false)}
          >
            <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex items-center gap-1 transition hover:text-moss">
              Shop <span className="text-xs" aria-hidden>▾</span>
            </button>
            {open && (
              <div className="absolute left-0 top-full z-50 w-[min(92vw,720px)] rounded-b-card border border-sand bg-white p-6 shadow-xl">
                <div className="grid grid-cols-4 gap-x-6 gap-y-4">
                  {groups.map((g) => (
                    <div key={g.title} className={g.title === "Vegetables" ? "row-span-2" : ""}>
                      <p className="eyebrow mb-2">{g.title}</p>
                      <ul className="space-y-1.5">
                        {g.items.map((i) => (
                          <li key={i.slug}>
                            <Link href={`/shop/${i.slug}`} onClick={() => setOpen(false)} className="text-ink/80 transition hover:text-moss">{i.name}</Link>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
                <Link href="/shop" onClick={() => setOpen(false)} className="mt-5 inline-block border-t border-sand pt-4 text-sm font-medium text-moss hover:text-forest">Shop all varieties →</Link>
              </div>
            )}
          </li>
          <li>
            <Link href="/journal" className="font-semibold text-moss transition hover:text-forest">Journal</Link>
          </li>
        </ul>
      </div>
    </nav>
  );
}

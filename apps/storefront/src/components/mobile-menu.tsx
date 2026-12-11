"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { NavGroup } from "@/lib/types";

/** Mobile/tablet hamburger + slide-in drawer (search + grouped categories + links). */
export function MobileMenu({ groups }: { groups: NavGroup[] }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  // Lock background scroll and allow Escape to close while the drawer is open.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener("keydown", onKey); };
  }, [open]);

  return (
    <>
      <button onClick={() => setOpen(true)} aria-label="Open menu" className="-ml-1 shrink-0 p-1 text-2xl leading-none text-forest md:hidden">☰</button>

      {open && (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-ink/40" onClick={close} />
          <div className="absolute inset-y-0 left-0 flex w-80 max-w-[85%] flex-col overflow-y-auto bg-cream p-5 shadow-xl">
            <div className="flex items-center justify-between">
              <span className="font-display text-lg font-semibold text-forest">Menu</span>
              <button onClick={close} aria-label="Close menu" className="p-1 text-xl text-stone">✕</button>
            </div>

            <form action="/search" className="mt-4">
              <input name="q" type="search" placeholder="Search varieties…" className="w-full rounded-full border border-sand bg-white px-4 py-2 text-sm outline-none focus:border-moss" />
            </form>

            <nav className="mt-5 space-y-5">
              {groups.map((g) => (
                <div key={g.title}>
                  <p className="eyebrow">{g.title}</p>
                  <ul className="mt-1.5 space-y-0.5">
                    {g.items.map((i) => (
                      <li key={i.slug}>
                        <Link href={`/shop/${i.slug}`} onClick={close} className="block py-1 text-sm text-ink/80 hover:text-moss">{i.name}</Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </nav>

            <div className="mt-6 space-y-1 border-t border-sand pt-4 text-sm">
              <Link href="/shop" onClick={close} className="block py-1 font-medium text-forest">Shop all</Link>
              <Link href="/journal" onClick={close} className="block py-1 font-medium text-moss">Journal</Link>
              <Link href="/grow-list" onClick={close} className="block py-1 text-ink/80">Grow List</Link>
              <Link href="/account" onClick={close} className="block py-1 text-ink/80">Account</Link>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

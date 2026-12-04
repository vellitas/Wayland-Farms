"use client";

import Link from "next/link";
import { useGrowList } from "@/lib/grow-list/grow-list-context";

export function GrowListLink() {
  const { count, ready } = useGrowList();
  return (
    <Link href="/grow-list" className="relative shrink-0 text-sm font-medium text-forest hover:text-moss" aria-label="Grow List">
      <span aria-hidden>♥</span><span className="hidden sm:inline"> Grow List</span>
      {ready && count > 0 && (
        <span className="ml-1 inline-flex min-w-5 items-center justify-center rounded-full bg-moss px-1.5 text-xs font-semibold text-cream">{count}</span>
      )}
    </Link>
  );
}

"use client";

import { useEffect, useState } from "react";

// A rotating set of iconic chile + tomato photos for the home hero. Plain CSS
// background images (not next/image), so they're delivered straight from the
// Supabase CDN and never touch the image optimizer. Swap/reorder freely.
const IMAGES = [
  "https://bniyrghidaieoeuzzprv.supabase.co/storage/v1/object/public/product-images/images/44871590/2652638300.jpg", // Carolina Reaper
  "https://bniyrghidaieoeuzzprv.supabase.co/storage/v1/object/public/product-images/images/44871590/4726110878.jpg", // Cherokee Purple tomato
  "https://bniyrghidaieoeuzzprv.supabase.co/storage/v1/object/public/product-images/images/44871590/2652632620.jpg", // Jimmy Nardello
  "https://bniyrghidaieoeuzzprv.supabase.co/storage/v1/object/public/product-images/images/44871590/2652624590.jpg", // Pink Brandywine tomato
  "https://bniyrghidaieoeuzzprv.supabase.co/storage/v1/object/public/product-images/images/44871590/2652631120.jpg", // Fish Pepper
];

export function HeroCarousel() {
  const [active, setActive] = useState(0);

  useEffect(() => {
    const t = setInterval(() => setActive((i) => (i + 1) % IMAGES.length), 5000);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="relative aspect-[4/5] overflow-hidden rounded-card shadow-2xl shadow-forest/15 ring-1 ring-forest/10">
      {IMAGES.map((src, i) => (
        <div
          key={src}
          aria-hidden
          className={`absolute inset-0 bg-cover bg-center transition-opacity duration-1000 ease-in-out ${i === active ? "opacity-100" : "opacity-0"}`}
          style={{ backgroundImage: `url('${src}')` }}
        />
      ))}
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";

/** Cross-fading hero image rotator. Images are raw URLs (optimizer is bypassed). */
export function HeroCarousel({ images }: { images: string[] }) {
  const pics = images.filter(Boolean);
  const [i, setI] = useState(0);

  useEffect(() => {
    if (pics.length < 2) return;
    const id = setInterval(() => setI((n) => (n + 1) % pics.length), 5000);
    return () => clearInterval(id);
  }, [pics.length]);

  if (pics.length === 0) return <div className="aspect-[4/5] rounded-card bg-sand" />;

  return (
    <div className="relative aspect-[4/5] overflow-hidden rounded-card shadow-2xl shadow-forest/15 ring-1 ring-forest/10">
      {pics.map((src, n) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={src}
          src={src}
          alt=""
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-1000 ${n === i ? "opacity-100" : "opacity-0"}`}
        />
      ))}
      {pics.length > 1 && (
        <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 gap-1.5">
          {pics.map((_, n) => (
            <span key={n} className={`h-1.5 w-1.5 rounded-full ${n === i ? "bg-cream" : "bg-cream/40"}`} />
          ))}
        </div>
      )}
    </div>
  );
}

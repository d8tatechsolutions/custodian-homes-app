"use client";

import { useState } from "react";
import { useT } from "@/lib/i18n/client";

/** Main photo with a strip of thumbnails (uploaded listing photos). */
export function PhotoGallery({ photos, alt }: { photos: string[]; alt: string }) {
  const t = useT();
  const [index, setIndex] = useState(0);
  return (
    <>
      <div className="overflow-hidden rounded-2xl border border-border bg-muted">
        {photos[index] ? (
          // biome-ignore lint/performance/noImgElement: uploaded photos from the upload CDN
          <img src={photos[index]} alt={alt} className="aspect-[16/10] w-full object-cover" />
        ) : (
          <div className="aspect-[16/10] w-full" />
        )}
      </div>
      {photos.length > 1 ? (
        <ul className="grid grid-cols-5 gap-2 sm:grid-cols-8">
          {photos.map((p, i) => (
            <li key={p}>
              <button
                type="button"
                onClick={() => setIndex(i)}
                aria-label={t("Photo {n}", { n: i + 1 })}
                aria-current={i === index}
                className={`block aspect-square w-full overflow-hidden rounded-lg border-2 ${i === index ? "border-primary" : "border-transparent"}`}
              >
                {/* biome-ignore lint/performance/noImgElement: thumbnails */}
                <img src={p} alt="" className="h-full w-full object-cover" loading="lazy" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

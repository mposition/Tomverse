"use client";

import Image from "next/image";
import type { MouseEvent } from "react";
import type { Language } from "@/lib/language";
import { androidGooglePlayIntent, googlePlayListing } from "@/lib/marketingPublicLinks";
import { marketingDestinationsCopy } from "@/locales/marketingDestinations";

export function GooglePlayBadge({ lang }: { lang: Language }) {
  const href = googlePlayListing(lang);

  function openPlayStore(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

    const intent = androidGooglePlayIntent(navigator.userAgent, lang);
    if (intent) {
      event.preventDefault();
      window.location.assign(intent);
    }
  }

  return (
    <a
      href={href}
      onClick={openPlayStore}
      className="relative block h-[56px] w-[145px] max-w-full shrink-0 overflow-hidden rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-400"
    >
      <Image
        src={`/marketing/store-and-social/google-play-${lang.toLowerCase()}.png`}
        alt={marketingDestinationsCopy[lang].googlePlay}
        width={646}
        height={250}
        unoptimized
        loading="eager"
        // The English artwork has additional transparent padding.
        className={lang === "en"
          ? "pointer-events-none absolute left-1/2 top-1/2 h-auto w-[114.5%] max-w-none -translate-x-1/2 -translate-y-1/2"
          : "pointer-events-none absolute inset-0 size-full object-contain"}
      />
    </a>
  );
}

import Image from "next/image";
import type { Language } from "@/lib/language";
import { marketingSocialLinks } from "@/lib/marketingPublicLinks";
import { marketingDestinationsCopy } from "@/locales/marketingDestinations";

export function MarketingSocialLinks({ lang }: { lang: Language }) {
  const links = marketingSocialLinks(lang);
  if (links.length === 0) return null;

  const label = marketingDestinationsCopy[lang].social;
  return (
    <nav aria-label={label} className="flex min-w-0 max-w-full flex-col gap-2">
      <h2 className="text-[13px] font-bold leading-[19px] text-zinc-100">{label}</h2>
      <ul className="flex flex-wrap gap-1.5">
        {links.map(({ platform, label, href, hrefLang }) => (
          <li key={platform}>
            <a
              href={href}
              hrefLang={hrefLang}
              aria-label={label}
              className="inline-flex size-11 items-center justify-center rounded-lg border border-[#31343f] bg-[#1c1e25] transition hover:bg-[#272a33] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-400"
            >
              <Image src={`/marketing/store-and-social/${platform}.svg`} alt="" width={19} height={19} unoptimized />
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

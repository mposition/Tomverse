import type { Language } from "@/lib/language";
import { SITE_ORIGIN, localizedPath } from "@/lib/seo";
import { pricingPageContent } from "@/components/marketing/v2/pricing/pricingPageContent";

/**
 * AMUX-PUBLIC-005, implementing the AMUX-PUBLIC-003 decision (option C): the
 * site-wide JSON-LD names the Free, Pro and Max offers without prices. No paid
 * price figure enters static structured data, because none has a verified
 * `stored` source, and even the previous Free `price: "0"` / `USD` pair went
 * out with them. Everything here is a build-time constant, so the static
 * render and the CSP hash collection in lib/staticMarketingCsp.ts are
 * unchanged, and no request-time value or nonce is involved.
 *
 * The Free offer's description repeats the pricing page's own wording: the
 * last sentence of `points.items[0][1]` followed by the last sentence of
 * `points.items[1][1]`, in the page's language.
 */
const lastSentence = (text: string) =>
  (text.match(/[^.!?。！？]*[.!?。！？]?\s*$/)?.[0] ?? text).trim();

export const freePlanOfferDescription = (locale: Language) => {
  const items = pricingPageContent[locale].points.items;
  const first = lastSentence(items[0][1]);
  const second = lastSentence(items[1][1]);
  // CJK sentences need no space after the full stop.
  return first + (/[。！？]$/.test(first) ? "" : " ") + second;
};

/** `/pricing` is unprefixed in English; localized pages use their locale path. */
export const pricingOfferUrl = (locale: Language) =>
  locale === "en"
    ? `${SITE_ORIGIN}/pricing`
    : `${SITE_ORIGIN}${localizedPath(locale, "/pricing")}`;

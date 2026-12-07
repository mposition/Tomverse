import { AppToastViewport } from "@/components/AppToastViewport";
import { MarketingProviders } from "@/components/marketing/MarketingProviders";
import { MarketingChatAvailabilityProvider } from "@/components/marketing/MarketingChatAvailability";
import { PUBLIC_GUEST_CHAT_TRIAL_AVAILABLE } from "@/lib/landingWorkspaceEntry";
import { StructuredData } from "@/components/seo/StructuredData";
import { freePlanOfferDescription, pricingOfferUrl } from "@/components/marketing/marketingStructuredData";
import { SITE_NAME, SITE_ORIGIN } from "@/lib/seo";
import type { Language } from "@/lib/language";

const configuredMeasurementId = process.env.GA4_MEASUREMENT_ID?.trim();
const measurementId =
  configuredMeasurementId && /^G-[A-Z0-9]+$/.test(configuredMeasurementId)
    ? configuredMeasurementId
    : null;

/**
 * The chrome every marketing page carries: the organisation / application
 * structured data, and the marketing provider stack.
 *
 * RECON-I18N-001. This used to live directly in
 * `app/(site)/(marketing)/layout.tsx`.
 * The localized routes moved out of that group so they could have their own
 * root layout (see components/DocumentShell.tsx), and they need the same
 * chrome -- so it is a component now instead of being copied into the second
 * layout, where the structured-data graph or the GA4 gate could have drifted
 * between the English and localized pages without anything noticing.
 */
export function MarketingShell({
  children,
  initialLang,
  forceInitialLang,
  nonce,
  structuredDataLocale,
}: Readonly<{
  children: React.ReactNode;
  initialLang?: Language;
  forceInitialLang?: boolean;
  nonce?: string | null;
  /**
   * Language of a statically prerendered localized page, used for the
   * JSON-LD offer URLs and the Free offer's description. Left unset on
   * request-time routes (public guides): the brief for AMUX-PUBLIC-005 keeps
   * request-time values out of the structured data, so those pages carry the
   * English graph.
   */
  structuredDataLocale?: Language;
}>) {
  const jsonLdLocale = structuredDataLocale ?? "en";
  const offerUrl = pricingOfferUrl(jsonLdLocale);
  return (
    <>
      <StructuredData
        nonce={nonce}
        data={{
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "Organization",
              "@id": `${SITE_ORIGIN}/#organization`,
              name: SITE_NAME,
              url: SITE_ORIGIN,
              logo: `${SITE_ORIGIN}/tomverse-logo.png`,
            },
            {
              "@type": "SoftwareApplication",
              "@id": `${SITE_ORIGIN}/#software-application`,
              name: SITE_NAME,
              url: SITE_ORIGIN,
              description:
                "Use multiple AI models in one workspace. Tomverse Chat helps with model selection and everyday questions, while Tomverse Review compares different answers and perspectives.",
              applicationCategory: "BusinessApplication",
              applicationSubCategory: "Artificial intelligence workspace",
              operatingSystem: "Any modern web browser",
              isAccessibleForFree: true,
              publisher: { "@id": `${SITE_ORIGIN}/#organization` },
              // AMUX-PUBLIC-005 (AMUX-PUBLIC-003, option C): one price-less
              // Offer per plan, each pointing at the pricing page. A single
              // USD 0 Offer could not describe the free/paid range, and no
              // paid price has a verified stored source for static output.
              offers: [
                {
                  "@type": "Offer",
                  name: "Free",
                  url: offerUrl,
                  description: freePlanOfferDescription(jsonLdLocale),
                },
                { "@type": "Offer", name: "Pro", url: offerUrl },
                { "@type": "Offer", name: "Max", url: offerUrl },
              ],
            },
          ],
        }}
      />
      <MarketingProviders measurementId={measurementId} initialLang={initialLang} forceInitialLang={forceInitialLang} nonce={nonce}>
        <MarketingChatAvailabilityProvider guestTrialAvailable={PUBLIC_GUEST_CHAT_TRIAL_AVAILABLE}>
        {/* V2 public-site palette scope; see [data-tv-site] in app/globals.css. */}
        <div data-tv-site="" className="contents">{children}</div>
        {/*
          UX-006. Inside the providers, because the viewport reads its dismiss
          label from LanguageProvider. Marketing, the admin console and the chat
          shell never render together, so an event is still announced exactly
          once.
        */}
        <AppToastViewport />
        </MarketingChatAvailabilityProvider>
      </MarketingProviders>
    </>
  );
}

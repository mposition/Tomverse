import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import React from "react";

const mod = (path) => pathToFileURL(resolve(import.meta.dirname, "../..", path)).href;
globalThis.React = React;

mock.module(mod("components/AppToastViewport.tsx"), {
  namedExports: { AppToastViewport: () => null },
});
mock.module(mod("components/marketing/MarketingProviders.tsx"), {
  namedExports: { MarketingProviders: () => null },
});
mock.module(mod("components/marketing/MarketingChatAvailability.tsx"), {
  namedExports: { MarketingChatAvailabilityProvider: () => null },
});

const { StructuredData } = await import(mod("components/seo/StructuredData.tsx"));
const { MarketingShell } = await import(mod("components/marketing/MarketingShell.tsx"));
const { pricingPageContent } = await import(mod("components/marketing/v2/pricing/pricingPageContent.ts"));
const { freePlanOfferDescription, pricingOfferUrl } = await import(mod("components/marketing/marketingStructuredData.ts"));
const { SEO_LOCALES } = await import(mod("lib/seo.ts"));

test.after(() => { delete globalThis.React; });

const findElement = (element, type) => {
  if (!React.isValidElement(element)) return null;
  if (element.type === type) return element;
  for (const child of React.Children.toArray(element.props.children)) {
    const found = findElement(child, type);
    if (found) return found;
  }
  return null;
};

const graphFor = (props) => {
  const shell = MarketingShell({ children: null, ...props });
  const structuredData = findElement(shell, StructuredData);
  assert.ok(structuredData, "MarketingShell renders the StructuredData script");
  return structuredData.props.data;
};

const lastSentence = (text) => (text.match(/[^.!?。！？]*[.!?。！？]?\s*$/)?.[0] ?? text).trim();

// AMUX-PUBLIC-005. Guards the AMUX-PUBLIC-003 decision (option C): the graph
// carries one price-less Offer per plan instead of the single USD 0 Offer.
test("the default graph is the AMUX-PUBLIC-003 example with the existing description kept", () => {
  assert.deepEqual(graphFor({}), {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": "https://tomverse.app/#organization",
        name: "Tomverse",
        url: "https://tomverse.app",
        logo: "https://tomverse.app/tomverse-logo.png",
      },
      {
        "@type": "SoftwareApplication",
        "@id": "https://tomverse.app/#software-application",
        name: "Tomverse",
        url: "https://tomverse.app",
        description:
          "Use multiple AI models in one workspace. Tomverse Chat helps with model selection and everyday questions, while Tomverse Review compares different answers and perspectives.",
        applicationCategory: "BusinessApplication",
        applicationSubCategory: "Artificial intelligence workspace",
        operatingSystem: "Any modern web browser",
        isAccessibleForFree: true,
        publisher: { "@id": "https://tomverse.app/#organization" },
        offers: [
          {
            "@type": "Offer",
            name: "Free",
            url: "https://tomverse.app/pricing",
            description:
              "Free includes selected models only, with a monthly usage limit on higher-cost models. The measure is your monthly credits, and each plan shows its daily limit.",
          },
          { "@type": "Offer", name: "Pro", url: "https://tomverse.app/pricing" },
          { "@type": "Offer", name: "Max", url: "https://tomverse.app/pricing" },
        ],
      },
    ],
  });
});

test("every locale gets its own pricing URL and pricing-page wording, and no price anywhere", () => {
  for (const locale of SEO_LOCALES) {
    const graph = graphFor({ structuredDataLocale: locale });
    const application = graph["@graph"][1];
    const expectedUrl = locale === "en"
      ? "https://tomverse.app/pricing"
      : `https://tomverse.app/${locale}/pricing`;
    assert.deepEqual(application.offers.map((offer) => offer.name), ["Free", "Pro", "Max"]);
    for (const offer of application.offers) {
      assert.equal(offer.url, expectedUrl);
      assert.equal("price" in offer, false, `${locale} ${offer.name} carries no price`);
      assert.equal("priceCurrency" in offer, false, `${locale} ${offer.name} carries no currency`);
    }
    const items = pricingPageContent[locale].points.items;
    const expectedDescription = [lastSentence(items[0][1]), lastSentence(items[1][1])]
      .join(/[。！？]$/.test(lastSentence(items[0][1])) ? "" : " ");
    assert.equal(application.offers[0].description, expectedDescription);
    assert.ok(!/\d/.test(JSON.stringify(application.offers)), "offers state no figures");
  }
});

test("helper output matches the graph wiring", () => {
  for (const locale of SEO_LOCALES) {
    assert.equal(pricingOfferUrl(locale), locale === "en"
      ? "https://tomverse.app/pricing"
      : `https://tomverse.app/${locale}/pricing`);
    assert.equal(typeof freePlanOfferDescription(locale), "string");
  }
});

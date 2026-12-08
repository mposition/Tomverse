import assert from "node:assert/strict";
import test, { before, mock } from "node:test";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { servedRawTextElements } from "@/tests/support/servedRawTextElements";

const mod = (path: string) => pathToFileURL(resolve(import.meta.dirname, "../..", path)).href;
globalThis.React = React;

mock.module(mod("lib/landingWorkspaceEntry.ts"), {
  namedExports: { PUBLIC_GUEST_CHAT_TRIAL_AVAILABLE: true },
});
mock.module(mod("components/AppToastViewport.tsx"), {
  namedExports: { AppToastViewport: () => null },
});
mock.module(mod("components/marketing/MarketingProviders.tsx"), {
  namedExports: { MarketingProviders: ({ children }: { children: React.ReactNode }) => children },
});
mock.module(mod("components/marketing/MarketingChatAvailability.tsx"), {
  namedExports: { MarketingChatAvailabilityProvider: ({ children }: { children: React.ReactNode }) => children },
});

let MarketingShell: typeof import("@/components/marketing/MarketingShell").MarketingShell;
let SEO_LOCALES: typeof import("@/lib/seo").SEO_LOCALES;

before(async () => {
  ({ MarketingShell } = await import("@/components/marketing/MarketingShell"));
  ({ SEO_LOCALES } = await import("@/lib/seo"));
});

test.after(() => { Reflect.deleteProperty(globalThis, "React"); });

const renderGraph = (props: { structuredDataLocale?: (typeof SEO_LOCALES)[number] } = {}) => {
  const html = renderToStaticMarkup(
    <MarketingShell {...props}><main>Pricing</main></MarketingShell>,
  );
  assert.doesNotMatch(html, /\bnonce=/, "static marketing markup has no CSP nonce");
  const scripts = servedRawTextElements(html).filter((element) =>
    element.tag === "script" && element.attributes.type === "application/ld+json"
  );
  assert.equal(scripts.length, 1, "MarketingShell renders one JSON-LD script");
  return JSON.parse(scripts[0].body);
};

test("MarketingShell static JSON-LD describes Free, Pro and Max without invented prices", () => {
  const graph = renderGraph();
  const application = graph["@graph"].find((entry: { "@type": string }) => entry["@type"] === "SoftwareApplication");
  assert.ok(application);
  assert.equal(application.isAccessibleForFree, true);
  assert.deepEqual(application.offers.map((offer: { name: string }) => offer.name), ["Free", "Pro", "Max"]);

  const [free, pro, max] = application.offers;
  assert.match(free.description, /Free includes selected models only/);
  assert.match(free.description, /monthly usage limit on higher-cost models/);
  for (const offer of application.offers) {
    assert.equal(offer["@type"], "Offer");
    assert.equal(offer.url, "https://tomverse.app/pricing");
    assert.equal(Object.hasOwn(offer, "price"), false);
    assert.equal(Object.hasOwn(offer, "priceCurrency"), false);
  }
  assert.equal(pro.description, undefined);
  assert.equal(max.description, undefined);
  assert.doesNotMatch(JSON.stringify(application.offers), /\d/);
});

test("both pricing route shell variants render the same JSON-LD graph", () => {
  const rootPricingGraph = renderGraph();
  assert.deepEqual(renderGraph({ structuredDataLocale: "en" }), rootPricingGraph);

  for (const locale of SEO_LOCALES) {
    const localizedGraph = renderGraph({ structuredDataLocale: locale });
    const application = localizedGraph["@graph"].find((entry: { "@type": string }) => entry["@type"] === "SoftwareApplication");
    const expectedUrl = locale === "en"
      ? "https://tomverse.app/pricing"
      : `https://tomverse.app/${locale}/pricing`;
    assert.ok(application.offers.every((offer: { url: string }) => offer.url === expectedUrl));
  }
});

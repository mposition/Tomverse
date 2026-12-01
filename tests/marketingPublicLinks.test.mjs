import assert from "node:assert/strict";
import test from "node:test";
import { SUPPORTED_LANGUAGES } from "../lib/language.ts";
import { androidGooglePlayIntent, googlePlayListing, marketingSocialLinks } from "../lib/marketingPublicLinks.ts";

const androidChrome = "Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 Chrome/146.0.0.0 Mobile Safari/537.36";

test("Google Play listings use the page language and the production Android package", () => {
  const expected = { en: "en", ko: "ko", zh: "zh-CN", "zh-Hant": "zh-TW", fr: "fr", de: "de", es: "es", pt: "pt-BR" };
  for (const lang of SUPPORTED_LANGUAGES) {
    const url = new URL(googlePlayListing(lang));
    assert.equal(url.origin + url.pathname, "https://play.google.com/store/apps/details");
    assert.equal(url.searchParams.get("id"), "app.tomverse.shell");
    assert.equal(url.searchParams.get("hl"), expected[lang]);
  }
});

test("Android Chrome targets the Play Store app with the same-language web fallback", () => {
  const href = androidGooglePlayIntent(androidChrome, "zh-Hant");
  const [destination, action] = href.split("#Intent;");
  assert.equal(destination, "intent://details?id=app.tomverse.shell&hl=zh-TW");
  assert.deepEqual(action.split(";"), [
    "scheme=market",
    "package=com.android.vending",
    `S.browser_fallback_url=${encodeURIComponent(googlePlayListing("zh-Hant"))}`,
    "end",
  ]);
});

test("desktop, iOS, and Android WebView keep the ordinary store link", () => {
  for (const agent of [
    "Mozilla/5.0 (Windows NT 10.0) Chrome/146.0.0.0",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) CriOS/146.0.0.0",
    "Mozilla/5.0 (Linux; Android 16; Pixel 9; wv) Chrome/146.0.0.0",
    "Mozilla/5.0 (Android 16; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0",
  ]) {
    assert.equal(androidGooglePlayIntent(agent, "ko"), null);
  }
});

test("social fallback is selected independently for each platform", () => {
  const profiles = {
    youtube: {
      en: "https://www.youtube.com/@example-en",
      ko: "https://www.youtube.com/@example-ko",
    },
    linkedin: { en: "https://www.linkedin.com/company/example/" },
    threads: { "zh-Hant": "https://www.threads.com/@example.zh" },
  };
  const destinations = (lang) => marketingSocialLinks(lang, profiles)
    .map(({ platform, href, hrefLang }) => [platform, hrefLang, href]);

  assert.deepEqual(destinations("ko"), [
    ["youtube", "ko", profiles.youtube.ko],
    ["linkedin", "en", profiles.linkedin.en],
  ]);
  assert.deepEqual(destinations("zh-Hant"), [
    ["youtube", "en", profiles.youtube.en],
    ["linkedin", "en", profiles.linkedin.en],
    ["threads", "zh-Hant", profiles.threads["zh-Hant"]],
  ]);
  assert.deepEqual(destinations("zh"), [
    ["youtube", "en", profiles.youtube.en],
    ["linkedin", "en", profiles.linkedin.en],
  ]);
});

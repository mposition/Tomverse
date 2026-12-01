import type { Language } from "@/lib/language";

const ANDROID_APPLICATION_ID = "app.tomverse.shell";
const googlePlayLanguages = {
  en: "en",
  ko: "ko",
  zh: "zh-CN",
  "zh-Hant": "zh-TW",
  fr: "fr",
  de: "de",
  es: "es",
  pt: "pt-BR",
} satisfies Record<Language, string>;

export function googlePlayListing(lang: Language) {
  return `https://play.google.com/store/apps/details?id=${ANDROID_APPLICATION_ID}&hl=${googlePlayLanguages[lang]}`;
}

export function androidGooglePlayIntent(userAgent: string, lang: Language) {
  if (!/\bAndroid\b/.test(userAgent) || !/\b(?:Chrome|Chromium)\//.test(userAgent) || /\bwv\b/.test(userAgent)) {
    return null;
  }
  const listing = googlePlayListing(lang);
  const query = new URL(listing).search;
  return `intent://details${query}#Intent;scheme=market;package=com.android.vending;S.browser_fallback_url=${encodeURIComponent(listing)};end`;
}

const socialPlatforms = {
  youtube: "YouTube",
  instagram: "Instagram",
  linkedin: "LinkedIn",
  x: "X",
  facebook: "Facebook",
  threads: "Threads",
  tiktok: "TikTok",
} as const;

type SocialPlatform = keyof typeof socialPlatforms;
type LocalizedProfiles = Readonly<Partial<Record<Language, string>>>;
type MarketingSocialProfiles = Readonly<Partial<Record<SocialPlatform, LocalizedProfiles>>>;

const linkedinProfile = "https://www.linkedin.com/company/tomverse/";
const officialProfiles: MarketingSocialProfiles = {
  linkedin: { en: linkedinProfile, ko: linkedinProfile },
  facebook: {
    en: "https://www.facebook.com/profile.php?id=1212890198581882",
    "zh-Hant": "https://www.facebook.com/profile.php?id=1488749900981764",
  },
  threads: { "zh-Hant": "https://www.threads.com/@tomverse.zh" },
};

export function marketingSocialLinks(lang: Language, profiles = officialProfiles) {
  return (Object.keys(socialPlatforms) as SocialPlatform[]).flatMap((platform) => {
    const urls = profiles[platform];
    const hrefLang = urls?.[lang] ? lang : "en";
    const href = urls?.[hrefLang];
    return href ? [{ platform, label: socialPlatforms[platform], href, hrefLang }] : [];
  });
}

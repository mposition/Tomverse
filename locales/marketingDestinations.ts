import type { Language } from "@/lib/language";

export const marketingDestinationsCopy = {
  en: {
    android: "Android now available",
    availability: "Android available · iOS coming soon",
    googlePlay: "Get Tomverse on Google Play",
    social: "Follow Tomverse",
  },
  ko: {
    android: "Android 출시",
    availability: "Android 출시 · iOS 곧 출시",
    googlePlay: "Google Play에서 Tomverse 다운로드",
    social: "Tomverse 소식",
  },
  zh: {
    android: "Android 现已上线",
    availability: "Android 已上线 · iOS 即将推出",
    googlePlay: "在 Google Play 下载 Tomverse",
    social: "关注 Tomverse",
  },
  "zh-Hant": {
    android: "Android 現已推出",
    availability: "Android 已推出 · iOS 即將推出",
    googlePlay: "在 Google Play 下載 Tomverse",
    social: "追蹤 Tomverse",
  },
  fr: {
    android: "Disponible sur Android",
    availability: "Disponible sur Android · bientôt sur iOS",
    googlePlay: "Télécharger Tomverse sur Google Play",
    social: "Suivre Tomverse",
  },
  de: {
    android: "Jetzt für Android verfügbar",
    availability: "Für Android verfügbar · iOS in Kürze",
    googlePlay: "Tomverse bei Google Play herunterladen",
    social: "Tomverse folgen",
  },
  es: {
    android: "Ya disponible en Android",
    availability: "Disponible en Android · próximamente en iOS",
    googlePlay: "Descargar Tomverse en Google Play",
    social: "Sigue a Tomverse",
  },
  pt: {
    android: "Já disponível para Android",
    availability: "Disponível para Android · em breve no iOS",
    googlePlay: "Baixar o Tomverse no Google Play",
    social: "Siga a Tomverse",
  },
} satisfies Record<Language, { android: string; availability: string; googlePlay: string; social: string }>;

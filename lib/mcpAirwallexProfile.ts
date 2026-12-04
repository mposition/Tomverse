import type { Language } from "./language";

type AirwallexEnvironment = "sandbox" | "production";

const environments = new Map<string, AirwallexEnvironment>([
  ["https://mcp.sandbox.airwallex.com", "sandbox"],
  ["https://mcp.airwallex.com", "production"],
]);

const environmentLabels: Record<Language, Record<AirwallexEnvironment, string>> = {
  en: { sandbox: "Test environment", production: "Production environment" },
  ko: { sandbox: "테스트 환경", production: "운영 환경" },
  zh: { sandbox: "测试环境", production: "生产环境" },
  "zh-Hant": { sandbox: "測試環境", production: "正式環境" },
  fr: { sandbox: "Environnement de test", production: "Environnement de production" },
  de: { sandbox: "Testumgebung", production: "Produktionsumgebung" },
  es: { sandbox: "Entorno de pruebas", production: "Entorno de producción" },
  pt: { sandbox: "Ambiente de teste", production: "Ambiente de produção" },
};

type Server = { id: string; name: string; origin: string; custom?: boolean };

/** Display names only, based on the origin the connector inventory actually reports. */
export function withAirwallexDisplayNames<S extends Server>(servers: readonly S[], language: Language): S[] {
  return servers.map(server => {
    if (server.custom || (server.id !== "airwallex" && server.id !== "airwallex-2")) return server;
    const environment = environments.get(server.origin);
    return environment ? { ...server, name: `Airwallex · ${environmentLabels[language][environment]}` } : server;
  });
}

import type { Language } from "./language";

const profiles = {
  v1: { id: "atlassian", name: "Atlassian MCP v1", endpoint: "https://mcp.atlassian.com/v1/mcp/authv2" },
  v2: { id: "atlassian-2", name: "Atlassian MCP v2", endpoint: "https://mcp.atlassian.com/v2/mcp" },
} as const;

export const ATLASSIAN_MCP_VERSIONS = ["v1", "v2"] as const;
export type AtlassianMcpVersion = (typeof ATLASSIAN_MCP_VERSIONS)[number];

const descriptions: Record<Language, Record<AtlassianMcpVersion, string>> = {
  en: { v1: "Use for an existing Jira or Confluence connection.", v2: "Recommended for new Jira and Confluence connections." },
  ko: { v1: "기존 Jira·Confluence v1 연결을 유지할 때 사용하세요.", v2: "새 Jira·Confluence 연결에 권장됩니다." },
  zh: { v1: "用于现有的 Jira 或 Confluence 连接。", v2: "建议用于新建 Jira 和 Confluence 连接。" },
  "zh-Hant": { v1: "用於現有的 Jira 或 Confluence 連線。", v2: "建議用於新的 Jira 和 Confluence 連線。" },
  fr: { v1: "Pour une connexion Jira ou Confluence existante.", v2: "Recommandé pour les nouvelles connexions Jira et Confluence." },
  de: { v1: "Für bestehende Jira- oder Confluence-Verbindungen.", v2: "Für neue Jira- und Confluence-Verbindungen empfohlen." },
  es: { v1: "Para conexiones existentes de Jira o Confluence.", v2: "Recomendado para nuevas conexiones de Jira y Confluence." },
  pt: { v1: "Para conexões existentes do Jira ou do Confluence.", v2: "Recomendado para novas conexões do Jira e do Confluence." },
};

/** Classify only the exact published endpoints, including when a preset ID has been overridden. */
export function atlassianMcpVersion(id: string, url: string): AtlassianMcpVersion | undefined {
  return ATLASSIAN_MCP_VERSIONS.find(version => profiles[version].id === id && profiles[version].endpoint === url);
}

export function atlassianMcpProfile(server: { id: string; atlassianVersion?: AtlassianMcpVersion } | undefined, language: Language = "en") {
  const version = server?.atlassianVersion;
  if (!version || !ATLASSIAN_MCP_VERSIONS.includes(version) || profiles[version].id !== server?.id) return undefined;
  const { name, endpoint } = profiles[version];
  return { name, endpoint, description: descriptions[language][version] };
}

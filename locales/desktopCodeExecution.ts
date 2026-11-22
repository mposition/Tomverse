import type { Language } from "../lib/language";

type Copy = {
  heading: string;
  nextTasks: string;
  preference: string;
  description: string;
  providerCli: string;
  cliUnavailable: string;
  apiRequired: string;
  codexFixture: string;
};

export const desktopCodeExecutionCopy = {
  ko: {
    heading: "실행 방식과 한도", nextTasks: "선호하는 방식을 저장하면 새 Code 작업부터 적용됩니다.",
    preference: "선호 실행 방식", description: "API 또는 연결된 공급자 CLI를 기본으로 사용",
    providerCli: "공급자 CLI", cliUnavailable: "{cli} 연결이 필요합니다.",
    apiRequired: "이 모델을 사용하려면 설정에서 Tomverse API를 선택하세요.",
    codexFixture: "Codex · 로컬 시험",
  },
  en: {
    heading: "Execution and limits", nextTasks: "Saved preferences apply to new Code tasks.",
    preference: "Preferred execution mode", description: "Use the API or a connected provider CLI by default",
    providerCli: "Provider CLI", cliUnavailable: "Connect {cli} to use this model.",
    apiRequired: "Choose Tomverse API in settings to use this model.",
    codexFixture: "Codex · Local test",
  },
  zh: {
    heading: "执行方式和限额", nextTasks: "保存的偏好设置将应用于新的 Code 任务。",
    preference: "首选执行方式", description: "默认使用 API 或已连接的供应商 CLI",
    providerCli: "供应商 CLI", cliUnavailable: "请连接 {cli} 以使用此模型。",
    apiRequired: "请在设置中选择 Tomverse API 以使用此模型。",
    codexFixture: "Codex · 本地测试",
  },
  "zh-Hant": {
    heading: "執行方式和限額", nextTasks: "儲存的偏好設定將套用至新的 Code 工作。",
    preference: "偏好的執行方式", description: "預設使用 API 或已連線的供應商 CLI",
    providerCli: "供應商 CLI", cliUnavailable: "請連線至 {cli} 以使用此模型。",
    apiRequired: "請在設定中選擇 Tomverse API 以使用此模型。",
    codexFixture: "Codex · 本機測試",
  },
  fr: {
    heading: "Exécution et limites", nextTasks: "Les préférences enregistrées s’appliquent aux nouvelles tâches Code.",
    preference: "Mode d’exécution préféré", description: "Utiliser par défaut l’API ou le CLI d’un fournisseur connecté",
    providerCli: "CLI du fournisseur", cliUnavailable: "Connectez {cli} pour utiliser ce modèle.",
    apiRequired: "Choisissez l’API Tomverse dans les paramètres pour utiliser ce modèle.",
    codexFixture: "Codex · Test local",
  },
  de: {
    heading: "Ausführung und Limits", nextTasks: "Gespeicherte Einstellungen gelten für neue Code-Aufgaben.",
    preference: "Bevorzugte Ausführungsart", description: "Standardmäßig die API oder eine verbundene Anbieter-CLI verwenden",
    providerCli: "Anbieter-CLI", cliUnavailable: "Verbinden Sie {cli}, um dieses Modell zu verwenden.",
    apiRequired: "Wählen Sie in den Einstellungen Tomverse API, um dieses Modell zu verwenden.",
    codexFixture: "Codex · Lokaler Test",
  },
  es: {
    heading: "Ejecución y límites", nextTasks: "Las preferencias guardadas se aplican a las nuevas tareas de Code.",
    preference: "Modo de ejecución preferido", description: "Usar la API o una CLI de proveedor conectada de forma predeterminada",
    providerCli: "CLI del proveedor", cliUnavailable: "Conecta {cli} para usar este modelo.",
    apiRequired: "Selecciona Tomverse API en los ajustes para usar este modelo.",
    codexFixture: "Codex · Prueba local",
  },
  pt: {
    heading: "Execução e limites", nextTasks: "As preferências guardadas aplicam-se às novas tarefas do Code.",
    preference: "Modo de execução preferido", description: "Usar por predefinição a API ou uma CLI de fornecedor ligada",
    providerCli: "CLI do fornecedor", cliUnavailable: "Ligue {cli} para usar este modelo.",
    apiRequired: "Selecione Tomverse API nas definições para usar este modelo.",
    codexFixture: "Codex · Teste local",
  },
} satisfies Record<Language, Copy>;

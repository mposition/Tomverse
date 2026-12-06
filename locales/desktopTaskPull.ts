import type { Language } from "../lib/language";

/** The GitHub pull request badge on a Code task's sidebar row (Desktop). `{labels}` is the PR's label list. */
type Copy = {
  pullRequest: string;
  draft: string;
  open: string;
  merged: string;
  closed: string;
  unchecked: string;
  ciPassed: string;
  ciFailed: string;
  ciPending: string;
  labels: string;
  openOnGitHub: string;
};

export const desktopTaskPullCopy: Record<Language, Copy> = {
  en: {
    pullRequest: "Pull request", draft: "Draft", open: "Open", merged: "Merged", closed: "Closed", unchecked: "Status not checked yet",
    ciPassed: "Checks passed", ciFailed: "Checks failed", ciPending: "Checks running", labels: "Labels: {labels}", openOnGitHub: "Open on GitHub",
  },
  ko: {
    pullRequest: "PR", draft: "초안", open: "열림", merged: "병합됨", closed: "닫힘", unchecked: "아직 상태를 확인하지 않음",
    ciPassed: "검사 통과", ciFailed: "검사 실패", ciPending: "검사 진행 중", labels: "라벨: {labels}", openOnGitHub: "GitHub에서 열기",
  },
  zh: {
    pullRequest: "拉取请求", draft: "草稿", open: "已打开", merged: "已合并", closed: "已关闭", unchecked: "尚未检查状态",
    ciPassed: "检查通过", ciFailed: "检查失败", ciPending: "检查进行中", labels: "标签：{labels}", openOnGitHub: "在 GitHub 上打开",
  },
  "zh-Hant": {
    pullRequest: "拉取請求", draft: "草稿", open: "已開啟", merged: "已合併", closed: "已關閉", unchecked: "尚未檢查狀態",
    ciPassed: "檢查通過", ciFailed: "檢查失敗", ciPending: "檢查進行中", labels: "標籤：{labels}", openOnGitHub: "在 GitHub 上開啟",
  },
  fr: {
    pullRequest: "Pull request", draft: "Brouillon", open: "Ouverte", merged: "Fusionnée", closed: "Fermée", unchecked: "État pas encore vérifié",
    ciPassed: "Vérifications réussies", ciFailed: "Vérifications en échec", ciPending: "Vérifications en cours", labels: "Libellés : {labels}",
    openOnGitHub: "Ouvrir sur GitHub",
  },
  de: {
    pullRequest: "Pull Request", draft: "Entwurf", open: "Offen", merged: "Zusammengeführt", closed: "Geschlossen", unchecked: "Status noch nicht geprüft",
    ciPassed: "Prüfungen bestanden", ciFailed: "Prüfungen fehlgeschlagen", ciPending: "Prüfungen laufen", labels: "Labels: {labels}",
    openOnGitHub: "Auf GitHub öffnen",
  },
  es: {
    pullRequest: "Pull request", draft: "Borrador", open: "Abierta", merged: "Fusionada", closed: "Cerrada", unchecked: "Estado aún sin comprobar",
    ciPassed: "Comprobaciones superadas", ciFailed: "Comprobaciones fallidas", ciPending: "Comprobaciones en curso", labels: "Etiquetas: {labels}",
    openOnGitHub: "Abrir en GitHub",
  },
  pt: {
    pullRequest: "Pull request", draft: "Rascunho", open: "Aberta", merged: "Mesclada", closed: "Fechada", unchecked: "Status ainda não verificado",
    ciPassed: "Verificações aprovadas", ciFailed: "Verificações com falha", ciPending: "Verificações em andamento", labels: "Rótulos: {labels}",
    openOnGitHub: "Abrir no GitHub",
  },
};

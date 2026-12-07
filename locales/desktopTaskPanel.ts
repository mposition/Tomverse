import type { Language } from "../lib/language";

const columns = ["title", "show", "hide", "planned", "changes", "noChanges", "pulls", "noPulls", "noTaskList", "openedPull"] as const;
// The Code tab's right-hand panel: the selected task's task list, changes, pull requests and independent review.
const translations = {
  en: ["Task status", "Show task status", "Hide task status", "Planned the work · {done}/{total}", "Changes", "No file changes yet.", "Pull requests", "No pull request yet.", "No task list yet.", "Opened by this task"],
  ko: ["작업 상태", "작업 상태 보기", "작업 상태 숨기기", "계획을 세웠습니다 · {done}/{total}", "변경 사항", "아직 바뀐 파일이 없습니다.", "PR", "아직 PR이 없습니다.", "아직 작업 목록이 없습니다.", "이 작업이 연 PR"],
  zh: ["任务状态", "显示任务状态", "隐藏任务状态", "已制定计划 · {done}/{total}", "更改", "还没有文件更改。", "拉取请求", "还没有拉取请求。", "还没有任务列表。", "由此任务创建"],
  "zh-Hant": ["任務狀態", "顯示任務狀態", "隱藏任務狀態", "已擬定計畫 · {done}/{total}", "變更", "尚無檔案變更。", "提取要求", "尚無提取要求。", "尚無任務清單。", "由此任務建立"],
  fr: ["État de la tâche", "Afficher l’état de la tâche", "Masquer l’état de la tâche", "Travail planifié · {done}/{total}", "Modifications", "Aucun fichier modifié pour l’instant.", "Pull requests", "Aucune pull request pour l’instant.", "Aucune liste des tâches pour l’instant.", "Ouverte par cette tâche"],
  de: ["Aufgabenstatus", "Aufgabenstatus anzeigen", "Aufgabenstatus ausblenden", "Arbeit geplant · {done}/{total}", "Änderungen", "Noch keine Dateiänderungen.", "Pull Requests", "Noch kein Pull Request.", "Noch keine Aufgabenliste.", "Von dieser Aufgabe geöffnet"],
  es: ["Estado de la tarea", "Mostrar el estado de la tarea", "Ocultar el estado de la tarea", "Trabajo planificado · {done}/{total}", "Cambios", "Todavía no hay archivos modificados.", "Pull requests", "Todavía no hay pull requests.", "Todavía no hay lista de tareas.", "Abierta por esta tarea"],
  pt: ["Estado da tarefa", "Mostrar o estado da tarefa", "Ocultar o estado da tarefa", "Trabalho planeado · {done}/{total}", "Alterações", "Ainda não há ficheiros alterados.", "Pull requests", "Ainda não há pull requests.", "Ainda não há lista de tarefas.", "Aberta por esta tarefa"],
} satisfies Record<Language, readonly [string, string, string, string, string, string, string, string, string, string]>;

export function desktopTaskPanelCopy(language: Language) {
  return Object.fromEntries(columns.map((key, index) => [key, translations[language][index]])) as Record<(typeof columns)[number], string>;
}

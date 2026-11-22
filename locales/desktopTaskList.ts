import type { Language } from "../lib/language";

const columns = ["title", "progress", "assigning", "unknownModel", "pending", "incomplete", "details", "actualModel"] as const;
const translations = {
  en: ["Task List", "{done}/{total} complete", "Awaiting assignment", "Model unconfirmed", "Pending", "Completion unverified", "Task evidence", "Actual model"],
  ko: ["할 일", "{done}/{total} 완료", "배정 대기", "모델 미확인", "대기 중", "완료 근거 미확인", "작업 근거", "실행 모델"],
  zh: ["任务列表", "已完成 {done}/{total}", "等待分配", "模型未确认", "待处理", "完成情况未确认", "任务依据", "实际模型"],
  "zh-Hant": ["任務清單", "已完成 {done}/{total}", "等待指派", "模型未確認", "待處理", "完成狀態未確認", "任務依據", "實際模型"],
  fr: ["Liste des tâches", "{done}/{total} terminées", "En attente d’attribution", "Modèle non confirmé", "En attente", "Achèvement non vérifié", "Éléments de vérification", "Modèle utilisé"],
  de: ["Aufgabenliste", "{done}/{total} erledigt", "Zuweisung ausstehend", "Modell unbestätigt", "Ausstehend", "Abschluss unbestätigt", "Aufgabennachweise", "Verwendetes Modell"],
  es: ["Lista de tareas", "{done}/{total} completadas", "Pendiente de asignación", "Modelo sin confirmar", "Pendiente", "Finalización sin verificar", "Evidencia de la tarea", "Modelo utilizado"],
  pt: ["Lista de tarefas", "{done}/{total} concluídas", "A aguardar atribuição", "Modelo por confirmar", "Pendente", "Conclusão por verificar", "Evidências da tarefa", "Modelo usado"],
} satisfies Record<Language, readonly [string, string, string, string, string, string, string, string]>;

export function desktopTaskListCopy(language: Language) {
  return Object.fromEntries(columns.map((key, index) => [key, translations[language][index]])) as Record<(typeof columns)[number], string>;
}

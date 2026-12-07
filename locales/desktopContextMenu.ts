import type { Language } from "../lib/language";

const columns = [
  "menu", "openIn", "openDefault", "openPane", "copyLink", "copyMessage", "copyMarkdown", "attach", "pin", "unpin", "fork", "forkDetail",
  "copied", "copyFailed", "attached", "openFailed", "chapters", "chapter",
] as const;
type Row = readonly [string, string, string, string, string, string, string, string, string, string, string, string, string, string, string, string, string, string];
// The right-click menu of Desktop's workspace: a web link's actions, then a Code message's.
const translations = {
  en: ["Actions", "Open in {browser}", "Open in default browser", "Open in browser pane", "Copy link", "Copy message", "Copy message as Markdown",
    "Attach message as context", "Pin as chapter", "Unpin chapter", "Fork from here", "Starts a new task, keeps this one",
    "Copied.", "Couldn't copy. Try again.", "Message added to your request.", "The link couldn't be opened. Right-click it again.", "Chapters", "Chapter"],
  ko: ["작업", "{browser}에서 열기", "기본 브라우저에서 열기", "브라우저 패널에서 열기", "링크 복사", "메시지 복사", "Markdown으로 메시지 복사",
    "메시지를 맥락으로 첨부", "챕터로 고정", "챕터 고정 해제", "여기서 분기", "새 작업을 시작하고 이 작업은 그대로 둡니다",
    "복사했습니다.", "복사하지 못했습니다. 다시 시도하세요.", "메시지를 요청에 추가했습니다.", "링크를 열지 못했습니다. 다시 우클릭하세요.", "챕터", "챕터"],
  zh: ["操作", "在 {browser} 中打开", "在默认浏览器中打开", "在浏览器面板中打开", "复制链接", "复制消息", "以 Markdown 复制消息",
    "将消息作为上下文附加", "固定为章节", "取消固定章节", "从此处分支", "开始新任务，保留此任务",
    "已复制。", "无法复制，请重试。", "已将消息添加到请求中。", "无法打开链接，请再次右键单击。", "章节", "章节"],
  "zh-Hant": ["操作", "在 {browser} 中開啟", "在預設瀏覽器中開啟", "在瀏覽器面板中開啟", "複製連結", "複製訊息", "以 Markdown 複製訊息",
    "將訊息附加為脈絡", "釘選為章節", "取消釘選章節", "從這裡分支", "開始新任務，保留此任務",
    "已複製。", "無法複製，請再試一次。", "已將訊息加入要求。", "無法開啟連結，請再按一次右鍵。", "章節", "章節"],
  fr: ["Actions", "Ouvrir dans {browser}", "Ouvrir dans le navigateur par défaut", "Ouvrir dans le panneau navigateur", "Copier le lien", "Copier le message", "Copier le message en Markdown",
    "Joindre le message comme contexte", "Épingler comme chapitre", "Désépingler le chapitre", "Bifurquer d’ici", "Lance une nouvelle tâche et garde celle-ci",
    "Copié.", "Copie impossible. Réessayez.", "Message ajouté à votre demande.", "Le lien n’a pas pu s’ouvrir. Faites de nouveau un clic droit.", "Chapitres", "Chapitre"],
  de: ["Aktionen", "In {browser} öffnen", "Im Standardbrowser öffnen", "Im Browserbereich öffnen", "Link kopieren", "Nachricht kopieren", "Nachricht als Markdown kopieren",
    "Nachricht als Kontext anhängen", "Als Kapitel anheften", "Kapitel lösen", "Von hier abzweigen", "Startet eine neue Aufgabe, diese bleibt erhalten",
    "Kopiert.", "Kopieren fehlgeschlagen. Bitte erneut versuchen.", "Nachricht zur Anfrage hinzugefügt.", "Der Link konnte nicht geöffnet werden. Erneut rechtsklicken.", "Kapitel", "Kapitel"],
  es: ["Acciones", "Abrir en {browser}", "Abrir en el navegador predeterminado", "Abrir en el panel del navegador", "Copiar enlace", "Copiar mensaje", "Copiar mensaje como Markdown",
    "Adjuntar mensaje como contexto", "Fijar como capítulo", "Desfijar capítulo", "Bifurcar desde aquí", "Inicia una tarea nueva y conserva esta",
    "Copiado.", "No se pudo copiar. Inténtalo de nuevo.", "Mensaje añadido a tu solicitud.", "No se pudo abrir el enlace. Vuelve a hacer clic derecho.", "Capítulos", "Capítulo"],
  pt: ["Ações", "Abrir no {browser}", "Abrir no navegador predefinido", "Abrir no painel do navegador", "Copiar ligação", "Copiar mensagem", "Copiar mensagem como Markdown",
    "Anexar mensagem como contexto", "Fixar como capítulo", "Desafixar capítulo", "Ramificar a partir daqui", "Inicia uma nova tarefa e mantém esta",
    "Copiado.", "Não foi possível copiar. Tente novamente.", "Mensagem adicionada ao pedido.", "Não foi possível abrir a ligação. Clique com o botão direito de novo.", "Capítulos", "Capítulo"],
} satisfies Record<Language, Row>;

export function desktopContextMenuCopy(language: Language) {
  return Object.fromEntries(columns.map((key, index) => [key, translations[language][index]])) as Record<(typeof columns)[number], string>;
}

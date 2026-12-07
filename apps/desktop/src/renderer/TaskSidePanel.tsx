import { useEffect, useRef, type ReactNode } from "react";
import { PanelRightClose } from "lucide-react";
import type { Language } from "../../../../lib/language";
import { desktopTaskListCopy } from "../../../../locales/desktopTaskList";
import { desktopTaskPanelCopy } from "../../../../locales/desktopTaskPanel";
import { desktopContextMenuCopy } from "../../../../locales/desktopContextMenu";
import type { Model, Task } from "../contract";
import type { TaskPull } from "../github-pr-contract";
import { DiffPanel } from "./DiffPanel";
import { IndependentReviewPanel } from "./IndependentReviewPanel";
import { ReportedTaskList } from "./ReportedTaskList";
import { TaskList } from "./TaskList";
import { TaskPullCard } from "./TaskPullBadge";
import { revealCodeMessage, useCodeChapters } from "./code-messages";
import { taskListState, type TaskPanelMode, type TaskPanelSection } from "./task-panel";
import "./task-panel.css";

export const TASK_PANEL_ID = "code-task-panel";
/**
 * One line in the conversation where a list or a review used to be drawn in full: what it says now, and a click that shows it in the
 * task status panel. The conversation no longer repeats the panel.
 */
export function TaskPanelLink({ section, onShow, children }: { section: TaskPanelSection; onShow: (section: TaskPanelSection) => void; children: ReactNode }) {
  return <button type="button" className="code-task-panel-link" aria-controls={TASK_PANEL_ID} data-section={section}
    onClick={() => onShow(section)}>{children}</button>;
}

/**
 * The Code tab's right-hand panel for the selected task: its task list, the files it changed, its pull requests and its independent
 * review, in one place instead of scattered through the conversation. It follows the selected task.
 */
export function TaskSidePanel({ task, models, language, mode, pullRequest, linkedPulls, onClose }: {
  task: Task; models: Model[]; language: Language; mode: TaskPanelMode;
  pullRequest?: TaskPull; linkedPulls?: ReactNode; onClose: () => void;
}) {
  const copy = desktopTaskPanelCopy(language);
  const listTitle = desktopTaskListCopy(language).title;
  const { native, reported, active } = taskListState(task);
  const panel = useRef<HTMLElement>(null);
  const chapters = useCodeChapters(task.id);
  const chaptersTitle = desktopContextMenuCopy(language).chapters;
  // A drawer takes the keyboard when it opens, as a dialog would; a column does not move the reader's focus.
  useEffect(() => { if (mode === "drawer") panel.current?.focus(); }, [mode]);
  // The review keeps its own labelled region inside, so its section is not labelled a second time.
  const sectionProps = (section: TaskPanelSection, label?: string) =>
    ({ className: "code-task-panel-section", "data-section": section, "aria-label": label, tabIndex: -1 }) as const;
  return <aside id={TASK_PANEL_ID} ref={panel} className="code-task-panel" data-mode={mode} aria-label={copy.title} tabIndex={-1}
    data-testid="code-task-panel" onKeyDown={(event) => {
      // Escape inside the pull request dialog closes only that dialog.
      if (mode === "drawer" && event.key === "Escape" && !event.defaultPrevented && !(event.target as Element).closest("dialog")) {
        event.preventDefault();
        onClose();
      }
    }}>
    <header className="code-task-panel-header">
      <h2>{copy.title}</h2>
      <button type="button" className="icon" aria-label={copy.hide} aria-controls={TASK_PANEL_ID} onClick={onClose}>
        <PanelRightClose size={16} aria-hidden="true" />
      </button>
    </header>
    <div className="code-task-panel-body">
      <section {...sectionProps("tasks", listTitle)}>
        {native ? <TaskList plan={native} run={task.status} taskId={task.id} effort={task.effort}
          models={models} language={language} pendingNativeApproval={task.pendingNativeApproval} />
          : reported && (reported.rows || reported.requested || active)
            ? <ReportedTaskList rows={reported.rows} requested={reported.requested} active={active} language={language} />
            : <><h3>{listTitle}</h3><p className="code-task-panel-empty">{copy.noTaskList}</p></>}
      </section>
      {chapters.length > 0 && <section {...sectionProps("chapters", chaptersTitle)}>
        <h3>{chaptersTitle}</h3>
        <ol className="code-task-panel-chapters">{chapters.map((chapter) => <li key={chapter.index}>
          <button type="button" className="soft" data-testid="code-chapter" onClick={() => {
            // A drawer covers the conversation: it steps aside for the message it brings into view.
            if (mode === "drawer") onClose();
            requestAnimationFrame(() => revealCodeMessage(chapter.index));
          }}>{chapter.title || "#" + (chapter.index + 1)}</button>
        </li>)}</ol>
      </section>}
      <section {...sectionProps("changes", copy.changes)}>
        {task.changes.length > 0 ? <DiffPanel key={`changes-${task.id}`} changes={task.changes} language={language} open />
          : <><h3>{copy.changes}</h3><p className="code-task-panel-empty">{copy.noChanges}</p></>}
      </section>
      <section {...sectionProps("pulls", copy.pulls)}>
        <h3>{copy.pulls}</h3>
        {pullRequest && <><small>{copy.openedPull}</small><TaskPullCard pull={pullRequest} language={language} /></>}
        {linkedPulls ?? (!pullRequest && <p className="code-task-panel-empty">{copy.noPulls}</p>)}
      </section>
      {task.id && task.independentReview && <section {...sectionProps("review")}>
        <IndependentReviewPanel key={`independent-review-${task.id}`} taskId={task.id} view={task.independentReview} language={language} />
      </section>}
    </div>
  </aside>;
}

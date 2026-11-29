import type { Language } from "../lib/language";

const en = {
  title: "Share a task snapshot",
  publicLink: "Anyone with the link can read this snapshot.",
  description: "It includes the questions and answers saved so far. The link expires after 30 days. Later work and terminal output are excluded.",
  include: "Include available attached images and recorded file changes",
  publish: "Create and copy link",
  copied: "Snapshot link copied.",
  copy: "Copy link",
  stop: "Stop sharing",
  stopped: "Snapshot sharing stopped.",
  deleteShared: "Stop sharing this task from its menu before deleting it.",
  attachment: "Attached image",
  changes: "File changes",
  tooLarge: "The task is too large to share as a snapshot.",
};

export const desktopCodeShareCopy: Record<Language, typeof en> = {
  en,
  ko: {
    title: "작업 스냅샷 공유",
    publicLink: "링크가 있는 사람은 누구나 이 스냅샷을 읽을 수 있습니다.",
    description: "지금까지 저장된 질문과 답변을 공유합니다. 링크는 30일 뒤 만료됩니다. 이후 작업과 터미널 출력은 제외됩니다.",
    include: "공유 가능한 첨부 이미지와 기록된 파일 변경 포함",
    publish: "링크 만들고 복사",
    copied: "스냅샷 링크를 복사했습니다.",
    copy: "링크 복사",
    stop: "공유 중지",
    stopped: "스냅샷 공유를 중지했습니다.",
    deleteShared: "작업 메뉴에서 공유를 중지한 뒤 삭제하세요.",
    attachment: "첨부 이미지",
    changes: "파일 변경",
    tooLarge: "작업이 너무 커서 스냅샷으로 공유할 수 없습니다.",
  },
  zh: en,
  "zh-Hant": en,
  fr: en,
  de: en,
  es: en,
  pt: en,
};

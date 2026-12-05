import { defineAdminMessages } from "@/lib/adminLocale";

/** Copy for the model discovery queue on /admin/models?tab=discovery. */
export const adminModelDiscoveryMessages = defineAdminMessages({
  en: {
    priority: {
      recommended: "Recommended review",
      review: "Family review",
      needs_evidence: "Needs evidence",
      low: "Low priority",
      no_action: "No action recommended",
    },
    availability: {
      current: "Current API confirmed",
      stale: "Current API unconfirmed",
      unknown: "Cannot confirm",
    },
    product: {
      chat: "Chat",
      image_generation: "Image generation",
      coding: "Coding",
      unsupported: "Unsupported product",
    },
    toast: {
      noApplicableItems: "No items in the selected groups can be applied.",
      tooManyItems: (max: number) => `You can process at most ${max} items at once.`,
      transitionRefused: "The queue refused that decision.",
      excluded: (count: number) => `Excluded ${count} items.`,
      reopened: (count: number) => `Returned ${count} items to the review queue.`,
      analysisChanged:
        "The analysis changed after this list loaded. It has been reloaded; review it and decide again.",
      representativeNotExcludable:
        "The model shown for this family is already being adopted, so the family cannot be excluded here.",
      familyChanged:
        "This family's undecided models changed after the list loaded. It has been reloaded; decide again.",
      queueTooLarge:
        "The queue is too large to confirm every model in the family, so nothing was excluded.",
      unreachable: "The request did not reach the server.",
      validationPrompt: (validation: string) =>
        `Recording the '${validation}' validation as complete. Describe what you checked.`,
      validationFailed: "Could not record the validation.",
      validationRemaining: (validation: string, remaining: number) =>
        `'${validation}' complete. ${remaining} validations remaining.`,
      validationNoneRemaining: (validation: string) =>
        `'${validation}' complete. No validations remaining.`,
      rolloutFailed: "Could not close the rollout.",
      rolloutFinished: (completed: number, awaitingNotice: number) =>
        awaitingNotice
          ? `Closed ${completed} as rolled out. ${awaitingNotice} still owe users a notice.`
          : `Closed ${completed} as rolled out.`,
    },
    header: {
      title: "Awaiting review",
      loading: "loading",
      counts: (items: number, families: number) => `${items} items · ${families} families`,
      excludedCounts: (items: number, families: number) =>
        `${items} excluded items · ${families} families`,
      refreshing: "Refreshing",
      intro:
        "Shows the provider's latest model API evidence separately from the adoption value for each Tomverse product. Image models are reviewed as Studio candidates, and Google chat models are reviewed through to the Brave web search path. Dated versions and aliases are grouped into one family, and a recommendation is not an automatic decision.",
    },
    failed: "Could not read the queue. This does not mean the current list is up to date.",
    retry: "Try again",
    truncated:
      "Loaded only up to the safety limit of 1,000 items. Filter counts are based on the loaded items.",
    loadingBacklog: "Loading the backlog…",
    empty: "Nothing is waiting. Discovery runs daily at 10:00 Australia/Brisbane.",
    views: {
      label: "Queue view",
      open: "Awaiting review",
      excluded: "Excluded",
    },
    excluded: {
      empty: "No model families have been excluded.",
      noReasonCode: "Closed without a recorded reason",
      by: (actor: string, date: string) => `${actor} · ${date}`,
      analysisAtDecision: "Analysis shown at the time",
    },
    exclusionReasons: {
      served_by_better_model: "A better model is already offered",
      duplicate_alias: "Same model or alias as one already covered",
      no_product_path: "No Tomverse product path",
      insufficient_advantage: "Not enough price, quality or context advantage",
      unstable_provider: "Not reliably offered by the provider",
      other: "Other",
    },
    dialog: {
      rolloutTitle: "Close as rolled out",
      rolloutDescription: (items: number) =>
        `${items} adopted items whose model Tomverse already serves. Any validations still listed are recorded as done with this note.`,
      rolloutConfirm: "Rollout complete",
      rolloutNote: "What did you confirm?",
      excludeTitle: (families: number, items: number) =>
        `Exclude ${families} model families (${items} items)`,
      reopenTitle: (families: number, items: number) =>
        `Review ${families} excluded model families again (${items} items)`,
      excludeNotice:
        "This model family will not be suggested again by later automatic scans. If what you exclude is a preview or beta, its stable release can still be suggested as new. You can return it to the queue from the Excluded view.",
      reopenNotice:
        "The family returns to the review queue as undecided. The exclusion stays in its history.",
      reasonLegend: "Reason for excluding",
      operatorReasonRequired: "Your reason (required)",
      operatorReasonOptional: "Note (optional)",
      cancel: "Cancel",
      confirmExclude: "Exclude",
      confirmReopen: "Review again",
    },
    filters: {
      searchPlaceholder: "Search models, providers, analysis",
      searchLabel: "Search model review queue",
      priorityLabel: "Filter by review priority",
      allPriorities: (count: number) => `All priorities (${count})`,
      productLabel: "Filter by Tomverse product",
      allProducts: "All products",
      providerLabel: "Filter by provider",
      allProviders: "All providers",
      availabilityLabel: "Filter by provider availability",
      allAvailability: "All availability states",
      statusLabel: "Filter by workflow status",
      allStatuses: "All workflow statuses",
    },
    bulk: {
      selected: (count: number) => `${count} families selected`,
      excludeSelected: "Exclude selected",
      finishRolloutSelected: (items: number) => `Rollout complete (${items})`,
      reopenSelected: "Review selected again",
    },
    table: {
      selectPage: "Select all families on this page",
      modelFamily: "Model family",
      evidence: "Evidence",
      analysis: "Tomverse analysis",
      workflow: "Workflow",
      waiting: "Waiting",
      triage: "Triage",
      selectFamily: (key: string) => `Select ${key}`,
      relatedIds: (count: number) => `+${count} related IDs`,
      braveReview: "Brave web search review",
      researchChip: (product: string) => `New provider research · ${product}`,
      connectedImageResearchChip: "Image model research (connected provider)",
      researchSources: "Sources",
      supersededBy: (model: string) => `Later version in service: ${model}`,
      days: (days: number) => `${days}d`,
      recordValidationTitle: "Record this validation as complete",
      finishRollout: "Rollout complete",
      adopt: "Adopt",
      imageDraft: "Catalog draft",
      noImageAdapter: (provider: string) => `No image adapter (${provider})`,
      noImageAdapterTitle:
        "Image models can be added at runtime only for providers the code can already call (openai, google, xai, fal, qwen, bfl, ideogram, byteplus, recraft, minimax). This one needs an adapter first.",
      codingDraft: "Coding draft",
      noCodingProvider: (provider: string) => `No coding draft provider (${provider})`,
      noCodingProviderTitle:
        "A coding draft reads the provider's official price, terms and retention pages, so it needs a provider the code knows with official documentation hosts. This one has none yet.",
      nextStep: "Next:",
      exclude: "Exclude",
      reopen: "Review again",
      noMatches: "No model families match the current filters.",
    },
    pagination: {
      summary: (families: number, page: number, pageCount: number) =>
        `${families} families · page ${page} / ${pageCount}`,
      previous: "Previous",
      next: "Next",
    },
    research: {
      title: "Last model research",
      none: "The weekly research has not recorded a run yet.",
      ranAt: (when: string, week: string, model: string) => `${when} · week ${week} · ${model}`,
      call: {
        chat: "Chat (new providers)",
        image: "Image (new providers)",
        code: "Code (new providers)",
        connected_image: "Image models (connected providers)",
      } as Record<string, string>,
      failed: "Call failed",
      counts: (proposed: number, accepted: number) => `${proposed} proposed · ${accepted} filed`,
      rejectedHeading: "Not filed",
      citedUrls: "Cited:",
      reason: {
        invalid_shape: "Answer incomplete",
        no_public_citation: "No public citation",
        connected_provider: "Provider already connected",
        known_model: "Already known",
        duplicate: "Duplicate",
        not_connected_provider: "Provider not connected",
        no_official_citation: "No citation on the provider's official docs",
        not_researched: "Not researched (call failed or out of time)",
      } as Record<string, string>,
    },
  },
  ko: {
    priority: {
      recommended: "권장 검토",
      review: "패밀리 검토",
      needs_evidence: "근거 확인 필요",
      low: "낮은 우선순위",
      no_action: "조치 비권장",
    },
    availability: {
      current: "최신 API 확인",
      stale: "최신 API 미확인",
      unknown: "확인 불가",
    },
    product: {
      chat: "Chat",
      image_generation: "이미지 생성",
      coding: "코딩",
      unsupported: "미지원 제품",
    },
    toast: {
      noApplicableItems: "선택한 그룹에 적용 가능한 항목이 없습니다.",
      tooManyItems: (max: number) => `한 번에 최대 ${max}개 항목까지 처리할 수 있습니다.`,
      transitionRefused: "대기열이 이 결정을 거부했습니다.",
      excluded: (count: number) => `${count}개 항목을 제외했습니다.`,
      reopened: (count: number) => `${count}개 항목을 검토 대기열로 되돌렸습니다.`,
      analysisChanged:
        "목록을 불러온 뒤 분석이 바뀌었습니다. 다시 불러왔으니 확인한 뒤 다시 결정해 주세요.",
      representativeNotExcludable:
        "이 패밀리에 표시된 모델이 이미 채택 진행 중이라 여기서 제외할 수 없습니다.",
      familyChanged:
        "목록을 불러온 뒤 이 패밀리의 미결정 모델이 바뀌었습니다. 다시 불러왔으니 다시 결정해 주세요.",
      queueTooLarge:
        "대기열이 너무 커서 패밀리의 모든 모델을 확인할 수 없어 아무것도 제외하지 않았습니다.",
      unreachable: "요청이 서버에 도달하지 못했습니다.",
      validationPrompt: (validation: string) =>
        `'${validation}' 검증을 완료로 기록합니다. 무엇을 확인했는지 적어 주세요.`,
      validationFailed: "검증을 기록하지 못했습니다.",
      validationRemaining: (validation: string, remaining: number) =>
        `'${validation}' 완료. 남은 검증 ${remaining}건.`,
      validationNoneRemaining: (validation: string) =>
        `'${validation}' 완료. 남은 검증이 없습니다.`,
      rolloutFailed: "롤아웃을 완료로 닫지 못했습니다.",
      rolloutFinished: (completed: number, awaitingNotice: number) =>
        awaitingNotice
          ? `${completed}건을 롤아웃 완료로 닫았습니다. ${awaitingNotice}건은 사용자 공지가 남아 있습니다.`
          : `${completed}건을 롤아웃 완료로 닫았습니다.`,
    },
    header: {
      title: "검토 대기",
      loading: "불러오는 중",
      counts: (items: number, families: number) => `항목 ${items}건 · 패밀리 ${families}개`,
      excludedCounts: (items: number, families: number) =>
        `제외된 항목 ${items}건 · 패밀리 ${families}개`,
      refreshing: "새로고침 중",
      intro:
        "공급자의 최신 모델 API 증거와 Tomverse 제품별 편입 가치를 분리해 보여줍니다. 이미지 모델은 Studio 후보로, Google 채팅 모델은 Brave 웹검색 경로까지 검토합니다. 날짜별 버전과 별칭은 한 패밀리로 묶이며, 추천은 자동 결정이 아닙니다.",
    },
    failed: "큐를 읽지 못했습니다. 현재 목록이 최신이라는 뜻이 아닙니다.",
    retry: "다시 시도",
    truncated: "안전 한도인 1,000개까지만 불러왔습니다. 필터 집계는 로드된 항목 기준입니다.",
    loadingBacklog: "백로그를 불러오는 중…",
    empty: "대기 중인 항목이 없습니다. 발견 작업은 매일 10:00(Australia/Brisbane)에 실행됩니다.",
    views: {
      label: "대기열 보기",
      open: "검토 대기",
      excluded: "제외됨",
    },
    excluded: {
      empty: "제외된 모델 패밀리가 없습니다.",
      noReasonCode: "사유 기록 없이 종료됨",
      by: (actor: string, date: string) => `${actor} · ${date}`,
      analysisAtDecision: "결정 당시 분석",
    },
    exclusionReasons: {
      served_by_better_model: "이미 상위 모델 제공",
      duplicate_alias: "동일 모델/alias 중복",
      no_product_path: "Tomverse 제품 경로 없음",
      insufficient_advantage: "가격·품질·컨텍스트 이점 부족",
      unstable_provider: "공급자에서 안정적으로 제공되지 않음",
      other: "기타",
    },
    dialog: {
      rolloutTitle: "롤아웃 완료로 닫기",
      rolloutDescription: (items: number) =>
        `Tomverse가 이미 서비스하는 채택 항목 ${items}건입니다. 남은 검증은 이 메모와 함께 완료로 기록됩니다.`,
      rolloutConfirm: "롤아웃 완료",
      rolloutNote: "무엇을 확인했나요?",
      excludeTitle: (families: number, items: number) =>
        `모델 패밀리 ${families}개 제외 (항목 ${items}건)`,
      reopenTitle: (families: number, items: number) =>
        `제외된 모델 패밀리 ${families}개 재검토 (항목 ${items}건)`,
      excludeNotice:
        "이 모델 패밀리는 이후 자동 스캔에서도 다시 제안되지 않습니다. 단, 프리뷰·베타 버전을 제외한 경우 정식 출시 버전은 새로 제안될 수 있습니다. 제외됨 보기에서 재검토로 대기열에 되돌릴 수 있습니다.",
      reopenNotice:
        "미결정 상태로 검토 대기열에 돌아갑니다. 제외 기록은 이력에 남습니다.",
      reasonLegend: "제외 사유",
      operatorReasonRequired: "사유 (필수)",
      operatorReasonOptional: "메모 (선택)",
      cancel: "취소",
      confirmExclude: "제외",
      confirmReopen: "재검토",
    },
    filters: {
      searchPlaceholder: "모델·공급자·분석 검색",
      searchLabel: "모델 검토 대기열 검색",
      priorityLabel: "검토 우선순위로 필터",
      allPriorities: (count: number) => `모든 우선순위 (${count})`,
      productLabel: "Tomverse 제품으로 필터",
      allProducts: "모든 제품",
      providerLabel: "공급자로 필터",
      allProviders: "모든 공급자",
      availabilityLabel: "공급자 제공 상태로 필터",
      allAvailability: "모든 제공 상태",
      statusLabel: "워크플로 상태로 필터",
      allStatuses: "모든 워크플로 상태",
    },
    bulk: {
      selected: (count: number) => `패밀리 ${count}개 선택됨`,
      excludeSelected: "선택 항목 제외",
      finishRolloutSelected: (items: number) => `롤아웃 완료 (${items})`,
      reopenSelected: "선택 항목 재검토",
    },
    table: {
      selectPage: "이 페이지의 모든 패밀리 선택",
      modelFamily: "모델 패밀리",
      evidence: "근거",
      analysis: "Tomverse 분석",
      workflow: "워크플로",
      waiting: "대기 기간",
      triage: "분류",
      selectFamily: (key: string) => `${key} 선택`,
      relatedIds: (count: number) => `관련 ID +${count}개`,
      braveReview: "Brave 웹검색 검토",
      researchChip: (product: string) => `새 공급자 리서치 · ${product}`,
      connectedImageResearchChip: "이미지 모델 리서치 (연결 공급자)",
      researchSources: "근거",
      supersededBy: (model: string) => `상위 버전 서비스 중: ${model}`,
      days: (days: number) => `${days}일`,
      recordValidationTitle: "이 검증을 완료로 기록합니다",
      finishRollout: "롤아웃 완료",
      adopt: "채택",
      imageDraft: "카탈로그 초안",
      noImageAdapter: (provider: string) => `이미지 어댑터 없음 (${provider})`,
      noImageAdapterTitle:
        "런타임 이미지 모델은 코드가 이미 호출할 수 있는 공급자(openai, google, xai, fal, qwen, bfl, ideogram, byteplus, recraft, minimax)만 추가할 수 있습니다. 이 공급자는 어댑터부터 필요합니다.",
      codingDraft: "코딩 초안",
      noCodingProvider: (provider: string) => `코딩 초안 공급자 아님 (${provider})`,
      noCodingProviderTitle:
        "코딩 초안은 공급자의 공식 가격·약관·보존 문서를 읽으므로, 코드가 아는 공급자 중 공식 문서 호스트가 있는 곳만 만들 수 있습니다. 이 공급자는 아직 없습니다.",
      nextStep: "다음 →",
      exclude: "제외",
      reopen: "재검토",
      noMatches: "현재 필터에 맞는 모델 패밀리가 없습니다.",
    },
    pagination: {
      summary: (families: number, page: number, pageCount: number) =>
        `패밀리 ${families}개 · ${page} / ${pageCount} 페이지`,
      previous: "이전",
      next: "다음",
    },
    research: {
      title: "지난 모델 리서치",
      none: "주간 리서치 실행 기록이 아직 없습니다.",
      ranAt: (when: string, week: string, model: string) => `${when} · ${week} 주 · ${model}`,
      call: {
        chat: "채팅 (새 공급자)",
        image: "이미지 (새 공급자)",
        code: "코딩 (새 공급자)",
        connected_image: "이미지 모델 (연결 공급자)",
      } as Record<string, string>,
      failed: "호출 실패",
      counts: (proposed: number, accepted: number) => `제안 ${proposed}개 · 등록 ${accepted}개`,
      rejectedHeading: "등록되지 않은 제안",
      citedUrls: "인용:",
      reason: {
        invalid_shape: "답변 형식 불완전",
        no_public_citation: "공개 인용 없음",
        connected_provider: "이미 연결된 공급자",
        known_model: "이미 아는 모델",
        duplicate: "중복",
        not_connected_provider: "연결되지 않은 공급자",
        no_official_citation: "공급자 공식 문서 인용 없음",
        not_researched: "조사하지 못함 (호출 실패 또는 시간 부족)",
      } as Record<string, string>,
    },
  },
});

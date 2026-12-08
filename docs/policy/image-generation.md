# 이미지 생성 가격·과금·수명주기 정책

승인일: 2026-08-03 (v1). **v2 개정: 2026-08-03 — 멀티 모델 비교를 이미지
기능의 핵심 계약으로 재정의.** v2 결정은 제품 책임자가 UX 결정안(세션
채팅 기록)으로 승인했으며, §11–§15가 그 기록이다. 단 두 항목은 조건부다:
Google 모델 활성화는 공식 가격·thinking 상한의 수동 검증 통과가 선행돼야
하고(§12), 모델별 판매 크레딧은 그 검증 후 별도 승인한다.

이 문서는 이미지 생성 기능의 가격, 크레딧, 환급, 자산
수명주기, 운영 gate의 단일 기준이다. 코드 상수의 출처는
`lib/imageGenerationPricing.ts`와 `lib/imageGenerationAccess.ts`이고,
`npm run check:image-pricing`이 PR Fast Gate에서 fail-closed로 강제한다.
운영 중 변경(2026-10-19부터): 모델의 켜기·보류와 가격은 동적 카탈로그
(`ModelCatalogEntry`, 가격은 append-only `ModelCatalogPriceRevision`)에서 바뀌며,
코드 registry는 기본값과 DB를 읽지 못할 때의 fallback이다. 켜기는 §12 조건을
`judgeImageModel`(`lib/modelCatalogCore.ts`)이 다시 판정하고, 요청은 화면이 견적한
`pricingVersion`과 다르면 `IMAGE_PRICE_CHANGED`(409)로 아무것도 예약하지 않는다.
이 계약을 어기는 변경은 릴리스 차단 사유다.

## 1. 범위 (v2)

- **핵심 계약은 멀티 모델 비교다**: 한 프롬프트를 여러 이미지 모델에 동시에
  보내고 결과를 나란히 비교한다(§11). 단일 모델 요청은 1-모델 그룹이라는
  특수한 경우일 뿐 별도 경로가 아니다.
- 모델은 `AVAILABLE_MODELS`·`ModelRegistry` 밖의 **이미지 모델 registry**
  (§12)에서만 관리한다. 등록 현황(2026-08-05): `gpt-image-2`·
  `grok-imagine-image-quality-20260403`(활성) 2개,
  `gemini-3.1-flash-image`·`gemini-3.1-flash-lite-image`·
  `gemini-3-pro-image`(등록-비활성) 3개 — 2026-11-13부터 앞의 둘은 thinking cap이
  정해진 운영 보류다(§12.1).
  미등록 평가 후보는 §12.1에 있다. 비교 그룹의 모델 수 상한은
  `IMAGE_GROUP_MAX_MODELS`(출시 기본 2)이며 UI·데이터 모델에 상한값을
  하드코딩하지 않는다. **UI는 이 값을 서버에서 전달받는다**
  (`imageGroupMaxModels()`, `lib/imageGroupLimits.ts` — admission과 같은
  함수). client가 자기 사본을 계산하면 build-time 값이 되어 배포로 상한이
  바뀐 뒤에도 옛 값을 계속 제시하고, **서버가 거절할 수밖에 없는 요청을
  유효한 요청처럼 보여준다.** 2026-08-16에 활성 모델 3개 · 상한 2에서 이
  상태가 실제로 발생했다.
- **`IMAGE_GROUP_MAX_MODELS`와 `IMAGE_INLINE_MODEL_DISCOVERY_LIMIT`는 서로
  다른 결정이며 어느 쪽도 다른 쪽에서 유도하지 않는다.** 전자는 한 요청이
  실제로 시작할 수 있는 provider 작업량이고, 후자는 picker를 열지 않고
  발견되는 모델 수(UI 한 줄의 정보 밀도)다. 오늘 두 값이 3으로 같더라도
  합치지 않는다 — 합치면 실행 상한이 composer를 재배치하거나 레이아웃
  결정이 provider 지출을 승인하게 된다.
- **활성 모델 수가 상한보다 많은 구성은 정상이며 UI가 안전하게 처리해야
  한다.** 초과 선택은 거절하되 선택을 바꾸지 않고, 이유를 남기며, 이미
  선택된 모델의 해제는 계속 허용한다. 계약은
  `docs/ui-contracts/image-generation-workspace.md`의 "Selection limit".
- text-to-image와, Chat에서 첨부한 사진 한 장의 편집(아래 "첨부 사진 편집"), 모델당 요청
  1장. `size=auto`·`quality=auto`·부분 스트리밍·투명 배경·mask·여러 장 참조
  이미지는 여전히 범위 밖이다. 크기·품질
  선택지는 모델별 profile이 정의하되 provider 제약이 아니라 **Tomverse
  제품 제한**이다.
- Pro·Max 전용. Free·Guest는 서버에서 `PLAN_FEATURE_NOT_INCLUDED`로
  차단하고, UI 노출 정책은 §13을 따른다(잠금 노출 — UI 비노출은 보안
  경계가 아니다).
- 이미지 대화(`Conversation.kind = "image"`)의 공유, `/api/chat` 전송,
  채팅 비교, AI Review, Web Search, Deep Research는 UI와 서버 양쪽에서
  계속 차단한다. 이미지 결과의 나란한 비교(§11)는 채팅 비교 계약
  (`ComparisonActionRail`·admission token)과 무관한 별도 기능이다.

## 2. 게이트 두 층

1. **운영 flag** `feature.imageGenerationEnabled` — 기존 `feature.*` 키와
   달리 **명시적 opt-in**이다. 행이 없거나 값이 `"true"`가 아니면 꺼진다
   (`imageGenerationEnabledFromValue`). default-on helper
   (`enabledFromValue`)를 이 키에 재사용하지 않는다.
2. **플랜 entitlement** `BillingFeature`의 `imageGeneration` — 2026-10-28 운영자 승인으로
   `planAllowsImageGeneration`은 Free·Pro·Max에 true이고 Guest에는 false입니다.
   Free도 기존 지급·구매 크레딧 잔액 안에서 이미지를 생성하며 추가 크레딧을 지급하지 않습니다.
   기존 일일·월간 크레딧, 이미지 가격, 동시 실행 및 공급자 비용 한도는 그대로 적용합니다.
   코드 기본값이며 v1에서는 DB 컬럼을 두지
   않는다. admin override가 필요해지면 스키마 PR에서 컬럼을 추가하고 NULL은
   코드 기본값 상속을 뜻한다.

`/api/images/generations`는 첫 커밋부터 두 gate를 서버에서 강제해야 하며,
gate 없이 노출되는 배포 창은 금지된다. UI 비노출은 보안 경계가 아니다.

## 3. 가격표와 크레딧

| 프리셋 | provider quality | 1024×1024 | 1536×1024 | 1024×1536 |
|---|---|---:|---:|---:|
| Draft | `low` | 15 | 15 | 15 |
| Standard | `medium` | 70 | 60 | 60 |
| Final | `high` | 250 | 200 | 200 |

- **고정 성공 가격**이다. 성공한 생성은 표시된 크레딧 전액으로 정산하고,
  짧은 프롬프트라고 일부를 환급하지 않는다. 실제 provider 원가는 내부
  장부(`settledCostMicroUsd`)에만 별도 기록한다.
- 최종 provider prompt(사용자 입력 + 서버 프리셋 문구)는 최대
  **1,000 토큰**이며, 이 입력비($5/1M tokens = 5,000µUSD)가 위 크레딧에
  이미 포함돼 있다.
- 토큰 수 판정: `estimatePromptTokens` heuristic은 UI의 "약 N/1,000" 표기와
  서버 1차 거절에 쓰되, **실제 모델 토큰 수를 보장하지 않는다.** 정산 시
  provider가 보고한 `input_tokens`를 기록하고, 베타에서 heuristic 오차
  분포를 측정해 안전 계수를 재조정한다.
- **이미지도 일일·월간 플랜 크레딧을 소비한다.** `dailyMessageLimit`은
  이름과 달리 일일 플랜 크레딧 entitlement이며(`lib/providerCostBudget.ts`,
  `lib/usageBucketRange.ts`가 `dailyCreditLimit`으로 매핑), 이미지를 여기서
  제외하는 것은 entitlement 확장이므로 이 문서의 개정 없이는 하지 않는다.
  구매 크레딧은 기존 규칙대로 일일 플랜 한도 밖에서 계속 사용할 수 있다.
- 크레딧 배분은 기존 `getChatCreditAllocation` 규칙을 따른다: 플랜 크레딧
  우선, 부족분만 구매 크레딧(`remainingFundedCostMicroUsd` ledger invariant
  적용).

## 4. `900µUSD/credit` 정책 상한

상수: `IMAGE_COST_PER_CREDIT_CEILING_MICRO_USD = 900`
(`lib/imageGenerationPricing.ts`). OpenAI가 정한 값도, 채팅의
`COST_PER_CREDIT_CEILING_MICRO_USD`(40,000)도 아니다.

- **유도식**: 크레딧 팩의 최저 funded-cost 예산은 1,500µUSD/credit
  (Starter·Power)이다. 이미지의 크레딧당 최악 원가(출력비 + 1,000토큰
  입력비, 올림)를 900 이하로 유지하면 최저 lot에서도 예산의 40% 이상이
  남는다. 생성 프리셋의 최악값은 Final 정사각 864µUSD/credit(여유 4.2%)이고, 편집과 사진 도구까지
  포함하면 GPT Image 2.6 편집 887.5, Bria 배경 제거 885가 더 빡빡하다. provider 가격이 그 여유 이상
  오르면 검사가 **의도적으로** 실패한다.
- 검사 실패 시 조용히 완화·배포하지 않는다. 다음 중 하나를 명시적으로
  승인해야 한다:
  1. 해당 프리셋의 크레딧 인상
  2. 해당 품질·크기 비활성화(`enabled: false`)
  3. 공급자·포맷·입력 한도 변경
  4. 목표 잔여율 재평가 후 상한 변경 — 이 경우 새 `IMAGE_PRICING_VERSION`
     필수
- **외부 가격 drift 감시**: `PRICE_VERIFICATION.verifiedAt`에 공식 가격
  확인일과 출처 URL을 기록한다. 검사는 90일 경과 시 경고, **180일 경과 시
  실패**한다 — 아무도 재확인하지 않은 가격표로 기능을 계속 운영하지
  않는다. 운영 중에는 실제 정산 원가가 850/875/900µ에 접근할 때 Admin
  경고를 단계적으로 발생시킨다(관측 PR).
- 가격 변경은 소급 적용하지 않는다. `pricingVersion`·`costSource`·품질·
  크기·예약 크레딧을 예약 snapshot에 동결한다.
- **정산은 예약 snapshot의 원가를 쓴다. 현재 가격표를 다시 조회하지 않는다.**
  재조회는 예약과 정산 사이에 가격 코드가 배포되면 이미 가격이 정해진 요청의
  기록을 덮어쓰고, 멀티 모델에서는 다른 provider가 만든 이미지에 gpt-image-2
  표를 적용한다. snapshot이 원가를 주지 못하면 **0으로 완화하지 않는다** —
  0은 비용 장부를 축소 기록하면서 provider budget을 과다 환급하고, 두 오류
  모두 자기가 망가뜨린 숫자 안에서는 보이지 않는다. 예약된 최악 원가
  (`reservedCostMicroUsd`)를 쓰고 `image_settlement_snapshot_cost_missing`으로
  보고한다.
- **표현 구조 변경은 `IMAGE_PRICING_VERSION`을 올리지 않는다.** 이 버전은 가격
  계약을 가리킨다. `pricingSnapshot`에는 조회 key가 아니라 숫자
  (`credits`·`outputCostMicroUsd`·`maxRequestCostMicroUsd`·`promptTokenLimit`)만
  들어가고 품질·크기는 별도 컬럼에 동결되므로, 코드 내부 조회 key가 바뀌어도
  감사 자료의 의미는 동일하다. 금액이 그대로인데 버전을 올리면 "가격 계약이
  달라졌다"는 관측 노이즈만 만든다. snapshot의 **직렬화 구조**가 바뀌면 가격
  버전이 아니라 snapshot 안의 `schemaVersion`으로 구분하고, 부재는 `1`로
  해석한다.
- **예약이 동결하는 버전은 모델별이다** (`ImageModelProfile.pricingVersion`).
  전역 `IMAGE_PRICING_VERSION` 하나를 쓰면 xAI 가격을 추가할 때 OpenAI 가격이
  그대로인데도 모든 OpenAI 지표가 새 버전으로 갈라진다. 명명은
  `lib/modelPricing.ts`와 같은 `provider-model-date-vN` 형식이다.
  - `gpt-image-2`만 예외로 `2026-08-03-v1`을 유지한다. 이미 그 문자열로 기록된
    예약이 있고, 이 모델의 가격은 한 푼도 바뀌지 않았으므로 이력에 경계를
    만들지 않는다.
  - 이 값을 `IMAGE_PRICING_VERSION`에서 유도하지 않는다. 유도하면 상한 변경 같은
    전역 사유가 모델 가격 버전을 끌고 올라가 같은 잡음이 반대 방향으로 생긴다.
  - `npm run check:image-pricing`이 enabled 모델의 버전 존재와 **전 모델 간
    유일성**을 강제한다. 두 모델이 한 문자열을 쓰면 동결된 예약이 어느 가격표를
    가리키는지 판정할 수 없다.
  - 전역 `IMAGE_PRICING_VERSION`은 v1 flat 가격표(`lib/imageGenerationPricing.ts`)
    와 상한 정책의 버전으로 남는다. 예약 기록에는 더 이상 쓰지 않는다.

두 비율을 혼용하지 않는다: **판매가 기준 마진**은 `priceCents`가 분모이고
(Starter 91.3% / Project 87.0% / Power 82.7%, 구독 56.8~82.7%),
**funded-cost 잔여율**은 `fundedCostMicroUsd`가 분모다(42.4~48.2%). 후자를
"마진"이라고 부르거나 크레딧 팩을 저마진 cohort로 결론짓지 않는다.

## 5. 예약·정산·환급

- 예약 레코드는 **`ImageCreditReservation`**(별도 테이블, 스키마 PR)이다.
  `ChatCreditReservation`처럼 대화 삭제에 cascade되지 않고 금융 감사
  snapshot(pricingVersion, provider request ID, lot별 예약 내역
  `reservationPayload`)을 보존한다. 대화 삭제 시 prompt·자산 연결만 끊는다.
- **삭제된 대화의 미종결 예약도 환급한다.** 생성 중에 대화를 지우면
  generation 행은 cascade로 사라지고 예약은 `reserved`로 남는다. generation
  행에서 출발하는 정산 경로(`finalizeFailure`, stale sweep, 성공 정산)는 이
  예약에 닿지 못하므로, 15분 sweep의 고아 예약 arm
  (`refundOrphanedImageCreditReservations`)이 generation이 없는 `reserved`
  예약의 **사용자 크레딧**(플랜 사용량 bucket, 구매 크레딧 lot)을 돌려주고
  `settled`/`failed`로 닫는다(`lastError: "generation_missing"`). 단건·전체
  삭제를 포함한 모든 삭제 경로와 이미 고아가 된 행을 같은 arm이 처리한다.
  - exactly-once는 정산 경로와 같은 예약의 `reserved → settling` claim이
    보장한다. 먼저 커밋된 정산이 있으면 예약은 이미 `settled`다.
  - **provider budget은 되돌리지 않는다.** 삭제 전에 provider가 호출됐을 수
    있으므로(살아 있는 실행자는 계속 돈다) 예약의 hold를 지출로 기록한다.
  - 계정이 삭제돼 `userId`가 없는 예약은 돌려줄 크레딧이 없으므로 건드리지
    않고, invariant audit의 `orphanedReservations`에 남는다.
  - 삭제 transaction 안에서 환급하는 방식은 택하지 않았다. 대화 삭제
    transaction에 credit 계정 lock을 더하지 않고, 모든 삭제 경로와 기존
    고아 행을 한 곳에서 닫기 위해서다. 대가로 환급은 다음 sweep(최대 15분)에
    도착한다.
- ledger idempotency key: `image-credit-reservation:{generationId}:v1` + DB
  unique constraint. 사용자 요청 idempotency는 `(userId, idempotencyKey)`
  unique — race의 패자는 오류가 아니라 승자의 현재 상태를 멱등 반환한다.
- **정산은 exactly-once**: `pending|processing → settling`(조건부 claim)
  `→ succeeded|failed`. handler와 15분 reconciliation이 같은 generation을
  중복 정산·환급하지 않는다.
- **`settling`은 회수 가능해야 한다.** generation의 `settling` claim은 정산
  transaction **밖**에서 이루어지므로, transaction이 rollback되면(deadlock,
  connection 유실, 재배포) 행은 크레딧이 예약된 채 `settling`에 남는다.
  회수 경로가 `pending|processing`만 보면 이 상태는 **누구도 도달하지 못하는
  덫**이다 — 환급도, terminal 상태도, 폴링 종료도 영원히 오지 않는다.
  - reconciliation은 `settling`을 **별도의 더 긴 창**
    (`STALE_IMAGE_SETTLING_AFTER_MS`)으로 함께 회수한다. 창을 분리하는 이유는
    `pending|processing` 회수는 아무것도 쓰지 않은 행을 되돌리는 것이지만
    `settling` 회수는 열려 있을 수 있는 크레딧 write와 경합하기 때문이다.
  - 회수를 안전하게 만드는 것은 창이 아니라 **예약 자신의
    `reserved → settling` claim**이다. 이 claim은 정산 transaction 안에 있고
    generation을 종결시키는 것과 같은 transaction이므로, 이미 커밋된 정산은
    두 번째 시도를 거부한다.
  - 자기 정산 transaction이 실패한 실행자는 이미 claim을 소유하므로 창을
    기다리지 않고 즉시 회수한다.
  - **`settlement_failed`는 `provider_failed`와 다른 실패 단계다.** 전자는
    이미지가 도착했고 그 장부 기록을 잃은 것이고, 후자는 이미지가 오지
    않은 것이다. 둘을 합치면 운영자가 공급자 상태 페이지를 보러 간다.
    회수된 stranded 정산은 `IMAGE_SETTLEMENT_STRANDED`로 보고하고 Admin
    Console의 invariant 줄에 별도 수치로 노출한다.
- 전액 환급 조건: provider 거절, moderation 차단, provider 오류, 원본 저장
  실패, 처리 시간 초과, stale 작업 reconciliation(시작된 `processing`·
  `settling` 행과 재구동이 맡지 않는 `pending` 행, §7). 크레딧과 funded cost를
  ledger 규칙(`settleAddOnCredits`)대로 함께 복원하고 플랜 사용량도
  되돌린다.
- 원본 저장이 성공했으면 응답 전달 실패만으로는 환급하지 않는다 — 저장된
  결과를 다시 보여준다.
- 연결 끊김은 취소가 아니다. 시작된 생성은 서버 소유 작업으로 완주하고
  정상 정산한다. v1에 취소 버튼은 없다.
- **provider budget은 경로별 실발생 원가로 정산한다**: 성공 = 실비,
  moderation 차단·provider 오류 = 발생한 원가를 budget에 기록(사용자는
  전액 환급, 차액은 Tomverse 부담), provider 미호출 실패 = 예약 전액 해제.
  성공의 thinking 몫은 예약이 고정한 cap이다. 요청당 고정 할증(fal Nano Banana 2
  high thinking)은 응답이 thinking을 보고하지 않아도 cap으로, 그 밖의 provider는
  thinking이 보고됐을 때만 cap으로 기록한다(`settledThinkingCostMicroUsd`). fal은
  예약 snapshot의 `executionProfile.apiModelId`로 endpoint별로 정한다(§16.9):
  thinking을 과금하지 않는 endpoint(Qwen Image 3)는 0, 그 밖의 fal은 — endpoint를
  적지 않은 예전 snapshot 포함 — cap이다. fal은 thinking 수를 보고하지 않으므로
  0이라는 보고가 아무것도 증명하지 않는다. 측정된 한도로 가격을 정한 Google 모델(§12.1)은
  예약 snapshot의 `measuredNonImageBound`가 정한다: thinking 몫은 cap이고, 응답이 그보다
  많이 과금했으면 그 실비다. 그 한도가 코드 표에서 왔든 운영자가 Admin에서 실측으로 확정한
  과금 조건(§12.1 "Admin에서 실측으로 확정한 과금 조건")에서 왔든 예약 때 snapshot에
  고정되고, 정산은 그 뒤에 바뀐 조건을 읽지 않는다. 예약을 넘은 금액은 성공·실패와 관계없이 provider budget에
  더한다 — 이 경우만 "성공의 thinking 몫은 cap"의 예외다.
- 사용자 응답에 원시 내부 USD를 노출하지 않고, 모든 limit 오류의
  `resetAt`은 생성 시점보다 미래여야 한다.

## 6. 지연 생성과 빈 작업 미저장 invariant

- 이미지 모드 진입·옵션 변경은 클라이언트 draft일 뿐이며 서버 행을 만들지
  않는다.
- `kind = "image"` Conversation은 **첫 생성 요청이 lease·budget admission을
  통과하고 과금 예약 트랜잭션이 성공할 때** 같은 트랜잭션에서
  ImageGeneration과 함께 원자 생성된다. `/api/conversations`로는 만들 수
  없다(생성 스키마는 `kind`를 받지 않는다 — 유지).
- flag·plan·validation·소유권·lease·budget 거절과 크레딧 부족 rollback은
  행을 남기지 않는다(`preflight_rejected`는 지표로만 관측).
- generation이 0개인 image Conversation은 정상 흐름이 아니라 invariant
  위반으로 보고한다.
- **`selectedModels` invariant**: image 대화는 생성 시 `"[]"`를 명시
  저장하고 어떤 서버 경로도 이를 읽지 않는다. 이미지 모델은 이미지 생성
  계층의 고정 allowlist에서만 결정된다. 소비처 감사 결과 공용 경로는 전부
  `safeParse(..., fallback)` 또는 `|| []` 방어가 있어 빈 배열에 안전하다
  (`components/chat/ChatSidebar.tsx`의 모델 수 계산 포함).

## 7. 실행 방식과 동시 실행

- 실행 모델은 **claim 기반 비동기 처리**다: POST는 원자 생성 후 즉시
  202와 `conversationId`·`generationId`를 반환하고, 실행자는 `pending`을
  조건부 claim(`pending → processing`)해 provider 호출·저장·정산을
  수행하며, UI는 상태 조회로 렌더링한다. 동기 handler 완주 방식은
  Cloudflare proxy read timeout(기본 125초)과 OpenAI 최대 ~2분 생성
  시간이 겹쳐 채택하지 않는다.
- **v1 실행자는 응답 후 같은 프로세스에서 실행되는 `after()` 훅**이다.
  202가 이미 전송된 뒤 실행되므로 proxy timeout의 영향을 받지 않고,
  claim이 조건부라서 15분 reconciliation sweep이나 미래의 전용 worker
  서비스와 안전하게 공존한다(저장소에 장기 실행 worker 선례가 없어 별도
  Railway 서비스 신설은 운영 PR에서 실측 후 결정). 프로세스 종료로 죽은
  실행은 정확히 stale 케이스다. 아직 claim되지 않은 `pending` 행은 재구동
  스위치가 켜져 있으면 sweep이 한 번 재구동하고 꺼져 있으면(기본) 환급한다.
  이미 시작된 `processing` 행은 `failed` 처리 후 전액 환급한다(아래
  "`pending` 재구동").
- **`after()`의 실행 시간은 그 route의 max duration이다**(Next `after`
  레퍼런스). proxy timeout이 아니라 이쪽이 실제 제약이므로 실행자를
  구동하는 route는 예산을 명시한다. 값은
  `IMAGE_EXECUTOR_MAX_DURATION_SECONDS`이고, provider timeout·재시도
  backoff·그룹 상한·provider job 하한에서 유도한다
  (`lib/imageGenerationStateCore.ts`). 잘린 실행자는 지연이 아니다 —
  실행 중이던 시도는 `processing`에 남고 sweep은 그것을 환급만 하므로 그
  요청은 사라진다(시작하지 못한 target은 `pending`으로 남아, 재구동
  스위치가 켜져 있으면 재구동되고 꺼져 있으면 환급된다).
  stale 임계값이 한 시도의 최악 소요보다 크다는 조건과 함께
  `npm run check:image-executor-budget`이 PR Fast Gate에서 강제한다.
- 배포·프로세스 종료로 실행 도중 멈춘(`processing`) stale 작업은
  reconciliation이 `failed` 처리하고 전액 환급한다. provider가 이미
  호출됐을 수 있어 결과를 모르므로 다시 실행하지 않는다. Railway graceful
  shutdown 유예(`RAILWAY_DEPLOYMENT_DRAINING_SECONDS`)를 함께 설정한다.
- **`pending` 재구동**: claim되지 않은 `pending` 행은 provider가 호출되지
  않은 것이 확실하므로(claim이 호출보다 먼저다) 15분 sweep이 환급 대신
  한 번 실행한다. 사용자는 요청을 잃지 않는다.
  - **스위치: `IMAGE_PENDING_REDRIVE_ENABLED`, 기본 꺼짐.** 값이 정확히
    `on`일 때만 돈다(`imagePendingRedriveEnabled`). 재구동은 sweep이 스스로
    유료 provider 호출을 시작하는 동작이므로 배포만으로 켜지지 않고, 켜는
    시점은 운영자가 정한다. 꺼져 있으면 sweep은 이 기능 이전과 같다 —
    `reconciledAt`을 표시하지 않고, stale 창(12분)이 지난 `pending` 행을
    모두 환급한다. 켰다가 끄면 표시만 되고 claim되지 않은 행도 같은 12분
    규칙으로 환급되므로, 환급도 재구동도 되지 않고 남는 행은 없다.
  - 대상: `IMAGE_PENDING_REDRIVE_AFTER_MS`(2분) 넘게 claim되지 않았고
    `IMAGE_PENDING_REDRIVE_MAX_AGE_MS`(1시간)보다 젊으며, 같은 그룹에
    살아 있는(stale 창 안의) `processing`·`settling` 시도가 없고, 예약이
    아직 `reserved`인 행. 정상 실행자는 202 뒤 수 초 안에 claim한다. 더
    오래 기다리는 정상 경우는 provider job 상한 뒤에 줄 선 같은 그룹의
    target뿐이고, 형제 조건이 그것을 건너뛴다.
  - **한 번**: 재구동은 예약의 `ImageCreditReservation.reconciledAt`을
    `null → now`로 조건부 update한 sweep만 한다. 이미지 예약에서 이 필드를
    쓰는 다른 경로는 없다. 새 컬럼은 없다.
  - **이중 실행·이중 과금 없음**: 재구동도 정상 실행자와 같은
    `pending → processing` 조건부 claim을 거친다. 느린 정상 실행자와 sweep
    중 한쪽만 provider를 호출하고 정산한다.
  - 실행 위치와 예산: maintenance route
    (`/api/internal/maintenance/credit-reservations`)의 `after()`에서 응답
    뒤에 실행한다. 예산은 그 route의 maxDuration(300초)이고 이미지 route의
    968초가 아니다. 그래서
    sweep당 `IMAGE_PENDING_REDRIVE_MAX_PER_SWEEP`(8건)만 표시하고, 그룹마다
    자기 provider job 상한으로 병렬 실행한다. 남은 행은 표시하지 않고 다음
    sweep으로 넘긴다.
  - 잘린 경우: 실행 중이던 시도는 `processing`에 남아 stale 창 뒤 환급된다.
    시작하지 못한 행은 재구동이 이미 소진됐으므로 표시 시각부터 stale
    창(12분)이 지나면 환급된다. 어느 쪽도 다시 실행되지 않는다.
  - 환급으로 넘어가는 `pending` 행: 표시 후 stale 창 동안 claim되지 않은
    행, 1시간보다 오래된 행, `reserved` 예약이 없는 행, 그리고 스위치가
    꺼졌거나 재구동을 실행할 수 없는 호출자(scheduler 없음)의 sweep에서는
    stale 창이 지난 모든 `pending` 행. 1시간 상한은 예약 때의
    일·월 provider budget 창에 잡힌 지출이 나중에 실제로 나가는 양을
    제한하고, 너무 늦은 결과로 사용자를 놀라게 하지 않기 위해서다.
- 동시 실행은 entitlement·guardrail과 별개인 concurrency 층이며 v2에서
  **두 층으로 분리한다**. 그룹 하나 = lease 하나로 끝내면 모델 fan-out이
  작업량 증폭 통로가 되기 때문이다.
  - **workflow concurrency**: 사용자당 동시 활성 비교 그룹 수
    (`IMAGE_USER_CONCURRENT_GROUPS`, 기본 1).
  - **execution concurrency**: 그룹 내부에서 실제로 실행되는 provider job
    수와 provider별 상한(`IMAGE_PROVIDER_{P}_CONCURRENT_JOBS`).
  예: 2-모델 그룹은 workflow 슬롯 1개를 소비하고 OpenAI job 1 + Google
  job 1을 동시에 실행한다. `limitLayer` 의미
  (`concurrency`/`operational_admission`)는 기존 계약과 동일. lease는
  heartbeat로 유지하고 모든 종료 경로에서 결정적으로 해제한다.
- v1에 분산 글로벌 큐는 없다. gpt-image-2의 IPM 한도는 **조직 단위
  공유**이므로(project 분리는 지출 귀속·키 격리용) 출시 전 실조직 tier를
  검증하고, 포화율·429율이 기준을 넘으면 큐 도입을 재검토한다.

## 8. Provider budget

- **budget은 모델별이 아니라 provider별 총액이다.** namespace:
  `IMAGE_PROVIDER_{OPENAI|GOOGLE|...}_COST_MICROUSD_PER_{DAY|MONTH}` — 채팅
  budget과 분리한다. 모델별 비용은 budget이 아니라 관측·경보 차원으로만
  분해한다.
- `/api/ready`는 flag가 켜진 동안 **활성 이미지 모델이 존재하는 모든
  provider**의 budget 설정을 fail-closed로 검사한다.
- floor는 채팅의 산식을 재사용하지 않는다:
  `일·월 floor = Max 월 크레딧 × 최악 크레딧당 원가 × headroom`
  (참고치: headroom 25%에서 약 $10.80). 한 Max 계정이 월 크레딧을 하루에
  소진할 수 있으므로 일 floor = 월 floor다.
  - **"최악 크레딧당 원가"는 provider별 값이 아니라 활성 이미지 상품 전체의
    최대값**이다(`worstImageCostPerCreditMicroUsd()` — 현재 864µ/credit,
    `gpt-image-2` Final 정사각에서 나온다). 따라서 floor는 특정 공급자의
    실원가가 아니라 **전체 이미지 상품을 포괄하는 entitlement 안전 바닥**이다.
    xAI budget의 floor를 "Grok 실원가"로 설명하면 틀린다.
  - **가격표는 두 개이고 유도는 둘 다 읽는다.** `IMAGE_GENERATION_PRICING`은
    `gpt-image-2`의 원래 표이고, 이후 추가된 모델은 registry profile의
    `prices`에 값을 싣는다. 2026-08-12까지 유도는 앞의 표만 순회했고, 결과
    864µ는 **우연히** 맞았다 — `gpt-image-2` Final이 마침 가장 비싼
    크레딧이었기 때문이다. 그 사이 xAI는 enabled 상태로 유도에 한 번도
    들어가지 않았고, 더 비싼 모델을 추가해도 floor가 따라 오르지 않았을
    것이다. `worstImageCostPerCreditFrom()`이 두 목록을 함께 읽고,
    **worst case가 미확정인 enabled 모델은 건너뛰지 않고 throw**한다 —
    건너뛰면 floor가 존재하는 이유인 바로 그 모델을 뺀 채 계산된다.
    `tests/imageProviderBudget.test.mjs`가 "더 비싼 모델을 추가하면 floor가
    오른다"를 고정한다.
  - **floor는 바닥이지 권고치가 아니다.** 초기 production 승인값은
    일 $50 / 월 $500(2026-08-05). staging은 일·월 모두 floor $10.80으로,
    총 staging 지출을 캡하는 것이 의도다.
- **`월 ≥ 일`만으로는 충분하지 않다.** 둘이 같으면 하루치 상한을 한 번
  소진하는 순간 그달 예산도 끝나므로 월 창이 두 번째 bound가 되지 못한다.
  `resolveImageProviderBudget`이 `month <= day`를 `month_not_above_day`
  **advisory**로 보고한다 — `problems`와 달리 readiness를 막지 않는다.
  단지 이상한 예산 때문에 기동을 거부하는 것이 그 예산보다 나쁘기 때문이고,
  staging의 동일값 설정은 의도된 것이기 때문이다.
- **예약액과 정산액을 구분한다.** provider budget은 예약 시 최악값으로 잡고
  성공 정산에서 실비로 true-up하며 차액을 환급한다. Grok 1K는 예약
  55,000µ(출력 50,000 + 공통 프롬프트 안전예산 5,000), 정산 50,000µ,
  차액 5,000µ 환급이다 — xAI는 프롬프트 길이와 무관한 장당 정액 과금이라
  `inputTokens`가 0이다. 용량을 셀 때 두 기준을 섞지 않는다: **미정산 예약
  기준**은 동시에 승인 가능한 건수이고, **성공 정산 기준**은 이론상 완료
  가능한 장수다(일 $50 → 909건 승인 / 1,000장 완료).
- production에서 env 부재 시 `/api/ready` 실패. 조용한 fallback 기본값
  금지(`providerMonitoring`의 기존 silent fallback 모순은 budget 추가 전에
  정리). env를 먼저 배포하고 코드를 나중에 배포한다.
- **readiness 검사가 던지면 not ready다.** flag-off로 예산이 없어도 되는
  합법 상태는 `getImageProviderBudgetReadiness()` **안에서** `ready: true`로
  판정된다. 따라서 예외는 그 상태일 수 없고, 유도 자체가 실패했다는 뜻이다.
  route는 2026-08-12까지 `status?.ready ?? true`로 읽어 **가장 시끄러운
  실패를 가장 조용한 신호로** 바꿨다 — env 하나가 비면 fatal인데, 그 env를
  찾는 검사가 터지면 healthy였다. 지금은 `?? false`이고 예외 메시지를
  `IMAGE_PROVIDER_COST_BUDGET_NOT_READY`의 `error`로 싣는다.
  `scripts/security-regression-check.mjs`가 이 기본값을 고정한다.

## 9. 자산 수명주기

- 원본은 provider가 준 바이트를 **무변형 저장**한다. `normalizeImageSafely`,
  sharp 재인코딩, 포맷 변환을 원본에 적용하지 않는다 — C2PA·SynthID
  provenance 보존을 위해서다. UI에는 "AI로 생성된 이미지" 표시를 별도로
  둔다(시각 + accessible text). 썸네일만 파생 자산으로 생성하고, 썸네일
  실패는 원본 성공을 되돌리지 않는다(배경 재시도).
- **배경 재시도는 15분 maintenance sweep의 `repairFailedImageThumbnails`다.**
  - **원본을 절대 건드리지 않는다.** 재시도는 저장된 원본을 **비파괴 읽기**
    (`readOwnR2ObjectBytes`)로 읽는다. `readR2Object`는 metadata 불일치 시
    객체를 삭제하는데 — 신뢰할 수 없는 업로드에는 옳지만 — 사용자가 결제했고
    재생성할 수 없는 원본에 쓰면 복구가 복구 대상을 파괴한다.
  - **실패 행은 썸네일이 놓일 실제 key를 기록한다.** 존재하지 않는 객체를
    가리키는 sentinel key를 만들지 않는다. sentinel은 대화 삭제 시 쓰인 적
    없는 객체의 tombstone을 남기고, 재시도가 채워 넣을 행을 없앤다 —
    generation당 썸네일 행은 하나여야 한다.
  - 시도 상한은 `IMAGE_THUMBNAIL_MAX_RETRIES`이며 cleanup 상한보다 **낮다**.
    cleanup은 언젠가 성공할 삭제를 재시도하지만 썸네일 실패는 대개 결정적
    (파생이 그 바이트를 거부)이고 매 시도가 원본을 다시 내려받는다.
  - 상한 초과 행은 Admin invariant에 `thumbnailsExhausted`로 노출한다. 대기
    중인 backlog는 issue로 세지 않는다 — sweep이 가져갈 것이고 카드는 그동안
    원본을 렌더링한다.
- R2 키 namespace에는 **이메일 해시를 쓰지 않는다**(변경 가능·추측 가능).
  opaque `userId` 또는 HMAC subject key 기반 prefix를 사용한다.
- 삭제 순서는 **DB-first tombstone**이다: 트랜잭션에서 대상 자산을
  `deleting`으로 표시해 접근을 끊고 → cleanup이 R2를 idempotent하게 삭제
  → 성공 후 행 삭제/완료 처리. 실패는 같은 tombstone으로 재시도하고 15분
  reconciliation이 회수한다. R2를 먼저 지우고 DB 삭제가 실패하는 순서는
  금지한다.
- 실행자가 원본을 R2에 쓴 뒤 원본 asset 행을 만들지 못하면(실행 중 대화가
  삭제돼 generation이 사라졌거나 쓰기가 실패한 경우) 그 key를 가리키는 행이
  없음을 확인하고 방금 쓴 원본 key를 `storage_rollback` tombstone으로 넣는다.
  삭제 transaction의 tombstone은 그때 존재한 행에서만 나오므로, 이 경로가
  없으면 원본이 R2에 영원히 남는다. 행이 있는지 확인하지 못하면 넣지 않는다
  — 커밋됐을 수 있는 원본을 지우지 않기 위해서다.
- v1 retention: 대화가 존재하는 동안 무기한 보존. 숨은 TTL·사용자별 용량
  상한 금지. 저장량·전송량 지표를 상시 관측하고, 비용 임계 초과 시 고지된
  retention 등 대안을 이 문서 개정으로 결정한다.
- R2 비용 계산 시 egress를 비용으로 잡지 않는다(R2 직접 egress 무료) —
  저장($/GB-month)과 Class A/B 연산, 연계 서비스 비용을 계산한다.

### 9.1 저장은 이 앱의 origin에서만 한다 (2026-08-25)

`Content-Type`은 **바이트가 무엇인지**를 말하고 `Content-Disposition`은
**그것으로 무엇을 할지**를 말한다. 둘은 다른 질문이며, 서명 URL이 답할 수
있는 것은 앞의 하나뿐이다.

생성 결과의 "다운로드"는 서명된 R2 URL에 `<a download>`를 건 것이었다.
`download` 속성은 **same-origin 전용**이므로 브라우저는 그것을 무시하고 링크를
따라갔고, 올바른 `image/png`를 받아 올바르게 처리했다 — 새 탭에 렌더링했다.
저장소 설정에 잘못된 것은 없었고, 저장된 metadata를 무엇으로 바꿔도 고쳐지지
않는다. 첨부로 달라는 말은 응답만 할 수 있고, 그 응답은 이 앱의 것이어야 한다.

- **저장 경로는 `GET /api/images/generations/{generationId}/download` 하나다.**
  소유권은 조회 자체를 `userId`로 범위 잡아 정하고, 성공하지 않은 generation·
  스윕된 원본·남의 행은 모두 404다 — 구분할 분기가 존재하지 않는다.
- **잠긴 대화의 이미지는 웹에서도 잠금을 따른다**(2026-11-28). 다운로드와 이미지 그룹·generation
  읽기(서명 URL을 주는 세 route)는 대화에 비밀번호가 있으면 해당 잠금 해제 grant
  (`hasConversationUnlockGrant`, 첨부 미리보기·생성 파일 route와 같은 검사)가 있어야 하고 없으면 423
  `CONVERSATION_LOCKED`다. 데스크톱은 잠긴 대화를 grant와 무관하게 읽지 못한다(그대로).
  비밀번호가 없는 대화(이미지 workspace, Studio)는 지금처럼 읽는다.
- **파일 이름은 저장된 `mimeType`에서 만든다.** `imageAssetR2Key()`는 원본을
  언제나 `original.png`로 이름 짓지만 provider가 전부 PNG를 주는 것은 아니다
  (adapter는 `image/jpeg`·`image/webp`도 파싱한다). key는 저장 경로라 고정
  접미사가 무해하지만, 같은 문자열을 **파일 이름**으로 쓰면 JPEG를 PNG라고
  말하게 된다. 규칙은 `lib/imageAssetDownload.ts` 한 곳이다.
- **바이트는 proxy하고 redirect하지 않는다.** redirect는 결과를 다시 브라우저
  손에 넘기고 거기에는 실패도 포함된다 — 402·404가 workspace를 떠나는 navigation이
  된다. 페이지에서 fetch해 blob으로 저장하면 거절은 그것을 요청한 페이지에
  남는다(`lib/browserDownload.ts`).
- **읽기는 `readOwnR2ObjectBytes`다.** `readR2Object`는 metadata 불일치 시
  객체를 삭제하며, 사용자가 결제했고 재생성할 수 없는 원본에 그 경로를 쓰지
  않는다(§9의 썸네일 재시도와 같은 이유).
- **서명 URL은 표시용으로 남는다.** `<img src>`와 "원본 보기"는 그대로
  `IMAGE_ASSET_URL_TTL_SECONDS` 서명 URL을 쓴다. 저장 경로만 앱 origin으로
  옮긴 이유는 두 번째 결함 때문이다 — 서명 URL은 5분이면 만료되고, `<img>`는
  `onError`로 다시 minting하지만 링크에는 그런 것이 없어서 6분 열어 둔 카드의
  다운로드는 S3 오류 문서로 가는 navigation이었다. 이 route는 클라이언트가
  보관할 것을 만들지 않으므로 카드는 한 시간 뒤에도 저장된다.
- **egress 계산은 §9의 문장이 덮지 않는다.** R2 직접 egress는 무료지만 이
  경로의 바이트는 R2 → 앱 → 사용자로 흐르므로 앱의 전송 비용이다. 사용자가
  누르는 만큼만 발생하고 상한은 `IMAGE_ORIGINAL_MAX_READ_BYTES`이며, 표시
  경로(썸네일·`<img>`)는 계속 R2가 직접 서빙한다.

### 9.2 만료는 알리고, 만료된 클릭은 받지 않는다 (2026-08-25)

**"원본 보기"는 계속 서명된 R2 URL입니다.** §9.1이 옮긴 것은 저장 경로 하나이며,
표시(`<img src>`)와 원본 보기는 R2가 직접 서빙합니다 — 보기용 바이트까지 앱으로
통과시키면 R2 직접 egress의 이점을 버립니다.

그 대신 서명 URL의 수명을 **사용자가 알 수 있게 하고, 만료된 클릭을 앱이
받습니다.**

- **`ImageAssetPayload`가 `urlExpiresAt`을 함께 실어 보냅니다.** URL과 만료를 서로
  다른 곳에서 정하면 어긋날 수 있는 두 사실이 되고, 클라이언트가 행동에 쓰는 쪽이
  틀린 쪽이 됩니다. 그래서 minter가 URL과 만료를 **함께** 반환하고,
  `serializeImageAssets()`에는 그것 없이 asset을 내보내는 분기가 없습니다.
- **timestamp는 서명 전에 찍습니다.** `getSignedUrl()`은 실행 시점 시계로 서명하므로
  먼저 찍은 값은 실제 만료보다 이르기만 합니다. 이르게 말하면 불필요한 refresh 한
  번이고, 늦게 말하면 이 필드가 막으려는 오류 페이지입니다.
- **TTL 상수는 `lib/imageAssetPayload.ts`가 소유합니다.** `imageGenerationRead.ts`는
  `server-only`라 workspace가 import할 수 없고, 화면에 적는 숫자와 서명하는 숫자가
  각각 존재하면 언젠가 한쪽만 바뀝니다. read 경로는 re-export합니다.
- **만료 판정에는 몇 초의 여유를 둡니다**(`IMAGE_ASSET_URL_EXPIRY_GUARD_MS`).
  T-1초의 클릭은 navigation과 서명 만료 사이의 경주이고, 두 결과는 이미지와 오류
  문서로 전혀 다릅니다.
- **`urlExpiresAt`이 없으면 만료가 아닙니다.** 배포 전에 열려 있던 탭의 payload가
  그렇습니다. 이 필드의 역할은 **죽은 것이 확실한** 클릭을 막는 것이지 추측으로
  살아 있는 링크를 끊는 것이 아닙니다.
- **만료된 클릭은 navigation을 취소하고 토스트로 답한 뒤 URL을 새로 minting합니다.**
  다시 열어 주지는 않습니다 — await 뒤의 `window.open()`은 popup이라 브라우저가
  막습니다. `<img>`의 `onError` 복구는 이 경우를 덮지 못합니다: 살아 있을 때 로드된
  이미지는 캐시에서 계속 그려지므로 error가 나지 않고, 따라서 아무것도 다시
  minting하지 않습니다.
- **href는 그대로 둡니다.** 평소 경로는 평범한 링크(새 탭, `rel="noreferrer"`)이고,
  가로채는 것은 죽은 것이 확실한 클릭 하나뿐입니다.

## 10. 로그와 privacy

- 구조화 로그·metric label·trace·error detail에 prompt 원문(부분 포함)을
  남기지 않는다. `promptHash`(HMAC), generationId, provider request ID,
  size, quality, 상태, 실패 단계, 오류 코드, 비용 snapshot만 기록한다.
- presigned URL, R2 credential, 이미지 base64, 다운로드 URL도 로그 금지.
- prompt 원문 열람은 권한 있는 Admin 경로 + 감사 로그로만 한다.
- moderation 내부 분류는 사용자·사이드바 제목·analytics label에 노출하지
  않는다.

## 11. 멀티 모델 비교 계약 (v2)

- **요청은 `modelIds`를 포함한 단일 POST다.** 한 DB 트랜잭션에서 비교
  그룹(`ImageGenerationGroup`), 모델별 논리 슬롯(`ImageGenerationTarget`,
  `(groupId, modelId)` unique), 실행 attempt(`ImageGeneration`), 금융
  예약(attempt당 `ImageCreditReservation` 1개), workflow admission,
  provider별 budget 예약을 전부 생성한다. 어느 하나라도 사전 승인에
  실패하면 **행도 비용도 남기지 않는다**(§6 invariant의 그룹 확장).
  채팅 비교의 admission token은 재사용하지 않는다 — 이미지는 이미 202
  비동기라 단일 원자 트랜잭션이 그 역할을 대신한다.
- **실행이 시작된 뒤에는 모델별 독립 성공·실패다.** 실패한 attempt의
  예약만 환급하고(§5 규칙 그대로), 성공 결과를 되돌리거나 그룹 전체
  재실행을 강요하지 않는다.
- **그룹 상태는 저장 컬럼이 아니라 각 target의 최신 attempt에서 파생하는
  read-model이다**(dual-write drift 방지). 파생 규칙: 전부 succeeded →
  `succeeded` / 전부 failed → `failed` / 전부 terminal이고 혼재 →
  `partial_success` / 하나라도 비terminal → 진행 중. 실패 target 재시도가
  시작되면 성공 결과를 유지한 채 그룹은 다시 진행 중이다. 저장 컬럼
  도입은 목록 조회 성능이 실측으로 요구할 때만 이 문서 개정으로 결정한다.
- **재시도는 새 그룹이 아니라 같은 target 아래 새 attempt다**
  (`attemptNumber`, `retryOfGenerationId`). idempotency는 두 층이다:
  최초 생성 `(userId, groupIdempotencyKey)`, 재시도
  `(targetId, retryIdempotencyKey)`. 새 재시도 예약과 target의 현재
  attempt 갱신은 같은 트랜잭션이며, succeeded target의 재실행은 거부한다
  (이중 과금 금지). UI는 target의 최신 attempt를 현재 상태로 보여주고
  과거 attempt는 감사 기록으로 보존한다.
- **폴링은 그룹 단위 endpoint 하나로 그룹·target·attempt 상태를 함께
  반환한다** — `GET /api/images/groups/{groupId}`. generation별 폴링은
  비교 관찰 비용을 모델 수에 비례시키며, client는 거절된 폴링을 "변화 없음"
  으로 읽으므로 status rate limit 소진이 **조용히 갱신을 멈춘 화면**으로
  나타난다. `GET /api/images/generations/{generationId}`는 만료된 signed
  asset URL을 다시 발급받는 단일 카드 복구용이며 폴링 경로가 아니다.
- **어느 attempt가 target의 현재 상태인지는 한 곳에서 정한다**
  (`currentImageAttempt`, `deriveImageGroupStatusFromTargets` —
  `lib/imageGenerationStateCore.ts`). 전체 attempt를 파생 함수에 넘기면
  이미 재시도된 실패가 재시도 진행 중에도 `partial_success`를 보고한다.

## 12. 이미지 모델 registry와 가격 검증 (v2)

- 이미지 모델은 채팅 catalogue와 분리된 **이미지 모델 registry**로
  관리한다. 코드 registry 위에 동적 카탈로그 행이 겹쳐지며(머리말 참고),
  같은 adapter를 쓰는 provider의 새 모델은 전체 profile 행과 가격 revision으로
  배포 없이 추가할 수 있다. 모델 profile: provider, API model ID, stable/preview 상태,
  지원 해상도·화면비, 기능(문자 렌더링 등), 크레딧 표, latency 등급,
  provenance 종류(C2PA/SynthID), MIME 처리.
- **가격 검증은 텍스트 모델의 `PENDING_VERIFIED_PRICE_REGISTER`를
  재사용하지 않는다.** 이미지 전용 pending-price register를 신설한다
  (담당자·검증 티켓·기한 구조는 동일 철학, 계층은 분리). 텍스트·이미지
  공통 registry로의 일반화는 세 번째 이미지 provider가 등장할 때
  재평가한다.
- **고정 성공 가격 유지 조건** — 모델을 활성화하려면 전부 충족해야 한다:
  1. 입력·thinking·이미지 출력 등 모든 과금 요소를 포함한 **최악 요청
     원가가 유한하게 계산 가능**해야 한다.
  2. 서버가 그 최대를 벗어나는 요청 parameter를 허용하지 않아야 한다
     (예: thinking 상한 고정, response modality를 이미지로 제한).
  3. 최악 조건에서 `maxRequestCostMicroUsd / chargedCredits ≤ 900µUSD`
     (§4 상한 유지).
  4. 모델별 크레딧은 최소 `ceil(maxRequestCostMicroUsd / 900)` 이상.
  5. 위 값은 정책상 **수학적 최소 크레딧**일 뿐이며, **판매 크레딧**은
     목표 잔여율·환불 위험·가격 drift 여유를 반영해 별도 승인한다.
  6. thinking 비용은 평균이 아니라 provider가 허용하는 상한·최악 조건으로
     계산한다. 공식 문서에서 상한을 확인할 수 없으면 **고정 가격 산정
     불가 — 모델 활성화 보류**다. 예외는 하나다: 유료 실측으로 잰 과금 조건을
     운영자가 모델별로 승인한 경우(§12.1 "측정된 한도 + 여유", 2026-11-13, 그리고
     "Admin에서 실측으로 확정한 과금 조건"). 그 조건은 코드 표나 Admin의 실측 확정
     기록(`ImageModelBillingTerms`)에 있고, 가격 개정에 숫자를 적는 것으로는 만들 수 없다.
  7. 성공 후 사용자에게 추가 청구하지 않는다. 실측 원가는 내부 정산·관측
     전용이다.
- **공식 도메인 본문을 직접 읽고 기록한 가격만 `verified`다.** 검색
  요약·제3자 출처로 대체하지 않는다. 제품 책임자가 알려 준 수치도 마찬가지다 —
  근거로 기록할 수는 있어도 `verified`로 승격하지 않는다.
- adapter는 provider가 반환한 원본 bytes와 MIME을 무변형 저장하고(PNG
  가정 금지), 정규화된 usage(input/thinking/output)·moderation 분류·
  provider request ID·provenance 종류를 공통 형태로 보고한다.

### 12.1 후보 등록부와 검증 상태 (2026-08-04)

가격 검증 결과는 `.github/audits/image-model-verification-worksheet.md`에
공식 URL·확인일·원문 발췌와 함께 있다. **가격 검증이 끝났다는 사실과 실행
준비가 끝났다는 사실은 서로 다른 gate다.**

| 후보 | 상태 | 검증된 이미지 출력가 | 남은 조건 |
|---|---|---|---|
| `gpt-image-2` | **활성** | 표 §3 | — |
| `grok-imagine-image-quality-20260403` | **활성 (2026-08-05)** | 1K $0.05 · 판매가 75크레딧 | 1K 정사각만. 2K(승인 100크레딧)는 크기 체계 확장 후 |
| `gemini-3.1-flash-image` | 등록-보류 (`operational_hold`, 2026-11-13) | 0.5K $0.045 / 1K $0.067 / 2K $0.101 / 4K $0.151 | thinking cap 12,288µUSD(측정된 한도 + 여유, 아래). 남은 것: 판매 크레딧 승인(최소 94)·Google 예산 env |
| `gemini-3.1-flash-lite-image` | 등록-보류 (`operational_hold`, 2026-11-13) | 1K $0.0336 (1K 전용) | thinking cap 6,144µUSD. 남은 것: 판매 크레딧 승인(최소 50)·Google 예산 env. Draft 후보이며 두 번째 비교 자리를 Google로 채우지 않는다 |
| `gemini-3-pro-image` | 등록-비활성 (`worst_case_cost_unbounded`) | 1K·2K $0.134 / 4K $0.24 | **thinking 상한**(재실측 대상 아님) + 제품 판단 보류(`gpt-image-2` Final과 중복) |
| Qwen Image (`qwen-image-2.0`·`-2.0-pro`·`-3.0`·`-3.0-pro`) | 미등록 · **직접 어댑터 구현(기본 꺼짐, 2026-11-07)** | 장당 2.0 $0.035 / 2.0-pro $0.075 / 3.0 1K $0.03 / 3.0-pro 1K $0.04 (운영자 조사, `verified` 아님) | 아래 "Qwen 직접 어댑터" — 결과 저장 리전, 예산 env, 판매 크레딧, 약관, 한국어 글자 정확도 |
| FLUX 3 Image (`flux-3-image`·`flux-3-image-klein`, BFL 직접) | **활성 (기본 켜짐, 2026-11-17)** | 1K 장당 Image $0.048 · 판매가 75크레딧 / Klein $0.009 · 20크레딧 (bfl.ai/pricing 2026-11-16) | 아래 "BFL 직접 어댑터" — 데이터 보관·리전, 첫 실제 생성의 크기·MIME, 한국어 글자 정확도 |
| `google/nano-banana-2.1` (fal) | 미등록 — endpoint 표 행만 (`per_token_uncapped`) | 토큰 과금: 1M당 입력 $1.764 · 출력 텍스트·thinking $8.823 · 출력 이미지 $35.294 (2026-11-07 읽음, `verified` 아님) | **thinking 상한** — §16.9 |
| `alibaba/qwen-image-3/text-to-image` (fal) | 미등록 — endpoint 표 행만 (`not_billed`) | 1K $0.04 / 2K $0.075 (조사 전언, 원문 미확인) | 가격 원문 확인·smoke·판매 크레딧 승인 — §16.9 |
| Ideogram 4.6 (`ideogram-4-6`, 직접) | 기본 켜짐 (2026-11-25) | 1024×1024 Low $0.03 / Medium $0.06 / High $0.10 | Draft 50 / Standard 90 / Final 150크레딧 |
| Seedream 5.5 (`dola-seedream-5-5-261028`, BytePlus 직접) | 기본 켜짐 (2026-11-25) | 정사각·가로·세로 출력 한 장 $0.020, 참조 사진 한 장 $0.008 | Standard 생성·사진 한 장 편집 각각 45크레딧 |
| Recraft V4 Pro (`recraftv4_pro`, Recraft 직접) | 기본 켜짐 (2026-11-25) | 2048×2048 래스터 출력 한 장 $0.25 | Standard 2K PNG 350크레딧 |
| MiniMax H3 Image (`MiniMax-H3-Image`, MiniMax 직접) | 미등록 — 런타임 카탈로그로만 추가 (어댑터 2026-12-05) | 토큰 과금. 가격표의 1K 텍스트→이미지 예시 총액 $0.02179를 출력 원가 하한으로 사용하고, 장당 출력 토큰은 실측 확정(`tokens_per_image`)이 있어야 승인 | 실측(유료)과 조건 확정·판매 크레딧 승인(최소 30)·`IMAGE_PROVIDER_MINIMAX_COST_*` |

Ideogram·Seedream·Recraft 세 공급자의 승인 판매가는 기본 카탈로그에 포함되며, 명시적인 관리자 보류·끄기가 우선한다.
운영 서버에는 공급자별 키와 일·월 예산이 필요하다. 예산 변수명은
`IMAGE_PROVIDER_{IDEOGRAM,BYTEPLUS,RECRAFT}_COST_MICROUSD_PER_{DAY,MONTH}`이다.
MiniMax는 모델을 켤 때 같은 형식의 `IMAGE_PROVIDER_MINIMAX_COST_MICROUSD_PER_{DAY,MONTH}`가 필요하다.

Seedream 키는 [BytePlus 싱가포르 ModelArk 콘솔](https://ai.byteplus.com/ark/region:ap-southeast-1/apikey)에서
Tomverse 프로젝트에 발급해 `ARK_API_KEY`로 저장한다. 사진 편집에는 기존 편집 스위치가 적용된다.
Recraft는 `RECRAFT_API_TOKEN`을 사용한다. 두 API 모두 요청당 한 번 호출하며 반환된 PNG의 원본 크기를 검증한다.
[BytePlus 가격](https://ai.byteplus.com/ark/region:ap-southeast-1/docs/model-pricing) · [Recraft 가격](https://www.recraft.ai/docs/api-reference/pricing)

MiniMax H3 Image는 채팅과 같은 `MINIMAX_API_KEY`로 `POST https://api.minimax.io/v1/images/generations`를
한 번 호출한다. 1024×1024 PNG 한 장(`n: 1`, `response_format: b64_json`)만 요청하고, 기본으로 켜져 있는
프롬프트 보강은 `disable_prompt_enhanced: true`로 끈다. 보강은 따로 과금되는 재작성이라 상한을 둘 수 없고,
Tomverse에는 이미 Prompt Refiner가 있다. MiniMax는 토큰 단위로 과금하므로(1M당 입력 텍스트 $2.30, 출력 이미지 $3.80)
가격표가 1K 텍스트→이미지 총액으로 보여 주는 $0.02179를 출력 원가 하한(21,790µUSD)으로 두고, 프롬프트는
기존 프롬프트 예산(5,000µUSD)이 덮는다. 공용 토큰 추정치는 MiniMax 토크나이저의 상한이 아니므로, MiniMax 모델을
고른 요청은 프롬프트를 UTF-8 2,000바이트로 제한한다(요청 단계에서 `IMAGE_PROMPT_TOO_LONG`, 유료 호출 직전에 한 번 더).
바이트 단위 토크나이저는 1바이트에 토큰 하나를 넘지 않으므로 요청 포장분 173토큰을 더해도 2,173토큰 × $2.30/M ≈ 4,998µUSD로
예약한 프롬프트 예산 안이다. 응답 `usage`에 입력·출력 토큰이 모두 있으면 어댑터가 요청 총액(입력 $2.30/M + 출력 $3.80/M)을
보고 비용으로 계산하고, 정산은 출력 하한과 그 보고 비용 중 큰 쪽으로 공급자 예산을 맞춘다(하한을 넘은 몫은
`image_reported_cost_over_price`로 기록). 이 "보고 비용이 정산이 센 금액을 넘으면 그 차액을 공급자 예산에 더한다" 규칙은
요청 총액을 보고하는 다른 생성(xAI, Recraft)에도 같이 적용된다. 출력 토큰이 없으면 프롬프트는 입력 텍스트 토큰을 공용 단가($5/M)로,
그것도 없으면 예약한 프롬프트 상한(1,000토큰, 5,000µUSD)으로 매기고 출력은 하한으로 둔다. 최악 비용이 26,790µUSD라 크레딧당 900µUSD 상한에서
최소 판매가는 30크레딧이다(실측 토큰 × $3.80/M가 하한보다 크면 그만큼 올라간다). 1K 이미지의 출력 토큰 수는 공개되지 않았으므로
하한만으로는 최악 비용이 아니다. 판정은 아래 "실측"의 `tokens_per_image` 조건이 확정되고, 그 단가가 $3.80/M 이상이며, 모든 가격 옵션의
토큰 수가 있을 때만 MiniMax 모델을 승인한다(없으면 `worst_case_cost_unbounded`, 화면이 실측을 제안). 가격은 실측 토큰 × 단가 이상이어야 한다.
MiniMax 실측 계획은 어댑터가 보내는 요청(`MiniMax-H3-Image`, medium 1024×1024)과 문서 단가($3.80/M) 이상만 받는다.
실측 표본의 비용은 계획 단가로 읽은 값과 공급자 보고 비용(MiniMax는 `usage` 토큰 × 문서 단가) 중 큰 쪽이며, 이미지가 생성됐지만
검증에 실패한 표본도 보고 비용을 남긴다. 보고 비용이 표본 상한을 넘으면 실측은 거기서 멈춘다. MiniMax 표본 하나는 454초까지 걸릴 수 있으므로,
실측 실행기는 MiniMax 계획의 다음 표본을 남은 실행 예산(2,100초)에 454초가 들어갈 때만 보낸다. 코드 registry에는 행이 없고, 운영자가 카탈로그 탭에서 공급자 `minimax`로 추가한다.
HTTP 422와 장별 오류 1026(프롬프트)·1027(결과물)은 검열 거절로 분류하며 과금되지 않는다. 편집(`/v1/images/edits`)은 범위 밖이다.
MiniMax는 클라이언트에 최대 600초를 기다리라고 안내하고, 연결이 끊겨도 끝난 이미지는 과금한다. 이 호출은 재시도하지 않으므로
한 시도의 공급자 창 전체(150초 × 3 + 재시도 간격 4초 = 454초, `IMAGE_SINGLE_SUBMISSION_TIMEOUT_MS`)를 시간 제한으로 쓴다.
이 값은 시도 최악 시간(`IMAGE_ATTEMPT_WORST_CASE_MS`) 안이라 stale 판정·실행기·route 예산은 그대로다. 454초를 넘긴 호출은
사용자 크레딧을 환불하고 공급자 예산은 예약액을 그대로 차감해 둔다(공급자 호출 실패의 기존 규칙). 실제 지연은 첫 실제 생성에서 확인한다.
[MiniMax 이미지 API](https://platform.minimax.io/docs/api-reference/image-generation-h3-generations) · [MiniMax 가격](https://platform.minimax.io/docs/pricing/overview)

Ideogram은 서버의 `IDEOGRAM_API_KEY`로 4.6 생성 API에 `quality`를 보내며,
1024×1024 텍스트 생성 한 장을 제공한다. `IMAGE_IDEOGRAM_EDIT_ENABLED`가 켜졌을 때는
같은 API에 참조 사진 한 장을 multipart로 보내 1K Medium 편집을 제공한다.
공개 가격은 Medium 생성·편집 모두 $0.06이므로 기존 90크레딧을 유지한다.
High 편집은 $0.22로 별도이며 현재 편집 옵션에서 제외한다.
결과 파일은 인증 키 없이 내려받는다. 사진 편집의 기본값은 꺼짐이며, 공급자 계정의
입력 사진 보존 조건을 확인한 다음 활성화한다.
[Ideogram 4.6 API](https://developer.ideogram.ai/api-reference/images/generate/ideogram-4-6) · [Ideogram 가격](https://ideogram.ai/pricing/)

`IMAGE_RECRAFT_EDIT_ENABLED`가 켜졌을 때는 Recraft V4 Pro의 `imageToImage`에
사진 한 장의 비율을 유지해 2048×2048 캔버스에 맞춰 인라인으로 전달하고, `zdr: true`와 `b64_json`을 사용한다.
기존 $0.25·350크레딧 2K Medium 옵션만 허용하고, 반환된 PNG가 2048×2048인지 검사한다.
사진 편집의 기본값은 꺼짐이며, 활성화 전에 dev 테스트에서 과금 단위와 출력 크기를 확인한다.
2026-11-25 도형 편집 실측에서 1024×1024 입력은 1024×1024 PNG를, 2048×2048 입력은
2048×2048 PNG를 반환했다. 공급자는 각각 250단위(US$0.25)를 보고했다.
[Recraft 편집 API](https://www.recraft.ai/docs/api-reference/tools/image-to-image) · [Recraft 데이터 보존](https://www.recraft.ai/docs/api-reference/zero-data-retention)

**배경 제거는 이미지 생성 모델이 아니라 사진 도구다**(`lib/imagePhotoTools.ts`). 사진 한 장을 받아 같은
픽셀에서 배경만 지운 PNG를 돌려준다. 프롬프트는 보내지 않는다. 도구는 둘이고, 각자의 스위치로 켠다.
둘 다 기본값은 꺼짐이다.

| 도구 | 스위치 | 공급자 원가 | 판매가 | 하한 |
|---|---|---|---|---|
| Recraft `removeBackground` | `IMAGE_RECRAFT_BACKGROUND_REMOVAL_ENABLED` | 요청당 US$0.01 | 20크레딧(750µUSD/크레딧) | 17 |
| Bria RMBG 3.0 (fal `bria/rmbg-3`) | `IMAGE_FAL_BRIA_BACKGROUND_REMOVAL_ENABLED` | 장당 US$0.018 | 26크레딧(885µUSD/크레딧) | 26 |

- 원가에는 다른 옵션과 같은 프롬프트 예산 5,000µUSD를 더해 계산한다. 가격은 2026-11-26에 각 공급자의
  가격 페이지에서 읽었다. Bria의 직접 API도 장당 US$0.018로 같아, 이미 연결된 fal을 쓴다.
- **둘을 함께 부르는 것은 운영자 결정이다(2026-11-26).** 같은 합성 사진 9장을 두 도구에 보낸 결과,
  일반 피사체는 차이가 없었고 갈린 곳은 취향의 문제였다. Recraft는 앞쪽 물건을 함께 남기고(머그잔 옆
  운동화, 유리잔 받침), Bria는 주 피사체 하나만 남긴다. 역광 곱슬머리는 Recraft의 가장자리가 더 깨끗했다.
  Studio 투명 PNG는 켜져 있는 도구마다 요청을 따로 보내 결과를 나란히 보여 주고 사용자가 고른다.
  둘 다 켜지면 합계 46크레딧이고, 한쪽만 켜져 있으면 그 도구만 견적한다.
  **도구마다 독립된 단일 모델 요청이고, 차례로 보낸다.** 각 요청이 자기 예약과 정산을 따로 가지므로, 한 도구의
  예약이 거절되거나 실패해도 다른 도구는 영향을 받지 않고 사용자는 성공한 도구의 가격만 낸다. 동시에 보내지
  않는 이유는 사용자당 동시 이미지 요청 한도(`IMAGE_USER_CONCURRENT_GROUPS`, 기본 1) 때문이다. 앞 요청의
  자리는 결과를 읽을 수 있게 된 직후에 반납되므로, 뒤 요청이 한도 초과로 거절되면 2초 간격으로 두 번까지
  다시 보낸다. 둘 중 하나만 만들어졌으면 화면이 그 사실을 알리고, 다시 누르면 빠진 도구만 요청한다.
  이미 받은 결과는 사진이 바뀔 때까지 화면이 보관하고(결제 화면에 다녀올 때는 초안과 함께 저장),
  두 결과가 모두 보관돼 있고 화면에도 떠 있을 때 다시 누르는 것만 둘 다 새로 만드는 요청으로 본다.
  받았지만 화면에 못 올린 결과는 다시 자르기만 한다. 새로 요청하는 도구의 이전 결과는 버리지 않고
  "다시 요청 중"으로 표시해 두어, 그 요청이 실패하면 다음에는 그 도구만 요청하고, 그사이 결제 화면에
  다녀와도 이전에 결제한 결과를 잃지 않는다. 새 결과를 받지 못한 도구는 실행이 끝난 뒤 이전 결과를 화면에
  다시 올린다. 버튼 아래의 가격은 다음에 누를 때 실제로 요청할 도구의 합계다. 어느 도구든 크레딧 부족이나 견적 변경으로
  거절되면 다른 기능과 같이 크레딧 충전 안내나 견적 새로 고침으로 이어지고, 이 둘은 다른 오류보다 먼저 처리한다.
  한 도구의 요청이 끝나지 않은 채 실패하면(만들어졌지만 결과를 읽지 못함, 응답 유실) 그 요청은 이미 결제됐을 수
  있고 같은 요청 키로만 이어받을 수 있으므로, 다음 도구를 시작하지 않는다. 다시 누르면 그 요청부터 이어받는다.
  크레딧 부족이나 견적 변경으로 거절된 뒤에도 다음 도구는 보내지 않는다(두 도구 모두에 해당하는 사유다).
  끝나지 않은 요청이 하나라도 남아 있는 동안에는 크레딧 부족을 충전 안내로 보내지 않고 일반 실패로 알린다.
  결제 화면에 다녀오면 그 요청을 이어받을 수단이 사라지기 때문이다. 그래서 다시 누를 때는 끝나지 않은 요청을
  새 요청보다 먼저 이어받는다. 이어받고 나면 남은 것이 없으므로 그 뒤의 크레딧 부족은 충전 안내로 이어진다.
  충전 안내로 갈 때 저장하는 초안은 그 순간 화면에 떠 있는 결과, 보관 중인 도구별 결과와 그 표시,
  고른 도구를 담고, 돌아오면 도구별 결과를 다시 잘라 각자의 이름으로 보여 주며 같은 것을 골라 둔다.
  복원이 끝나기 전에 사진을 바꾸거나 다시 누르면 복원 결과는 버리고, 초안이 저장소에서 읽히기 전에
  이미 그렇게 했다면 초안을 적용하지 않는다.
  사진을 바꾸면 이전 사진의 결과와 끝나지 않은 요청은 이어받지 않는다. 다른 Studio 도구와 같은 동작이다.
- 사진은 비율을 유지해 흰색 1024×1024 정사각형에 맞춰 data URL로 보낸다. Recraft에는 `zdr: true`·
  `b64_json`·`image_format: "png"`를 쓰고, fal에는 다른 fal 요청과 같은 플랫폼 헤더(재시도 없음, 요청 미보관,
  결과 15분 만료)를 쓰며 결과 파일은 fal CDN 주소에서만 내려받는다.
- 반환된 PNG가 1024×1024이고 알파 채널이 있을 때만 결과로 받는다. 그 밖의 응답은 과금된 실패로 처리한다.
  저장하는 원본은 §9대로 공급자가 준 바이트 그대로이며 서버는 다시 인코딩하지 않는다.
  Bria는 피사체 안쪽의 대부분을 투명도 240~254로 돌려주므로, 화면이 사진 영역을 잘라 낼 때 240 이상을
  255로 올린다. 내려받는 파일은 그 결과다.
- 도구는 `IMAGE_MODEL_REGISTRY`에 넣지 않는다(`IMAGE_PHOTO_TOOLS`). 그래서 Chat의 모델 선택, 자동 라우팅,
  비교, Admin 카탈로그에 나오지 않는다. 목록에서 빠진 것은 입장 검사가 아니므로, 생성 서비스는 도구를
  소유한 기능(Studio 투명 PNG)이 서버에서 지정한 요청만 받고, 클라이언트가 보낸 모델 ID로는 사진이 있어도
  거절한다. 가격 검사(`check:image-pricing`)는 사진 도구도 함께 본다.
- 2026-11-26 실측(운영자 요청): Recraft는 dev 토큰으로 9건(US$0.09), 모든 응답이 `image.b64_json`에
  1024×1024 알파 PNG를 담았고 10단위를 보고했으며 장당 2~5초였다. Bria는 fal 키로 9건(약 US$0.16),
  `image.url`이 fal CDN의 1024×1024 알파 PNG였고 장당 6~11초였다. 두 도구 모두 불투명 영역의 픽셀이
  입력과 같았다.
- 공급자가 보고한 비용이 판매 시점의 원가보다 크면 초과분을 공급자 예산에 더 청구한다
  (`reportedEditOverageMicroUsd`). 보고 비용이 있는 다른 편집 경로에도 같은 규칙이 적용된다. 과금된 뒤
  결과를 받지 못했거나 저장하지 못한 실패도 같다. 실패는 예약액을 그대로 남기므로, 보고 비용이 예약액을
  넘는 만큼만 더 청구한다(`failureReportedOverageMicroUsd`). fal은 비용을 보고하지 않으므로 Bria는 고정
  가격으로 정산한다.
- 실패한 사진 도구 대상의 재시도는 저장된 대상의 모델 ID로만 다시 요청한다. 호출자가 보낸 ID는 쓰지 않는다.
- Recraft V4 Pro의 생성·편집도 응답이 보고한 단위를 그림을 검사하기 전에 읽어, 과금된 뒤 거절된 응답의
  비용이 실패 정산에 전달된다.

[Recraft 배경 제거 API](https://www.recraft.ai/docs/api-reference/tools/remove-background) · [Recraft 가격](https://www.recraft.ai/docs/api-reference/pricing) · [fal Bria RMBG 3.0](https://fal.ai/models/bria/rmbg-3)

**`disabledReason` 세 값은 서로 다른 사실을 말하며 `check:image-pricing`이
각각을 강제한다.** `price_unverified`는 `verifiedAt`이 비어 있어야 하고,
`worst_case_cost_unbounded`는 `thinkingCapMicroUsd`가 `null`이어야 하며,
`operational_hold`는 `verifiedAt`·`thinkingCapMicroUsd`·`sources`가 모두
채워져 있어야 한다. 세 값을 교체 가능한 라벨로 쓰면 관리자 화면이 실제
차단 원인이 아닌 것을 보고하게 된다.

#### Google 3종의 미결 쟁점 — thinking 상한

thinking은 **API에서 끌 수 없고**(`"enabled by default and cannot be disabled
in the API"`), `thinking_level`의 `minimal`·`high`는 수준 선택이지 토큰 상한이
아니다. 따라서 요청에서 우리가 상한을 거는 방법은 없다.

2026-08-04 워크시트는 대안으로 **모델 카드의 `Output token limit` 전체가
과금 가능한 thinking·text 토큰이라고 가정하는 보수적 유도**를 제시한다.

| 모델 | 최대 출력 토큰 | text·thinking 단가 | 유도된 상한 | 유도된 최소 크레딧 |
|---|---:|---:|---:|---:|
| Flash Image | 32,768 | $3.00/1M | 98,304µUSD | 1K 190 / 2K 228 / 4K 283 |
| Flash Lite | 4,096 | $1.50/1M | 6,144µUSD | 1K 50 |
| Pro Image | 32,768 | $12.00/1M | 393,216µUSD | 1K·2K 592 / 4K 710 |

**결정(2026-08-04): 이 유도를 채택하지 않는다. 공급자 확인을 받는다.**

결정적인 근거는 GenerateContent API 스키마다. `totalOutputTokens`와
`totalThoughtTokens`가 **별도 필드**이고 `maxOutputTokens`는 response
candidate의 한도로 설명된다. 즉 hidden thinking이 32,768 안에 포함된다는
결론은 그럴듯할 뿐이고, **포함되지 않는다면 A-2는 "지나치게 보수적인 상한"이
아니라 상한 자체가 아닌 계산이 된다.** 그 경우 유도값을
`thinkingCapMicroUsd`에 기록하는 것은 안전한 과대 추정이 아니라 잘못된 값을
증명된 값으로 기록하는 일이다.

제품 근거도 같은 방향이다. 유도 상한을 쓰면 Flash Image 1K가 최소
190크레딧으로 `gpt-image-2` Standard 정사각(70)의 약 2.7배가 되어 비교
모델로서 가격을 설명하기 어렵고, Pro Image의 592/710은 확인을 받더라도
보류가 합리적이다.

따라서 Google 3종의 상태는 **가격 확인 완료 / 요청당 상한 조건부**로
분리해 유지한다.

#### 2026-08-05 문서 재조사 — 상한은 **확인된 부재**다

공식 문서를 다시 훑은 결과, 이 쟁점은 "아직 안 읽은 페이지"가 아니라
**읽었고 그 문장이 없다**로 확정한다.

- Interactions API reference는 `generation_config.max_output_tokens`를
  "응답에 포함할 최대 토큰 수"로 정의하고, 사용량을
  `usage.total_output_tokens`·`usage.total_thought_tokens`·`usage.total_tokens`
  로 **분리 보고**한다. 둘의 합이 상한 이하라는 연결 문장은 없다.
  (`https://ai.google.dev/api/interactions-api`)
- thinking 문서도 비용을 output + thinking의 합으로 설명하고 두 사용량을
  별도 필드로 보고할 뿐, `max_output_tokens`가 그 합을 제한한다고 명시하지
  않는다. (`https://ai.google.dev/gemini-api/docs/thinking`)
- 모델 카드의 출력 한도(Flash Image 32,768 / Flash Lite 4,096 /
  Pro Image 32,768)는 **같은 미정의 수량에 대한 한도**이므로 연결을 대신
  제공하지 못한다.
- 포럼 답변·검색 요약·제품 책임자 전언은 §12의 공식 본문 요건을 충족하지
  않으므로 근거에서 제외한다.

> **판정**: 공식 페이지는 `max_output_tokens`와 thinking 사용량을 각각
> 설명하지만 `total_output_tokens + total_thought_tokens`가 해당 상한 이하라고
> 보장하지 않는다.

**2026-08-14 실측이 이 질문을 부정으로 닫았다.** `gemini-3.1-flash-lite-image`에
`max_output_tokens: 2048`을 보낸 요청이 output 1,602 + thinking 931 = **2,533**을
과금 대상 usage로 보고하고 완성된 이미지를 반환했다. 이 파라미터는 요청 파라미터
이지 비용 천장이 아니다. 아래 "staging 실측 계획"은 그 실행의 절차 기록으로
남기며, **해소 경로가 아니다** — 실행됐고 답은 부정이다. 전체 결과와 표본은
`.github/audits/image-model-verification-worksheet.md` §I.

세 모델은 `worst_case_cost_unbounded`를 유지한다. 재검토 조건은 Google이 thinking
토큰 상한을 거는 요청 파라미터를 제공하거나, 공식 문서가 과금 대상의 상한을
명시하는 경우다. (2026-11-13: Flash·Flash Lite는 아래 "측정된 한도 + 여유"로
`operational_hold`가 됐다. Pro는 그대로다.)

**상한인지 아닌지는 데이터가 아니라 코드가 정한다 (2026-10-21).** 동적 카탈로그의
가격 개정은 `thinkingCapMicroUsd`에 숫자를 적을 수 있지만, 그 숫자가 상한이 되려면
우리가 보내는 요청이 그것을 지킬 수 있어야 한다. `imageThinkingCapEnforced`
(`lib/imageModelRegistry.ts`)가 provider별로 답한다 — OpenAI·xAI는 이미지 요청에
thinking 과금이 없고, Google 직접 호출은 토큰 과금이고, 실측으로 한도를 잰 모델(아래 "측정된 한도 + 여유")만
그 한도로 묶인다. fal은
gateway라 **endpoint별로** 답한다(2026-11-07, `FAL_ENDPOINT_PROFILES`,
`lib/falImageRequest.ts`, §16.9): Nano Banana 2는 요청이 고정한
`thinking_level: "high"`에 대한 요청당 고정 할증(`FAL_HIGH_THINKING_SURCHARGE_MICRO_USD`
= 2,000)이라 cap이 그 이상일 때만 상한이고, Qwen Image 3는 이미지당 과금이라 0이
상한이며, Nano Banana 2.1은 토큰 과금에 상한 파라미터가 없어 Google 직접 호출과 같이
상한이 없다. 표에 없는 fal endpoint도 상한이 없다. 그래서 cap을 적은 미실측 Google·Nano
Banana 2.1 개정, cap이 할증보다 작은 Nano Banana 2 개정, 표에 없는 endpoint의 fal
개정은 판정·최악 원가·어댑터 dispatch에서 모두 거절된다. Google이나 Nano Banana 2.1을
여는 것은 개정이 아니라 이 표를 바꾸는 코드 변경이다.

2026-10-14 갱신된 thinking 가이드(`https://ai.google.dev/gemini-api/docs/thinking`)는
`max_output_tokens`가 thought 토큰을 포함한 hard cutoff라고 적는다. 이미지 모델에 대한
문장이 아니고 위 2026-08-14 실측과 반대다. 재검토 조건의 문서 쪽이 충족됐을 수 있지만,
상한으로 쓰려면 새 실측(유료, §15 예산 승인 필요)이 먼저다.

#### 측정된 한도 + 여유 (2026-11-12 재실측, 2026-11-13 운영자 결정)

운영자 승인으로 2026-11-12에 Flash·Flash Lite를 23건 다시 쟀다
(`.github/audits/image-model-verification-worksheet.md` §J).

- thinking을 `high`로 강제하고 상한 2,048을 보낸 10건은 모두 output + thinking이
  상한 이하였고 이미지 없이 멈췄다. 2026-08-14의 2,533(이미지 반환)과 다른 동작이다.
- `thinking_level`을 생략한 12건은 thinking counter가 0이고 output이 1,575–1,699였다.
- 상한 1,536에서는 1,610을 보고하고 이미지를 반환했다. **엄격한 상한은 아니다** —
  이미지 한 장은 통째로 나오므로 상한을 넘을 수 있다.

**결정: 엄격한 상한 대신 "측정된 한도 + 여유"로 최악 원가를 정한다.** 이미지가 아닌
과금 토큰(텍스트·thinking)의 최악을 요청이 보내는 `max_output_tokens`의 2배로 잡고,
모델의 텍스트 출력 단가를 곱한 값을 thinking cap으로 쓴다. 2배는 두 실측을 모두
덮는다(8월: thinking과 output이 각각 상한 아래, 11월: 합계가 상한 아래). 이미지 자체의
원가는 옵션의 장당 원가다.

| 모델 | 보내는 상한 | 텍스트·thinking 단가 | thinking cap | 최소 크레딧(1K) |
|---|---:|---:|---:|---:|
| `gemini-3.1-flash-image` | 2,048 | $3.00/1M | 12,288µUSD | 94 |
| `gemini-3.1-flash-lite-image` | 2,048 | $1.50/1M | 6,144µUSD | 50 |

코드: `GOOGLE_IMAGE_OUTPUT_LIMIT_BOUNDS`(`lib/imageModelRegistry.ts`). 조건은 셋이다.

1. **잰 요청만 유효하다.** 모델이 그 표의 상한(2,048)을 보내고 `thinking_level`을
   고정하지 않을 때만 cap이 성립한다(`imageThinkingCapEnforced`). 다른 상한이나
   thinking level을 가진 런타임 행은 판정·어댑터에서 거절된다.
2. **표에 없는 Google 모델은 그대로 `per_token_uncapped`다.** 한도를 정하는 길은 둘이다:
   코드 표에 행을 더하는 코드 변경, 또는 Admin에서 그 모델을 실측하고 운영자가 조건을
   확정하는 것(아래 "Admin에서 실측으로 확정한 과금 조건"). 어느 쪽이든 유료 실측과 운영자
   승인이 먼저다.
3. **정산은 cap 전액으로 한다.** thinking counter가 0이어도 사고 텍스트가 output에
   들어 과금되므로 0으로 정산하지 않는다(`settledThinkingCostMicroUsd`). 응답이 cap보다
   많이 과금했으면 그 실제 값으로 정산하고, 예약을 넘은 금액은 provider 예산에 더한다.
   이미지 없이 끝난 실패 응답, 이미지를 받은 뒤 저장·정산이 실패한 경우도 같다. 이미지 원가는
   응답이 보고한 이미지 토큰을 1K 한 장의 토큰 수(1,120)로 나눈 장수만큼 센다 — 이미지가 두 장
   온 응답은 파서가 거절해도 두 장 값이 과금됐다.
4. **과금됐을 수 있는 실패는 다시 보내지 않는다.** 예약은 요청 한 번의 최악만 잡는다.
   Google 경로는 rate limit(429)만 재시도하고, 응답 유실·timeout·5xx·이미지 없는 응답은
   재시도하지 않는다.

이 결정은 문서화된 상한이 아니라 관측에 기대므로 두 장치를 둔다. 이미지 토큰을 뺀
output + thinking이 상한의 2배를 넘는 응답은 이미지가 있든 없든
`image_google_output_over_measured_bound`로 기록되고, 그 초과분까지 반영된 provider
예산(§8, `IMAGE_PROVIDER_GOOGLE_COST_MICROUSD_PER_DAY`·`_PER_MONTH`)이 지출을 최종
차단한다. 그 기록이 나오면 Google 모델을 보류하고 다시 잰다.

켜는 절차는 다른 모델과 같다: 판매 크레딧을 담은 가격 개정(§3·§4 승인), Google 예산
env, 그리고 Admin 카탈로그의 켜기. seed는 `operational_hold`·가격 없음으로 남는다.

#### Admin에서 실측으로 확정한 과금 조건 (2026-11-13)

공식 문서만으로 장당 원가를 정할 수 없는 모델은 Admin Console(모델 카탈로그 › 이미지)의
"실측"으로 과금 조건을 재고, 운영자가 확정한다. 코드 변경도 로컬 스크립트도 필요 없다.
기존 코드 표(`GOOGLE_IMAGE_OUTPUT_LIMIT_BOUNDS`, `IMAGE_PER_IMAGE_BILLED_MODELS`)는
기본값으로 남고, 같은 provider 모델에 확정 기록이 있으면 그 기록이 먼저다.

| 조건 종류 | provider | 실측 방법 | 확정되면 |
|---|---|---|---|
| `per_image_no_thinking` | qwen | 어댑터가 보내는 요청 그대로 표본 생성, 모든 표본이 이미지 1장이고 생성 토큰 사용량 보고가 없음 | `qwen-image-` 밖의 모델(예: `wan2.7-image`)도 thinking cap 0 |
| `measured_output_limit` | google | 정한 `max_output_tokens`, thinking level 없이 표본 생성, 모든 표본이 이미지를 반환하고 텍스트·thinking이 한도의 2배 이하 | 위 "측정된 한도 + 여유"와 같은 규칙. 런타임 모델은 그 한도를 보낸다. 코드 seed 모델과 다른 한도는 확정 거절 |
| `tokens_per_image` | openai, minimax | 품질×크기 옵션별 표본(MiniMax는 medium 1024×1024 하나), 응답의 `usage.output_tokens` | 초안이 "문서의 이미지 출력 토큰 단가 × 실측 토큰 수"로 장당 원가를 계산. 같은 옵션에서 값이 흔들리면 최댓값의 2배 |

- **유료 호출이다.** env `IMAGE_BILLING_MEASUREMENT_ENABLED`가 켜져 있을 때만(기본 꺼짐,
  켜는 것은 운영자 결정) 운영자가 화면에서 표본 수와 최대 비용을 보고 승인해야 시작된다.
  표본은 한 번에 12건 이하, 최대 비용은 $10 이하이고, 최대 비용은 계획의 최악(표본 수 ×
  표본당 상한) 이상이어야 한다. 진행 중인 실측은 2시간이 지나야 "끊김"으로 보고 다음 실측을
  허용한다(가장 느린 실행 약 91분보다 길다). 끊긴 실측이 잡아 둔 최대 비용은 돌려놓지 않는다.
- **provider 예산(§8)에서 최대 비용을 먼저 잡고** 끝나면 쓰지 않은 만큼 돌려놓는다. 표본은
  "지금까지 쓴 비용 + 표본당 상한"이 최대 비용 안에 있을 때만 보내고, 한 표본이 상한을 넘게
  과금되면 거기서 멈추며 넘은 금액은 예산에 더한다. 사용량을 읽지 못한 표본은 상한으로 센다.
  0원으로 세는 것은 생성 요청을 provider가 바로 거절한 4xx뿐이다 — 생성된 이미지를 받아 오다
  난 4xx(Qwen 결과 다운로드)는 과금된 것으로 센다. 표본 하나는 요청 하나다: rate limit을 포함해
  어떤 실패도 재시도하지 않는다(OpenAI·Google·Qwen 모두). 한 번에 하나의 실측만 돈다.
- 이미지는 저장하지 않고 사용자 크레딧·대화에 닿지 않는다. 표본마다 토큰·이미지 유무·보고된
  사용량·비용만 `ImageBillingMeasurement`에 남는다. 시작과 종료는 감사 기록을 쓴다.
- **측정 결과가 스스로 조건을 확정하지 않는다.** 판정(`measurementVerdict`)은 조건을 제안할
  뿐이고, 운영자가 "이 조건으로 확정"을 눌러야 `ImageModelBillingTerms`(append-only, 최신 행이
  유효)에 기록된다. append-only는 DB trigger가 강제한다(UPDATE·DELETE·TRUNCATE 거절). OpenAI
  판정은 계획한 모든 표본이 이미지와 토큰 수를 보고해야 확정할 수 있다. 조건이 확정된 모델은
  판정이 옵션별 원가가 "확정 이미지 출력 단가 × 확정 이미지 토큰 수" 이상인지도 본다
  (`price_below_measured_cost`; OpenAI는 옵션별 토큰, Google은 장당 이미지 토큰). 다시 재서
  토큰이 늘면 기존 가격 개정은 새 초안을 적용할 때까지 서비스되지 않는다. 조건이 확정된
  코드 seed 모델도 행이나 가격 개정이 없어도 다시 판정한다. 확정 때 서버가 저장된 표본으로 판정을 다시 계산하고, 출처 URL은
  `isOfficialSourceUrl`을 통과해야 하며, 감사 기록과 한 transaction으로 커밋된다.
- 확정된 조건은 판정(`judgeImageModel`, `imageThinkingCapEnforced`), 어댑터, 예약 snapshot의
  `measuredNonImageBound`, 초안(`imageDraftFromAnswer`)이 함께 읽는다. 켜는 절차는 그대로다:
  새 가격 초안 → 판매 크레딧 확인과 적용 → 켜기.

#### 남은 증거는 산문이 아니라 과금 신호다 — staging 실측 절차 (2026-08-14 실행 완료, 판정 부정)

`npm run measure:google-image-thinking-cap`이 이 절차를 수행한다. **매 실행이
실제 유료 이미지 생성**이므로 `--i-accept-the-cost` 없이는 아무것도 보내지
않고, §15의 eval 예산 승인이 선행돼야 한다.

1. 모델별로 `1K`·`1:1`·image-only 요청을 실행한다.
2. `max_output_tokens`를 **명시**한다.
3. 지원 모델은 `thinking_level: "high"`로 thinking 발생 가능성을 높인다.
4. 각 응답에서 `usage.total_output_tokens + usage.total_thought_tokens`를
   계산한다.
5. 그 값이 요청한 `max_output_tokens` 이하인지 확인한다.
6. 복잡한 프롬프트 여러 개와 **둘 이상의 상한값**으로 반복한다.
7. **낮은 상한에서 실제 제한 동작(`incomplete` 등)이 한 번 이상 나타나야
   한다.** 항상 상한보다 한참 낮게 쓴 표본만으로는 상한 강제를 입증할 수
   없다 — 스크립트는 이 경우를 `inconclusive_limit_never_bound`로 보고하며
   통과로 세지 않는다. 카드 한도가 가장 낮은 `gemini-3.1-flash-lite-image`
   (4,096)가 첫 측정 대상으로 가장 유용하다.
8. 요청 JSON·원본 응답·모델 ID·응답 ID·실행 일시를 감사 증거로 보존한다.

**이미지가 없는 응답도 표본이다.** 상한이 실제로 물린 표본은 정의상 완성된
이미지가 없다. production parser(`parseGoogleImageResponse`)는 "정확히 한 장"이
아니면 fail-closed로 거절하는데 — 과금할 대상이 없으니 옳다 — 측정을 그 parser
하나로만 읽으면 **가장 비싸게 산 최고의 증거를 버린다.** 두 질문을 분리한다:
과금 가능한 이미지인가(`parseGoogleImageResponse`)와 무엇이 과금됐고 왜
멈췄는가(`readGoogleImageInteraction`). 후자는 이미지를 요구하지도 반환하지도
않으므로 전자의 우회로가 될 수 없고, production 경로가 후자로 응답을 승격해서는
안 된다.

**한 프롬프트의 반복은 한 프롬프트의 증거다.** 모델이 얼마나 생각하는지는
무엇을 물었는지의 함수이므로, `--repeats`를 올려도 §12의 "복잡한 프롬프트
여러 개"는 충족되지 않는다. 스크립트는 서로 다른 비용 축(조밀한 라벨 기하 /
다국어 문자 렌더링)을 가진 내장 프롬프트 2종을 `--prompts`로 제공하고,
한 프롬프트의 표본만으로는 긍정 판정(`consistent_with_limit_bounding_billable_output`)
을 내지 않는다 — `consistent_but_single_prompt`로 보고한다. 반증은 한
프롬프트로도 성립하므로 이 제약은 긍정 판정에만 적용한다.

**첫 반증 또는 첫 판독 불능에서 즉시 멈춘다.** 상한을 넘긴 표본 하나가 질문을
끝내고, 두 번째 표본이 그것을 더 참으로 만들지 못한다. 판독 불능·usage 미보고
이후의 숫자도 신뢰할 수 없다. 스크립트가 `stoppedEarly`와 `sentCalls`를
보고한다.

**스크립트는 금액을 집행하지 않는다.** 호출 수(`--prompts x --repeats`)만
제한하며, §15의 예산은 인자를 고르는 사람이 지킨다. "도구가 막아 줄 것"에
기대지 않는다.

**스크립트는 adapter와 같은 request builder·같은 registry helper를 통해서만
요청을 만든다.** 측정 대상은 production이 실제로 과금당하는 요청이므로, 한쪽만
바뀐 요청으로 얻은 수치는 근거가 되지 않는다. 실제로 한 번 어긋난 적이 있다 —
adapter가 Google의 delivery MIME(`image/jpeg`)을 반영한 뒤에도 스크립트는 자체
표현식으로 PNG를 요청해 같은 HTTP 400을 다시 냈다. 지금은 delivery MIME을
`imageDeliveryMimeType()` 한 곳에서 정하고,
`scripts/security-regression-check.mjs`가 두 호출부 모두 그 helper를 쓰는지
검사한다.
   API key와 사용자 프롬프트는 로그에 남기지 않는다(스크립트는 프롬프트를
   sha256 앞자리로만 기록한다).

**`usage.total_tokens`는 입력 토큰까지 포함하므로 `max_output_tokens`와 직접
비교하지 않는다.** 코드에서는 `googleBillableOutputTokens()`가 비교 대상
수량을 이름으로 고정한다.

#### adapter는 선행하고 활성화는 하지 않는다

Interactions API adapter(`lib/googleImageRequest.ts`,
`imageProviderAdapter.ts`의 `generateWithGoogle`)는 **비활성 상태에서 선행
구현**한다. `generateImageWithProvider`가 `disabledReason`이 있는 모델을
dispatch 전에 거부하므로 실행 경로가 없고, 위 실측 자체가 이 코드를 통해야
하기 때문이다. **adapter 구현은 활성화 승인도 판매가 확정도 아니다.**

- 요청·응답 어휘는 **Interactions API 하나만** 쓴다. GenerateContent는 같은
  요청을 다른 이름으로 표현하며(`generationConfig.maxOutputTokens`,
  `candidates[].content.parts[].inlineData.data`,
  `usageMetadata.thoughtsTokenCount`) `imageConfig`는 deprecated다. 두 어휘를
  섞은 body는 그럴듯해 보이면서 틀린다 — security regression check가 강제한다.
- 인증은 `x-goog-api-key`이며 OpenAI식 bearer token이 아니다.
- **`model_output` step만 읽는다.** thinking 과정에서 중간 이미지가 나올 수
  있고, 완성본 요금을 받으면서 습작을 저장하는 실패는 둘 다 그럴듯한 그림이라
  아무도 눈치채지 못한다. 전달된 이미지가 1장이 아니면 fail-closed다.
- `thinking_level`은 **모델별 profile**에 둔다. 지원 여부가 균일하지 않으므로
  값이 없으면 필드를 아예 보내지 않는다.
- `ImageModelProfile.maxOutputTokens`는 **비용 상한이 아니다.** 모델 카드가
  공표한 수치이자 매 요청이 보내는 값일 뿐이고, 상한 성립 여부는 여전히
  `priceVerification.thinkingCapMicroUsd`(현재 `null`)가 답한다. 이 둘을
  혼동하지 않도록 unit test와 regression check가 함께 고정한다.

#### 판매 크레딧은 별도 승인이다

위 수치는 전부 `minimumCreditsForImageOption()`이 내는 **수학적 바닥값**이다.
마진·가격 drift·환불 위험을 반영한 판매 크레딧은 제품 책임자가 승인한다.

**승인 이력**

| 모델·옵션 | 바닥값 | 승인 판매가 | 원가/크레딧 | 900µ 상한 대비 여유 | 승인일 |
|---|---:|---:|---:|---:|---|
| Grok Imagine 1K | 62 | **75** | 733µUSD | 18.5% | 2026-08-04 |
| Grok Imagine 2K | 84 | **100** | 750µUSD | 16.7% | 2026-08-04 |
| 첨부 사진 편집 가산 — GPT Image 2 | — | **+90** (편집 1회 105~340) | 최악 871µUSD | 3.2% | 2026-11-12 |
| 첨부 사진 편집 가산 — Grok Imagine 1K | — | **+10** (편집 1회 85) | 최악 765µUSD | 15.0% | 2026-11-12 |
| 첨부 사진 편집 가산 — Nano Banana 2 1K | — | **0** (편집 1회 120) | 생성가와 같음 | — | 2026-11-12 |

첨부 사진 편집 가산은 운영자가 2026-11-12에 현재 값 그대로 승인하고
production(`Tomverse` 서비스)에 `IMAGE_EDIT_ENABLED=true`를 켜도록 지시했다.
GPT Image 2의 +90은 실측 원가(정사각 1,024토큰)의 약 10배라 운영 데이터가 쌓이면
다시 본다.

1K 75크레딧은 `gpt-image-2` Standard 정사각(70)보다 7%만 높아 비교 화면에서
설명 가능한 차이다. 운영 데이터가 쌓인 뒤(예: 30일 또는 성공 500건) 실패·
환불률이 낮으면 70/95로 낮추는 재검토가 가능하다.

**승인된 가격은 `operational_hold` 상태에서도 `prices`에 기록한다.** 가격
질문이 끝났다는 것이 이 사유의 의미이고, `check:image-pricing`이 비활성
상태에서도 바닥값을 검사한다. 승인 수치를 주석에 두었다가 출시일에 손으로
옮기는 것이 더 위험하다. 나머지 두 사유(`price_unverified`,
`worst_case_cost_unbounded`)는 여전히 `prices`가 비어 있어야 한다.

Grok 활성화(2026-08-05)가 이 규칙의 결과다: hold 해제는 `disabledReason`
한 줄 변경이었고 가격을 다시 입력하지 않았다. 현재 `operational_hold`를 쓰는
모델은 없지만 사유와 그 검사는 그대로 유지한다.

#### xAI 활성화 순서 (2026-08-05, 실행 기록)

1. adapter(`lib/xaiImageRequest.ts`) 구현 — 활성화와 별개 결정.
2. **환경변수를 코드보다 먼저 배포**: Railway `Tomverse` 서비스,
   production `IMAGE_PROVIDER_XAI_COST_MICROUSD_PER_DAY=50000000` /
   `_PER_MONTH=500000000`, staging 둘 다 floor `10800000`.
   `disabledReason`이 `null`이 되는 순간 xAI가 활성 provider가 되므로,
   flag가 켜진 환경에 예산이 없으면 `/api/ready`가 그때부터 실패한다.
3. registry `disabledReason: null` 배포. production flag는 OFF 유지(§15).
4. staging flag ON → 1K 정사각 1회 생성 + gpt-image-2와 2-모델 비교 1회.

#### Qwen 직접 어댑터 (2026-11-07, 기본 꺼짐)

Alibaba Cloud Model Studio International(싱가포르) 동기 endpoint
(`dashscope-intl.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation`,
채팅과 같은 `DASHSCOPE_API_KEY`)를 부르는 `lib/qwenImageRequest.ts`와
`generateWithQwen`이 있다. **adapter 구현은 활성화가 아니다.** 코드 seed에 Qwen 모델이
없으므로 운영자가 런타임 카탈로그 프로필과 가격 revision을 추가하기 전에는 실행 경로가
없고, 추가해도 production에서 `IMAGE_PROVIDER_QWEN_COST_MICROUSD_PER_DAY`·`_PER_MONTH`가
없으면 판정이 `provider_budget_missing`으로 거절한다.

- 요청 고정: `size: "1024*1024"`(2.0 기본은 한 변 2048), `n: 1`, `watermark: false`,
  `prompt_extend: false`. `enable_thinking`은 `prompt_extend=true`를 요구하므로 꺼진다.
  이미지당 과금이고 가격표에 thinking·프롬프트 재작성 별도 과금이 없어
  `IMAGE_PROVIDER_THINKING_BILLING.qwen = "not_billed"`이다. 이 판단은 가격을 읽은
  `qwen-image-*` 계열에만 적용된다(같은 endpoint의 `z-image-turbo`는 prompt_extend를 따로
  과금한다). 다른 Qwen 모델은 `worst_case_cost_unbounded`로 판정된다. 따라서 최악 원가는
  출력가 + 프롬프트 예산 5,000µUSD이고, 예컨대 2.0은 40,000µUSD · 바닥 45크레딧이다.
  **바닥은 판매가가 아니다** — 판매 크레딧은 별도 승인이다(§12 조건 5).
- 재시도하지 않는다. 장당 과금에서 응답을 잃은 성공 뒤의 재시도는 두 번째 이미지를 산다.
- 결과는 24시간 유효한 URL이다. https로 싱가포르 공개 OSS endpoint
  `<bucket>.oss-ap-southeast-1.aliyuncs.com`만 따라가고(접미사가 아니라 허용 목록이다 —
  `.aliyuncs.com`에는 `-internal` 내부망 endpoint와 본토·홍콩 리전도 있다) redirect는
  따르지 않는다. 본문은 선언 길이와 무관하게 읽는 동안 16 MiB로 제한하고, 파일의 MIME이
  프로필 저장 허용 목록에 있고 헤더가 1024×1024여야 저장한다.
- `IMAGE_ALIBABA_EDIT_ENABLED`가 켜져 있으면 Qwen Image 3.0·Pro와 Wan 2.7·Pro는
  1K 정사각 사진 편집을 지원한다. Qwen Image 3.0은 입력 사진당 $0.003을 예약한다.
  Wan 2.7 편집 API는 `prompt_extend`를 지원하지 않으며, 요청은 `enable_sequential: false`,
  `n: 1`로 고정한다. 두 모델의 싱가포르 편집은 출력 장당 과금이다.
  [Wan 편집 API](https://www.alibabacloud.com/help/en/model-studio/wan-image-edit)

**미확인 — 활성화 전에 유료 smoke로 확인한다.** API 레퍼런스의 결과 URL 예시는 3.0·2.1 모두
`dashscope-result-sz.oss-cn-shenzhen.aliyuncs.com`, 즉 **중국 본토 버킷**이고, 싱가포르
배포의 결과 저장 리전을 적은 문장은 없다. `lib/providerDataDestinations.ts`의 Qwen 행은
저장을 SG 약정, 처리를 `NOT_PINNED`로 적고 있으며 이미지 결과가 본토를 경유하거나 본토에
저장되는지는 확인되지 않았다. 그래서 `isQwenAssetUrl`은 싱가포르 공개 endpoint만 받는다 —
본토 호스트가 오면 조용히 저장하지 않고 smoke가 실패한다. 실제 싱가포르 결과 호스트가 다른
이름이면 그 증거로 허용 목록을 고친다. 거절해도 공급자 쪽 저장은 되돌리지 못하므로, 실제
호스트 확인이 활성화의 선행 조건이다.

활성화 순서: ① 판매 크레딧 승인 ② 약관 4.48 판단 ③ 키 확인 ④ staging에 예산 env 선배포
⑤ staging 런타임 카탈로그에 프로필 + 공식 출처(`www.alibabacloud.com`) 가격 revision을
추가하고 켜기 ⑥ staging 유료 생성 1회로 결과 호스트 리전·1024×1024·`usage` 장수 확인
⑦ production 예산 env 선배포 후 같은 카탈로그 행 추가. smoke는 adapter를 거치므로 카탈로그
행이 먼저 있어야 한다(fal처럼 별도 smoke 스크립트는 없다).

#### BFL 직접 어댑터 (2026-11-16, 2026-11-17부터 기본 켜짐)

Black Forest Labs API(`api.bfl.ai`, `x-key: $BFL_API_KEY`)의 FLUX 3 이미지 endpoint를
부르는 `lib/bflImageRequest.ts`와 `generateWithBfl`이 있다. fal 경유가 아니라 직접
호출이다(운영자 결정 2026-11-16: fal에 비교 모델 둘이 몰리지 않게, 외부 처리자를 늘리지
않게). 신규 공급자 조사가 `black-forest-labs`로 올린 discovery 항목은
`runtimeImageProviderFor`가 `bfl`로 이어 카탈로그 초안 링크를 준다.

**기본 켜짐 (운영자 결정 2026-11-16).** 두 모델이 코드 seed에 활성으로 들어 있다.
판매 크레딧은 같은 날 승인했다: FLUX 3 Image **75크레딧**(medium, 크레딧당 최악 707µUSD),
Klein **20크레딧**(low, 700µUSD). Grok Imagine(733)·Nano Banana 2(725)와 같은 여유다.
활성 모델이 생기면 `bfl`이 활성 provider가 되므로 `BFL_API_KEY`와
`IMAGE_PROVIDER_BFL_COST_MICROUSD_PER_DAY`·`_PER_MONTH`가 코드보다 먼저 배포돼 있어야 한다
(운영자가 2026-11-17 배포 완료를 알림). 활성 이미지 모델이 다섯이 되어 composer는 선택한
모델만 줄에 두고 나머지를 "모델 더 보기" 뒤에 둔다(`IMAGE_INLINE_MODEL_DISCOVERY_LIMIT` 3).

- 대상은 요청 스키마와 가격을 읽은 `flux-3-image`·`flux-3-image-klein`뿐이다
  (`https://api.bfl.ai/openapi.json`, 2026-11-16). FLUX.2는 메가픽셀 과금이고 스키마가 달라
  요청을 만들지 않으며 thinking 판정도 `null`(`worst_case_cost_unbounded`)이다.
- 요청 고정: `resolution: "1k"`, `aspect_ratio: "1:1"`(기본 `auto`는 프롬프트가 모양을
  고른다), `safety_tolerance: 2`. FLUX 3 Image는 `grounding: false`(기본 true는 프롬프트를
  웹·이미지 검색에 보낸다)와 `version: "latest"`(현재 유일한 값), Klein은
  `output_format: "png"`. `seed`와 `user`는 보내지 않는다. 편집 요청만 `images`에
  인라인 사진 한 장을 보내며, 생성과 같은 출력 가격을 사용한다.
- 가격표: 해상도 등급별 장당 과금이고 "prompts are included at no extra charge"이며 거절·
  실패·moderation으로 보류된 출력은 과금하지 않는다. 그래서
  `IMAGE_PROVIDER_THINKING_BILLING.bfl = "not_billed"`이고 최악 원가는 출력가 + 프롬프트
  예산 5,000µUSD다. 바닥은 Image 53,000µUSD → **59크레딧**, Klein 14,000µUSD →
  **16크레딧**이고, 판매가는 위의 75·20이다.
- 비동기 흐름: submit 한 번(재시도 없음 — 응답을 잃은 submit도 과금 작업일 수 있다) →
  응답의 `polling_url`을 1초마다 조회(조회는 무료라 실패·429·5xx는 다시 묻는다) →
  `Ready`의 서명 URL(10분 유효)을 키 없이 받는다. 키를 보내는 polling URL과 이미지 URL은
  모두 https `*.bfl.ai`여야 하고 redirect는 따르지 않는다. submit·조회·다운로드는 하나의
  `IMAGE_PROVIDER_TIMEOUT_MS` 안에서 끝나야 한다.
- `Request Moderated`·`Content Moderated`는 `provider_moderation_rejected`이고, 그 밖의
  끝 상태는 실패다. 402(BFL 선불 잔액 부족)는 사용자 오류가 아니라 `provider_failed`다.
- 파일은 프로필 저장 허용 MIME(기본 JPEG·PNG), 16 MiB 이하, 1024×1024여야 저장한다.
  BFL이 응답에 주는 `cost`·`output_mp`는 `providerUsage`에 기록만 하고 가격 계산에 쓰지
  않는다.
- 사진 편집은 `IMAGE_BFL_EDIT_ENABLED`로 제어하며, 공급자 예산과 기존 크레딧 한도를 적용한다.

**개인정보 고지.** 켜는 diff에서 `lib/providerDataDestinations.ts`에 BFL 행을 넣었다
(같은 이유로 그동안 빠져 있던 fal 행도). 행의 provider 타입이 채팅 공급자만 받던 것을
이미지 공급자까지 넓혔고, 활성 이미지 공급자가 행 없이 남지 않게 테스트가 막는다. BFL 행은
`unproven`이라 개인정보 처리방침 표에 "확인되지 않음"으로 보인다. 수신 법인만 적었다
(Black Forest Labs Inc., 개인정보 처리방침 기준).

**미확인 — 켠 채로 남은 질문.** ⓪ **학습 사용.** BFL 개인정보 처리방침은 입력과 출력을
"train and improve our AI models"에 쓸 수 있고 이메일(privacy@blackforestlabs.ai, 제목
"Training Opt Out")로 거부할 수 있다고 쓴다. 같은 문서는 계약에 따라 처리하는 business
고객의 콘텐츠에는 적용되지 않는다고도 쓴다. Tomverse API 계정에 어느 쪽이 적용되는지
확인되지 않았다. 확인 전까지는 학습에 쓰일 수 있다고 보고, 거부 요청을 보내는 것이
운영자 결정으로 남아 있다. ① BFL 문서에 프롬프트·결과의 보관 기간과 처리 리전을 적은
문장이 없다(전달 host는 리전별 `delivery.*.bfl.ai`). ② `1k`·`1:1`이 정확히 1024×1024를 내는지, FLUX 3 Image가 어떤 MIME으로
주는지는 실제 생성으로만 안다 — 다르면 adapter가 저장하지 않고 실패하며 그 요청은
환급된다. 첫 실제 생성 결과로 확인한다. ③ `version`이 `latest`뿐이라 같은 id가 다른
release를 가리킬 수 있다. 날짜 태그가 생기면 고정한다.

끄는 방법: Admin › Models 카탈로그에서 해당 행을 hold로 두면 새 요청을 받지 않는다(코드
배포 없이 되돌릴 수 있다).

#### 등록-비활성은 사용자에게 보이지 않는다 (2026-11-13 운영자 결정)

사용자 화면의 이미지 탭은 지금 실행할 수 있는 모델만 표시한다
(`docs/ui-contracts/image-generation-workspace.md`). 가격 미검증, 최악 원가 미확정,
운영 보류는 운영 상태이므로 Admin 카탈로그에서만 보인다. 이전에는 "준비 중"으로
함께 보였으나, 고를 수 없는 행이 선택 창을 채운다는 판단으로 바꿨다. 각 행은 채팅
목록과 같은 공급자(모델 소유자) 아이콘을 쓴다.

#### 크기 체계 — 단계적 확장 (2026-08-04 결정)

`ImageSize`는 `1024x1024`·`1536x1024`·`1024x1536` 세 값이며, **제품 옵션과
OpenAI의 실제 픽셀 문자열을 한 값에 섞고 있다.** Google의 0.5K·2K·4K와 xAI의
2K는 표현할 수 없고, **Google의 1K landscape는 `1536x1024`와 픽셀 규격이
다르다** — 문자열 치환으로는 해결되지 않는다.

결정: **xAI는 1K 정사각만 먼저 출시한다.** 1024×1024는 현재 OpenAI 정사각과
정확히 같아 cross-provider 비교가 가장 공정하다. Google 또는 xAI 2K를 열기
전에 아래 구조로 확장한다.

- 제품 선택은 `resolutionTier` + `aspectRatio` 두 축으로 표현한다.
- provider adapter가 이를 provider별 `size` 또는 `resolution`·`aspect_ratio`로
  변환한다.
- 결과에는 실제 디코딩된 `width`·`height`를 기록한다.
- 감사 snapshot에 provider로 전송한 실제 파라미터를 보존한다.
- 기존 `size` 값은 과거 기록으로 유지하고 **소급 치환하지 않는다.** 그 컬럼의
  의미는 "실제 픽셀 규격"이므로, `1k|16:9` 같은 새 제품 옵션 의미를 그 컬럼에
  넣어 재사용하지 않는다. 새 옵션은 snapshot 안에 별도로 보존한다.

비교 가능 여부는 같은 `resolutionTier + aspectRatio`로 판정하되, 결과 화면에는
실제 픽셀 크기를 표시한다.

**진행 상황(2026-08-04)**

| 단계 | 상태 |
|---|---|
| tier·aspect 어휘와 provider 변환 (`lib/imageResolution.ts`) | 완료 |
| 실제 디코딩된 `width`·`height` 기록 (`ImageGeneration.outputWidth/Height`) | 완료 |
| 전송 파라미터 감사 snapshot (`ImageGeneration.providerRequestParams`) | 완료 |
| 정산을 예약 snapshot에 고정 | 완료 (2026-08-04) |
| 가격표를 (tier, aspect) key로 이전 | **미착수 — 첫 다중 해상도 모델 도입과 함께. `pricingVersion`은 올리지 않는다** |
| UI 크기 선택지 두 축 분리 | 미착수 |

**감사 snapshot에 prompt는 넣지 않는다.** prompt는 이미 같은 행에 있고, JSON
blob에 사본을 두면 삭제 경로가 찾아야 할 곳이 하나 더 생긴다. snapshot이
답해야 하는 질문은 "무엇을 요청했는가"이지 "사용자가 무엇을 입력했는가"가
아니다. 실패한 시도에도 기록한다 — 무엇을 보냈는지 알아야 하는 순간이 바로
실패했을 때다.

**어휘와 변환 계층이 `lib/imageResolution.ts`에 들어갔다.** tier·aspect 정의, 기존 `ImageSize`와의 양방향 매핑, provider별
요청 변환(OpenAI 픽셀쌍 / xAI `resolution`+`aspect_ratio` / Google
`imageSize`+`aspectRatio`)이 있고 xAI adapter가 이를 쓴다. 기본 1K 옵션은 `SELLABLE_IMAGE_OPTIONS` 3종이며 실제 판매 가능한
크기와 가격은 모델별 카탈로그가 결정한다. `ImageGeneration.size`와 가격표는 같은 픽셀쌍을 쓴다.

`legacyImageSizeForOption()`은 2K 정사각을 `2048x2048`로 변환한다. 다른 2K 비율과
4K에는 `null`을 반환한다. 미지원 조합을 비슷한 1K 크기로 바꿔 과금하지 않는다.

**2026-11-25 · Recraft V4 Pro**. 전용 2K 정사각 옵션은 `2048x2048`로 저장하고 1K와 별도 가격을
검증한다. 새 예약에는 tier·aspectRatio도 보존한다. 다른 공급자의 2K 옵션은 승인 대상에 추가되지 않았다.
기존 1K 기록과 가격은 그대로 읽으며, 같은 가격·크기를 제공하는 모델만 한 그룹으로 비교할 수 있다.

## 13. 진입점과 노출 정책 (v2)

이 절이 정하는 것을 화면 단위로 옮긴 UI 계약은
`docs/ui-contracts/image-generation-workspace.md`에 있다. 렌더링 세부(테스트
ID, 상태 매트릭스, 릴리스 차단 기준)는 그쪽이 정본이고, 두 문서가 어긋나면
이 정책이 우선한다.

- **이미지 모드는 없다**(운영자 지시 2026-11-25). 새 이미지 초안을 여는 곳이
  없다: 사이드바·모바일 드로어 런처의 이미지 항목, 컴포저 도구 메뉴 항목,
  별도 "새 이미지" 버튼, starter 카드 모두 워크스페이스를 열지 않는다. 진입점은
  모델 카탈로그의 **`채팅 | 이미지` 분리 탭** 하나이며, 고른 이미지 모델은
  지금 화면의 대화 안에서 답한다.
  - **Chat**: 고른 이미지 모델이 선택된 모델이다. 컴포저 모델 버튼이 그 이름을
    보이고 화면과 초안은 그대로이며, 다음 전송은 같은 대화 안에서 이미지로
    답한다(⑥의 image-turn 경로). 판정 호출은 후속 수정 프롬프트와 사진 편집
    여부를 위해 그대로 돌지만, 모델은 고른 것으로 바꾸고 "이미지 아님" 판정도
    텍스트 답변으로 되돌리지 않는다.
  - **Review Professional**: 이미지 모델 하나를 고르면 답하는 모든 패널이 이미지
    모델이 된다. 고른 모델, 다른 패널 공급자의 활성 이미지 모델, 다른 소유사
    순으로 답하는 패널 수(최대 3)만큼 채운다. 이후 선택은 빼기(마지막 하나는
    남김)·더하기·한도에서 마지막 교체다. 패널마다 이미지 답변 하나를 맡고,
    선택한 대화 모델은 그대로 남는다. **Review Easy**는 이미지를 요청할 뿐
    공급자별 모델은 라우터가 고른다.
  - **돌아가기**: 컴포저에 고른 모델과 **대화 모델로 돌아가기** 버튼을 보인다.
    누르거나, 채팅 탭에서 대화 모델을 고르거나, 새 채팅·다른 대화를 열면 대화
    모델로 돌아가며 초안은 그대로다.
  - 이미지 워크스페이스는 기록에 이미 있는 이미지 대화를 열 때만 남는다.
  이미지 요청은 보내는 순간 기존 LLM 경로에서 자동 판단한다(⑥).
- **⑤ 이미지 요청 인계 제안 칩은 2026-10-20에 LLM 판정(⑥)으로 대체되어
  삭제됐다.** 규칙 기반 분류기(삭제된 `imageIntentSignals`)가 컴포저의 칩과
  서버의 이미지 capability 시스템 블록에서 같은 판정을 하던 구조였고, 이제
  판정은 보내는 순간 LLM이 한다(⑥). 분류기·칩 컴포넌트·칩 문구·칩 E2E 스펙을
  지웠고, 시스템 블록은 더 이상 입력 문구나 첨부로 갈라지지 않는다
  (`buildImageCapabilitySystemPrompt`는 인계 상태와 파일 도구 가용성만 본다).
  분석 이벤트 이름 `image_intent_suggestion_*`와 `image_intent_*` 속성은 DB
  CHECK 제약이 묶고 있어 스키마에만 남으며 어디서도 발화하지 않는다. 칩을 쓰던
  `imageHandoffAutoGenerate` 규칙은 **글로 쓴 요청에서 시작한 인계**에만
  적용됐고, 그 인계는 2026-11-25 이미지 모드와 함께 없어졌다. 아래 규칙은
  워크스페이스 composer의 체크박스가 남아 있는 동안의 조건으로 유지한다.
  - **확인 없는 generation 제출은 금지**다. 가격·모델 선택은 계속 제출 전에
    표시한다(§3·§11). 예외는 하나 —
    `UserSettings.imageHandoffAutoGenerate`를 켠 계정이며, 그 스위치는
    **가격 옆에서만** 켤 수 있다(워크스페이스 composer의 제출 버튼·크레딧
    배지와 같은 행). 계정 설정 화면에 두면 그 선택이 근거로 삼는 숫자에서
    떨어지고, "제출 전 가격 표시"가 그 선택에 대해 참이 아니게 된다.
    - **계정 설정이지 브라우저 설정이 아니다.** 클릭 하나가 크레딧을 쓸지
      정하므로, 기기별 저장은 공용 PC에서 남의 크레딧을 쓰게 만든다.
    - **글로 쓴 요청에서 시작한 인계만 이 설정을 쓴다.** 런처·드로어·카탈로그 탭은
      작성하러 워크스페이스를 여는 행위이고, 열었다고 생성하는 워크스페이스는
      이동에 크레딧을 쓰는 것이다.
    - **거절을 우회하지 않는다.** 버튼이 활성일 때만 제출하므로 보류된 가격,
      너무 긴 prompt, 플랜 없는 뷰어, 진행 중인 요청이 모두 클릭과 똑같이
      막는다.
    - **착륙 1회에 1회 소진**하며 제출이 거절돼도 소진한다. 그러지 않으면
      사용자가 이미 바꿔 놓은 prompt에 대해 나중에 발화한다.
    - **작동하는 화면에서 계속 보이고 끌 수 있다**(생성 중에도). 켠 자리에서
      끌 수 있어야 하고, 생성할 수 없는 뷰어에게는 렌더링하지 않는다.
- **⑥ Chat 대화 안 이미지 답변(운영자 결정 2026-10-20, 기본 꺼짐).** Admin
  Console › Routing에서 Auto router 모델(`auto.llmRouterModelId`)이 지정되고
  "이미지 요청 Triage" 스위치(`auto.llmRouterImageTriage`, 감사 기록)가 켜져야
  동작한다. 채팅 전송마다 유료 호출이 하나 늘기 때문에 router 모델과 별개로
  켠다. 이미지 생성을 쓸 수 있는 계정의 Chat composer 제출은 먼저
  `POST /api/chat/image-intent`(`lib/chatImageIntent.ts`)에서 그 router 모델에
  이미지 요청인지 묻고, 같은 호출에서 Auto처럼 triage한다: 활성 이미지 모델과
  정사각 크레딧 목록을 보고 요청에 적합한 모델을 고른다. 운영자 결정
  (2026-11-15): 모델 선택은 **적합도 → 속도 → 가격** 순이다. 각 모델은 잘하는
  것과 약한 것을 적은 한 줄 라우팅 노트(`routingNote`, Admin › 모델 카탈로그에서
  편집, 사용자에게는 보이지 않음)를 가지며, router는 요청이 필요로 하는 것
  (글자와 그 언어, 실사·인물, 일러스트, 로고, 조밀한 레이아웃, 편집)을 노트와
  비교해 가장 맞는 모델을 고른다. 적합도가 비슷하면 뚜렷이 빠른 모델을 고르고
  (채팅에서는 사용자가 기다리고 있으므로, 훨씬 느린 모델은 요청의 핵심 요구에
  뚜렷이 더 맞을 때만 쓴다), 적합도와 소요 시간이 모두 비슷할 때만 크레딧이
  적은 쪽을 고른다. 사용자가 빠른 결과를 요청하면 속도가 핵심 요구다. 속도는
  최근 30일 완료된 생성의 모델별 중앙값(초, 3건 이상, `lib/imageModelSpeed.ts`)을
  쓰고, 기록이 모자란 모델은 프로필의 속도 등급만 보인다. 가격만 보면 같은
  preset에서 가장 싼 한 공급자로 몰리기 때문이다. 노트와 속도는 선택의 근거일
  뿐 비용·가격·활성 여부를 바꾸지 않는다.
  운영자 결정 (2026-10-29): 일반 요청은 `standard`를 기본으로 하며 포스터·문자·복잡한
  장면이라는 이유만으로 `final`을 고르지 않는다. 사용자가 고품질을 명시하면
  `final`, 초안·빠른 생성·낮은 비용을 요청하면 `draft`를 고른다. 완료 답변에는
  실제 생성 품질을 표시하고, 표준 결과에는 고품질 재생성을 요청하는 문장과
  재생성 시 크레딧이 사용된다는 안내를 제공한다. 안내 자체는 생성하지 않는다.
  목록 밖의 모델이나 그 모델이
  제공하지 않는 preset은 버리고 기본값(기본 모델, standard)을 쓴다.
  - **Review도 같은 대화 안에서 이미지로 답한다**(운영자 결정 2026-10-23).
    Easy는 기존 공급자별 판정 결과를 각 답변 패널에 하나씩 전달하며, 미지원
    공급자는 해당 패널에 안내하고 호출하지 않는다. Professional의 명시적 이미지
    모델 선택은 컴포저에 유지되며, 자동 이미지 판정은 기존 이미지 Triage 스위치가
    켜져 있을 때만 실행한다. 텍스트 판정은 직접 고른 텍스트 모델을 바꾸지 않는다.
    이미지 제출은 아래 Chat과 같이 확인을 다시 묻지 않고 현재 대화에 저장한다.
    `productKey=review`와 legacy null Review를 허용하되 continuation·다른 kind·
    다른 소유자·잠긴 대화는 허용하지 않는다. 모델별 이미지 요청은 기존 예약·
    예산·플랜·가격·재시도 경로를 쓰며 비교용 텍스트 preflight를 예약하지 않는다.
    **과금된 이미지는 반드시 대화에 보인다(2026-11-28).** 패널들은 이미지 그룹
    하나(key는 답변 id의 `_<i>` 앞부분)를 공유하고, 먼저 도착한 패널 요청이 그룹
    전체를 예약한다. 그 요청은 패널별 대화 모델 목록(`imageGroupPanelModelIds`,
    `imageGroupModelIds`와 같은 순서; 답변 id의 `_<i>`는 서버가 정렬한 이미지 모델의
    순번)을 함께 받아 모든 패널의 답변(`<group>_<i>`)을 **예약과
    같은 트랜잭션 안에서**(`onReserved`) 쓴다. 목록은 클라이언트가 보내므로 통째로
    검사한다(그룹과 같은 길이, 이미지 모델·패널 중복 없음, 이 요청의 패널이 자기 자리).
    삽입은 건너뛰지 않으므로, 이미 있는 행이 이 대화의 assistant 이미지 답변이 아니거나
    (텍스트 답변, user 메시지, 다른 대화의 행) 그 사이 다른 쓰기가 id를 가져가면
    `ASSISTANT_MESSAGE_CONFLICT`(409)로 예약까지 함께 되돌린다. 메시지 저장 한도도 같은
    트랜잭션에서 쓰는 행 수만큼 `assertMessageCapacity`로 확인하며(계정·scope 잠금 다음에
    메시지 잠금, 다른 쓰기 경로와 같은 순서), 한도를 넘으면 예약까지 되돌린다. 예약된
    그룹에는 언제나 모든 패널의 답변이 있다. 나중 패널 요청은 자기 행을 찾고 아무것도
    쓰지 않는다(예전 클라이언트가 만든 그룹이면 빠진 답변만 같은 한도 확인 아래 전부 또는
    전혀 쓰지 않는다; 동시에 들어온 다른 replay가 먼저 썼으면 다시 읽어 성공으로 본다).
    모든 패널 요청은 이미지 제출 allowance(분당 6)를 그대로 따르고 면제는 없다. 나중
    패널 요청이 429로 거절되면 클라이언트는 `GET .../image-turn?assistantMessageId=`로
    저장된 답변을 잠시(약 15초) 다시 읽어 그 이미지를 보여 준다. 이 읽기는 예약·작업
    시작을 하지 않고 대화 읽기 allowance를 쓴다. 목록을 보내지 않는 이전 클라이언트는
    요청마다 자기 답변 하나를 쓰는 기존 동작이다.
  - **이미지 요청이면 그 Chat 대화 안에서 답한다. 이미지 워크스페이스로 가지
    않고, 확인도 묻지 않는다.** 질문은 일반 전송과 똑같이 저장되고(새 대화
    생성 포함), 답변만 `/api/chat` 대신
    `POST /api/conversations/[id]/image-turn`(`lib/chatImageTurn.ts`)이 만든다.
    이 route는 `requestImageGeneration`을 서버 전용 옵션 `chatTurnHost`로
    불러 **그 채팅 대화에** 이미지 그룹을 붙인다. 예약·정산·환급·provider
    예산·동시 실행 lease는 워크스페이스와 같다. 그룹의 idempotency key는
    assistant 메시지 id이므로 재시도는 같은 그룹을 다시 보여 줄 뿐 다시
    과금하지 않고, 대화 조회는 이 규칙으로 메시지에 `imageTurn.groupId`를
    붙인다. 프롬프트는 저장된 질문이다. 예외는 후속 수정 하나다.
  - **후속 수정**("더 파랗게 해줘", 2026-10-21). 판정 호출은 그 대화의 최근 6개
    메시지 안에 이미지 답변이 있으면, 그 이미지를 만든 프롬프트를 DB에서 읽어
    "Previous image"로 함께 본다. 그 이미지를 바꾸는 요청이면 `prompt`에 변경을
    반영한 완결된 새 프롬프트를 돌려준다. 이전 이미지가 없을 때 돌려준 재작성은
    버린다. 이미지 턴은 이 프롬프트로 생성하지만, 답변 문장
    (`[Image generated] <질문>`)은 사용자가 쓴 질문 그대로다. 재작성된 프롬프트는
    요청 body로 오지만 사용자가 워크스페이스에 직접 입력할 수 있는 텍스트와 같은
    권한이므로 경계를 넓히지 않는다. 이 재작성은 그림을 새로 만드는 것이며, 사진의
    일부만 바꾸는 편집은 아래 "첨부 사진 편집"이다.
  - **첨부 사진 편집**(운영자 요청 2026-10-29, `IMAGE_EDIT_ENABLED=true`일 때만, 기본
    꺼짐; production은 2026-11-12 운영자 승인으로 켬). 보내는 메시지에 사진(png·jpeg·webp·gif)이 붙어 있으면 판정 호출에
    "Attached photo" 절과 편집 가능한 모델(편집 가격이 검증된 모델, `imageModelSupportsEdit`)만
    보이고, 사진을 바꾸라는 요청이면 `edit=true`를 돌려준다. 사진이 붙은 메시지에서
    편집이 아닌 답은 채팅으로 간다(채팅 모델은 사진을 본다). 이미지 턴은 `edit: true`
    플래그만 받고, 편집할 사진은 저장된 질문의 첫 이미지 첨부에서 서버가 찾는다(요청이
    파일을 지목하지 않는다). 결과 크기는 사진 방향에 가까운 가격표 크기(가로 1536×1024,
    세로 1024×1536, 그 밖은 정사각)이고 그 크기의 가격을 낸다. 대상 모델 하나라도 그 크기를
    팔지 않으면(Grok Imagine, Nano Banana 2는 1K 정사각만 판다) 정사각으로 편집한다.
    실행기는 사진을 EXIF 방향대로 세우고 1024px 안으로 줄여 PNG로 만든 뒤 모델의 편집
    요청으로 보낸다: OpenAI `/v1/images/edits`(multipart), xAI `/v1/images/edits`(data URL),
    fal `fal-ai/nano-banana-2/edit`(`image_urls` data URI), Seedream 5.5(참조 사진 한 장),
    Alibaba Qwen Image 3.0·3.0 Pro·Wan 2.7·2.7 Pro(싱가포르 동기 API),
    BFL FLUX 3·Klein(인라인 base64 한 장)을 지원한다. Alibaba와 BFL 경로는 1K 정사각이며
    각각 `IMAGE_ALIBABA_EDIT_ENABLED`와 `IMAGE_BFL_EDIT_ENABLED`로 제어한다. 둘 다 기본 꺼짐이다.
    감사 기록에는 사진의 형식·크기·sha256만 남고 바이트는 남지 않는다. 사용자 파일은 그대로 보존한다.
    Nano Banana 2·2 Lite·2.1 직접 편집은 `IMAGE_GOOGLE_EDIT_ENABLED`가 켜졌을 때만
    1K 정사각형 한 장을 요청하고, Interactions 요청에 `store: false`를 설정한다.
    GPT Image 2.6 Flare·Sunburst는 `IMAGE_OPENAI_2_6_EDIT_ENABLED`가 켜졌을 때만
    실측한 1K 정사각형 Medium 옵션으로 편집한다. 기본 꺼짐이다.
    Ideogram 4.6과 Recraft V4 Pro는 위 공급자별 설정과 Medium 옵션을 따르며,
    Recraft는 단독 모델 편집과 Studio의 명시적 기능 라우팅에서 2K 정사각형을 선택한다.
  - **편집 가격은 모델별이다**(`lib/imageGenerationPricing.ts`의 편집 가격 표). 각 모델은
    가산 크레딧, 입력 사진 예산, 토큰 과금이면 단가와 최대 토큰, 그리고 근거
    (`verification`)를 가진다. 근거가 없거나, 토큰 과금 모델의 실측 최댓값이 예산을 넘으면
    `IMAGE_EDIT_ENABLED`가 켜져도 그 모델은 편집하지 않는다.
    - gpt-image-2: 가산 90, 사진 예산 10,000토큰 × 이미지 입력 US$8/M = 80,000µUSD(최악
      high 1024² 871µ/credit). 2026-10-29 운영자 승인 실측(`scripts/measure-image-edit-tokens.mjs`,
      저품질 3장, 약 US$0.04): 1024×1024가 1,024토큰, 1024×768과 768×1024가 768토큰으로
      32×32 픽셀당 1토큰이었다. 정산은 예약 snapshot의 단가로 보고된 이미지 입력 토큰을
      계산하고, 사용량이 없으면 사진 예산 전체로 정산하며, 예산을 넘으면
      `image_edit_input_over_budget`을 남긴다.
    - GPT Image 2.6 Flare·Sunburst: 2026-11-25 dev 자격증명으로 1024×1024 PNG
      한 장씩 편집했으며 두 응답 모두 사진 입력 1,024토큰, 이미지 출력 1,449토큰을 보고했다.
      공개 이미지 입력 단가 US$8/M, 사진 예산 1,152토큰을 적용하면
      (43,470 출력 + 5,000 프롬프트 + 9,216 사진) / 65 = 887.5µUSD/크레딧이다.
      기존 판매가를 사용하며 실측한 provider·API 모델·크기·품질과 출력 원가 하한을 확인한다.
    - Nano Banana 2(fal): fal 가격 API가 2026-10-29 생성과 편집 엔드포인트 모두 출력 1장당
      US$0.08로 답했고, 모델 페이지에 입력 사진 요금이 없다. 그래서 가산 0, 사진 예산 0이다.
      2026-10-29 운영자 승인 실측에서 1024×768 사진을 data URI로 보내 fal CDN의 1024×1024
      PNG를 받았다(가격을 매긴 그 이미지).
    - Grok Imagine(xAI): 공개된 것은 출력 1장당 US$0.05뿐이고, 편집의 입력 사진 요금은
      문서에 없다. 응답의 `usage.cost_in_usd_ticks`(US$1 = 10^10 ticks)가 실제 비용이다.
      2026-10-29 운영자 승인 실측에서 1024×1024와 1024×768 사진 편집이 모두 600,000,000 ticks
      (US$0.06)였다. 사진은 모양과 관계없이 US$0.01을 더한다. 사진 예산 10,000µUSD, 가산
      10크레딧으로 (50,000 + 5,000 + 10,000) / 85 = 765µ/credit이다(생성 733).
    - xAI·fal 실측은 `node --import tsx scripts/measure-image-edit-providers.mjs --confirm-paid`
      (유료 약 US$0.25 이하, 운영자 승인 필요). 실측은 adapter와 같은 요청 빌더를 쓴다.
      2026-10-29 실행의 실제 지출은 약 US$0.20(xAI 2장 US$0.12, fal 1장 US$0.082)이다.
    - Alibaba Qwen Image 3.0·3.0 Pro는 입력 사진당 US$0.003을 예산에 더한다.
      Wan 2.7·2.7 Pro는 출력 장당 과금한다. BFL FLUX 3·Klein은 1K 생성과 편집의
      가격이 같고 참조 장당 추가 요금이 없다. 활성 모델의 가격과 기존 크레딧 한도가 그대로 적용된다.
    - Nano Banana 2·2 Lite·2.1 직접 편집은 공급자의 모델별 입력 단가와 2,048토큰
      예산을 쓴다. 1K 정사각 Medium 편집의 출력 원가 하한은 각각 67,200·33,600·33,600µUSD다. 2026-11-25 dev의
      공개 사진 편집 실측은 모델별 1,120 이미지 토큰이었다. 사용량을 모달리티별로
      받으면 이미지 토큰을 텍스트와 분리한다. 분리값이 없으면 사진과 프롬프트는
      각각의 예약 한도로 정산한다.
    - Studio는 기능 키(예: `real-sticker-pack`, `live-action-character`, `poster`)로 모델을 고른다.
      `STUDIO_IMAGE_ROUTE_PREFERENCES`는 기능별로 검증한 모델 ID를 우선순위 순서로 나열하는 JSON이다.
      DB 카탈로그에서 활성 상태이며 크기·작업·비용 조건을 통과한 후보만 고르고, 제출 시 같은 견적을 다시 확인한다.
      반실사·캐릭터 이모티콘 팩과 개별 재생성은 GPT Image 2.6 Sunburst의 1024×1024 Medium 사진 편집 견적을 사용할 수 있을 때만 생성한다.
      투명 PNG(`transparent-png`)는 배경 제거 도구의 견적만 받는다. 이미지 생성 모델은 피사체를
      다시 그리므로 기능별 우선순위 설정으로도 대신할 수 없고, 도구가 모두 꺼져 있으면 이 기능은 제공하지 않는다.
      견적은 켜진 도구 각각의 가격(`targets`)과 합계를 담고, 제출은 도구 하나씩 그 도구의 가격으로 한다.
      견적에 없는 모델이나 합계 금액으로는 제출할 수 없다.
      화면은 도구별 결과를 도착하는 대로 나란히 보여 주고, 사용자가 고른 결과에서 사진 영역만 잘라 내려받게 한다.
      Studio 화면은 생성 모델 이름과 요청의 크레딧 가격을 표시하지 않는다(운영자 결정 2026-11-26). 견적은 서버가 제출을 검증하는 데만 쓰고,
      크레딧이 부족할 때의 안내는 그대로 둔다.
      Studio 도구의 생성은 1회성 실행이라 대화 기록에 넣지 않는다(운영자 결정 2026-11-26). 실행마다 이미지 대화 행은
      그대로 만들되 요청 문구를 그 대화의 메시지로 남기고(`lib/studioImageReference.ts`), 대화 목록과 메시지 검색은 메시지가
      있는 이미지 대화를 제외한다(`STUDIO_RUN_CONVERSATION`, `lib/conversationProduct.ts`). 이미지 workspace의 대화는 메시지가 없으므로 목록에 남는다.
      대화 수 한도(`API_MAX_CONVERSATIONS_PER_USER`, 기본 500)도 목록과 같은 조건(`LISTED_CONVERSATION_WHERE`, `lib/apiSecurity.ts`)으로 세므로 숨겨진
      Studio 실행 대화와 임시 Chat은 한도를 채우지 않는다. 이미지 workspace 대화를 새로 만드는 요청(대화 id 없는 `/api/images/generations`)은 목록에 보이는 대화를 만들므로 같은 한도 검사를 거친다(`lib/imageGenerationService.ts`). Studio 실행은 같은 트랜잭션에서 요청 메시지를 남겨 목록에서 숨는 행이라 이 검사를 거치지 않는다.
    - 토큰 과금이 아닌 사진은 snapshot의 사진 예산으로 정산한다. 사진이 없거나 읽을 수
      없으면 provider를 부르기 전에 `edit_source_unavailable`로 실패하고 전부 반납한다.
      재시도는 같은 사진의 편집으로 남는다. Review는 편집하지 않는다.
      **예약 전에 거를 수 있는 것은 거른다**(2026-11-28): 채팅 첨부는 50 MB까지지만 편집이 읽는
      사진은 `IMAGE_EDIT_SOURCE_MAX_BYTES`(10 MB)까지다. 첨부 행의 크기가 이를 넘거나
      (`IMAGE_EDIT_SOURCE_TOO_LARGE`, 413) 읽은 파일을 디코딩할 수 없으면
      (`IMAGE_EDIT_SOURCE_UNSUPPORTED`, 400) `findChatImageEditSource`가 크레딧을 예약하기 전에
      그 코드로 거절하고, 패널은 `chat.imageEditSourceTooLarge`·`chat.imageEditSourceUnsupported`의
      현지화된 문구를 보인다. 저장소를 지금 읽지 못한 것은 사진의 문제가 아니므로 이 거절이 아니라
      위의 `edit_source_unavailable` 경로에 남는다.
  - 결과 카드의 **이 이미지 수정**은 선택한 성공 결과의 원본을 같은 대화에서 편집한다.
    사진과 견적을 서버에서 확인하고, 사용자가 표시된 모델·크기·가격으로 실행을 요청한다.
    같은 프롬프트를 다시 만드는 자연어 후속 생성 경로와 함께 제공한다. Review는 다른 모델로
    실패한 생성 결과를 복구할 수 있으며 사진 편집은 일반 Chat에서 제공한다.
  - 실패 카드의 **다른 모델로 시도**는 기존 그룹과 이미 완성된 결과를 보존하고 새 사용자 요청을
    만든다. 실패한 요청이 편집이었다면 예약에 기록된 참조를 계속 사용한다. 공급자 결제 거절,
    결과 판독 실패, 정책·입력 거절 등에 동일 모델 재시도를 제공하지 않는다. 일시 오류는 동일
    모델을 한 번 더 시도할 수 있다. 공개 응답에는 분류된 실패 단계만 전달한다.
  - 일반 Chat의 자동 선택은 모델별로 견적 가능한 크기와 품질을 사용한다. 1K 정사각형만
    검사하면 Recraft처럼 2K 전용 견적을 가진 모델이 빠진다. Review의 1K 비교 기준은 그대로다.
  - **확인 없는 과금은 운영자 결정이다**(2026-10-20). Chat의 텍스트 턴처럼
    제출 즉시 생성하며, 위 §3·§11의 "제출 전 가격 표시"와 ⑤의
    `imageHandoffAutoGenerate` 조건은 이 경로에 적용하지 않는다. 크레딧
    표시는 계정의 사용량 표시로 옮겨 가는 중이다.
  - assistant 메시지의 `content`는 `[Image generated] <질문>`이다. 이후 턴의
    문맥, 공유·export는 이 문장만 담고 이미지 바이트는 담지 않는다(artifact
    §12와 같은 처리). 대화·계정 삭제는 대화 id로 이미지 asset을 정리하는 기존
    경로가 그대로 처리한다.
  - 대화 종류 경계의 예외는 이것 하나다. 공개 `POST /api/images/generations`는
    `chatTurnHost`를 받지 않으므로 채팅 대화 id를 계속 거절한다.
  - **Auto 턴은 `/api/chat` 안에서 판정한다**(2026-10-21). Chat이 Auto(스마트 자동)이면
    composer는 판정 호출을 미리 하지 않는다. `/api/chat`이 router 호출과 **동시에**
    `detectChatTurnImage`를 실행하므로, 대기 시간은 두 호출의 합이 아니라 긴 쪽이다.
    대상은 저장된 대화가 Auto(`selectionMode = auto`)인 로그인 단일 패널 Chat 턴이다.
    router가 routed했는지와 관계없이 판정하고(fallback 턴 포함), 보내는 메시지 자체에
    첨부(편집할 사진은 예외, 위 "첨부 사진 편집")·deep research가 없어야 한다. 앞선 메시지의 첨부는 판정을 막지 않는다.
    보류된 Refiner 결정은 판정을 막지 않는다(2026-11-15): 기존 Auto 대화는 전송마다 Refiner 결정을 싣기 때문에, 막으면
    "밤으로 바꿔 줘" 같은 후속 이미지 요청이 모두 텍스트로 답해졌다. 판정은 Refiner 실행문이 아니라 작성 원문으로 하고,
    이미지 턴은 Refiner 소비 전에 끝나므로 그 결정은 소비되지 않고 만료된다. 텍스트 턴은 전처럼 한 번 소비한다. 관문은 `/api/chat/image-intent`와 같다(플랜, 이미지 flag, 운영 접근, Admin
    스위치). 이미지면 소유권·잠금·kind·context 검사를 모두 통과한 뒤, Refiner 소비·durable
    attempt·context bundle 사용·크레딧/lease/usage hold가 일어나기 **전에**
    `X-Chat-Response-Mode: image-turn`으로 끝난다. 그래서 반납할 것이 없다. 클라이언트는 같은
    답변 id로 이미지 턴을 만든다. 이미지 턴의 router 결정 행(`AutoRouterDecision`)은 쓰지 않는다.
    routing 학습 데이터, optimizer 표본, 세션 메모리에는 채팅 모델이 답한 턴만 남는다. 이미지
    답변으로 쓰인 답변 id로 `/api/chat`이 다시 들어오면 provider 호출 전에 409
    `ASSISTANT_MESSAGE_CONFLICT`로 거절한다(호출자 자신의 답변일 때만). manual 모드 대화는
    composer 판정 경로를 그대로 쓴다. 이미지 턴은 router 호출 비용과 판정 호출 비용을 함께
    낸다. 기본 경로의 두 호출은 병렬이라 대기 시간은 줄지만 호출 수는 그대로다.
    `CHAT_AUTO_COMBINED_INTENT_ENABLED=true`이면 router가 실제로 호출되는 적격 Auto
    턴에서 동일한 이미지 관문·모델 목록·후속 이미지 문맥을 준비해 router의 구조화 출력에
    `imageIntent`를 함께 요청한다. 기본값은 꺼짐이며 품질·지연 비교 후 별도로 활성화한다.
    통합 호출의 실제 입력과 출력 상한으로 기존 provider 예산을 예약하고, 이미지 판정을
    얻지 못하면 기존 단독 판정으로 이어진다. 파일 요청 우선순위, 이미지 가격·preset·편집
    검증, 이미지 턴의 router 행 제외는 유지한다. 이미지 문맥을 저장하지 않는 통합 결정은
    `+image-intent-v1` 버전으로 구분하고 optimizer의 텍스트 전용 replay에서 제외한다.
  - 판정 호출은 Auto router와 같은 provider 운영 예산에 최악 비용을 hold한 뒤
    나가며, 실패·시간 초과·거절은 모두 일반 텍스트 전송으로 떨어진다. 첨부가
    있는 제출(편집이 켜져 있을 때의 사진은 예외)과 override 전송(Deep Research 확장 등)은
    묻지 않는다. 네이티브 앱은 Auto에서 서버 판정을 그대로 따르고, manual에서는 서버가
    `chatImageEdits`를 광고할 때만 사진 메시지에 대해 `/api/chat/image-intent`를 bearer로
    묻는다(native parity 허용 목록). 판정을
    기다리는 동안 초안이 바뀌면 아무것도 보내지 않는다.
  - **Review Easy (운영자 승인 2026-10-20)**는 별도 `POST /api/review/route`를
    사용한다. `REVIEW_EASY_ENABLED=true`인 로그인 계정에만 제공하며 기본은 꺼짐이다.
    Chat의 `auto.llmRouterModelId`, 활성 routing guidance와 이미지 triage 판단 기준을
    공유해 선택한 공급자마다 적합한 텍스트/이미지 모델 하나와 공통 preset을 고른다.
    이미지 모델은 실행 공급자가 아닌 `imageModelOwner`로 맞춘다. 미지원 공급자는
    해당 창에 안내하고 그 호출만 생략한다. 전부 미지원이어도 다른 공급자로
    대체하거나 텍스트 답변을 호출하지 않는다. 그룹 상한을 넘으면 생성 전에
    기존 상한 안내를 보여 주며 선택을 몰래 잘라내지 않는다.
    모델·preset 검증, provider 운영 예산 hold, 이미지 플랜·가격 버전·생성 동의는
    기존 실행 경로를 재사용한다. 새 이미지 prompt는 다시 모델을 선택하며,
    선택이나 preset이 바뀌면 새 견적을 확인한 뒤 생성한다. timeout/잘못된 선택은
    draft를 보존하고 멈춘다. Professional은 카탈로그에서 모델을 직접 고른다.
- **모델은 목적지를 말하지 않는다.** 어떤 답변도 이미지 생성이 어디 있는지,
  어떻게 가는지 설명하거나 목록의 항목으로 제시해서는 안 된다
  (`lib/imageCapabilityPrompt.ts`가 금지한다). 이동할 수 없는 모델은
  사용자가 그 목록에서 고른 선택을 이행할 수 없기 때문이다.
- 카탈로그의 기존 `이미지 입력` 필터(`modelSupportsImageInput` — 입력
  능력)와 이미지 **생성** 모델 목록을 같은 목록에 혼합하지 않는다.
- 컴포저에서 전환 시 작성 중 텍스트는 이미지 prompt 초안으로 가져오고,
  취소하면 원래 채팅 draft(텍스트·첨부·모델·도구 상태)를 복원한다.
  첨부는 조용히 버리지 않는다 — 채팅 draft에 보존하고 이미지 생성이
  텍스트 전용임을 1회 안내한다.
- **Guest·Free는 전 위치 잠금 노출이다**: 항목은 보이되 LockKeyhole과
  필요 플랜을 표시하고, 클릭 시 Guest는 로그인 안내, Free는 Pro·Max
  업그레이드 안내로 연결한다(카탈로그·Deep Research 행의 기존 잠금
  관례와 동일). 마지막 단계 차단은 금지 — 진입 전에 상태를 명시한다.
  서버 entitlement 검사는 독립적으로 유지된다.
- 이미지 결과 비교 UI는 `comparison-action-rail` 계약의 **원칙만**
  차용한다(상태 기반 노출을 순수 predicate로 결정, 셸 분기 금지, 정상
  완료 상태 문장은 sr-only, 액션별 자기 가격·자기 사유를
  `aria-describedby`로). `ComparisonActionRail`·`shouldShowVisualStatus()`
  자체를 재사용하지 않으며, 이미지 비교를 이유로 AI Review·요약을
  활성화하지 않는다.
- 시각 역할은 `accent-image-*` 토큰만 사용한다. AI Review 전용 gradient
  조합은 이미지 UI에 쓰지 않는다.

## 14. v1 데이터 backfill (v2)

- 기존 v1 `ImageGeneration` 행은 **1행당 그룹 1개 + target 1개로
  backfill**해 read path를 하나로 유지한다. nullable `groupId`를 장기
  병행하는 legacy 경로는 두지 않는다.
- v1이 단일 모델·단일 provider였다는 사실로 기존 `ImageCreditReservation`
  의 `provider="openai"`, `modelId="gpt-image-2"`를 추론해 보강할 수
  있다. 추론값은 감사 기록에서 실측값과 구분되도록 표시한다.
- generation과 연결이 끊긴 orphan 금융 기록도 같은 규칙으로 보강하되,
  알 수 없는 `pricingVersion`이나 모순된 행은 파괴하지 않고 별도
  보고한다.
- migration 전에 read-only audit을 실행한다: generation 총수·상태 분포,
  예약 없는 generation 수, orphan 예약 수, provider/modelId 분포 확인.
  migration 후 검증: 그룹 수 = 기존 generation 수, target unique 위반 0.
  복구는 rollback이 아니라 forward repair로 한다.
- status·timestamp·자산 관계·기존 idempotency 의미는 backfill이 변경하지
  않는다.

## 15. v2 릴리스 게이트

- **v1 flag는 staging 내부 검증 전용이다.** 멀티 모델 UX(§11–§13)가
  구현·검증되기 전에 production에서 flag를 켜 공개 베타로 활성화하지
  않는다. flag-off 코드 배포는 허용된다.
- Google 모델은 §12의 수동 가격 검증과 판매 크레딧 승인 전까지 어떤
  환경에서도 활성화하지 않는다(등록-비활성 유지).
- 유료 eval(동일 프롬프트 benchmark: prompt fidelity·구도·문자 렌더링·
  인물/손 일관성·한국어 이해·latency·moderation 오탐·포맷 안정성·실측
  원가)은 별도 예산 승인 후 실행하고, 결과를 모델 활성화 결정에
  인용한다.

## 16. 모델 소유자와 추론 공급자는 다른 질문이다 (2026-08-14)

`gemini-3.1-flash-image`(Nano Banana 2)를 Google에 직접 호출하는 경로는
**영구히 닫혔다.** §12.1의 실측이 `max_output_tokens`가 과금 대상 합계를
bound하지 않음을 보였고, 유한한 최악 원가가 없으면 고정 가격을 붙일 수 없다.
같은 모델을 **성공 이미지 단위로 파는 gateway**를 통해 사면 변동 부분이 그것을
사업으로 하는 쪽으로 넘어가고, Tomverse는 다른 이미지 모델과 같은
`bounded_fixed` 계약을 유지한다.

### 16.1 두 필드를 분리한다

| 필드 | 답하는 질문 | 따라오는 것 |
|---|---|---|
| `provider` | 누구를 호출하고 누가 우리에게 청구하는가 | 예산 `IMAGE_PROVIDER_{P}_COST_*`, credential, readiness, 재시도 정책, 장애 귀속 |
| `modelOwner` | 누가 만든 모델인가 | 모델 카드 브랜딩, 마케팅 문구 |

- **`modelOwner`가 없으면 `provider`와 같다는 뜻이다.** 직접 연동은 전부 그렇고,
  필드가 생기기 전과 의미가 같다. 해석은 `imageModelOwner()` 한 곳에서만 한다.
- **fal로 호출하면서 `IMAGE_PROVIDER_GOOGLE_*` 예산을 차감하지 않는다.** 그 숫자는
  여전히 더해지지만 돈이 없는 봉투에 더해지고, 그동안 fal의 실제 지출은 아무도
  보지 않는다. 모든 하위 지표가 그럴듯한 채로 틀린다.
- `lib/imageProviderBudget.ts`는 `modelOwner`를 읽지 않는다.
  `scripts/security-regression-check.mjs`가 강제한다.
- 장애 관측은 **모델 장애와 gateway 장애를 구분**한다. 한 필드로는 구분할 수 없다.
- 사용자에게는 소유자 브랜드를 보여주되 **상세에 gateway를 명시한다.** 숨기지
  않는다.

### 16.2 gateway 경유 모델의 활성화 조건

`fal-ai/nano-banana-2`는 `price_unverified`로 등록돼 있다. **아래를 모두 충족하기
전에는 어느 환경에서도 활성화하지 않는다.**

1. **가격 원문 확인.** fal이 공표한 성공 이미지당 가격을 §12의 요건대로 공식
   본문에서 확인하고 `priceVerification.sources`·`verifiedAt`를 채운다.
   2026-08-14 현재 이 저장소의 실행 환경에서 `fal.ai`는 egress proxy에 차단돼
   있어 확인하지 못했다. **읽지 않은 URL을 `sources`에 적지 않는다** — 적는 순간
   그것은 "이 근거로 검증했다"는 진술이 된다.
2. **요청 고정.** 1K, 정확히 1장, web search 비활성, **high thinking 고정(사용)**.
   각각이 별도 과금 항목이므로 최악 원가는 이 넷이 고정된 상태에서만 유한하다.
   high thinking만 유일하게 **끄는 것이 아니라 켜는** 고정이며, 그 2,000µUSD가
   바닥값 97의 구성요소다(§16.4·§16.5).
3. **재시도·저장 헤더.** gateway 기본값이 서버 오류에 재시도하고 입출력을
   보관한다면, 우리 요청은 그 둘을 명시적으로 끈다. 자동 재시도는 고정가 계약에서
   원가를 배수로 만들고, 입출력 보관은 우리가 통제하지 않는 곳에 사용자 프롬프트를
   남긴다.
4. **자산 즉시 복사.** gateway가 돌려주는 CDN URL은 만료 전 공개 접근 가능하다고
   보고, 즉시 사설 저장소로 복사한 뒤 짧은 만료를 적용한다. 그 URL을 저장하거나
   클라이언트에 그대로 넘기지 않는다.
5. **예산.** `IMAGE_PROVIDER_FAL_COST_MICROUSD_PER_DAY`·`_PER_MONTH`를 배포보다
   **먼저** 설정한다. production에 활성 모델이 있는데 예산이 없으면 `/api/ready`가
   실패한다.
6. **가격 drift 차단.** 배포 전 승인 가격과 공급자 현재 가격을 대조하고, 응답이
   과금 단위를 보고하면 저장한다. 실단가가 승인 snapshot과 다르면 즉시 차단한다.
   "가격은 변경될 수 있다"고 공표된 공급자에 고정가를 붙이는 것이므로, 이 대조가
   그 격차를 메우는 유일한 장치다.
7. **판매 크레딧 승인.** `minimumCreditsForImageOption()`이 내는 수학적 바닥값은
   승인가가 아니다(§3·§4).

### 16.3 확인된 원문 (2026-08-14)

fal.ai와 ai.google.dev를 이 저장소의 실행 환경에서 직접 읽었다. 아래 인용은
**본문 그대로**이며 요약이 아니다.

**가격** — `https://fal.ai/models/fal-ai/nano-banana-2`

> Your request will cost **$0.08** per image. For $1.00, you can run this model
> 12 times. 2K and 4K outputs will be charged at 1.5 times and 2 times the
> standard rate, respectively. 0.5K (512px) resolution outputs will be charged
> at 0.75 times the standard rate. If web search is used, an additional $0.015
> will be charged. If high thinking is used, an additional $0.002 will be
> charged. **Note: Pricing is subject to change.**

같은 페이지가 모델을 이렇게 설명한다.

> Google's Gemini 3.1 Flash Image architecture

**과금 방식** — `https://fal.ai/docs/documentation/model-apis/pricing`

> You pay only for successful outputs, and you are never charged for server
> errors or time spent waiting in the queue.

> Server errors are never billed. If a request fails with an HTTP 500 or higher
> status code, no charge is incurred.

같은 페이지가 **가격 조회 API**를 제공한다. §16.2-6의 drift 대조는 스크래핑이
아니라 이것으로 한다.

> `curl "https://api.fal.ai/v1/models/pricing?endpoint_id=fal-ai/flux/dev" -H "Authorization: Key $FAL_KEY"`
> … The response includes the billing unit and unit price for each endpoint:
> `{"prices":[{"endpoint_id":"...","unit_price":0.025,"unit":"image","currency":"USD"}]}`

**재시도** — `https://fal.ai/docs/documentation/model-apis/common-parameters`

> X-Fal-No-Retry — Disable automatic retries for this request. **By default,
> queue-based requests are retried for up to 10 total attempts on server errors
> (503, 504, connection errors).** … Values `"1"`, `"true"`, `"yes"` to disable

**재시도가 원가를 배수로 만든다는 서술은 정확하지 않다.** 재시도는 서버 오류에
일어나고 서버 오류는 과금되지 않는다. 끄는 진짜 이유는 다른 것이다 — **성공한
생성의 응답이 유실된 뒤의 재시도는 두 번째 이미지를 만들고 두 번 과금된다.**
고정가 계약에서 사용자는 한 번 냈는데 우리는 두 번 낸다. 그래서 끈다.

**입출력 보관** — 같은 페이지

> X-Fal-Store-IO … **This only prevents storage of the JSON payloads. CDN files
> generated during processing are still accessible (subject to media expiration
> settings).**

**자산 수명** — 같은 페이지

> X-Fal-Object-Lifecycle-Preference — Control how long generated files are
> stored on fal's CDN and who can access them. **Default: Your account setting
> (forever and publicly readable if not configured)** … Format JSON:
> `{"expiration_duration_seconds": <seconds>, "initial_acl": {...}}`

**이것이 §16.2-4를 권고에서 필수로 만든다.** 기본값이 "영구 보관, 공개 접근"이다.
`X-Fal-Store-IO: 0`은 JSON payload만 막고 **CDN 파일은 막지 않는다**고 같은 문서가
명시한다. 따라서 요청마다 `X-Fal-Object-Lifecycle-Preference`로 짧은 만료를
지정하고 자산을 즉시 사설 저장소로 복사한다. 둘 중 하나만 하면 사용자 이미지가
공개 CDN에 남는다.

**Google 종료 일정** — `https://ai.google.dev/gemini-api/docs/deprecations`

| 모델 | 종료일 | 권고 대체 |
|---|---|---|
| `imagen-4.0-generate-001` · `-ultra-` · `-fast-` | **August 17, 2026** | `gemini-3.1-flash-image` |
| `gemini-2.5-flash-image` | **October 2, 2026** | `gemini-3.1-flash-image-preview` |
| `gemini-3.1-flash-image` | **No shutdown date announced** | — |
| `gemini-3-pro-image` | **No shutdown date announced** | — |

- **Imagen 4 경로는 폐기한다.** 3일 뒤 종료이고, Google 자신이 권고하는 대체가
  `gemini-3.1-flash-image` — 즉 이 문서가 fal을 통해 사려는 바로 그 모델이다.
- **`gemini-2.5-flash-image`(원본 Nano Banana) 브리지는 채택하지 않는다.** 남은
  기간이 7주다. adapter·가격·크레딧 승인·UI를 갖춰 7주 쓰고 버리는 비용이 fal
  연동을 기다리는 비용보다 크다. 마케팅 공백이 실제로 문제가 되면 그때 다시
  판단하되, 기본은 만들지 않는 것이다.
- **`gemini-3.1-flash-image`는 종료 예정이 없다.** fal 경로가 단명할 위험은 모델
  쪽에는 없다.

### 16.4 요청당 최악 원가와 크레딧 바닥값

| 항목 | µUSD | 근거 |
|---|---:|---|
| fal 1K 이미지 | 80,000 | 위 인용, 성공 시에만 |
| Tomverse 프롬프트 예산 | 5,000 | `IMAGE_PROMPT_BUDGET_MICRO_USD`. **fal의 과금 항목이 아니라 다른 모델과 같은 방식으로 얹는 여유분**이다 |
| high thinking | 2,000 | 위 인용의 $0.002. **요청이 `thinking_level: "high"`를 보내므로 매번 발생시키기로 한 비용**이다 |
| web search | — | 요청이 켤 수 없으므로 제외. 숫자가 아니라 **adapter가 지켜야 할 성질**이다 |
| **최악 요청 원가** | **87,000** | |
| **수학적 최소 크레딧** | **97** | `ceil(87,000 / 900)` |

`thinkingCapMicroUsd`가 2,000인 이유는 안전 여유가 아니라 **요청이 실제로 그것을
쓰기 때문**이다. `thinking_level`은 생략하면 비활성이므로(fal 스키마: "Omit to
disable"), `"high"`를 보내는 것은 매번 $0.002를 발생시키겠다는 결정이다. 이
숫자와 요청은 하나의 결정이어야 하고, 그래서 고정 필드 목록이 adapter가 아니라
§16.5에 있다. 생략했다면 최악은 85,000, 바닥은 95다.

**판매 크레딧은 별도 승인이다.** 바닥값 97은 승인가가 아니다. Grok 1K가 바닥값
62에 승인가 75(여유 21%)인 것과 같은 비율이면 후보는 115~120이고, 이는 결정안에
올릴 범위이지 결정이 아니다. `prices`는 승인 전까지 비워 둔다.

### 16.5 승인과 요청 계약 (2026-08-14)

**승인 (제품 책임자, 2026-08-14)**

> `fal-ai/nano-banana-2`, 1K, 1장, High thinking, Web Search 비활성 조건에서
> 최대 원가 87,000µUSD, 정책 바닥 97크레딧을 확인하고 판매가 120크레딧을
> 승인한다. 옵션 확대는 별도 가격 검증과 승인을 요구한다.

120은 크레딧당 725µUSD다. Grok Imagine 1K가 55,000 ÷ 75 = 733µUSD이므로 두
이웃 모델이 같은 여유를 갖는다. 115였다면 757µUSD로 여유가 줄고 화면에서
설명하기도 어렵다.

**바닥값 97은 설정에 딸린 숫자다.** `thinking_level`을 생략하면 최대 원가는
85,000µUSD, 바닥은 95다. 가격을 97로 잡고 요청 모드를 적지 않으면 감사 산식과
코드가 어긋난다. 그래서 아래 필드 목록이 가격 결정의 일부이지 구현 세부가
아니다.

#### 고정 요청 필드 — fal 공식 스키마에서 확인 (2026-08-14)

`https://fal.ai/models/fal-ai/nano-banana-2/api`

| 필드 | 고정값 | 스키마가 말하는 기본값 | 고정하는 이유 |
|---|---|---|---|
| `num_images` | `1` | `1` | 고정가는 한 장에 대한 것이다 |
| `resolution` | `"1K"` | `"1K"` | 2K·4K는 1.5배·2배로 별도 가격·별도 승인 |
| `aspect_ratio` | `"1:1"` | **`"auto"`** | **`auto`는 "let the model decide based on the prompt"** — 검증된 가격과 `sizes: ["1024x1024"]` 계약이 모델 판단에 달리게 된다 |
| `thinking_level` | `"high"` | 없음(생략 시 비활성) | 승인된 원가 산식의 2,000µUSD가 이 값이다 |
| `enable_web_search` | `false` | 문서에 명시 없음 | $0.015 별도 과금. 기본값에 기대지 않는다 |
| `limit_generations` | `true` | `true` | 프롬프트가 여러 장을 지시해도 무시하고 중간 이미지도 버린다 |
| `system_prompt` | `""` | `""` | 우리가 넣지 않은 지시가 결과와 원가에 개입하지 않게 한다 |
| `output_format` | 명시 | `"png"` | 저장 MIME은 응답이 말한 것을 기록하되, 요청은 가정하지 않는다 |
| `safety_tolerance` | 명시 | `"4"` (1이 가장 엄격, 6이 가장 느슨) | moderation 기본값을 조용히 물려받지 않는다 |

**`aspect_ratio`는 제시된 목록에 없었고, 빠지면 계약이 깨진다.** 스키마 기본값이
`auto`이므로 명시하지 않으면 1:1이 아닌 이미지가 올 수 있다.

추가 요구사항:

- **서버가 위 값을 사용자 입력으로 덮어쓸 수 없다.** 프롬프트만 사용자 것이다.
- 반환 이미지가 정확히 1장이 아니면 실패 처리한다(직접 Google 경로와 같은 규칙).
- 다운로드 URL은 host allowlist로 제한하고, MIME·파일 크기·실제 해상도를
  저장 전에 검증한다.
- `X-Fal-No-Retry`를 보낸다. 이유는 원가 배수가 아니라 **성공 후 응답 유실 뒤의
  재시도가 두 번째 이미지를 만들고 두 번 과금**하기 때문이다(§16.3).
- `X-Fal-Store-IO: 0`과 `X-Fal-Object-Lifecycle-Preference`를 **둘 다** 보낸다.
  전자는 JSON payload만 막고 CDN 파일은 막지 않는다.
- `sync_mode: true`는 검토 대상이다. 스키마상 "the media will be returned as a
  data URI and the output data won't be available in the request history"이므로
  공개 CDN 의존을 줄인다. 1K 이미지 크기가 서버 처리에 무리가 없을 때만 쓰고,
  쓰더라도 `X-Fal-Store-IO: 0`은 유지한다.

#### 가격 drift 검사의 범위

fal이 "Pricing is subject to change"라고 공표하므로 대조가 유일한 안전장치다.
다만 **fail-closed의 대상은 이 모델이지 서비스 전체가 아니다.**

- 배포 전 `GET /v1/models/pricing?endpoint_id=fal-ai/nano-banana-2`로 승인
  가격($0.08 + high $0.002)과 정확히 대조한다.
- 불일치하면 **Nano Banana 2만** 활성화하지 않는다.
- 런타임 billable unit을 정산 snapshot에 저장하고, 승인값을 넘으면 신규 fal
  요청을 차단하고 경고한다.
- **fal pricing API 장애가 `/api/ready`를 503으로 만들지 않는다.** 채팅과
  OpenAI·xAI 이미지까지 함께 멈추면 그것은 안전장치가 아니라 단일 장애점이다.

#### 활성화 순서

승인이 필요한 금액은 판매가 하나가 아니다.

1. 판매가 120크레딧 승인 — **완료 (2026-08-14)**
2. adapter·테스트 구현. 모델은 `operational_hold` 유지
3. **fal credential, prepaid 충전액과 자동충전 여부, 일간·월간 provider budget
   승인** → 환경변수 **선배포**
4. 가격 drift 대조 통과
5. registry 활성화

3번은 아직 승인되지 않았다. 2번은 그것과 무관하게 진행할 수 있다.

### 16.6 운영 예산 승인 (2026-08-14)

**승인 (제품 책임자, 2026-08-14)**

> Fal 초기 production canary 예산을 일 $12(`12000000`µUSD), 월
> $50(`50000000`µUSD), prepaid $50, 자동충전 비활성으로 승인한다. 잔액·가격·
> 성공률을 관측한 뒤 별도 승인으로 확대한다.

| 항목 | 값 | 환경변수 |
|---|---:|---|
| 일간 | 12,000,000µUSD ($12) | `IMAGE_PROVIDER_FAL_COST_MICROUSD_PER_DAY` |
| 월간 | 50,000,000µUSD ($50) | `IMAGE_PROVIDER_FAL_COST_MICROUSD_PER_MONTH` |
| prepaid 충전액 | $50 | fal 대시보드 |
| 자동충전 | **비활성** | fal 대시보드 |

근거:

- 저장소가 강제하는 이미지 예산 바닥은 현재 **$10.80/일**(플랜 크레딧에서 유도)
  이므로 $12는 그 위이고 정상 적용된다. 이보다 낮게 설정하면 유도값으로 올려
  강제된다.
- 최악 원가 87,000µUSD 기준 하루 약 137건, 월 약 574건.
- **월 예산 $50과 prepaid $50을 일치시킨다.** 사람이 수동으로 추가 충전하더라도
  앱 쪽 월 예산이 그 이상의 지출을 막는다. 두 층이 같은 숫자를 말하므로 어느
  한쪽만 올리는 것은 실수가 아니라 결정이 된다.
- **자동충전은 끈다.** prepaid 잔액이 바닥나면 요청이 막히는 것이 초기 canary에
  원하는 동작이다. 자동충전은 그 바닥을 없애서, 비용 사고를 "차단"이 아니라
  "청구서"로 바꾼다.

관측: 잔액을 fal billing API로 보고 **$15 경고 / $10 긴급**. 2주 또는 성공
300건 후 문제가 없으면 월 예산과 prepaid를 각각 $120로 올리는 것을 별도 승인
안건으로 올린다.

**자동충전을 나중에 켠다면 "활성"만 정하는 것으로는 부족하다.** 충전 금액,
발동 잔액, 월간 자동충전 상한을 함께 승인해야 한다 — 세 값이 없는 자동충전은
상한 없는 지출과 같다.

### 16.7 high thinking은 끄는 것이 아니라 켜는 고정이다

2026-08-14에 문서와 코드가 하루 만에 어긋났다. adapter는
`thinking_level: "high"`를 보내고 `thinkingCapMicroUsd`는 2,000인데, §16.2와
registry의 `disabledNote`는 "high thinking 비활성"이라고 적고 있었다. 세 진술 중
둘이 틀렸고 그 사이에 아무 검사도 없었다.

**고정 네 가지 중 셋은 끄는 고정이고 하나는 켜는 고정이다.**

| 고정 | 방향 |
|---|---|
| 1K | 값 지정 |
| 정확히 1장 | 값 지정 |
| web search | **끔** |
| high thinking | **켬** |

이 숫자와 이 필드는 하나의 결정이다. 87,000µUSD 최악값 중 2,000이 이 필드에
달려 있고, 생략하면 정직한 상한은 0, 바닥은 95다. 이제
`tests/falImageRequest.test.mjs`가 두 파일을 가로질러 이 일치를 강제하고,
`scripts/security-regression-check.mjs`가 필드 자체를 고정한다.


### 16.8 활성화 기록 (2026-08-14)

`fal-ai/nano-banana-2`의 `disabledReason`을 `null`로 바꿨다. §16.2가 요구한 네
조건이 모두 충족됐고, 각각이 무엇으로 충족됐는지 아래에 적는다 — 활성화는
"준비됐다는 판단"이 아니라 **조건별로 지목 가능한 증거**여야 한다.

| §16.2 조건 | 충족 근거 |
|---|---|
| 가격 검증 | fal 공표 원문(§16.3) + `check:fal-image-pricing`이 live API에 대해 `matched` (`0.08 USD per images`) |
| adapter | `lib/imageProviderAdapter.ts`의 `generateWithFal`, 실제 요청 1건으로 증명 |
| 재시도·저장 헤더 | `X-Fal-No-Retry: 1`, `X-Fal-Store-IO: 0`, lifecycle 900초 — 실행 기록에 그대로 남음 |
| 예산 | `IMAGE_PROVIDER_FAL_COST_*` 배포 및 prepaid 충전(§16.6) |

증거는 `.github/audits/evidence/fal-nano-banana-2-smoke/`에 있고,
`npm run check:fal-smoke-evidence`가 PR Fast Gate에서 결론을 **다시 계산한다.**
비교 대상은 `FAL_ENDPOINT_PROFILES`의 `fal-ai/nano-banana-2` 행으로 오늘 만든
body다(2026-11-07부터 body는 endpoint 행이 정한다, §16.9). **이 증거는 그 endpoint만
덮는다.** 다른 fal endpoint는 schema·CDN·MIME·배달 크기를 각자 smoke로 증명해야 하고,
`scripts/smoke-fal-image-generation.mjs`는 아직 Nano Banana 2에 고정돼 있다.

#### 실측이 확정한 것

`x-fal-billable-units: 1.025` → `1.025 × 80,000 = 82,000µUSD`. §16.4 표의 fal
측 두 항목(80,000 이미지 + 2,000 high thinking)과 정확히 일치한다. 0.025 단위가
곧 $0.002 할증이다. `check:fal-image-pricing`은 fal pricing API가 단가 하나만
답하므로 이 할증을 비교하지 못한다고 스스로 적어 두는데, 그 공백을 이 실측이
메웠다.

배달 이미지는 실제로 1024×1024였다. `aspect_ratio` 기본값이 `"auto"`이므로
§16.5에서 고정하지 않았다면 팔린 크기와 다른 모양이 조용히 배달됐을 것이다.

#### 활성화가 켜는 것과 켜지 않는 것

**켜지 않는 것.** 이미지 생성 전체는 여전히 `feature.imageGenerationEnabled`
(`AppSetting`, 값이 정확히 `"true"`일 때만 참) 뒤에 있다. registry 행을 켠 것만으로
사용자에게 노출되는 것은 없고, `/api/ready`도 이 flag가 켜져 있을 때만 이미지
예산 부재를 실패로 취급한다(`lib/imageProviderBudgetReadiness.ts`).

**켜는 것.** `listActiveImageProviders()`에 `fal`이 들어간다. 이때부터 fal은
예산·동시성·readiness가 적용되는 provider이고, `check:fal-image-pricing`이
`skipped`에서 **fail-closed**로 바뀐다 — 활성 상태에서 가격을 읽지 못하면 실패다.

#### 남은 구멍 (의도적으로 기록)

`check:fal-image-pricing`은 `FAL_KEY`가 필요해 **어느 workflow에서도 실행되지
않는다.** `check:openai-model-access`와 같은 취급이며, 배포 전 사람이 돌린다.
그 결과 고정가가 기대는 유일한 drift 장치가 자동으로는 돌지 않는다. 오늘의
가격은 확인됐으므로 활성화를 막을 사유는 아니지만, **"검사가 존재한다"와 "검사가
돌아간다"는 다른 사실이므로** 여기에 적는다. 자동화하려면 저장소 secret으로
`FAL_KEY`가 필요하고, 그것은 별도 결정이다.

`disabledNote`는 제거했다. 이 필드는 disabled 모델용인데 admin panel이 조건 없이
렌더링하므로, 남겨 두면 이미 해제된 hold를 계속 설명한다 — 그것을 확인하러 오는
바로 그 화면에서. `tests/imageModelRegistry.test.mjs`가 활성 모델의 note를
금지한다.

### 16.9 fal은 endpoint마다 다른 계약이다 (2026-11-07)

fal은 모델이 아니라 gateway다. endpoint마다 요청 schema와 가격 페이지가 따로 있으므로
`provider: "fal"`은 무엇을 보낼지도, 무엇이 청구되는지도 답하지 못한다. 이전에는 Nano
Banana 2 body 하나가 모든 fal 모델로 갔고, 판정은 Nano Banana 2의 할증을 모든 fal
모델의 상한으로 읽었다.

`lib/falImageRequest.ts`의 `FAL_ENDPOINT_PROFILES` 한 표가 endpoint마다 넷을 정한다:
body 형식, 편집 endpoint, thinking 과금, 고정할 `thinking_level`. 요청 builder, 판정
(`imageThinkingCapEnforced`), adapter dispatch, 정산(`settledThinkingCostMicroUsd`)이
모두 이 표를 읽는다. **표에 없는 endpoint는 넷 모두에서 거절된다.**

| endpoint | body | 편집 endpoint | thinking 과금 | `thinking_level` | 상태 |
|---|---|---|---|---|---|
| `fal-ai/nano-banana-2` | `nano_banana` | `fal-ai/nano-banana-2/edit` | 요청당 고정 2,000µUSD | `high` | 활성 (§16.8) |
| `google/nano-banana-2.1` | `nano_banana` | `google/nano-banana-2.1/edit` | 토큰당, 상한 파라미터 없음 | `minimal` | 판정 거절 |
| `alibaba/qwen-image-3/text-to-image` | `qwen_image` | `alibaba/qwen-image-3/edit` | 없음 (이미지당 과금) | 없음 | 런타임 행·가격 개정 대기 |

2026-11-07에 읽은 원문(fetch 도구 경유이며 `verified`로 승격하지 않는다):

- Nano Banana 2.1 모델 페이지(`https://fal.ai/models/google/nano-banana-2.1`): "billed on
  the tokens each request actually uses, as reported by Google", 해상도·web search·thinking에
  고정 할증 없음, thinking은 출력 텍스트로 과금, `thinking_level` 기본값 `medium`이고
  `minimal`이 가장 싸다. thinking 상한 언급 없음. 예시는 짧은 프롬프트·`medium`·1K에서 $0.040.
- Nano Banana 2.1 API(`/api`, `/edit/api`): 필드명은 Nano Banana 2와 같다. `thinking_level`은
  생략해도 꺼지지 않고 `medium`이 된다. 응답 schema에 usage·token 필드가 없다. 편집은
  `image_urls`.
- Qwen Image 3 API(`https://fal.ai/models/alibaba/qwen-image-3/text-to-image/api`):
  `image_size`(enum 또는 `{width, height}`, 기본 `square_hd`, enum의 픽셀 크기 미기재),
  `enable_prompt_expansion`(기본 **true**, LLM 프롬프트 재작성), `enable_safety_checker`(기본
  true), `negative_prompt`(기본 `""`), `num_images`(기본 1), `output_format`(기본 png).
  `resolution`·`aspect_ratio`·`thinking_level`은 없다. 응답 이미지에 width·height가 없다.
  이 페이지에 가격 문장은 없다.

#### Qwen Image 3 고정 필드

| 필드 | 고정값 | 이유 |
|---|---|---|
| `image_size` | `{width: 1024, height: 1024}` | enum은 픽셀을 말하지 않는다. 배달 크기 검사가 이 픽셀로 잰다 |
| `num_images` | `1` | 이미지당 과금 |
| `enable_prompt_expansion` | `false` | 기본값은 우리가 쓰지 않은 프롬프트다. `system_prompt: ""`와 같은 이유 |
| `negative_prompt` | `""` | 같은 이유 |
| `enable_safety_checker` | `true` | moderation은 물려받지 않고 정한다 |
| `output_format` | 명시 | 요청은 가정하지 않는다 |

응답에 width·height가 없어도 파서는 받아들이고, adapter가 내려받은 bytes로 크기를 잰다
(§16.5 요구사항 그대로).

#### Qwen Image 3 fal 경로가 켜지려면

코드 쪽은 끝났다. 남은 것은 운영 결정이다.

1. 가격 원문 확인과 `priceVerification.sources`·`verifiedAt`. 1K $0.04 / 2K $0.075는 조사
   전언이고 원문을 읽지 못했다. `{width, height}`로 지정한 1024×1024가 1K 단가로
   과금되는지도 확인해야 한다.
2. Nano Banana 2와 같은 smoke 1회(유료, 승인 필요). §16.8의 증거는 Nano Banana 2만 덮는다.
3. 판매 크레딧 승인(§3·§4).
4. 런타임 카탈로그 행과 가격 개정. 예산은 provider 단위인 fal 예산(§16.6)을 함께 쓴다.

편집은 계속 막힌다. `IMAGE_EDIT_PRICING`이 모델 id로 고정돼 있고, Qwen 편집 schema는
읽지 않았으므로 builder가 편집 body를 만들지 않는다.

#### Nano Banana 2.1 — 측정은 준비하고 활성화는 하지 않는다

`minimal` 고정은 수준을 낮출 뿐 토큰 수를 묶지 않는다. 그래서 cap을 얼마로 적어도 판정은
`worst_case_cost_unbounded`다.

`scripts/measure-fal-token-image-thinking.mjs`가 측정을 준비한다. **실행하지 않았다**(유료,
§15 승인 필요). adapter와 같은 builder로 `minimal` 요청을 N회 보내고, fal usage API의 분
단위 bucket에서 호출별 원가를 귀속시켜 관측 최대값을 낸다. usage API는 요청 단위 필터가
없고 수치를 estimate라고 부르므로, 호출을 1분 넘게 띄우고, 두 호출이 겹치거나 어느 호출로도
설명되지 않는 bucket이 있으면 최대값을 내지 않는다. 비용은 fal 예시 기준 호출당 약 $0.04,
기본값(프롬프트 2종 × 반복 3회 = 6회)으로 약 $0.24다(추정).

**관측 최대값은 상한이 아니다.** §12 조건 6은 thinking을 provider가 허용하는 상한·최악
조건으로 계산하라고 하고, §12.1의 재검토 조건은 상한을 거는 요청 파라미터나 과금 상한을
명시한 공식 문서다. 관측된 표본 최대값을 상한으로 인정하는 조건은 이 정책에 **없다.**
2026-08-14 Google 실측도 파라미터가 과금을 묶는지를 물었지, 표본 최대값을 상한으로 쓰지
않았다. 측정 결과로 Nano Banana 2.1을 열려면 그 조건을 정하는 운영자 결정이 먼저이고, 그
전에는 코드에 우회 경로를 만들지 않는다.


## 17. 이미지 라우팅 개선 에이전트 (2026-11-20)

운영자 결정(2026-11-20, 대화): 채팅의 이미지 라우팅(§13 ⑥, `lib/chatImageIntent.ts`)을 매일
측정하고 개선하는 에이전트를 1~4단계로 만든다.

1. **판정 기록과 일일 보고서.**
   - 기록: 이미지 판정마다 `ImageRoutingDecision`에 남긴다. 별도 판정 호출과 Auto 통합 라우터의 판정 모두,
     `chat` 결과까지 한 턴에 한 행이다. 파일 요청이 이미지 판정을 덮은 턴은 `chat`으로 고친다. 판정 위치(`auto_chat` | `composer`),
     판정 모델, 결과(`image` | `chat` | `error`), 고른 이미지 모델·preset, 기본값 사용 여부, 후속 수정,
     편집, 첨부 사진, 후보 수, 지연을 담는다. 메시지와 프롬프트 본문은 저장하지 않는다. 대화가 삭제되면
     대화 연결만 지운다.
   - 연결: 판정 id는 응답의 `imageTurn.routingDecisionId`로 클라이언트에 가고, 이미지 턴 요청이 그 id를
     돌려주면 서버가 본인의 이미지 판정일 때만 한 번 그룹에 연결한다.
   - 보고서: `lib/imageRoutingReportCore.ts`가 판정 분포, 기본값 비율, 연결 비율을 집계한다. 모델별로는
     실패율과 실패 단계, 재시도, 지연 p50/p90, 성공 1장당 원가, 신호를 집계한다.
   - 노출: 보고서는 Admin › Routing에 보이고, 매일 도는 optimizer 실행이 `image_routing_daily` 로그로 남긴다.
2. **만족도 신호.** `ImageGenerationSignal`에 사용자가 이미지에 남긴 행동을 기록한다.
   - 종류: 다운로드(서버가 기록), 비교 선택, 👍/👎, "텍스트 답변을 원했어요". 한 이미지에 종류마다 한 번만
     기록한다. 👍와 👎는 서로 배타적이고, 비교 선택은 그룹당 하나다. 두 규칙은 그룹 행 잠금으로 동시 요청에도
     지킨다. 다시 열면 생성 결과 읽기에 담긴 본인 신호로 버튼 상태를 복원한다.
   - 노출 위치: 채팅 이미지 카드와 이미지 워크스페이스 비교 화면.
   - 데이터 처리: 두 테이블 모두 계정과 함께 삭제되고 계정 데이터 내보내기에 포함된다.
3. **판정 정확도 회차.**
   - 대상: 이미지 라우팅 기준(`CHAT_IMAGE_ROUTING_CRITERIA`)은 승격 가능한 `image` 지침이 되었다.
     기본값은 코드의 문구이고, 실시간 판정은 승격된 기준을 읽는다.
   - 진행: optimizer 모델이 정답이 붙은 메시지를 만든다. 명확한 이미지 요청, 텍스트로 답해야 하는 헷갈리는
     요청, 모호한 요청을 섞는다. 현재 기준과 제안 기준으로 실제 판정 호출을 다시 돌린다.
   - 통과 조건: 평가용 절반에서 제안의 정답 수가 같거나 많고, 텍스트 요청을 이미지로 보낸 경우가 늘지 않아야
     한다. 실제 이미지 비교가 돌았다면 승자와 맞는 선택이 줄어도 안 된다. 정확도나 모델 선택 중 하나는
     개선해야 한다.
   - 비용: 공유 optimizer 상한(하루 US$25, 월 US$150) 안에서 쓴다. 비용을 알 수 없는 호출이 하나라도 있으면
     회차를 멈추고 승격하지 않는다.
4. **실제 이미지 비교** (`lib/imageRoutingModelEval.ts`).
   - 진행: 합성 이미지 요청마다 현재 기준이 고른 모델과 원가가 가장 가까운 비교 모델이 실제 이미지를 만든다.
     비전 판정자가 순서를 바꿔 두 번 비교하고, 그 승자를 생성 모델의 근거로 쓴다. 제안의 선택이 승자와
     맞는지도 확인한다.
   - 예산: 회차 예산의 절반 안에서 쓴다. 이미지마다 호출 전에 최악 원가의 3배를(재시도는 끄고 한 번만 요청하며, 3배는 여유분이다) 이미지 provider
     예산 버킷(`image-provider:*`)의 일·월 운영 한도 안에서 먼저 잡고, 끝나면 실제 원가만 남긴다. 한도가
     차면 그 이미지부터 만들지 않는다. 원가를 모르는 이미지는 최악 원가의 3배로 센다.

**스위치.**
- 일일 회차: 켜진 상태로 시작한다(운영자 승인, 2026-11-20 대화). 텍스트 호출만 하며 optimizer 상한 안에서 쓴다. 이미지 판정이 꺼져 있어 시작할 수 없는 날은 순환의
  다음 대상(routing·rewrite·coding)이 그날 회차를 맡는다.
- 실제 이미지 비교: 꺼진 상태로 시작한다. 이미지 provider에 실제 비용을 내므로 운영자가 Admin에서 켠다.
- 자동 승격: 꺼진 상태로 시작한다.
- 잘못된 설정 행: 셋 다 꺼진 것으로 읽는다.

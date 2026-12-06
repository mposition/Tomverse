# Goodwill credit grants

- Status: **구현됨** (운영자 결정 2026-12-06, 대화에서 §8의 값을 정함)
- Gate: BILLING-04 `duplicate_goodwill_refunds eq 0` (blocking, owner finance-ops)
- Reads on top of: `docs/policy/credit-and-cost-limits.md` (§2 두 층으로 분리, §9 Canonical lock order)
- Code: `lib/goodwillCreditGrantCore.ts`(값·사유), `lib/creditLedger.ts`(소진 순서), `lib/goodwillCreditGrant.ts`(트랜잭션),
  `app/api/admin/users/[userId]/goodwill-credits/route.ts`, `components/admin/AdminGoodwillCreditsTile.tsx`

## 1. 무엇인가

Admin Console › 사용자 상세 › Billing 탭에서 관리자가 사용자에게 **보상 크레딧**을
지급합니다. 구매도 환불도 아닌 세 번째 것입니다.

| 있는 것 | 무엇인가 | 왜 이것이 아닌가 |
|---|---|---|
| `lib/refundSagaCore.ts` | Stripe 환불 saga | **돈**이 카드로 돌아갑니다. 크레딧을 주지 않습니다 |
| `lib/creditPurchase.ts`의 credit pack 환불 | 구매 취소 | 기존 구매를 되돌립니다. 새 크레딧을 만들지 않습니다 |

대응하는 결제가 없으므로 멱등성을 남에게서 빌려올 수 없고 자기 것을 가집니다(§5).

## 2. 왜 멱등성이 문제인가

1. 담당자가 저장을 눌렀는데 응답이 늦어 다시 누릅니다.
2. 요청은 성공했는데 네트워크가 끊겨 실패로 보이고, 재시도합니다.
3. 티켓 두 개가 같은 사건을 다루고 두 담당자가 각각 지급합니다.

1~2는 요청 단위 키로 막고(§5.1), 3은 사건 단위 확인으로 막습니다(§5.2). 둘을 합치면
정당한 두 번째 지급까지 막거나 아무것도 못 막습니다.

## 3. 절대 조건

- **goodwill 크레딧은 entitlement입니다.** operational guardrail(`CHAT_COST_GUARDRAIL_*`)과
  섞지 않고, guardrail 한도를 올리지 않습니다.
- **`lockCreditAccount(tx, userId)`가 트랜잭션 첫 문장입니다**(§7).
- 과거 reservation이나 settlement snapshot을 수정하지 않습니다. 새 lot을 얹습니다.
- 사용자에게는 크레딧 수, 사유 **코드의 번역 라벨**, 만료일만 보입니다. 담당자가 쓴
  메모(`metadata.reason`)와 지급 건별 비용 한도는 Admin Console과 감사 기록에만 남습니다.
  사용량 API의 기존 합계 필드 `purchasedFundedCostMicroUsd`는 활성 lot 전체의 합이므로 보상 lot의
  한도도 더해집니다. 화면은 이 값을 표시하지 않고, 가용성 계산은 보상 크레딧을 쓰려면 이 합이 필요합니다.

## 4. 원장 표현

새 테이블은 없습니다. 기존 `CreditLot` + `CreditLedgerEntry`에, 원장 항목의
`idempotencyKey`(nullable, unique) 컬럼 하나를 더했습니다.

```
CreditLot {
  source: "goodwill"
  purchaseId: null                 // 대응 결제 없음 -- 이것이 goodwill의 정의
  originalCredits = remainingCredits = N
  originalFundedCostMicroUsd = N × (팩 중 가장 낮은 크레딧당 비용 한도)
  expiresAt: 지급 시각 + 365일
}

CreditLedgerEntry {
  type: "goodwill_grant"
  creditsDelta: +N
  idempotencyKey: <클라이언트가 만든 UUID>
  metadata: { reasonCode, reason, incidentKey, acknowledgedDuplicateOf,
              grantedById, grantedByEmail, payloadHash,
              approvalId, authorizationAuditLogId }
}
```

**비용 한도는 0이 아닙니다.** 처음 설계는 "아무도 돈을 대지 않았으니 0"이었지만, 모든
예약은 크레딧과 함께 lot의 비용 한도를 차감합니다(`reserveAddOnCredits`). 0이면 지급한
크레딧을 쓸 수 없습니다. 그래서 goodwill 크레딧 1개는 **팩 중 가장 낮은 크레딧당 비용
한도**를 가집니다. Tomverse가 부담하는 비용이며, 구입한 크레딧보다 더 비싼 모델 비용을
사지 못합니다. 매출이 아니라는 사실은 `purchaseId = NULL`과 `source = "goodwill"`이
표현합니다.

## 5. 멱등성: 두 층

### 5.1 실행 키 (기계적 중복)

`CreditLedgerEntry.idempotencyKey` unique. 키는 **화면이 만들어 보내고**, 같은 지급을
재시도하는 동안 유지됩니다. 담당자가 내용을 고쳐도 키는 그대로이고, 결과를 확인한 뒤(성공, replay,
payload 불일치)에만 새 키를 만듭니다(§7 "화면의 키 수명").

- 같은 키, 같은 payload → 새 지급 없이 첫 지급을 그대로 돌려줍니다(`replayed: true`). 새 메일은 넣지 않고,
  첫 지급의 메일이 대기열에 있었는지를 `emailQueued`로 돌려줍니다.
- 같은 키, 다른 payload → `GOODWILL_GRANT_PAYLOAD_MISMATCH`(409). payload 비교는
  `approvalPayloadHash()`입니다.
- 다른 계정에 같은 키 → 계정 잠금이 둘을 직렬화하지 않으므로 unique index가 거절하고 같은 409가 됩니다.

### 5.2 사건 키 (사람의 중복)

`incidentKey`(티켓·장애 번호, 선택). unique가 아니라 **확인 대상**입니다. 같은 계정에
같은 `incidentKey`의 지급이 이미 있으면 `GOODWILL_DUPLICATE_INCIDENT`(409)와 기존 지급을
돌려주고, 화면이 경고를 보입니다. 담당자가 "그래도 지급"을 누르면
`acknowledgeDuplicateOf: <기존 지급 id>`를 실은 새 요청으로 통과합니다. 같은 티켓에서
두 번 보상하는 경우가 실제로 있으므로 DB 제약으로 막지 않습니다.

`duplicate_goodwill_refunds`는 **5.1 위반 건수**(같은 실행이 원장에 두 번 들어간 건)입니다.

## 6. 권한과 승인

- 권한: `billing:write`. `approvalPermissionForAction()`이 `goodwill.` 접두사를 받습니다.
- `GOODWILL_CREDIT_APPROVAL_THRESHOLD`(기본 2,000 크레딧) **이상**이면
  `runWithAdminApproval()`(최근 재인증 + 단독 관리자 감사 기록)을 거칩니다. 환불의
  `ADMIN_REFUND_APPROVAL_THRESHOLD_CENTS`와 별도 변수입니다 — 단위가 다릅니다.
- 이미 커밋된 지급의 재시도는 승인 전에 찾아 그대로 돌려줍니다. 큰 지급을 두 번
  눌러도 재인증을 두 번 요구하지 않습니다. 결정은 잠금 안의 조회가 합니다.
- 감사: `goodwill.credits_granted`를 **지급과 같은 트랜잭션**에서 hash-chained writer로 씁니다.

## 7. 순서와 실패 경계

```
lockCreditAccount(tx, userId)          ← 첫 문장
  → 멱등 키 조회 (있으면 replay 또는 mismatch, 여기서 종료)
  → 계정 확인: 없음 404, active가 아님 409, 크레딧 부채 있음 409
  → incidentKey 중복 확인
  → takeAuditChainLock(tx)            ← 행을 만들기 전 (credit-and-cost-limits §9 순서)
  → CreditLot + CreditLedgerEntry 생성
  → 감사 기록
  → 사용자 이메일 outbox 적재          ← 같은 트랜잭션
commit
```

**멱등 키 조회를 잠금 앞으로 옮기지 않습니다.** 잠금 밖에서 조회하면 동시 재시도 둘이
모두 "없음"을 읽고 둘 다 지급합니다. 승인 전 조회(§6)는 편의이고 결정이 아닙니다.

**부채가 있는 계정에는 지급하지 않습니다.** 부채는 환불·분쟁된 구매가 남긴 손실입니다.
아무도 돈을 내지 않은 크레딧으로 상계하면 그 손실이 가려집니다. 부채를 먼저 정리합니다.

거절은 행도 크레딧도 감사 기록도 남기지 않습니다.

**이메일은 지급과 같은 트랜잭션에서 outbox에 넣습니다**(`enqueueStandardEmail({tx})`).
지급이 커밋되면 안내도 커밋되고, 지급이 롤백되면 안내도 없습니다. 발송은 outbox 작업자가
재시도합니다. 계정에 받을 주소가 없으면 지급은 그대로 커밋되고 응답의 `emailQueued: false`로
알려, 관리자 화면이 "안내 메일을 보내지 않았다"고 표시합니다. replay는 새 메일을 넣지 않고,
첫 지급의 메일 행이 있는지로 `emailQueued`를 돌려줍니다.

**화면의 키 수명.** 키는 입력을 고쳐도 바뀌지 않습니다. 응답을 잃은 뒤 값을 고쳐 다시 보내면,
첫 요청이 커밋됐을 때는 `GOODWILL_GRANT_PAYLOAD_MISMATCH`로 거절되고(두 번 지급되지 않음)
화면이 이력을 다시 읽은 뒤 확인 문구를 비우고 새 키를 만듭니다. 커밋되지 않았을 때는 고친 값으로
한 번 지급됩니다. 요청 중에는 입력란이 잠깁니다.

## 8. 결정 (운영자 2026-12-06)

| # | 결정 | 값 |
|---|---|---|
| 1 | 1회 지급 상한 / 기간 누적 상한 | 1회 **10,000** 크레딧(`amount > 10000`이면 거부). 기간 누적 상한 **없음** |
| 2 | 승인 임계값 | `amount >= GOODWILL_CREDIT_APPROVAL_THRESHOLD`(기본 2,000)이면 재인증·승인 경로 |
| 3 | 만료 | **365일**, 기산점은 lot 생성 시각. `now >= expiresAt`이면 만료(기존 `expireCreditLots`) |
| 4 | 소진 순서 | **월 플랜 → 구입 크레딧 → 보상 크레딧**. 플랜이 먼저인 것은 기존 할당 그대로이고, lot 사이에서는 `lib/creditLedger.ts`의 `orderLotsForConsumption()`이 goodwill lot을 뒤로 보냅니다. 각 묶음 안은 `expiresAt` → `createdAt` → `id` |
| 5 | 환불 상호작용 | 구매 환불·분쟁은 `purchaseId`로 lot을 찾으므로 goodwill lot을 건드리지 않습니다 |
| 6 | 사용자 가시성 | 지급 시 **이메일**(`goodwill_credits_granted`, billing, transactional, 7개 언어). 사유는 아래 코드의 번역 라벨만 보입니다. 사용량 화면의 "구매 크레딧" 칸 아래에 "보상 크레딧 N 포함"을 따로 보입니다(`balances.goodwillRemainingCredits`) |

사유 코드(관리자 화면의 드롭다운). 마켓 플랫폼과 구독 서비스가 흔히 보상하는 사유입니다.

| 코드 | 의미 |
|---|---|
| `service_outage` | 서비스 장애·중단 |
| `failed_response` | 응답 실패·미완성 응답 |
| `response_quality` | 품질 기준 미달 응답 |
| `billing_error` | 결제 오류 |
| `feature_issue` | 안내와 다르게 동작한 기능 |
| `support_delay` | 고객 지원 답변 지연 |
| `customer_satisfaction` | 고객 만족(감사 표시) |
| `bug_report_reward` | 버그·의견 제보 보상 |
| `event_reward` | 이벤트·프로모션 보상 |
| `other` | 기타 |

값을 바꾸면 `lib/goodwillCreditGrantCore.ts`와 이 표를 같은 PR에서 고칩니다. 이미 지급한
lot은 소급해서 바꾸지 않습니다.

## 9. 게이트 증거

`tests/integration/goodwill-credit-grants.db.test.ts`(실제 PostgreSQL):

- 같은 멱등 키의 동시 요청 두 개가 lot 하나와 원장 항목 하나만 만든다
- 지급과 안내 메일이 같은 트랜잭션에서 커밋되고, 주소가 없는 계정은 지급만 커밋되고 `emailQueued: false`
- 같은 키의 재시도는 첫 지급을 돌려주고 이메일을 다시 보내지 않는다
- 같은 키에 다른 payload는 거부된다
- 같은 `incidentKey`는 확인 없이는 거부되고, 확인과 함께는 통과한다
- 부채 계정·삭제 예정 계정·상한 초과·잘못된 사유가 행도 크레딧도 감사 기록도 남기지 않는다
- 임계값 이상은 단독 관리자 감사 기록을 거친다
- 구입 lot이 goodwill lot보다 먼저 소진된다(goodwill lot의 만료가 더 빨라도)

`tests/goodwillCreditGrantCore.test.mjs`는 값, 소진 순서, 비용 한도, 이메일 렌더를 고정합니다.
게이트 승인은 registry에 기록되는 사람의 행위이고, 이 문서가 바꾸지 않습니다.

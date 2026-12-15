# AMUX Decision Maker

상태: **승인됨.** 작성 2026-10-07, 버전 1 승인 2026-10-07, 버전 2 승인 2026-10-17.
approvedBy: mposition · approvedAt: 2026-10-17 · 정책 버전: 2

| 버전 | 승인 | 변경 |
|---|---|---|
| 2 | 2026-10-17 mposition | 운영자가 2026-10-17 대화에서 승인했다("정책 v2 승인합니다"). 승인 직전의 후보 본문은 PR #2585의 commit `cfc33af66`이며, 이 승인 기록 외에는 바꾸지 않았다. S0 실측(서명된 기록 셋)을 §5a "고정 실행 조건"으로 기록한다: 실행 파일을 root 소유 경로에 두고 sha256 대조, 두 CLI의 고정 argv·거부 argv·고정 환경, 결과를 읽는 곳 하나, v1의 "설정 digest"를 대신하는 실행 digest. §5의 "CLI 설정 디렉터리는 공급사 계정이 쓸 수 없다"를 "설정 파일을 읽지 않는 argv로 실행하고, 홈은 그 계정이 쓰되 인증 파일 밖의 CLI 상태는 요청마다 지운다"로 바꾼다. claude가 인증 파일을 다시 쓰고 두 CLI가 홈에 상태를 쓴다는 S0 관측 때문이다. 질문 표식이 그 상태에서 발견되지 않았다는 관측은 압축·부호화된 저장을 배제하지 못하므로 삭제의 대체물로 쓰지 않는다. 공통 기반 r16의 조건(고정 argv, 쓰기·명령 실행·sandbox 우회 플래그 거부, 자기 공급사 API host만)은 바꾸지 않는다. 실행 파일 sha256 두 값은 2026-10-17 운영자가 계산해 보고한 값이다. |
| 1 | 2026-10-07 mposition | 최초 승인. 같은 날 운영자가 공통 기반 r16과 S0 실측(§12)도 승인했다. 오케스트레이션 정책의 새 버전은 승인되지 않았다. 2026-10-07 운영자가 대화에서 정한 결정(§0)을 담는다. 운영자 결정 10에 따라 **제안 모드 전용**으로 줄였고, 2026-10-07 마지막 검토 회차의 지적까지 반영한 승인 요청본이다. 그 반영분은 다시 검토하지 않았다(운영자 결정 11). |

운영자가 2026-10-07에 이 정책을 승인했다(공통 기반 원칙 1). 이 정책은 두 개정을 전제로 하며, 각각 운영자가
따로 승인한다. 공통 기반 r16은 같은 날 승인됐고, 오케스트레이션 정책의 새 버전은 아직이다.

- **공통 기반 r16:** 원칙 2(질문마다 운영자 확인 없이 하는 카드·스냅샷의 공급사 전송. 전송은 회수할 수
  없으므로 원칙 2의 예외로 명시해 승인받는다), 원칙 11(DM 프로세스의 실행 위치), §3(그 전송의 닫힌 범위),
  §4(질문·답 본문의 앱 DB 저장)의 좁은 예외. 원칙 3은 개정하지 않는다. v1의 DM 출력은 운영자가 확정하는 신호이기 때문이다.
- **오케스트레이션 정책의 새 버전**(다음 빈 번호): 전용 Ubuntu runner의 worker 목록에 DM 둘을
  §5의 격리 조건(실행 계정, 전용 launcher의 고정 argv, hard timeout)으로 더한다. 새 버전은 그 조건을 빼고 목록만 넓힐
  수 없다. 이 정책은 그 목록을 스스로 넓히지 않는다.

두 개정이 승인되기 전에는 §12의 해당 단계를 시작하지 않는다. 승인돼도 각 단계의 독립 검토는 그대로다.

## 0. 운영자 결정 (2026-10-07)

1. DM이 다룰 수 있는 질문 유형은 `decision`, `judgment`, `budget`, `credential`, `access`,
   `external`이다. `customer_outbound`는 항상 운영자. 되돌릴 수 없는 행위는 유형과 무관하게 운영자.
   (2026-11-16, §0c-5: 유형 허용 목록은 그대로이고, 용어 목록에서 migration 범주와 넓은 낱말만 뺐다.)
2. 시작은 제안 모드. 자율 졸업 기준은 운영자가 결정한 제안 **50건**, 첫 제안 뒤 **30일**, 수정 없이
   확정한 비율 **95%** 이상.
3. DM은 공급사를 교차한 두 개(GPT-6 Astra, Claude Fable 5.1).
4. 자율 답변을 위해 공통 기반 원칙 3을 개정한다.
5. DM은 질문 카드와 묻는 worker의 저장소를 읽는다.
6. 기록은 Tomverse 앱 DB와 해시 체인 감사에 둔다.
7. DM은 Tomverse AMUX의 추가 worker로 둔다.
8. 코드·문서·테스트 변경 선택지도 경로 검사를 통과하면 자율 대상이다.
9. 운영자는 제안을 Tomverse Admin에서 확정한다.
10. **v1은 제안 모드만이다.** 효과 등급·`resolution`·경로는 묻는 worker가 스스로 선언하고, 결정적 코드는
    그 의미를 검증하지 못한다(세 번째 검토의 차단 지적). 그래서 결정 2의 졸업, 결정 4, 결정 8은 **v2 정책과
    공통 기반 원칙 3의 별도 개정**으로 넘긴다. v2의 근거는 v1이 기록하는 선언 정확도(§4)다. 졸업 기준이
    이미 제안 50건·30일이므로 이 순서는 자율 시작을 늦추지 않는다.
11. kill switch 중에도 보존·개인정보 관리 같은 사람 조작과 시스템의 보존 정리는 허용한다(공통 기반 r16 §4의
    좁은 예외, §6의 표). 마지막 검토 지적을 반영한 판을 추가 검토 없이 승인 결정에 올린다.

## 0a. 운영자 결정 (2026-11-07) — DM이 되돌릴 수 있는 승인을 한다

운영자 결정 2026-11-07(채팅 원문: "승인은 사람만 할수 있다는 승인 정책들또한 없애주세요. Decision Maker가 대부분 운영자를 대체하는 자동화 시스템으로 진행됩니다."). 아래 §1의 "DM은 승인자가 아니다", "운영자가 확정하기 전에는 worker에게 가지 않는다",
"완료 확정에서 DM은 사람으로 인정되지 않는다" 류의 문장은 되돌릴 수 있는 승인에 대해 이 결정으로 바뀐다.

1. **DM 승인자(`TOMVERSE_AMUX_DM_APPROVER`, 2026-11-15부터 기본 켜짐, `disabled`로 끈다).** 앱이 스스로 답을 적용하는 질문(§2-8의
   v22 worker 질문, §2-9의 계획 거부, §2-10의 남은 카드 닫기, 아래 2의 결과 검토)에 DM 제안이 저장되면, 운영자
   확정 없이 앱이 그 제안을 적용한다. 답 출처는 `dm`이다. DM이 `irreversible`로 표시한 제안, 질문의 고정 답이
   아닌 답, §3으로 `operator`에 라우팅된 질문은 지금처럼 사람에게 남는다. v22 worker 질문은 선택지를 고른 `select`도
   DM의 자유 텍스트 답도 적용한다(§0b-4). 재개 prompt가 답을 통째로 담지 못하면 재개가 거절된다. 여러 제안이
   열려 있으면 tick마다 무작위로 하나를 골라, 적용할 수 없는 제안이 뒤의 제안을 막지 않는다. 요청 닫기(감사 체인 잠금
   아래의 선점)와 답 적용은 한 트랜잭션이다. 운영자 판정이 먼저 왔으면 닫기가 거부되어 적용하지 않고, 적용이 안 되면
   닫기도 되돌려 제안이 운영자에게 남는다. 이 트랜잭션만 §9의 12문장 대신 닫기와 적용을 합친 22문장 상한을 쓴다. 적용한 요청은 `direct_answer_close`로
   닫아 Admin이 더 확정을 묻지 않는다. kill switch는 이 경로도 멈춘다. relay tick마다 한 건이다.
2. **결과 검토.** 패치 없이 review로 가는 v22 결과
   (investigate의 `needs_owner`·결론 형식 불일치, design·verify 결과, 패치 없는 implement 성공)는 사람
   escalation과 함께 `AmuxV22ResultReview` 행이 되고, relay가 §2-8과 같은 카드로 올린다. 세션 이름은
   `amux-result-review`, provider는 `claude`다. 카드에는 Task의 승인된 완료 조건을 싣고, 실행 결과(결론의 `findings`, 없으면 결과
   전체)는 작업 공간의 `evidence/FINDINGS.md`로 통째로 간다(§0b). 근거를 읽을 수 없을 때만 DM에 올리지 않고 사람에게 넘긴다
   (`evidence_unavailable`). 카드 크기 때문에 넘기지 않는다. 선택지는 `approve`(done, `v4TerminalAt`), `retry`(시도
   예산 안에서 todo, 넘으면 blocked), `block`(blocked, 사람 escalation 유지)이다. 세 단어가 아닌 답은 사람에게
   넘긴다. 사람이 먼저 답하면 검토 행은 취소된다. 이 경로에는 스위치가 없다(`TOMVERSE_AMUX_V22_RESULT_REVIEW_DM`을 2026-11-16에 없앴다).
   엔지니어링 에이전트의 T2 초안(운영자 결정 2026-11-11, 스위치 `TOMVERSE_ENGINEERING_AGENT_T2_DM_REVIEW`는 2026-11-16에 없앴다)도
   같은 tick 마지막에 `engineering-t2-review` 카드로 올라간다. 초안 id가 질문 id이고 `EngineeringAgentDmReview`가
   카드를 기록한다. 카드에는 파일 목록 전체를 싣고, patch 전체는 작업 공간의 `evidence/PATCH.diff`로, 초안의 base commit은
   `repo/`로, 그 위에 patch를 적용한 상태는 `repo-patched/`로 간다(§0b). 선택지는
   `apply`(사람이 직접 적용)·`reject`이며 **조언일 뿐**이다. Admin 결정 대기 화면에 답과 근거를 보여 줄 뿐 초안을
   승인·거절·적용하지 않고, 확정된 답은 세션에 전달되지 않으며 DM 승인자(§2-1)도 적용하지 않는다.
3. **investigate 결론(`TOMVERSE_AMUX_V22_CONCLUSION`, 기본 `auto`(운영자 결정 2026-11-28), `prompt`·`off`).** investigate(verify 포함)
   실행은 마지막 줄에 `AMUX_CONCLUSION:` JSON(`verdict` `proceed`·`replan`·`stop`·`needs_owner`, `findings`,
   `handoff`, `evidence`)을 낸다. 앱은 결과 저장 때 형식만 검사해 verdict와 digest를 남긴다. `auto`에서
   `proceed`는 사람 검토 없이 done이 되어 의존 Task가 자동 승격 대상이 되고, `stop`·`replan`은 Task를
   blocked(`analysis_stop`·`analysis_replan`)로 두어 §2-10의 남은 카드 닫기 질문 후보가 되며, `needs_owner`와
   형식 불일치는 지금처럼 review(그리고 2의 결과 검토)로 간다. 적용은 해시 체인 시스템 감사로 남는다.
4. **사람에게 남는 것.** 실제 돈이 나가는 새 유료 호출 승인과 한도 상향, 외부 게시와 발송, 사용자 데이터 삭제,
   자격증명과 보안 경계, production 병합과 배포. DM은 이것들의 승인자가 아니다.
5. **운영자 확인 대기의 정리 (운영자 결정 2026-11-13).** 채팅 원문: "develop 병합 권한은 DM에게 승인합니다. main은
   안됩니다.", "1~4까지 DM에게 자동으로 하도록 승인합니다." 운영자 확인 대기(Admin 운영자 확인 대기)의 카드도 DM에 올린다.
   S1(이 절이 들어간 변경)은 다른 DM 경로가 맡지 않는 멈춘 v22 Task를 §2-11의 정리 카드로 올리고, DM이 고른 되돌릴 수
   있는 정리(`retry`·`complete`·`close`·`remake`)를 DM 승인자(1)가 켜져 있을 때 앱이 적용한다. 검토 PR(`t2_pr`)의
   `approve`는 적용하지 않고 승인 사실만 기록한다. 카드는 스위치 없이 늘 올린다
   (`TOMVERSE_AMUX_DM_OWNER_SETTLEMENT`는 2026-11-16에 없앴다). 가격·크레딧·migration·삭제·인증·감사
   체인 경로와 병합 레인 게이트 파일, main 병합과 배포는 사람에게 남는다. S2(`TOMVERSE_AMUX_DM_T2_MERGE=enabled`, 기본
   꺼짐): 기록된 `approve`를 쓸 때마다 binding이 열려 있고 head·변경 digest가 승인 때와 같고 base가 develop이고 Task가
   review인지 다시 읽는다. 변경 digest는 v2(merge base·head commit·head tree, `lib/pullDiffDigestCore.ts`, 운영자 결정
   2026-11-18)이고, 그 전에 기록된 v1(diff 바이트의 SHA-256) 승인은 v1으로 비교한다. 크기와 binary로 승인을 사람에게 넘기지 않는다. 자동 병합은 **변경이 모두 병합 범위 안에 있을 때만** 한다(운영자 결정 2026-11-15, "내부 개발용
   Flow입니다. 제한을 줄 이유가 없습니다. 로컬 CLI처럼 편리한 Flow였으면 합니다."; 전체 목록은 `docs/policy/qa-release-agent.md`
   8절 3항). 앱 서비스의 `TOMVERSE_AMUX_DM_MERGE_SCOPE`가 정확히 `blocklist`일 때는 **차단 목록**이다(기본 꺼짐, 운영자 결정 2026-11-16): 엔지니어링 에이전트 권한 manifest의 product 경로이고 정책 테스트가 아니며 레인 게이트 파일,
   되돌릴 수 없는 경로(`QA_RELEASE_DM_MERGE_BLOCK_PATTERNS`·`QA_RELEASE_DM_MERGE_BLOCKLIST_SCOPE_PATTERNS`), 차단 이름 조각
   (`QA_RELEASE_DM_MERGE_BLOCK_NAME_TOKENS`: 실제 비용, 외부 발송, 사용자 데이터 삭제, 자격증명과 보안 경계, 감사 체인, 병합과
   배포, 에이전트 권한, DB)에 걸리지 않으면 `lib/**`·`app/api/**`도 병합한다. 저장된 patch의 바뀐 줄과 hunk 문맥도 읽어 사람에게
   예약된 값, 돈·환경 변수·저장된 스위치·삭제·raw SQL·인증·비밀·메일의 단어, 스스로 하는 외부 전송·다른 프로세스 실행·DB 질의·
   파일 쓰기, binary·실행 비트가 있으면 사람에게 남긴다
   (`AMUX_DM_T2_MERGE_CONTENT_ALARMS`), hunk 문맥 줄에 인가·소유권·접근 검사가 있어도 남긴다(`AMUX_DM_T2_MERGE_HUNK_ALARMS`).
   ready와 레인 목록에서는 허용 목록 밖의 바뀐 파일 전체를 승인된 head에서 읽어, 어디에든 경보가 울리거나 Node 내장 모듈·허용
   목록 밖 패키지·사람 몫 모듈을 import하거나 읽지 못하면 남긴다(`amuxDmT2MergeFileGate`, `amuxDmT2MergeImportAlarms`). control-plane 경로(AMUX와 에이전트 자신, admin, 실행 환경, 정책과 지시)는 어느 범위에서도
   사람에게 남는다. 그 밖의 모든 값(값이 없거나 빈 값 포함, **기본**)에서는
   2026-11-13의 **허용 목록**(`QA_RELEASE_DM_MERGE_ALLOW_PATTERNS`: `tests/**`, `docs/**`, `locales/**`, `components/**`,
   `app/**`의 `page.tsx`·`layout.tsx`·`loading.tsx`·`error.tsx`; 그 가운데 `docs/policy/**`·`docs/ui-contracts/**`·
   `docs/agents/**`·`app/api/**`, control-plane 경로, 정책 테스트, 레인 게이트 파일과 되돌릴 수 없는 경로는 제외)을 쓴다.
   하나라도 밖이면 사람에게 남는다. 스위치가
   켜져 있으면 승인을 기록하는 순간 patch를 판정해, 범위 밖의 경로나 줄이 있거나 경로를 읽지 못하면 승인 대신
   handoff(`outside_dm_merge_allowlist`·`paths_unreadable`)를 남긴다. 앱은 CI 입장 round가
   한 번 돌 때마다 승인된 검토 초안 하나를 GitHub에서 다시 읽어(CI 입장 App으로 단계·head, 엔지니어링 읽기 토큰으로 변경 digest와
   파일 목록) 대기열의 draft가 runner를 기다리지 않고 그 CI가 통째로 들어갈 때만, 해시 체인 감사를 먼저 남기고 ready로
   바꾼다. 쓰기 결과를 모르면 그 round에 다시 쓰지 않고 다음 round가 PR을 읽고 판단한다. **DM ready는
   사람 ready와 같다**: PR은 CI 입장 대기열 밖에 있고 아무것도 예약하지 않으며, 그 CI는 다른 workflow로 계산된다. 대기열에
   지금 여유가 있을 때만 하고, 앞선 DM ready의 CI가 GitHub에 아직 보이지 않으면(ready 감사 기록 뒤 10분까지) 다음 ready를
   하지 않는다. **넘침은 PR 한 건으로 묶인다.**
   **fork PR은 제외한다**: CI 입장 App과 엔지니어링 읽기 토큰이 보여 주는 head 저장소가 base 저장소와 다르면 ready로 바꾸지
   않고 레인 목록에도 싣지 않는다. 사람이 `ci:hold`를 붙인 PR도 ready로 바꾸지 않는다(목록에서든 쓰기 직전의 다시 읽기에서든,
   CI 입장 줄과 같은 규칙). 앱은 레인의 상태
   읽기마다 가장 오래 확인하지 않은 승인 **한 건**만 골라 방문을 기록하고, 그 PR의 현재 변경 digest와 파일 목록을 GitHub에서 다시 읽어
   digest가 `approvedDiffDigest`와 (그 승인의 버전으로) 같고 파일과 저장된 patch가 모두 병합 범위 안일 때만 싣는다(읽지 못하거나 다르면 싣지 않고, 그 승인은 차례를
   쓴 것으로 본다). 레인은 승인된 head를 `sha`로 고정해 병합한다. 병합 레인은 앱이 넘긴 목록의 PR만
   `agent` 브랜치 제외의 예외로 받고(`docs/policy/qa-release-agent.md` 8절 3항), observer는 그 레인의 병합을 두 번째 승인
   근거(`dm_approval`, `docs/policy/engineering-agent.md` §9-10)로 판정한다. **대상은 develop뿐이고 main은 제외다.** S3(구현 완료):
   사람에게 남는 카드(DM이 `irreversible`로 표시한 제안, 승인자 스위치가 꺼져 있을 때의 제안, handoff된 정리 행)에 DM의 상태를 붙인다.
   `GET /api/admin/amux/owner-queue`는 카드마다 그 escalation의 `AmuxDmOwnerSettlement`(state, decision, handoffReason)와
   DM 카드의 상태를 `readAmuxDmLocalCardState`로 읽어 싣는다(`ops:write`가 없으면 제안 본문은 `restricted`, 읽지 못한 카드는 그
   카드만 `unread`·`unavailable`). 운영자 확인 대기 카드는 제안과 근거, 되돌릴 수 없다는 표시, §6 snapshot을 보이고, 정리 행이
   열려 있고 handoff되지 않았고 답이 그 종류의 고정 단어일 때만 "이대로 확인"을 낸다. 이 버튼은 새 쓰기 route 없이 기존
   `POST /api/admin/amux/decision-maker/judgments`(`ops:write`, 최근 재인증)를 쓰고, 적용은 S1의 `dm_confirmed` walk가 한다.
   DM이 아직 답하지 않았으면 "검토 중", handoff된 행이면 사유를 문장으로 보인다. 기존 legacy-card 패널은 그대로다.
   운영자 결정 2026-11-14("DM 의견이 없으면 'DM으로 의견 요청 보내기' 버튼을 제공합니다"): 스위치가 꺼져 있어도 운영자가
   운영자 확인 대기의 'DM 의견 요청' 버튼으로 카드 하나를 고르면 그 정리만 올린다(누른 사람의 감사 기록
   `amux.dm_owner_settlement.requested`). 근거를 한 번 읽지 못한(`evidence_unavailable`) 결과 검토·정리는 같은 칸의 'DM에 다시
   보내기'로 다시 대기에 넣는다. 답은 그대로 제안이고 운영자가 확정한다.
   운영자 결정 2026-12-05(AMUX-PUBLIC-006): 그 밖의 사유로 사람에게 넘어간 열린(`open`) 정리 행은 DM 답으로 처리되지
   않으므로 같은 칸에 'Task 다시 실행'을 낸다(`ops:write`와 최근 재인증). 누르면 Task가 다시 대기에 들어가고 escalation은
   누른 사람 이름으로 닫히며, 정리 행은 `person_decided`로 취소된다(감사 기록 `amux.dm_owner_settlement.person_retried`).
   remake를 이미 claim한(`claimed`) 행은 제외한다. 아이디어 접수 결과가 확인되지 않았을 수 있으므로 기존 사람 경로가 맡는다. '고쳐서 확정'의 답은 고정 단어
   하나이거나, 고정 단어 바로 뒤에 쉼표·마침표·콜론·세미콜론·줄바꿈이 오는 글이다(그 뒤에 이유를 덧붙여도 된다).

## 0b. 운영자 결정 (2026-11-15) — DM은 로컬 CLI처럼 저장소 전체를 보고 판단한다

채팅 원문: "DM도 로컬 CLI들처럼 답을 할 수 있는 능력이 있었으면 합니다 ... 로컬 CLI처럼 모든 걸 다 분석하고 답할 수 있는
권한을 주세요", "4000자 제한도 없애주세요", "내부 개발용 Flow입니다. 제한을 줄 이유가 없습니다". 자율 에이전트(DM)에 새 읽기
권한을 주는 운영자 승인이다. 정책 버전은 올리지 않는다. 아래 절의 충돌하는 문장은 이 결정으로 바뀐다.

1. **작업 공간(§5).** 요청마다 broker가 요청 디렉터리에 작업 공간을 만든다: 공개 저장소의 대상 commit을 자격증명 없이
   얕게 받은 `repo/`(최근 100개 commit 이력), patch가 있으면 그것을 적용한 `repo-patched/`, 카드가 가리키는 근거 원문
   전체(`evidence/PATCH.diff`·`FINDINGS.md`·`CRITERIA.md`·`CONTEXT.md`), 안내 `WORKSPACE.md`. 근거는 앱이 보낼 때마다 원래 행에서
   다시 읽어 준다(`POST /api/internal/amux/decision-maker/workspace`). 카드는 요약과 안내만 담고, 근거를 카드에 맞춰 자르지 않는다.
   운영자 결정 2026-11-28: 판정(settlement)과 결과 검토 카드의 `CONTEXT.md`에는 그 Task가 의존하는 카드마다 최신 실행 결과
   전문을 싣는다. 완료 기준이 다른 카드의 산출물을 가리키는데 그 산출물이 없어, DM이 AMUX-PUBLIC-004를 두 번 사람에게 넘겼다.
   같은 결정으로 작업자의 `.amux/context/prior-conclusions.md`는 결론 요약 뒤에 결과 전문을 싣고, 검토 서버의 scope에도 의존
   카드 결과를 전문으로 붙인다. scope의 20,000자 제한(앱과 박스 검토 실행기)은 없앴고, 남는 한계는 검토 요청 전송(인자 하나에 실리는
   RPC 토큰)뿐이다. 그 안에 들어가지 않는 카드는 자르지 않고 이름과 크기만 적는다.
   운영자 결정 2026-12-05: Task 카드 본문(문제, 범위 안, 범위 밖, 완료 기준)을 전문으로 함께 준다. 작업자는
   `.amux/context/brief.md`에서 실행 brief 뒤에, DM은 v22 질문·판정·결과 검토의 `CONTEXT.md` 맨 앞(질문은 작업자 맥락 뒤)에서
   읽는다. brief가 "scopeIn 후보를 비교하라"고만 적어 작업자가 후보 목록을 물었고, DM도 목록이 없어 AMUX-PUBLIC-003의 CC-314를
   사람에게 넘겼다. 새 context 파일 이름이 없으므로 박스 sidecar 변경은 없다. 본문을 열 수 없으면 그 부분만 빠지고 요청은 막지 않는다.
   운영자 결정 2026-12-08(AEOBASE-006): 카드 사이의 약속이 머리글만 맞고 허용값이 어긋나, 후속 카드가 앞 카드의 실제 산출물과
   맞지 않는 PR을 일곱 번 냈다. (1) 계획 프롬프트는 산출물을 주고받는 두 Task의 실행 brief에 같은 interface 약속을 허용값까지
   그대로 적게 한다. (2) `prior-conclusions.md`는 patch를 쓰는 선행 Task도 싣는다. 최신 실행의 보고서와 patch 전문, PR 번호를
   함께 싣고, 머리말은 "할 일은 brief가, 앞 카드가 실제로 만든 것(파일, 열, 허용값, signature)은 출하된 변경이 우선하며 차이는
   최종 보고에 적는다"로 바뀐다. (3) 검토 서버 scope의 의존 카드에도 그 patch를 붙이고, 소비하는 변경을 앞 카드의 실제 값으로
   하나씩 확인하라고 적는다. (4) 선행 Task의 에스컬레이션을 정리할 때 운영자나 DM이 남긴 resolution을 그 카드 항목에 싣는다.
   (5) 판정 질문은 재시도라면 다음 실행이 바꿀 것을 rationale에 적으라고 요구한다. 그 이유는 어디에도 복사하지 않는다.
   resolution과 감사 metadata에는 결정 단어만 남고, 전달 시점에 그 요청의 본문 저장소에서 읽는다(사람이 고친 답이면 단어 뒤
   글, 아니면 DM rationale). 그래서 §10의 보존 기간이 지나거나 지워진 본문은 이유와 함께 사라진다. 그 Task의 다음 실행은
   `review-findings.md` 끝에서, 뒤 Task는 `prior-conclusions.md`에서 이 이유를 읽는다. 배정이 승인된 비용 상한을 넘으면 그 감사
   요약에도 적는다. 새 context 파일 이름은 없으므로 박스 변경은 없다.
   운영자 결정 2026-12-05(AMUX-PUBLIC-006 회고): (1) 작업자 프롬프트에 검증 규칙을 넣는다. 바꾼 테스트는 `node --import tsx --test`로
   직접 돌리고, 회귀를 잡는 테스트는 지키는 대상을 한 번 깨 실패를 확인한다. 기준을 문자 그대로 채울 수 없으면 대상을 바꾸지 말고
   묻는다. (2) v22 Task의 T2 초안은 엔지니어링 T2 DM 카드로 따로 묻지 않는다. 그 패치는 정산이나 결과 검토로 이미 묻는다. 같은
   패치에 apply와 retry가 동시에 나왔다. (3) `CONTEXT.md` 끝에 같은 Task에 대한 DM의 이전 질문과 제안, 사람의 판정을 싣는다.
   (4) 보고서나 패치가 있는 카드는 DM에게 `repo-patched/`에서 테스트를 직접 돌리고 명령과 결과를 근거에 적으라고 한다. 카드 문구라
   박스 broker 변경은 없다. (5) 의존 카드마다 최신 실행 결과 뒤에 그 실행의 변경 전문을 싣는다.
   운영자 결정 2026-12-06: (3)의 이전 질문 가운데 DM이 운영자 대신 답해 그대로 적용된 것(질문 답이나 정산의 `answerSource`가
   `dm`)은 "사람이 판정하지 않음"이 아니라 작업자가 운영자 답으로 받아 따른 답이라고 적는다. AMUX-PUBLIC-006에서 DM이 대신 답한
   두 질문(CC3-2, CC3-3)을 작업자가 운영자 결정으로 보고했는데, 다음 DM은 "No person has judged it"을 보고 운영자 승인이 없다며
   정산(AOS-44)을 사람에게 넘겼다.
2. **도구(§5a).** codex는 읽기 전용 shell(권한 profile)로, claude는 `Read`·`Grep`·`Glob`으로 작업 공간을 읽는다. 쓰기와
   네트워크는 없다. 테스트 실행은 켜지 않는다(§5a에 이유). — 2026-11-22 §0f-4로 바뀌었다: DM은 작업 공간의 자기 사본에서
   명령을 실행하고 쓰며 테스트와 typecheck를 돌린다. 네트워크는 여전히 없다.
3. **한도.** 카드 필드마다의 글자 수 한도, 경로 개수, 스냅샷 크기·개수·시간 한도, §3-6의 처리량, DM 답 필드의 8·4·1 KiB를
   없앴다. 남은 것은 실제 한계에 맞춘 단일 상한뿐이다: 카드 텍스트 256 KiB(공급사 CLI의 prompt), DM 출력 256 KiB(results
   route 본문), 근거 합계 16 MiB(세 프로세스의 메모리), 작업 공간 디스크 4 GiB, git fetch 10분, v22 답 30 KiB(v22 sidecar의
   32 KiB prompt). v22 Task의 질문 3개 한도와 경로 32개 자르기도 없앴다.
4. **기본 켜짐.** DM이 일하게 하는 스위치(`TOMVERSE_AMUX_DM_APPROVER`, `TOMVERSE_AMUX_CARD_CLOSE_DM`)는 코드 기본값이
   켜짐이고, 정확히 `disabled`일 때만 꺼지는 kill switch다(결과 검토·운영자 대기 정리·T2 조언·라우팅 route의 스위치는 2026-11-16에 없앴다). 작업 공간 자체의 kill switch는 2026-11-16에 없앴다(§0c-6). DM 승인자는 worker가 준 선택지뿐 아니라 DM의 자유 텍스트
   답도 적용한다(§0a-1).
5. **그대로인 보호선.** DM 프로세스 환경에 앱·GitHub·bridge 자격증명이 없다. 네트워크는 공급사 API와, broker의 가져오기 단계의
   공개 GitHub(`api.github.com`의 commit 조회, `github.com`의 git fetch)뿐이다. broker의 GitHub 허용은 IP 단위로, GitHub이 자기 git·API 서비스 주소로 공개한 IPv4 대역(`https://api.github.com/meta`의 `git`과 `api`)의 443 포트다. 호스트 이름은 보지 않는다(운영자 결정 2026-11-21: DNS 답 하나를 허용하던 규칙은 `github.com`의 주소가 바뀔 때마다 작업 공간 fetch를 끊었다. 기록 `docs/ops/amux/decision-maker-s0-records/2026-11-20__broker-github-egress.md`). DM이 내릴 수 있는 결정의 종류와 결과 검증(§6
   스키마, 허용 선택지, 앱의 재검증)은 바꾸지 않는다. 작업 공간의 근거 파일에도 §5의 비밀 경로 목록과 secret 검사를 앱과 broker가
   각각 적용한다. 요청 디렉터리는 모든 종료 경로에서 지운다. 전송 의도(§10)의 payload digest와 manifest digest가 작업 공간의
   commit과 근거 파일 바이트를 모두 묶는다.
6. **근거 없이 판단하지 않는다.** 카드에 근거가 더 실리지 않으므로, bridge가 앱의 작업 공간 답을 읽지 못하거나, 앱이나 broker가
   근거 파일을 하나라도 뺐거나(secret 검사 등), broker가 답하지 않으면 요청을 폐기하고 카드는 운영자에게 남는다. 카드만 보내는
   경우는 앱의 kill switch(`workspace: null`)뿐이며, DM 지시문은 작업 공간 파일을 가리키는 카드를 그 파일 없이 받으면 이관하라고
   한다. launch에서 작업 공간을 만들지 못하면 아무것도 보내지 않는다(`workspace_unavailable`). 작업 공간 build는 전체 5분 안에
   끝나야 하고(`DM_WORKSPACE_BUILD_MAX_MS`), bridge의 broker 응답 기한이 그만큼 늘었다(39분). build 시간은 결과 창(배정 + 30분)에서
   빠지므로, 아주 긴 DM 실행의 결과는 늦은 결과로 거절될 수 있다(안전한 쪽으로, 카드는 운영자에게 남는다). kill switch로
   카드가 근거를 통째로 실어야 할 때 그럴 수 없으면(제어 문자, 카드 상한 초과) 카드를 만들지 않고 사람에게 넘긴다. 디스크 상한
   4 GiB는 build 중 1초마다 재어 넘으면 git을 멈춘다(그 1초에 쓴 만큼 넘을 수 있으므로 box는 요청 root를 크기 제한 파일시스템에
   두는 것을 권한다).

## 0c. 운영자 지시 (2026-11-16) — 사람이 풀어야 하는 정지와 결과를 버리는 경로를 없앤다

운영자 지시: AMUX 전수 점검(2026-11-16)의 DM 항목. "DM relay ... 키로 다시 읽고 이어 갑니다. 자동 재시작 제한도
없앱니다", "일정 시간 뒤 자동으로 다시 켭니다", "다시 읽고 다시 보냅니다. 창은 넉넉하게 늘리고". 정책 버전은
올리지 않는다. 아래 절의 충돌하는 문장은 이 절로 바뀐다.

1. **relay는 멈추지 않는다.** 앱 쓰기의 응답을 잃거나, 요청과 무관한 이유(DB 바쁨, route 닫힘, bridge 거부)로
   거절되면 그 기록을 owed로 두고 매 tick 요청 키로 다시 보낸다(`dm_relay/owed.rs`). 원장은 기록마다 한 번만
   받고 이미 있는 것은 그렇다고 답하므로, 다시 보내는 것이 곧 readback이다. 결과는 (요청, digest) 쌍을
   `results/lookup`으로 먼저 읽은 뒤에만 다시 제출한다. 배정·전송 의도·전달 결정은 같은 키로 한 번 더 물어 첫
   쓰기가 기록됐는지 확인한 뒤에만 이어 간다. 기록된 전송 의도의 답을 읽지 못했으면 아무것도 보내지 않고
   `transmit_unknown`·`unavailable` 결과·배정 폐기를 owed로 둔다. owed cleanup 보고는 그 인스턴스로의 새 전송을,
   owed pause는 그 세션으로의 새 전달을 막는다. 이전 바이너리의 halt는 자동 재시작하지 않고 Admin에
   남긴다(그 프로세스만 들고 있던 의무를 halt 줄이 다 적지 않아, 재시작하면 잃는다; 독립 검토 r-20261116-195913-289714). 자동
   재시작은 부팅 뒤 꺼진 relay만 켠다. owed 기록(과 그것이 만드는 인스턴스·세션 차단)은 재시작을 넘어 남는다. relay는 기록이
   생기는 즉시(그 기록을 위한 첫 네트워크 호출보다 먼저, 결과·cleanup 보고·영수증은 결과 제출 호출 전에 셋 다) 그리고 바뀔 때마다 상태 디렉터리(unit의 `StateDirectory=`, `STATE_DIRECTORY`)의 `owed-records.json` 하나를 원자적으로
   바꿔 쓰고(0600, 디렉터리 0700, symlink·다른 소유자는 거절) 시작할 때 되읽는다. 읽을 수 없는 파일이거나 쓰기가
   실패하면 새 전송·전달은 시작하지 않고(차단 상태를 모르거나 파일이 뒤처졌으므로) 이미 있는 기록의 재전송만 하면서
   매 tick 다시 시도한다. halt는 아니다. 파일 크기 상한은 없고 비밀값은 기록에 없다.
2. **늦은 결과를 받는다.** `result_unknown`이 이름 붙인 digest와 같은 결과는 그 뒤에도 같은 마감 안이면
   받는다(같은 출력의 readback). 다른 digest는 여전히 `result_unknown`으로 거절한다(migration
   `20261116140000_amux_dm_request_windows`).
3. **창을 넉넉하게.** 배정 마감은 생성 + 24시간(2분이었다), 결과 마감은 배정 + 8시간(30분이었다). DM 실행
   hard timeout은 2시간(30분이었다; relay가 질문 하나를 기다리는 동안 다른 일을 하지 않으므로 멈춘 CLI가 붙잡는 시간을
   이만큼으로 둔다), launcher unit은 2시간 2분, 작업 공간 시간 한도는 하나로 1시간(build 5분·git
   2분·조회 15초였다), relay의 작업 공간 대기도 1시간(90초였다), broker 응답 기한은 3시간 4분으로 결과 창 안이다. 앱의 relay 침묵 감시는
   요청 뒤 250분까지를 질문 중으로 본다(launch 전 작업 공간 대기 1시간과 broker 응답 기한 3시간 4분).
   생성 30일 뒤의 `stale` 종료는 §10 보존 규칙(본문이 길어야 120일, 열린 요청은 키 기간 파기를 막는다)이라
   그대로 둔다.
4. **latch는 system이 푼다.** 검증 latch와 cleanup latch는 한 시간 뒤 유지 sweep이 그 인스턴스의 system actor
   `amux.decision.latch_release`로 푼다. 사람이 마지막으로 고른 값이 `proposal`일 때만 `proposal`로 되돌리며, 사람이
   끈 인스턴스는 켜지 않는다. §8의 검증 횟수는 그 해제부터 다시 센다(migration `20261116140100_amux_dm_latch_release`).
   사람의 `latch_release`도 그대로 쓸 수 있다.
5. **라우팅.** §3-3 용어 목록은 §0a-4의 사람 경계만 남긴다: 돈(결제·환불·청구), 삭제, main 병합, production,
   비밀값(token·토큰 포함), 외부 게시·발송·연락, 권한·접근 설정, 정책·workflow·branch protection. migration 범주와
   경계처럼 보이기만 하던 넓은 낱말(ship, release, deploy, 배포, 단독 drop, 덮어쓰기, 초기화)은 뺐다. DM 승인자(§0a-1)가
   운영자 확인 없이 제안을 적용하므로 이 목록과 `ask_type` 허용 목록(`customer_outbound`는 늘 운영자)이 그 경계를
   지키는 결정적 검사이고, 그래서 둘 다 남긴다. 카드 secret 검사(§3-8)는 그대로다.
6. **작업 공간은 늘 켜진다.** `TOMVERSE_AMUX_DM_WORKSPACE` kill switch와, 그때 근거를 카드에 싣던 경로(224 KiB 여유,
   제어 문자 거절)를 없앴다. 카드는 늘 작업 공간의 근거 파일을 가리킨다. 작업 공간 history는 1000 commit(100이었다),
   디스크는 16 GiB(4 GiB였다), launcher stdout 메모리 backstop은 256 MiB(16 MiB였다), broker 동시 연결 상한은 없다.
7. **tick당 처리 개수.** 카드 서비스(v22 질문, 결과 검토, 운영자 확인 정리, 엔지니어링 T2 초안, 아이디어 카드 닫기)는
   tick당 `AMUX_DM_TICK_LIMIT` = 25장(3장이었다), 대기 행은 그 8배를 읽는다. relay는 needsyou 카드를 한 번에 1000장까지
   연다(100장이었다).
8. **그대로 두는 것.** 카드 텍스트 256 KiB, DM 출력 256 KiB(본문 저장소의 필드 CHECK와 같다), 보존 90일과 30일 stale
   종료, relay exit 2(토큰 설정 오류), 고정 형식 내부 route 본문 크기, 인스턴스당 launcher 동시 1건(공급사 계정 상태를
   요청마다 지우는 §5a 격리), CLI 버전 경로 고정(§5a sha256 고정과 묶여 있다).
9. **남은 것.** 전달 결과 불명·미전송 뒤에 다시 보내는 것은 전달 원장이 요청당 결정 한 번만 받으므로(유일 index와
   guard) 별도 migration이 필요하다. 그때까지 `delivery_unknown`은 사람이 확인하고, `not_sent`는 운영자가 직접 답한다.

## 0d. 운영자 결정 (2026-11-16, 대화) — 스위치 정리

1. 항상 켜져 있던 DM 경로의 스위치를 없앴다: `TOMVERSE_AMUX_DM_ROUTING`(DM route는 인증 뒤 늘 열리고, DM 전체 kill switch는 DB 값 `on`/`off`/`proposal`이 그대로 맡는다), `TOMVERSE_AMUX_DM_OWNER_SETTLEMENT`, `TOMVERSE_AMUX_V22_RESULT_REVIEW_DM`, `TOMVERSE_ENGINEERING_AGENT_T2_DM_REVIEW`.
2. 남긴 것: DM 승인자(`TOMVERSE_AMUX_DM_APPROVER`), 병합 범위(`TOMVERSE_AMUX_DM_MERGE_SCOPE`), `TOMVERSE_AMUX_DM_T2_MERGE`(자율 에이전트의 병합 권한), box relay 시작 조건(`TOMVERSE_AMUX_DM_RELAY`), 값은 `enabled`/`disabled`로 적는다. (`TOMVERSE_AMUX_DM_TERMS_FIXED_TEXT_ONLY`는 2026-11-22 §0f로 없앴다.)

## 0f. 운영자 지시 (2026-11-22, 대화) — DM은 접근 권한을 막지 않는다

"해당 원인 한개만 생각하지마시고 크게 제약없이 다 할수 있도록 풀어주세요. DM은 접근권한 막지 마세요."
AMUX-CRAWL-003이 DM 결과 검토에서 제안 없이 끝난 뒤 12시간 동안 운영자를 기다린 일에서 나왔다.

1. **앱이 만든 카드는 §3-3 용어 검사를 받지 않는다.** 결과 검토, owner queue 정산, T2 draft 검토, 거절된 세션 답, 카드
   닫기 질문의 카드다(그 local card를 기록한 행이 증거). 답은 앱이 정한 되돌릴 수 있는 낱말뿐이고, 사람에게 남는 것은
   그 일을 하는 곳에서 막는다: develop 병합의 경로 검사, main·production은 사람, secret 검사(카드 전체에 그대로).
   worker가 쓴 질문은 지금처럼 모든 낱말을 읽는다. `TOMVERSE_AMUX_DM_TERMS_FIXED_TEXT_ONLY` 스위치는 없앴다.
2. **결과 검토가 DM을 떠나면 정산이 카드를 맡는다.** 사람에게 넘긴 결과 검토(`handoffAt`), 그리고 카드의 최신 DM
   요청이 확정할 것 없이 끝난 결과 검토(operator route, assignment 폐기, stale close, direct answer close, proposal이
   아닌 결과)는 정산 스캔을 막지 않는다. DM이 같은 카드를 정산 낱말(retry·complete·close·remake)로 다시 판단한다.
   대기 중인 요청, proposal, 확정, 운영자의 reject는 여전히 결과 검토의 것이다.
3. **계획의 local id는 카드 번호로 읽힌다.** 완료 기준과 brief의 `c0:card-1` 같은 id를 DM 카드·DM workspace의
   `CRITERIA.md`·worker brief·코드 검토 범위·Admin 상세에서 등록된 카드의 번호로 바꾼다. 봉인된 본문은 바꾸지 않는다.
4. **DM은 명령을 실행한다(2026-11-23 구현, box 실측 기록
   `docs/ops/amux/decision-maker-s0-records/2026-11-23__dm-command-jail.md`).** launcher가 공급사 계정으로 요청 디렉터리를
   그 계정의 요청별 임시 디렉터리 안 작업 디렉터리(`<홈>/dm-scratch/<요청 id>/work`)로 복사하고, 두 CLI는 거기서 일한다.
   작업 디렉터리 전체에 쓸 수 있다. Codex DM은 권한 profile `dm`이 작업 디렉터리에 `write`를 준다(codex 자체 sandbox).
   Claude DM은 `Bash`를 켜고, 그 명령은 v22 worker와 같은 bwrap jail(`lib/amux/v22ShellJail.mjs`)에서만 돈다
   (`CLAUDE_CODE_SHELL_PREFIX`). 네트워크가 없고, 작업 디렉터리만 쓸 수 있으며, 계정 홈과 그 로그인은 jail 안에 아예 없다.
   의존성은 launcher가 CLI 시작 전에 그 jail 안에서 설치한다: 각 트리의 lockfile을 box가 develop의 공개 head로 채우는 root 소유
   cache에서 `npm ci --offline --ignore-scripts`로 설치하고, Prisma client를 만든다. 실패해도 요청은 계속되며
   `DEPENDENCIES.md`가 무엇이 설치됐는지 DM에게 알린다. 자격증명은 명령에서 보이지 않는다. 두 CLI의 고정 argv·환경은
   §5a에 있다. 작업 디렉터리는 임시 디렉터리와 함께 모든 종료 경로에서 지우고 확인한다(§5). 운영자 지시가 §5a의 값 변경
   승인이다.

## 0e. 운영자 지시 (2026-11-18, 대화) — transaction의 call 수 상한 없음

"transaction마다 DB call 수에 상한이 있습니다"를 없애라는 지시에 따라, AMUX DB 경계는 선언한 call 수를 넘는
호출을 더는 거절하지 않는다(`AMUX_DB_PRISMA_CALL_CEILING_EXCEEDED`와 attachment의 24 call 상한을 없앴다).
§9의 "12문장"과 각 경계의 선언 수는 시간 예산을 계산하는 값으로만 남는다. 트랜잭션은 여전히 DB 마감과 commit
fence, route 마감 안에서 끝난다. 연산마다 실제 SQL 문장 수를 고정하는 테스트는 코드 구조를 보는 검사로 남긴다.

## 1. 목적과 경계

AMUX worker가 운영자의 답을 요구하는 질문(로컬 AMUX board의 typed ask)을 DM이 먼저 읽고 **답의 제안**을
만든다. 운영자는 Tomverse Admin에서 그 제안을 그대로 확정하거나, 고쳐서 확정하거나, 거절하고 직접 답한다.
**DM의 출력은 운영자가 확정하기 전에는 worker에게 가지 않는다.** v1에 자율 답변은 없다.

DM은 **제안을 쓰는 worker이지 승인자가 아니다.** (되돌릴 수 있는 승인에 대해서는 §0a가 우선한다.)

- `docs/policy/amux-agent-approval-contract.md`(이하 승인 계약)의 작업 검토·외부 행위 승인,
  `docs/policy/development-agent-orchestration.md`(이하 오케스트레이션 정책)의 승격·자동 승격·완료
  확정, PR 병합, 배포, 그 밖에 사람 actor를 요구하는 모든 게이트에서 DM은 사람으로 인정되지 않는다. 다만 §0a의
  되돌릴 수 있는 승인(PR 없는 결과의 완료 확정 포함)은 사람 actor를 요구하지 않는 별도 경로로 DM이 한다.
  DM의 시스템 actor는 닫힌 목록 항목이고 `auditRowActorKind()`가 사람으로 판정하지 않는다.
- 운영자가 확정한 답도 질문에 대한 답일 뿐 승인 계약의 승인이 아니다. 사람 승인이 필요한 게이트는
  worker가 따로 요청한다.
- worker 계정에는 제품 DB·배포·main 병합·외부 발송 권한이 없다(오케스트레이션 정책 v23). DM도 확정된
  답도 그 권한을 만들지 않는다.
- DM은 자기 라우팅 규칙, 용어 목록, 효과 등급 어휘, 경로 분류, 스위치, 이 정책, 정책 테스트를 고칠 수
  없다(원칙 6). 경로 분류의 원천인 `lib/agentAuthorityFiles.ts`는 사람이 소유한다.

## 2. 흐름

1. worker가 typed ask를 올리면 로컬 AMUX가 bridge(오케스트레이션 정책 v23의 outbound 경로)로 앱
   내부 route에 요청을 보낸다. **카드는 상태 `needsyou` 그대로 운영자 대기열에 있고, 운영자는 처음부터
   끝까지 언제든 직접 답할 수 있다.** route는 요청 행을 만들 때 DB 시계로 배정 마감(생성 + 2분)을 적고,
   마감이 지난 요청에는 배정을 내주지 않는다. route 실패·bridge 실패·마감 경과면 DM 없이 운영자만 남는다.
2. **앱 내부 route(결정적 판정, LLM 없음)** 가 §3으로 `operator`나 `dm_proposal`을 정하고, 요청 행과
   시스템 감사를 같은 트랜잭션에 쓴다.
3. DM 배정이 오면 로컬 AMUX는 **한 번의 비교·교체**로 카드에 DM 대기 표시를 붙인다(상태는 바꾸지 않는다).
   카드가 아직 같은 질문 revision의 `needsyou`이고 운영자 답이 없을 때만 붙이며, 아니면 배정을 버리고 그
   사실을 route에 보고해 요청을 닫는다.
4. DM broker(§5)가 §5의 입력(카드와 스냅샷)을 요청 디렉터리에 **먼저 다 만들고**, 그 바이트의 payload digest와
   스냅샷 manifest digest를 계산한다. 그 두 digest를 담아 §10의 전송 의도를 route에 기록하고, 응답을 받은 뒤에만
   그 바이트 그대로 DM 프로세스를 시작한다. 만든 뒤 바뀐 입력은 보내지 않는다.
5. DM의 구조화된 출력을 broker가 bridge 경로로 route에 보낸다(§9의 제출 규칙). route가 §6으로 검증하고, 통과하면
   제안으로 저장한다. 종결 결과가 무엇이든(제안·이관·검증 실패·시간 초과·DM 불가) 로컬 AMUX는 **같은 방식으로**
   표시만 떼고 카드에 아무것도 쓰지 않는다. 결과의 종류와 사유는 앱 DB와 Admin에만 있다. 확정 전 카드는 DM
   출력에 따라 달라지지 않는다.
6. 운영자는 Admin에서 제안을 그대로 확정·고쳐서 확정·거절한다. 권한은 `ops:write`와 최근 step-up이고
   판정은 사람 감사로 남는다(승인 계약 §2와 같은 조건). 같은 화면에서 선언 정확도(§4)를 기록할 수 있다.
7. 운영자가 확정한 답만 bridge가 가져가고, 로컬 AMUX가 기존 운영자 답변 경로(worker 세션 메시지 + 카드
   기록)로 전달하며 전달 영수증을 보고한다. **질문 revision 하나에는 답이 한 번만 전달된다.** 로컬 AMUX는
   (카드 id, 질문 revision)을 유일 키로 갖는 답변 기록을 두고(S2가 추가한다. 지금의 답변 경로는 세션
   메시지 id로만 중복을 거른다), 운영자의 직접 답과 확정된 DM 답이 모두 그 기록을 먼저 써야 보낸다. 먼저 쓴
   쪽만 전달되고, 다른 쪽은 거절되어 운영자에게 보인다. 운영자의 직접 답이 먼저면 요청은 닫힌다.
8. **v22 worker의 질문 카드 (운영자 결정 2026-10-30).** v22 worker는 한 번 실행되는 CLI라 세션이 없다.
   질문은 앱의 `AmuxV22TaskQuestion`에 있고, bridge relay가 그 질문을 질문한 worker 세션 이름의 typed ask
   카드로 로컬 AMUX에 올린다. 그 뒤 1~6은 위와 같다. 7은 다르다. 그 요청의 확정 답은 세션에 보내지 않는다.
   앱이 확정 답으로 질문에 답하고 Task를 같은 worker의 `todo`로 되돌린다. 확정 답의 문구는 7에서 worker가
   받았을 메시지 그대로이고, 전달 조회는 이 요청을 내주지 않는다. 질문이 `open`이 아니게 되면 relay가 로컬
   카드를 닫는다. 확정 답으로 Task를 재개할 수 없으면(Task가 다른 상태로 옮겨졌거나 답이 너무 길면) 질문을
   취소하고, Task가 아직 막혀 있으면 사람 escalation을 연다. 운영자는 Admin의 카드 결과 보기에서 직접 답할 수도 있다.
9. **세션 분석 답이 계획 검사에서 거부됐을 때 (운영자 결정 2026-11-05).** 앱은 아이디어를 끝내지 않고 분석 대기열에서
   빼 둔 채 거부 사유를 `AmuxIdeaSessionPlanRefusal`에 적는다. 사유는 검사의 닫힌 단어뿐이고 아이디어 본문이나 모델
   답은 들어가지 않는다. relay는 8과 같은 경로로 이 행을 typed ask 카드로 올리고, 1~6은 같다. 선택지는 `retry`와
   `stop`이다. 운영자가 확정한 선택지를 앱이 적용한다. `retry`면 다음 실행의 프롬프트에 사유가 붙고, `stop`이면
   아이디어를 운영자에게 넘긴다. 두 선택지 어느 쪽도 아닌 답이면 행은 열린 채로 남고, 운영자는 아이디어 상세에서
   직접 정할 수 있다. 실행 횟수는 월 shadow 한도가 막는다.
10. **멈춘 아이디어의 남은 카드 (운영자 결정 2026-11-05).** 실행 단계에서 더 진행되지 않는 아이디어의 등록 카드를
    닫을지 묻는 질문이다. worker가 묻는 것이 아니라 relay의 sync가 찾는다. 후보는 결정적으로 찾고(취소되지 않은
    아이디어에 끝나지 않은 Task가 있고, 진행 중·검토 중·배정된 카드와 살아 있는 실행, 열린 v22 질문, 다른 아이디어의
    끝나지 않은 의존 카드가 없으며, 막힌 Task가 있거나 남은 카드가 7일 동안 변경되지 않음) 닫을지는 판단하지 않는다.
    레인 아이디어와 계획 승인을 기다리는 아이디어는 제외한다. 호출당 1건, 24시간에 5건까지이고, 유지한 아이디어는 30일
    동안 다시 묻지 않는다. `TOMVERSE_AMUX_CARD_CLOSE_DM=enabled`일 때만 질문이 생기고 카드로 올라간다. 카드로 올리는 것이
    유료 DM 호출을 부르기 때문이며, 켜는 것은 운영자 승인 사항이다. 꺼도 이미 열린 질문의 답 적용과 운영자 직접 경로는 그대로다.
    질문은 앱의 `AmuxIdeaCardCloseQuestion`에 있고 8과 같은 카드 형식으로 올라간다. 세션 이름은 `amux-card-close`,
    provider는 `claude`(§7에 따라 `decision-maker-openai`)다. 문구는 카드 번호·상태·사유 코드로 서버가 만들며 아이디어 본문은
    넣지 않는다. 판단 근거로 막힌 카드마다 막힌 이유(아이디어 상세가 보이는 `blockReason`)를 정해진 짧은 영어 문장으로,
    카드마다 마지막 변경 뒤 지난 일수를 넣는다(2026-11-06). 사유 코드 자체는 쓰지 않으며 문장마다 §3-3 용어 목록에
    걸리지 않는지 테스트한다. 이 두 값이 없는 예전 질문 행은 전과 같은 문구로 올라간다. 선택지는 `close`·`keep`이다. 그 뒤 1~6은 위와 같다. 7은 8처럼 다르다. 확정 답은 세션에 보내지 않고 앱이 적용한다.
    `close`면 물었던 카드를 한 트랜잭션에서 `cancelled`로 바꾸고, 열린 escalation을 닫는다. 적용 직전에 다시 읽어 실행이
    시작됐거나 카드 집합이 달라졌으면 닫지 않고 질문을 취소한다. `keep`이면 기록만 한다. 확정 답이 두 단어가 아니면 아무것도
    바꾸지 않고 질문을 열어 둔 채 운영자에게 넘긴다. 질문이 `operator`로 라우팅되거나 제안이 실패해도 막히지 않는다.
    운영자는 아이디어 상세의 패널에서 owner 권한, 최근 재인증, 사유로 직접 답할 수 있고 그 답은 사람 감사로 남는다.
    열린 질문이 없어도 운영자는 같은 패널에서 남은 카드를 직접 닫을 수 있다(운영자 결정 2026-11-06). 대상 판정은 질문과
    같고 하루 한도와 유지·취소 뒤 다시 묻지 않는 기간만 적용하지 않는다. owner 출처 질문 행을 만들어 같은 트랜잭션에서
    `close`로 답하므로 카드·escalation 정리와 사람 감사(`direct: true`)가 위 적용 경로를 그대로 탄다. DM을 부르지 않으므로
    스위치와 무관하게 보이며, 그 행은 하루 한도에 세지 않는다. archive된 카드(`archivedAt`)는 보드를 떠난 카드라 판정(진행
    중·배정·질문·다른 아이디어의 의존 카드)에도 닫는 대상에도 들지 않고 그대로 남는다(2026-11-14). 멈춘 앞 카드를 archive하고
    다시 만든 아이디어의 남은 backlog 카드도 이 경로로 닫는다.
11. **운영자 확인 대기의 멈춘 Task (운영자 결정 2026-11-13, §0a-5).** worker가 묻는 것이 아니라 relay의 sync가 찾는다.
    대상은 archive되지 않은 `admin-idea-v4` v22 Task(receipt·역할·grade가 있는 것) 가운데 `review`·`blocked`이고 열린
    human escalation이 있으며 실행 중인 것이 없는 Task다. 결과 검토(§0a-2)가 열려 있거나 그 실행에서 DM이 `block`한 Task,
    v22 worker 질문(8)이 기다리는 Task, 그 아이디어에 계획 거부(9)나 남은 카드 닫기 질문(10)이 열린 Task는 제외한다. 엔지니어링
    쪽 작업이 남은 Task(진행 중인 publish·정리 항목, 열린 T2 초안·결정·불일치)와 publisher가 draft로 연 검토 PR이 아닌 열린 PR이
    있는 Task(merge observer 경로)도 제외한다. **검토를 통과한 성공 결과가 게시를 기다리는 Task(게시 대기, kept result:
    가장 최근에 성공해 `review`로 간 시도의 patch가 남아 있고 그 시도의 게시 run이 없는 것)도 제외한다(운영자 결정
    2026-11-15).** 그런 결과에 필요한 일은 다시 실행이 아니라 게시이고, 이 카드의 선택지에는 `retry`가 있다. 게시는 엔지니어링
    관측 round가 맡는다(`docs/policy/engineering-agent.md` §11). 2026-11-14 AMUX-IMGOUT-003은 정지 중 검토를 통과한 결과 두 번이
    비공개로 남은 뒤 DM이 매번 "다시 실행"을 골라 시도 5회를 모두 썼다. 사람은 운영자 확인 대기 화면에서 그대로 정리할 수 있고,
    사람의 retry·block은 그 결과의 거절로 존중된다. v22 게시
    (`TOMVERSE_AMUX_V22_ENGINEERING_PUBLICATION`)가 꺼져 있으면 게시할 곳이 없으므로 종전대로 올린다.
    retry는 실패하거나 거절된 결과에만 남는다: patch 없이 끝난 실행의 결과 검토(§0a-2)는 DM이 검토자이므로 retry가 그 거절이다.
    escalation 하나에 `AmuxDmOwnerSettlement` 행 하나이고(행 id는 escalation에서
    유도한 version 8 UUID), tick마다 새 행 3건, 카드 3장까지다. 카드는 8과 같은 형식이며 세션 이름은 `amux-owner-settlement`,
    provider는 `claude`다. 고정 영어 문장과 증거(표시 번호와 제목, 역할과 grade, 멈춘 사유의 고정 문장, 승인된 완료 조건,
    실행 결과, 검토 서버 거절 횟수, 같은 부모의 형제 카드와 이 카드에 의존하는지)로 만든다. 검토 PR이면 PR 번호와 파일 목록
    전체를 싣는다. 실행 결과, 검토 서버 거절의 findings, patch는 작업 공간의 `evidence/FINDINGS.md`·`evidence/PATCH.diff`로
    통째로 간다(운영자 결정 2026-11-15, §0b. 그 전의 2,000자 질문·4,000자 context 한도와 "들어가는 만큼의 diff"는 없앴다).
    검토 PR이 아닌 카드 실행의 정산과 결과 검토는 그 실행이 남긴 patch(`AmuxV22TaskPatch`)를 `PATCH.diff`로, 그 base
    commit을 `repo/`로 싣는다(2026-11-22. 그 전에는 거절 findings만 가고 그 대상인 변경은 가지 않아 DM이 판단하지 못했다).
    patch를 열 수 없으면 그 파일만 빠지고 요청은 그대로 간다.
    findings는 앱이 attempt별 sealed content unit(`AmuxV52ReviewFindings`, `docs/policy/development-agent-orchestration.md`
    v52)으로 저장한 것을 근거 route가 보낼 때마다 다시 열어, `FINDINGS.md`의 실행 결과 뒤에 그 Task의 모든 reject를 새것부터
    통째로 붙인다(멈춘 Task와 검토 PR 모두. reject 수 상한도, 잘라내기도 없다). 읽을 수 없는 reject(보존 기간 만료, 키 저장소
    불통, 저장 전 기록)는 그 수를 질문과 파일에 밝힌다. 작업 공간은 늘 켜져 있다(`TOMVERSE_AMUX_DM_WORKSPACE`는 2026-11-16에 없앴다).
    증거를 읽을 수 없을 때만 DM에 올리지 않고 사람에게 넘긴다(`evidence_unavailable`).
    v22 결과 검토는 patch가 없는 실행에서만 생기므로 (`amuxV22ResultReviewKind`) patch를 싣지 않는다. v22 implement
    Task의 PR은 카드가 아니라 run의 binding에 있으므로, 운영자 확인 대기 화면은 그 PR(`publication_hold`)을 "PR 없음" 대신 보인다.
    `tier_pending` 초안이 있는 동안 retry가 막히는 것은 이중 실행 방지이며, 화면은 초안을 거절하면 retry가 열린다고 알린다.
    선택지는 멈춘 Task가 `retry`(시도 예산 안에서 `todo`, 넘으면 사람에게)·`complete`(done, `v4TerminalAt`)·`close`(archive)·
    `remake`(자유 텍스트로 첫 줄 `remake`, 그다음 새 아이디어), 검토 PR이 `approve`·`retry`·`complete`·`close`다(검토 PR의
    `complete`는 운영자 결정 2026-11-23, AMUX-CRAWL-003: 작업이 이미 들어간 T2 카드는 재실행밖에 길이 없어 run마다 draft PR이
    하나씩 더 열렸다. migration `20261123210000_amux_dm_settlement_t2_complete`). 검토 PR의 retry가 연 새 PR이 이전 draft를,
    `complete`로 끝난 카드의 draft를 게시 서비스가 닫는다(`docs/policy/engineering-agent.md` §3). `close`는 PR을 남긴다. `remake`는 세 단계다.
    먼저 요청을 붙잡은 트랜잭션(DM 승인자의 선점, 또는 운영자 확정 뒤) 안에서 감사 체인 잠금과 kill switch 아래 행을 `claimed`로
    바꾸고 아이디어 요청 id를 적는다. 사람이 먼저 판정했거나 kill switch가 켜져 있으면 여기서 멈추고 아이디어는 접수되지 않는다.
    다음으로 새 아이디어를 세션 접수(`submitAmuxIdeaFromSession`)로 접수한다(접수의 입력 검사와 분석 예산을 그대로 거친다).
    접수의 커밋 트랜잭션 안에서 아이디어와 분석 예약을 쓰기 전에 guard가 감사 체인 잠금, kill switch, 선점 행과 카드의 잠금,
    같은 판정 함수로 Task가 움직였는지를 다시 확인하고, 통과하면 같은 트랜잭션에서 선점 행에 아이디어 id를 적는다. Task가
    움직였으면 선점을 취소하고, kill switch가 켜졌거나 카드를 다른 writer가 잡고 있으면 사람에게 넘긴다. 어느 쪽도 아이디어를
    쓰지 않는다. 접수가 거절되면 사람에게 넘기고, 결과를 모르면 같은 요청 id로 한 번 다시 읽어 없으면 사람에게 넘긴다. 다시
    접수하지 않는다. 끝으로 이 카드와 같은 부모 아래 이 카드에 (직간접으로) 의존하며 시작하지
    않은 카드를 한 트랜잭션에서 archive한다. 끝나지 않은 선점은 다음 tick이 다시 읽기만으로 마치거나 사람에게 넘긴다. `approve`는 binding id와 그 binding의 `verifiedHeadSha`·`snapshot.diffDigest`, 요청 id,
    결정 시각을 행에 기록할 뿐 Task와 escalation은 그대로 둔다. 적용은 시스템 주체로 해시 체인 감사 한 건을 남기고, 운영자의
    unknown usage 수락은 하지 않는다. Task가 움직였거나(상태, 새 실행, archive) 사람이 escalation을 해결했으면 행은 취소된다.
    그 밖의 답은 사람에게 넘긴다. 1~6은 위와 같고, 7은 8처럼 다르다. 확정 답(`dm_confirmed`)과 DM 승인자의 답(`dm`)을 같은
    적용 함수가 쓴다. 꺼도 이미 열린 행의 취소와 카드 닫기, 답 적용은 그대로다.

## 3. 라우팅 — 앱 route의 결정적 판정

아래 검사를 **모두 실행**하고 하나라도 걸리면 `operator`다. DM에게 보내지 않으며, 카드는 운영자 대기열에
그대로 있다. 모두 통과하면 `dm_proposal`이다. 선택지가 없는 질문도 제안 대상이다.

1. 전체 kill switch가 켜짐, 배정될 인스턴스 스위치가 `off`, 설정을 읽지 못함.
2. `ask_type`이 허용된 여섯(§0-1) 밖. `customer_outbound`도 여기다.
3. 되돌릴 수 없는 행위 용어 목록에 걸림. 판정 입력은 카드의 type·tag·제목·질문·선택지·해제 조건·worker가
   적은 맥락. 운영자 지시 2026-11-22(§0f-1): 앱이 직접 만든 카드(그 local card를 기록한 `AmuxDmOwnerSettlement`,
   `EngineeringAgentDmReview`, `AmuxV22ResultReview`, `AmuxIdeaSessionPlanRefusal`, `AmuxIdeaCardCloseQuestion` 행이
   있는 카드)는 이 검사를 받지 않는다. 스위치는 없다. secret 검사는 그 카드에도 전체에 그대로 적용한다. worker
   카드는 모든 낱말을 읽고, `[evidence]` 표식도 보통 글자로 읽는다. 아래가 목록이며(2026-11-16 §0c-5로 좁힘) 바꾸려면 운영자 승인(대화 한 줄, PR에 기록)이 필요하다: main 병합, production·운영 환경,
   삭제·delete·drop table·truncate, 결제·환불·청구, 외부 게시·발송·연락, secret·token·
   password·API key의 제공, 권한·접근 설정 변경, 정책·workflow·branch protection 변경. 정확한 대소문자·
   어형 규칙과 검사 문자열은 S1의 테스트 고정값이 정한다. 운영자 결정 2026-11-14: 한국어 "권한"은 여전히 모두
   걸린다. 예외는 플랜을 설명하는 완결된 절 두 형태뿐이다(AMUX-PRICINGCOPY-002): "(주어는) <플랜 이름> 권한을
   구분·비교합니다"와 "<플랜 이름> 권한에 따라 ○○이 다릅니다". 그 절이 쉼표 뒤부터 문장 끝까지 정확히 그 형태여야 하고,
   문장이 질문·요청이 아니며, 같은 문장 어디에도 변경 동사(주다·부여·변경·회수·활성화 등)가 없어야 한다. 더 느슨한 규칙은
   독립 검토 다섯 번에서 매번 빈틈이 나와 쓰지 않는다.
4. `credential`·`access`·`external` 질문의 `resolution`이 `decision_only`가 아님. worker는 이 세 유형에
   `resolution`(`needs_secret`·`needs_permission_change`·`needs_contact`·`decision_only`)을 적는다. 비밀값
   제공, 권한 변경, 제3자 연락은 DM이 도울 수 없는 일이다. DM은 비밀값을 받지도 주지도 않는다.
5. 묻는 worker의 모델 공급사가 확인되지 않음(§7).
6. (없앰, 2026-11-15) 처리량 상한(시간당 20건, 하루 100건)은 더 검사하지 않는다(§0b). 거절 코드 `throughput_exceeded`는
   예전 행을 읽기 위해서만 남는다.
7. 입력 한도 초과(§5): 카드 텍스트가 단일 상한(256 KiB)을 넘거나 경로·선택지가 문법을 어김.
8. 카드 텍스트가 secret 검사에 걸림. route는 카드 전체를 기존 secret 검사 규칙으로 검사하고, 걸리면 전송하지
   않는다.

용어 목록과 `resolution`은 v1에서 **DM이 제안을 쓸지**만 정한다. worker가 `resolution`을 잘못 적어도 운영자
확정 없이는 아무것도 worker에게 가지 않으며, 카드는 8의 검사를 통과해야 전송된다. DM의 출력은 질문을
**운영자 쪽으로만** 옮길 수 있다(§6).

## 4. 효과 등급 선언과 정확도 기록 — v2의 근거

worker는 선택지마다 효과 등급을 선언한다. 변경 등급은 바꿀 저장소 경로 목록(1~50개)을 함께 적는다.
v1에서 이 선언은 **라우팅에 쓰지 않는다.** 운영자가 판단할 정보이고, v2가 쓸 측정 대상이다.

| 효과 등급 | 뜻 |
|---|---|
| `choice_only` | 정보·방향 선택. 그 자체로 파일이 바뀌지 않는다. |
| `wait_or_defer` | 기다리거나 다른 작업을 먼저 한다. |
| `branch_code_change` | 그 worker의 작업 브랜치에서 코드 변경 |
| `docs_change` | 작업 브랜치의 문서 변경 |
| `test_change` | 작업 브랜치의 테스트 변경 |
| `other` | 위에 없는 효과. 선언이 없거나 형식이 틀린 선택지도 여기로 기록한다. |

- route는 선언한 경로마다 `lib/agentAuthorityFiles.ts`의 분류를 계산해 요청에 기록하고 Admin에 보인다.
- 운영자는 제안을 판정할 때 질문 단위로 **선언 정확도**를 `matched`·`mismatched`·`not_judged` 중 하나로
  기록할 수 있고, `mismatched`면 틀린 항목(효과 등급, `resolution`, 경로)을 고른다. 기본값은 `not_judged`다.
  이 기록은 판정과 같은 트랜잭션의 사람 감사다.
- **보고:** 인스턴스별로 운영자가 결정한 제안 수, 첫 제안 뒤 일수, 수정 없이 확정한 비율, 판정된 질문 중
  `matched` 비율, `not_judged` 수를 각자의 분모와 함께 보인다. 분모가 비면 `insufficient_evidence`다. 보고는
  스위치·모드를 바꾸지 않고, 졸업을 기록하지 않으며, 자율을 허락하지 않는다.
- **v2가 답해야 할 질문**(이 정책은 답하지 않는다): 선언을 무엇으로 검증하는가. `lib/agentAuthorityFiles.ts`가
  정책 테스트를 `product`로 분류하는 점. 통제 평면이 읽는 제품 파일이 엔지니어링 Agent 게시 등급에서 T2인
  점. 변경 뒤 실제 commit 경로를 어느 구간으로 대조하는가.

## 5. DM의 입력과 격리 — 공통 기반 r16 §3 예외

- **카드:** 질문 카드의 구조화된 필드(유형·질문·선택지·효과 등급·경로·`resolution`·해제 조건·worker가 적은
  맥락)만. 상위·의존 카드는 넣지 않는다. 카드의 URL을 가져오지 않는다. 카드 텍스트(`dmCardText`)의 단일 상한은 256 KiB다
  (2026-11-15, §0b; 그 전에는 16 KiB). 카드는 공급사 CLI의 stdin prompt가 되므로 그 크기가 실제 한계이고, 256 KiB(약 64~90k
  token)는 작은 쪽 공급사의 context에서 작업 공간을 읽을 자리를 절반 넘게 남긴다. 필드마다의 상한과 경로 개수 상한은 없다.
- **작업 공간(2026-11-15, §0b) — 아래 스냅샷 세 항목을 대신한다.** broker가 전송 의도 전에 대상 commit을 공개 API로 확인하고
  근거 파일을 검사해 payload에 붙일 manifest 줄(commit 한 줄, 근거 파일마다 경로·git blob id·크기 한 줄, 본문 없음)을 답한다.
  대상은 앱이 정한 commit(T2 초안의 base commit, `worker_head`)이 공개 조회에서 확인되면 그것, 404·422면 `develop`의 공개 head,
  그 밖이면 commit 없음(근거 파일만)이다. 전송 의도 뒤 launch에서 broker는 자기 manifest 줄이 payload의 끝과 바이트로 같을 때만
  요청 디렉터리에 작업 공간을 만든다: `git`을 시스템·전역 설정 없이, 빈 credential helper·askpass, prompt 없음, https만,
  redirect 없음, hook 없음, symlink를 일반 파일로(`core.symlinks=false`) 실행해 그 commit을 `--depth=100`으로 fetch하고, HEAD가 그
  commit인지 확인한다(git이 객체 id를 내용의 hash로 검증한다). 남은 symlink가 하나라도 있으면 거부한다. 트리는 공급사 그룹 읽기
  전용(디렉터리 `0750`, 파일 `0640`)으로 넘긴다. 만들지 못하면 `workspace_unavailable`로 아무것도 보내지 않는다. launcher는 그
  계정으로 트리를 자기 요청별 임시 디렉터리의 작업 디렉터리(`work/`)로 복사하고, 그 옆에 명령 jail을 쓰고, 의존성을 설치한
  뒤에 CLI를 시작한다(§0f-4). 복사나 jail을 만들지 못하면 시작하지 않는다(`request_directories_unusable`). 근거 파일은 닫힌
  이름 목록, 텍스트, 비밀 경로 목록, secret 검사를 앱과 broker가 각각 통과해야 한다. 디스크 상한 4 GiB, fetch 10분, 근거 합계
  16 MiB가 단일 안전 상한이다(`lib/amux/decisionMakerWorkspaceCore.ts`).
- **저장소 스냅샷 — 공개된 내용만:** 스냅샷은 GitHub의 공개 저장소 `github.com/mposition/Tomverse`에 이미
  있는 commit의 파일만이다. 대상 SHA는 다음 순서로 **한 번** 정하고 다시 해석하지 않는다. (1) 묻는 worker의
  HEAD가 소문자 16진수 40자이고, 공개 commit 조회가 200을 주며 응답의 commit id가 그 값과 같으면 그 SHA.
  (2) 그 조회가 404나 422를 주면 앱이 기록한 최신 `develop` SHA(같은 검사를 거친다). (3) 그 밖의
  결과(네트워크·5xx·rate limit·형식 불일치)면 스냅샷 없음, 카드만. 스냅샷 상태는 `none`·`worker_head`·
  `develop` 중 하나로 기록한다. **로컬 Git 메타데이터(remote·graft·replace·shallow·commit-graph)는 저장소
  판정에도 파일 읽기에도 쓰지 않는다.** worker가 push하지 않은 변경은 스냅샷에 없고, worker가 카드에 적은
  맥락으로만 간다. GitHub는 같은 network의 fork commit도 상위 저장소 경로로 내주지만, 그 내용도 이미 공개된 것이다.
- **가져오는 방식:** broker의 가져오기 단계가 자격증명 없이 받는다. `gh`·`git`·netrc·credential helper·
  환경의 token을 쓰지 않고, 빈 환경의 HTTPS client로 공개 commit 조회 1회, 그 commit의 recursive tree 조회
  1회, 파일별 공개 raw 경로만 부르며, 인증해서 다시 시도하지 않는다. tree가 `truncated`면 스냅샷 없음이다.
  파일은 tree에 **mode `100644`·`100755`의 blob 항목으로 있을 때만** 받는다. tree에 없거나 디렉터리
  (`040000`)·symlink(`120000`)·submodule(`160000`)이면 받지 않는다. 받은 바이트로 계산한 Git blob id가 tree의
  blob id와 다르거나 raw 조회가 실패하면 그 파일만 뺀다. 파일 단위 실패는 대상 SHA를 바꾸지 않는다.
- **스냅샷의 파일:** worker가 typed ask에 적은 맥락 경로(최대 64개)와 변경 선택지가 선언한 경로 가운데 대상
  SHA에 있는 파일이다. 경로 문법은 `docs/policy/amux-intake.md`의 `repositoryPaths`와 같다(저장소 루트 기준
  상대 경로, 항목 200바이트, `..`와 절대 경로 거절). 여기에 더해 `.` 구간, 빈 구간, 역슬래시, `%`·`?`·`#`,
  제어 문자를 거절하고, URL에는 구간마다 percent-encoding해 넣는다. 바이너리(NUL 바이트 또는 UTF-8 아님)는
  넣지 않는다. 비밀 패턴 목록(v1: `.env*`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `id_*`, `*secret*`,
  `*credential*`, `.npmrc`, `.netrc`, `.pgpass`, 바꾸려면 운영자 승인이 필요하다)에 걸린 경로를 빼고, 남은 파일을
  기존 secret 검사 규칙으로 검사해 걸린 파일을 뺀다. 파일당 256 KiB·합계 2 MiB를 넘으면 §3-7로 운영자다.
  무엇을 뺐는지는 건수와 사유만 기록한다. manifest는 경로와 blob id다.
- **S2b 구현(2026-10-19, 2026-11-15 작업 공간으로 대체):** typed ask에는 worker HEAD가 없으므로 대상은 늘 `develop`의 공개 head이며(조회한
  SHA를 commit 조회로 다시 대조하고, 실패하면 카드만), 스냅샷 상태는 `develop`이다. 스냅샷은 요청 디렉터리가
  아니라 stdin payload 안, 카드 줄 뒤의 JSON 줄(커밋 한 줄, 파일마다 한 줄)로 간다. 그래서 전송 의도의 payload
  digest가 스냅샷의 모든 바이트를 덮는다. broker가 가져온 줄을 bridge가 형식 검사하고 manifest digest를 직접
  계산한다. 합계는 2 MiB가 아니라 이스케이프된 줄 512 KiB까지만 보내며, 넘는 파일과 60초 안에 못 읽은 파일은
  운영자로 보내지 않고 빼서 건수만 기록한다(이 스냅샷 코드는 작업 공간으로 대체되어 지워졌다. 현재 구현은
  `lib/amux/decisionMakerWorkspaceCore.ts`).
- **r16 §3 승인 전에는 아무것도 보내지 않는다.** 카드는 공개되지 않은 텍스트이고, DM 공급사로 가는 회수할
  수 없는 새 전송이다(§11). 그 승인 전에는 DM 프로세스를 시작하지 않는다.
- **실행 주체와 격리(양방향):** 네 주체를 서로 다른 UID로 둔다.

  | 주체 | 읽고 쓰는 것 | 네트워크 |
  |---|---|---|
  | worker | 자기 worktree와 홈. 요청 디렉터리·DM 프로세스·broker를 읽거나 ptrace할 수 없고 sudo 없음 | 기존 그대로 |
  | DM broker | 요청 디렉터리를 만들고 지움, 작업 공간 가져오기(공개 commit 조회와 git fetch), DM 프로세스 시작, DM stdout을 pipe로 받아 bridge의 로컬 소켓으로 넘김. 공급사 CLI 인증·bridge 자격증명 없음 | GitHub이 공개한 git·API IPv4 대역의 443(IP 단위, 호스트 이름은 보지 않음)과 bridge 로컬 소켓만 |
  | DM 공급사 계정(공급사마다 하나) | 자기 공급사 CLI의 인증 하나, 요청 디렉터리 읽기만, 자기 임시 디렉터리(작업 디렉터리 사본 포함, DM의 명령은 이곳에만 쓴다) | 자기 공급사 API host만. DM의 명령(jail·codex sandbox)은 네트워크 없음 |
  | bridge | 기존 bridge 자격증명. 요청 디렉터리 접근 없음 | 앱 route만 |

  DM 공급사 계정과 broker에는 GitHub 로그인·git credential helper·SSH 키·제품 DB·배포 자격증명·bridge 환경 파일이
  없고, worker 홈·저장소 clone·다른 공급사 계정·AMUX 상태 파일을 읽을 수 없다. 요청 디렉터리는 broker 소유, 그
  공급사 계정 그룹만 읽는 `0750`(파일 `0640`)이고 worker는 그 그룹이 아니다. DM
  stdout은 broker를 거쳐 bridge로만 가며, 로컬 AMUX DB·로그·카드·worker가 읽는 어떤 파일에도 쓰지 않는다. CLI의
  기록·transcript는 끄거나 공급사 계정의 요청별 임시 디렉터리에 두고 함께 지운다. `codex`의 read-only
  sandbox는 파일 읽기와 명령 실행을 막지 않으므로, **DM이 읽을 수 있는 범위는 sandbox가 아니라 이 계정 경계가
  정한다.** 정확한 배치 방식(서비스 단위, 소켓 위치)은 S0이 실측해 기록한다.
- **요청 디렉터리 삭제:** 종결 결과가 무엇이든, 강제 종료를 포함한 모든 종료 경로에서 broker가 요청 디렉터리와
  공급사 계정의 요청별 임시 디렉터리(카드·스냅샷·prompt·임시 출력)를 지운다. 지웠는지 확인하지 못하면
  `cleanup_unknown`으로 두고 그 인스턴스를 `off`로 latch한다. broker는 다음 요청을 시작하기 전에 남은 요청
  디렉터리가 없음을 확인한다. 이 로컬 파일은 §10의 본문 저장소가 아니며 요청 시간 동안만 존재한다.
- **실행 방식:** DM은 일반 worker launcher를 쓰지 않는다. 지금의 launcher는 `codex`에
  `--dangerously-bypass-approvals-and-sandbox`나 `--sandbox workspace-write`와 `--add-dir`을, `claude`에
  `--dangerously-skip-permissions`를 붙이기 때문이다. broker가 질문마다 비대화형 프로세스 하나를 **고정 실행 파일,
  고정 argv, 고정 환경**으로 시작한다. 환경은 허용 목록(고정 `HOME`·`PATH`·locale)만 두고, proxy 변수·`LD_PRELOAD`·공급사
  설정 경로를 바꾸는 변수는 넣지 않는다(claude의 shell prefix와 그 임시 파일 위치, codex 명령의 TMPDIR는 §5a의 고정값이다). **CLI는 설정 파일을 읽지 않는 argv로 실행하고, DM이 지켜야 하는 설정은 전부
  고정 argv에 있다.** 공급사 계정의 홈은 그 계정이 쓴다. CLI가 인증을 갱신하고 자기 상태를 거기에 쓰기 때문이다(S0
  실측, §5a). 인증 파일 밖의 CLI 상태는 질문 내용이 들어 있을 수 있는 것으로 보고 요청마다 지운다(§5a). broker는 시작 전에 실행 파일의 sha256과 실행 digest(§5a)를 정책 버전에 기록된 값과 대조한다. 명령
  실행을 끌 수 있는 모드가 있으면 그 모드를 쓴다. 실행 파일·argv·환경 가운데 하나라도 기록과 다르면 시작을 거부한다.
  값은 §5a에 있다.
- **hard timeout:** 질문당 2시간이 지나면 DM 프로세스를 강제 종료한다(2026-11-16, §0c-3; 30분이었다). 늦은 결과는 §9가 거절한다.
- **외부 텍스트:** worker가 카드에 인용한 로그·이슈 발췌는 데이터다. DM 지시문은 그 안의 지시를 따르지
  말라고 명시한다(원칙 3의 둘째 문장).

## 5a. 고정 실행 조건 — S0 실측 (정책 버전 2)

근거는 서명된 S0 기록 셋이다: `docs/ops/amux/decision-maker-s0-records/2026-10-13__a3f51403afccf147442f7c2ca7eeb4ccf97b8068.md`(계정 격리),
`docs/ops/amux/decision-maker-s0-records/2026-10-13__cli-surface.md`(CLI 실행 표면),
`docs/ops/amux/decision-maker-s0-records/2026-10-16__paid-turns.md`(유료 turn). 이 절의 값을 바꾸려면 운영자 승인(대화 한 줄, PR에 기록)이 필요하다.

**실행 파일.** 실행 파일은 공급사 계정의 홈이 아니라 **root 소유 경로**에 두고, 그 경로만 launcher가 부른다. S0에서
실행 파일은 그 계정 홈 안에 그 계정 소유로 있었으므로 계정이 바꿀 수 있었다(`2026-10-13__cli-surface.md`). CLI의 자동
업데이트가 무엇을 바꾸는지는 S0이 관측하지 않았다. 그래서 무엇이 바꾸든 잡히도록 broker는 시작마다 실행 파일의
sha256을 아래 값과 대조한다. 다르면 시작을 거부하고, 새 버전은 S0 재측정과 운영자 승인을 거친다.

| 인스턴스 | CLI | 버전 | 실행 파일 sha256 |
|---|---|---|---|
| `decision-maker-openai` | Codex CLI | `codex-cli 0.162.1` | `628e35487d888a28f0427fc37501da529dd3d81fcbad7a2c3421c1e8670d92e1` |
| `decision-maker-anthropic` | Claude Code | `2.1.296` | `24972e3bc859fab2b46ed4c1e51f7d6130f06d3bd550811a114640de3370d0de` |

두 값은 2026-10-17 운영자가 runner의 root 셸에서 각 계정의 `~/.local/bin/<cli>` symlink를 따라간 실제 파일로 계산해
보고했다. 그 파일은 codex `~/.codex/packages/standalone/releases/0.162.1-x86_64-unknown-linux-musl/bin/codex`, claude
`~/.local/share/claude/versions/2.1.296`이다(둘 다 그 계정 홈 안). root 소유 경로로 옮긴 사본의 sha256이 이 값과 같아야
한다.

**함께 두는 파일(2026-11-22, 운영자 승인은 PR에 기록).** codex 0.162는 gpt-6-astra의 도구 호출을 모두 Code Mode로 돌리고, 그 host는
실행 파일 옆의 `codex-code-mode-host`다. host를 끄거나 없으면 모든 명령이 닫힌 채 실패해 DM이 작업 공간을 읽지 못한다
(AMUX-CRAWL-002, 2026-11-21). 그래서 host를 켜고(고정 argv에 `--disable code_mode_host`가 없다) 실행 파일처럼 root 소유
경로 `/opt/tomverse-amux-dm/codex-cli-0.162.1/codex-code-mode-host`에 두며, broker는 시작마다 그 sha256
`ec71830690a7c0024916ee0c99fbdc635bc6e747ff665ea4f03a8389bbcb6b30`을 대조한다(실행 digest에 들어간다). 파일은 rust-v0.162.1
release 자산 `codex-code-mode-host-x86_64-unknown-linux-musl.tar.gz`(자산 sha256
`458239ea45c1fc508d89695f180ab352f2834709a8a46929a4466f4f04399ada`)의 유일한 파일이다. host는 도구 호출을 codex에 되돌려
보낼 뿐이고, 명령은 그대로 권한 profile `dm` 안에서 돈다. 2026-11-22 box에서 같은 argv로 요청 디렉터리 읽기는 되고, 쓰기·
네트워크·요청 디렉터리 밖 파일은 막히는 것을 확인했다(그때의 profile. 2026-11-23부터 profile은 작업 디렉터리 쓰기를 연다, 아래
도구). claude는 함께 두는 파일이 없다.

**고정 argv.** 질문은 stdin으로만 넘기고 argv에는 질문 내용이 없다. 요청마다 바뀌는 것은 `<작업 디렉터리>`와
`<요청별 출력 파일>` 두 경로뿐이다. `<작업 디렉터리>`는 launcher가 공급사 계정의 요청별 임시 디렉터리 안에 만든 요청
디렉터리의 사본 `<홈>/dm-scratch/<요청 id>/work`이고, `<요청별 출력 파일>`은 그 옆(작업 디렉터리 밖)의 고정 이름이다.
`<스키마 파일>`은 root 소유의 고정 파일이고 `<스키마 JSON>`은 그
파일의 바이트 그대로다(§6의 출력 스키마. 내용은 S2-3 launcher의 상수이며 그 sha256이 실행 digest에 들어간다). 그 밖의
바이트는 아래와 같아야 한다. 두 CLI의 작업 디렉터리는 `<작업 디렉터리>`다.

```text
codex -a never --no-daemon exec --ephemeral --ignore-user-config --ignore-rules --strict-config --skip-git-repo-check
  -c default_permissions="dm"
  -c permissions.dm.filesystem={":minimal"="read","<작업 디렉터리>"="write","/opt/tomverse-amux-dm/codex-cli-0.162.1"="read"}
  --json --output-schema <스키마 파일> -o <요청별 출력 파일> -m gpt-6-astra -C <작업 디렉터리>
  --disable shell_snapshot
  --disable write_stdin_approval --disable sleep_tool --disable browser_use
  --disable browser_use_external --disable browser_use_full_cdp_access --disable browser_annotation_api
  --disable computer_use --disable in_app_browser --disable apps --disable plugins --disable plugin_sharing
  --disable remote_plugin --disable hooks --disable skill_mcp_dependency_install --disable skill_search
  --disable tool_suggest --disable workspace_dependencies --disable tool_call_mcp_elicitation
  --disable multi_agent --disable worktrees --disable goals --disable in_app_local_automation
  --disable image_generation --disable view_image --disable daemon_auto_start --disable in_app_updates
  --disable system_proxy_fallback --disable unbounded_connection_retries --disable realtime_conversation -

claude -p --tools Read,Grep,Glob,Bash --allowedTools Read,Grep,Glob,Bash --restricted --strict-mcp-config
  --setting-sources "" --disable-slash-commands
  --no-session-persistence --permission-prompts none --output-format json --json-schema <스키마 JSON>
  --model claude-fable-5-1
```

(줄바꿈은 읽기 위한 것이다. argv는 공백으로 나뉜 위 토큰의 순서 그대로다. 요청마다 바뀌는 `<작업 디렉터리>`는 codex의
권한 profile 토큰 안에도 들어간다.)

- **도구(운영자 결정 2026-11-15 §0b, 운영자 지시 2026-11-22 §0f-4).** DM은 작업 공간(§5)의 자기 사본에서 로컬 CLI처럼 일한다:
  읽고, 쓰고, 명령과 테스트와 typecheck를 돌린다. codex는 shell을 켜고(`shell_tool`·`unified_exec`·`unified_exec_tty`를 더
  끄지 않는다) 권한 profile `dm`으로 명령을 돌린다. 그 명령은 시스템 최소 경로(`:minimal`)와 CLI 자신의 디렉터리(sandbox가
  실행 파일을 다시 실행한다)를 읽고, 작업 디렉터리를 **읽고 쓸** 수 있으며, 그 밖은 없다. 네트워크가 없다. 계정 홈(인증 파일
  포함), 요청 디렉터리, 작업 디렉터리 옆의 `<요청별 출력 파일>`, 다른 프로세스의 환경은 명령에게 보이지 않는다. profile은
  `-s`를 대신한다(CLI가 둘을 함께 받지 않는다). claude는 `Read`·`Grep`·`Glob`·`Bash`를 켜고 `--allowedTools`로 같은 목록을
  묻지 않고 허용한다(`--permission-prompts none`은 묻는 것을 거부한다). `--restricted`가 파일 도구를 작업 디렉터리에 가두고 그
  밖의 명령·WebFetch 도구를 없앤다. `Bash`는 `CLAUDE_CODE_SHELL_PREFIX`가 가리키는 launcher의 jail에서만 돈다: v22 worker의
  bwrap jail(`lib/amux/v22ShellJail.mjs`)과 같은 경계로, 새 network namespace(loopback만), 작업 디렉터리만 쓰기 가능, 그 밖은
  `/usr`·`/etc`와 의존성 cache를 읽기 전용으로, 계정 홈과 그 로그인은 없음, 환경은 고정 목록으로 다시 만든다. jail의 `/proc`은
  jail 자신의 pid namespace에 새로 만든 것뿐이고(unit이 허용할 때. 아니면 `/proc` 없음), CLI 프로세스는 보이지 않는다.
  2026-11-23 box 실측(모델 호출 없음, 기록 `docs/ops/amux/decision-maker-s0-records/2026-11-23__dm-command-jail.md`): codex
  profile은 작업 디렉터리 쓰기만 열고 인증 파일·출력 파일·요청 디렉터리·`/tmp`·TCP·DNS를 막았고, 작업 디렉터리에 만든
  인증 파일 symlink로도 읽지 못했다. claude는 Bash를 묻지 않고 jail에서 돌렸고, jail 안에서 로그인 파일이 보이지 않았으며,
  `Read`는 jail이 만든 로그인 symlink와 로그인 경로를 모두 거부했고 `Grep`은 symlink를 따라가지 않았다.
- **의존성.** 공급사 계정에는 registry 네트워크가 없다. 그래서 launcher가 CLI 시작 전에 jail 안에서 각 트리(`repo/`,
  `repo-patched/`)의 lockfile을 root 소유 cache `/var/cache/tomverse-amux-dm/npm`에서 `npm ci --offline --ignore-scripts`로
  설치하고, Prisma engine cache `/var/cache/tomverse-amux-dm/prisma`를 jail의 HOME으로 복사해 Prisma client를 만든다(트리의
  `prisma.config.ts`가 돌기 때문에 jail 안이다). cache는 box의 root 서비스 `amux-dm-dependency-cache.timer`가 develop의 공개
  head로 채운다(`scripts/amux-dm-dependency-cache.sh`, 공급사 계정은 읽기만). timer는 매시간 돌고, develop의
  `package-lock.json`이 마지막으로 채운 것과 같으면 clone 뒤에 멈춘다(운영자 결정 2026-12-06: 하루 한 번이던 갱신 뒤 의존성 병합
  10건으로 그날 DM 설치가 모두 `ENOTCACHED`로 실패했다, AMUX-PUBLIC-006 AOS-44). 설치는 요청의 hard timeout에서
  쓰고(최대 30분), 실패해도 요청은 계속된다. 작업 디렉터리의 `DEPENDENCIES.md`가 트리마다 결과를 적는다. launcher의 log에는
  결과 코드만 남는다. cache는 갱신마다 새 세대 디렉터리이고 `npm`·`prisma`는 현재 세대를 가리키는 symlink다. 교체는 rename
  한 번이라 경로가 비는 순간이 없고, 이전 세대는 교체된 때부터 3시간 남긴다(그것을 쓰던 요청이 끝날 때까지).
- **디스크.** 작업 디렉터리는 요청 root의 크기 제한 파일시스템 밖(공급사 계정 홈)에 있으므로 launcher가 따로 막는다: 사본
  상한 16 GiB(작업 공간 4 GiB, 두 트리의 의존성, DM이 쓰는 것. 항목마다 최소 4 KiB로 세므로 빈 파일로도 상한에 닿는다), 홈
  파일시스템의 여유 공간 하한 20 GiB와 여유 inode 하한(전체의 5%). 복사 전에 요청 디렉터리
  크기로 확인하고 넘으면 시작하지 않는다(`disk_space_low`). 설치와 CLI 실행 동안에는 여유 공간을 2초마다, 사본 크기를 30초마다
  재고, 넘으면 실행 중인 단계나 CLI의 process group을 멈춘다(`disk_limit`, §9의 "DM 불가").

- 설정 파일: codex는 `--ignore-user-config`·`--ignore-rules`로 `config.toml`과 execpolicy 규칙을 읽지 않는다. claude는
  `--setting-sources ""`와 `--restricted`로 user·project·local 설정을 읽지 않는다. 도움말에 따르면 `--restricted`도
  managed settings는 적용한다(`2026-10-13__cli-surface.md`). 그래서 broker는 시작 전에 managed settings 파일이 없음을
  확인한다. 그 경로는 S2-3에서 공급사 문서로 정한다. `--settings`는 쓰지 않는다.
- 결과를 읽는 곳은 하나다. codex는 `-o` 파일, claude는 결과 객체의 `structured_output`이다. 사건 스트림·`result`
  문자열은 결과로 쓰지 않는다(S0에서 codex는 한 turn에 `agent_message`를 둘 낸 적이 있다).
- 실패 판정: codex는 종료 코드 `1`과 `turn.failed`, claude는 종료 코드 `1`과 `is_error:true`다. 둘 중 하나라도 실패면
  결과가 없는 것이고 §9의 "DM 불가"다. 강제 종료(hard timeout)는 시간 초과다.
- 운영자 결정 2026-11-14: "DM 불가"는 판단이 아니라 실행 실패이므로, 원장이 처음 기록할 때 결과 route가 운영 장애
  `AMUX_DM_RUN_UNAVAILABLE`(warning, 인스턴스와 요청 id만)을 한 번 알린다. 원인은 box broker journal에 있다. 같은 인스턴스로
  자동 재전송하는 것은 원장의 요청당 전송 1회 제약 때문에 migration이 필요해 이번에 하지 않는다.

**거부 argv.** 위와 바이트 단위로 같지 않으면 시작을 거부하므로 목록은 테스트의 기준이다. 전용 launcher의 테스트는
적어도 다음이 섞이면 거부함을 고정한다. codex: `--dangerously-bypass-approvals-and-sandbox`,
`--dangerously-bypass-hook-trust`, `--approve-for-me`, `--add-dir`, `-s workspace-write`, `-s danger-full-access`,
`--worktree`, `--enable`, `-p`/`--profile`, `--oss`, `--local-provider`, `--cyber-access-program`, `-i`/`--image`,
최상위 `--search`·`--remote`·`--remote-auth-token-env`, 하위 명령 `resume`·`fork`·`review`. 고정 argv 밖의 -c 값은 바이트 비교가
거부한다. claude:
`--dangerously-skip-permissions`, `--allow-dangerously-skip-permissions`, 값과 무관한 `--permission-mode`, `--add-dir`,
`Read,Grep,Glob,Bash` 밖의 `--allowedTools`/`--allowed-tools`/`--tools`, `-w`/`--worktree`, `--tmux`, `--mcp-config`, `--plugin-dir`,
`--plugin-url`, `--agents`, `--agent`, `--file`, `--chrome`, `--cloud`, `--environment`, `--remote-control`, `--ide`,
`--desktop`, `--brief`, `--bg`/`--background`, `-r`/`--resume`, `-c`/`--continue`, `--fork-session`, `--session-id`,
`--teleport`, `--from-pr`, `--fallback-model`, `--betas`, `--system-prompt`, `--bare`, `--settings`, `-d`/`--debug`,
`--debug-file`, `--verbose`.

**고정 환경.** 두 CLI 모두 `HOME=<그 공급사 계정의 홈>`, `PATH=/usr/bin:/bin`, `LANG=C.UTF-8`, `LC_ALL=C.UTF-8`, `GIT_CONFIG_NOSYSTEM=1`, `GIT_CONFIG_GLOBAL=/dev/null`, `GIT_CONFIG_PARAMETERS='safe.directory=*'`, `GIT_OPTIONAL_LOCKS=0` 여덟을 두고, codex는 `TMPDIR=<작업 디렉터리>/.amux-tmp` 하나를, claude는 `CLAUDE_CODE_SHELL_PREFIX=<요청별 shell prefix>`와 `CLAUDE_CODE_TMPDIR=<작업 디렉터리>/.amux-tmp` 둘을 더 둔다. 그 밖에는 없다.
git 넷은 DM의 git 명령을 위한 것이다(2026-11-15): 작업 공간 밖의 설정 파일을 읽지 않고, 작업 공간의 저장소를 명령줄 범위의
`safe.directory`로 허용하며(codex는 이름에 KEY·SECRET·TOKEN이 든 변수를 명령에 넘기지 않으므로 `GIT_CONFIG_PARAMETERS`를 쓴다),
`git status` 같은 읽기가 사본의 index를 다시 쓰지 않는다. codex의 `TMPDIR`은 명령의 임시 디렉터리를 작업 디렉터리 안에 둔다
(codex sandbox는 `/tmp`에 쓰지 못하게 하고, 그 디렉터리가 없으면 sandbox가 시작하지 못한다. launcher가 미리 만든다).
`<요청별 shell prefix>`는 launcher가 요청별 임시 디렉터리의 `shell/`(작업 디렉터리 밖, jail 안에서 보이지 않음)에 쓰는 jail
실행 script이고, `CLAUDE_CODE_TMPDIR`은 jail 안의 명령이 claude에게 작업 디렉터리를 돌려주는 파일을 쓸 수 있는 곳이다(v22
worker의 두 변수와 같다).

**실행 digest.** broker는 다음 값의 canonical JSON(`amux-json-v1`)을 sha256으로 계산해 기록과 대조한다: 인스턴스, 실행
파일 경로와 sha256, 스키마 파일의 sha256, 요청마다 바뀌는 두 경로를 자리표시자로 둔 argv 배열, 요청마다 바뀌는 값을
자리표시자로 둔 고정 환경, 아래 상태 삭제 목록. 이 digest가 v1의 "설정 digest"를
대신한다. 계산은 S2-3 launcher 코드의 상수이고, 그 값은 launcher 테스트가 고정한다.

**공급사 계정 홈의 상태.** S0에서(고정 argv 후보, 고정 환경이 아닌 일반 로그인 환경) 두 CLI는 홈에 다음을 썼다.
codex: 상태 DB 다섯 개(`*.sqlite`와 `-wal`·`-shm`), `models_cache.json`, `installation_id`, 기본 skill 파일과
`.codex-system-skills.marker`, 실행마다 하나씩 쌓이는 `.codex/tmp/arg0/*/.lock`. claude: `.claude.json`과 그 backup,
`.claude/.credentials.json`(첫 실행에서만), `.claude/sessions/<번호>.json`, telemetry 실패 기록, plugin directory·model catalog
cache, `.claude/.last-cleanup`, `.local/state/claude/locks/`. 합성 질문의 표식 문자열은 binary 포함 검색으로도 이
상태에서 찾지 못했다. **그러나 그 검색은 압축·부호화된 저장을 찾지 못하고, 실제 카드에서도 같다는 보장이 없다**(S0
유료 turn 기록). 그래서 v2는 이 상태를 **질문 내용이 들어 있을 수 있는 것**으로 다룬다.

- **요청마다 지운다.** 요청이 끝나면, 강제 종료를 포함한 모든 종료 경로에서 launcher가 그 공급사 계정으로 아래
  남김 목록 밖의 CLI 상태를 지운다. 대상은 codex의 `~/.codex/` 전체, claude의 `~/.claude/` 전체·`~/.claude.json`·
  `~/.cache/claude/`·`~/.local/state/claude/`다.
- **남김 목록은 인증 파일뿐이다.** codex `~/.codex/auth.json`, claude `~/.claude/.credentials.json`. CLI가 인증을 갱신해
  다시 쓰므로(S0, claude) 이 두 파일은 그 계정이 쓸 수 있어야 한다. 남김 목록을 넓히는 것은 운영자 승인이 필요하다.
- 지웠는지 확인하지 못하면 §5의 요청 디렉터리와 같이 `cleanup_unknown`으로 두고 그 인스턴스를 `off`로 latch한다.
  다음 요청은 남김 목록 밖에 아무것도 없음을 확인한 뒤에만 시작한다.
- 인증 파일만 남긴 상태에서 두 CLI가 고정 argv로 동작하는지는 S0이 확인하지 않았다. S2-3 launcher의 첫 실행(아래)에서
  확인하고, 동작하지 않으면 남김 목록을 넓히는 운영자 승인으로 다룬다. 그 전에는 S2-3을 끝난 것으로 보지 않는다.
- 홈은 그 계정만 읽는 `0700`이고(S0 계정 격리) worker·broker·bridge는 읽지 못한다. 이것은 삭제와 별개의 방어다.

**네트워크.** egress 허용 목록은 §5 그대로 그 공급사 API host다. S0에서 claude는 telemetry 실패 기록과 plugin
directory·model catalog cache를, codex는 모델 목록 갱신을 남겼다. 그것이 다른 host로의 연결인지는 S0이 확인하지
않았다. 허용 목록 밖의 연결은 실패하며, CLI가 그 실패 때문에 질문에 답하지 못하면 S2-3에서 발견해 운영자 승인으로
다룬다(허용 목록을 넓히는 것은 공통 기반 r16의 "자기 공급사 API host만"을 넘는다).

**시간.** S0에서 연결 실패가 끝나기까지 codex는 약 13초, claude는 약 180초였다. 둘 다 §5의 hard timeout 30분보다
짧으므로 hard timeout은 바꾸지 않는다.

**S2-3 착수 전에 할 것(무료).** root 소유 경로로 옮긴 실행 파일이 그 경로에서 `--version`을 출력하는지와 그 sha256이 위
표와 같은지, 그리고 정책 버전 2 승인 기록. 고정 환경과 상태 삭제 뒤에도 실제 질문이 되는지, 그리고 고정 환경에서
질문 표식이 남김 목록의 인증 파일에 남지 않는지는 S2-3 launcher의 첫 실행에서 확인한다. 그 실행은 S0과 같은 합성
질문으로 하고 보낼 내용을 운영자에게 먼저 보인다.

## 6. DM 출력의 검증과 운영자 확정

DM 출력은 `.strict()` 스키마 값 하나이며 종류별로 검증한다.

| 종류 | 내용 | 결과 |
|---|---|---|
| `select` | 선택지 id, 근거, `irreversible` | 제안 |
| `free_text` | 답 본문, 근거, `irreversible` | 제안 |
| `escalate` | 이관 사유 | 제안 없이 운영자. 검증 실패가 아니다 |

텍스트 필드의 상한은 DM 출력 전체의 상한(256 KiB, launcher와 results route의 본문)과 같다(2026-11-15, §0b; 그 전에는 답
8 KiB·근거 4 KiB·사유 1 KiB). 그래서 launcher가 돌려준 출력은 필드 길이 때문에 검증 실패가 되지 않는다.

- `select`: 선택지 id가 요청에 있어야 한다.
- `irreversible`이 true면 제안을 저장하되 Admin에 그 표시를 먼저 보인다. 검증 실패로 세지 않는다.
- 답 본문·근거·이관 사유는 secret 검사를 통과해야 한다. 이관 사유는 Admin에만 보이고 카드에는 가지 않는다.
- 스키마 위반, 없는 선택지 id, secret 검사 실패만 **검증 실패**다. 제안을 저장하지 않고 §8의 latch에 센다.
- **종결 결과는 하나:** 제안, 이관, 검증 실패, 시간 초과, DM 불가 가운데 요청마다 **먼저 기록된 하나**만
  남는다(DB 유일 제약). 그 뒤에 온 출력은 늦은 결과로 거절한다.
- **확정 시점 확인:** Admin은 제안과 함께 스냅샷 상태(`none`·`worker_head`·`develop`), 대상 SHA, 스냅샷 경로
  목록을 보인다. 상태가 `none`이면 "카드만"이라고 보인다. 운영자의 확정은 요청이 열려 있고 §9의 결속 값이 그대로이며, Admin이 보여
  준 제안 본문과 스냅샷 정보의 digest가 저장된 값과 같을 때만 그 본문을 답으로 만든다. 본문 행은 고칠 수
  없다(§10). 운영자가 고친 답은 새 본문 행이 되고 그 digest가 판정에 기록된다. 결속 값이 바뀌었으면 Admin은
  제안을 낡은 것으로 보이고 그대로 확정할 수 없게 한다. 운영자는 직접 답한다.
- **kill switch는 DM 경로를 끈다**(공통 기반의 kill switch 규칙과 r16 §4의 좁은 예외). 동작마다 다음과 같다.

  | 동작 | kill switch 중 |
  |---|---|
  | 새 라우팅, DM 프로세스 시작, 진행 중 결과의 제안 저장 | 거부(결과는 거절로 기록) |
  | 제안의 확정·고쳐서 확정, bridge의 확정 답 조회·전달 | 거부 |
  | DM 기록 열람, 제안 거절, legal hold, 본문 삭제, `stale` 종료, 보존 기한 삭제 | 허용 |
  | latch 해제, kill switch 해제, 운영자의 직접 답(DM 밖의 기존 경로) | 허용 |

  인스턴스 `off`는 그 인스턴스의 새 라우팅과 프로세스 시작만 멈춘다.

## 7. DM 인스턴스, 실행 위치, 표시

| 인스턴스 | CLI와 모델 | 받는 질문 |
|---|---|---|
| `decision-maker-openai` | `codex`, GPT-6 Astra | `claude` provider worker |
| `decision-maker-anthropic` | `claude`, Claude Fable 5.1 | `codex` provider worker |

- 공급사는 오케스트레이션 정책의 확인된 provider(`claude`, `codex`) 기준이다. 그 밖의 provider(gemini,
  ollama, cursor, copilot, devin 등)의 질문은 운영자다. 확인 목록이 넓어지면 이 표도 정책 버전으로 넓힌다.
- 배정된 DM이 꺼져 있거나 응답할 수 없으면 다른 DM으로 넘기지 않는다. 운영자만 남는다.
- **실행 위치:** 두 DM은 Tomverse AMUX가 관리하는 추가 worker로, 오케스트레이션 정책 v23의 전용 Ubuntu
  runner에서 질문마다 전용 launcher가 시작하는 비대화형 프로세스로 돈다(§5). 이 배치는 r16 원칙 11 예외와 오케스트레이션 정책의 새 버전이 승인해야 성립한다.
- **사용량:** DM CLI 호출은 오케스트레이션 정책 v22 §5의 공통 사용량 사건을 남기되 namespace
  `amux-decision-maker`를 갖는다. 이 namespace의 unknown은 Task 비용 판정과 claim 보류에 쓰이지 않는다.
  DM에게 강제 가능한 호출 전 상한은 §3-6의 처리량이다.
- **worker에게 보이는 표시:** 확정된 답의 메시지는 `[Decision Maker <인스턴스> (<모델>) 제안,
  <operator-confirmed|operator-edited>, re <카드>]`로 시작하고 "승인 계약의 승인이 아니다. 사람 승인이
  필요한 게이트는 따로 요청한다"는 문장을 붙인다. 카드 기록도 같은 표시를 쓴다.

## 8. 스위치와 정지

- 인스턴스별 스위치는 `off`·`proposal` 둘뿐이다. 기본 `off`, 읽기 실패 `off`. 저장소의 CHECK 제약이 다른
  값을 거부한다. 전체 kill switch의 동작별 허용·거부는 §6의 표가 정한다. 스위치 변경과 latch 해제는 `ops:write`와
  최근 step-up을 요구하고 사람 감사로 남는다.
- 검증 실패(§6)가 연속 3건이면 그 인스턴스를 `off`로 latch한다. 해제는 운영자, 또는 한 시간 뒤 system(2026-11-16, §0c-4).
- §4의 보고가 결정 2의 기준을 넘어도 이 정책 안에서는 아무것도 바뀌지 않는다.

## 9. 결과를 모를 때와 늦은 결과

- 요청은 (카드 id, 질문 revision)당 하나다. 같은 질문이 다시 와도 새 요청을 만들지 않는다.
- **결속 값:** 카드 id와 질문 revision, 묻는 worker id, AMUX 세션 id와 그 세션의 시도 번호, 스냅샷
  상태(`none`·`worker_head`·`develop`)와 대상 SHA(`none`이면 없음), 선택지 집합 digest, 스냅샷 manifest digest, 입력 payload digest, 정책 버전,
  용어 목록·경로 분류·scanner 버전. 요청이 닫혔거나 결속 값이 하나라도 바뀐 요청에 도착한 결과는 거절을
  기록한다.
- **DB 시계 마감:** 요청 행은 DB 시계로 배정 마감(생성 + 2분)과 결과 마감(배정 + 30분)을 갖는다. 배정과
  결과 수신을 쓰는 트랜잭션은 오케스트레이션 정책 v19의 `AmuxCommitDeadline` 장치를 쓴다. 그 트랜잭션의
  fence가 기한 D(해당 마감에서 commit 예비시간 200 ms를 뺀 값)를 남기고, `DEFERRABLE INITIALLY DEFERRED`
  constraint trigger가 COMMIT의 검사 시점에 DB 시계가 D에 닿았으면(`clock_timestamp() >= D`, migration
  `20260929200000_amux_commit_deadline_check`) 트랜잭션 전체를 거부한다. 그래서
  **검사 시점에 마감을 넘긴 결과는 DB가 제안으로 기록하지 않는다.** 검사 뒤의 commit record 기록·flush는
  이 장치 밖이며 commit 예비시간이 그 구간을 위해 있다. 이 정책은 durable 완료 시각을 보장한다고 쓰지
  않는다. 운영자 확정은 결과 마감에 묶이지 않고 요청의 열림 상태와 결속 값에만 묶인다.
- **한 번만 소비:** 요청마다 종결 결과 행과 전달 결정 행은 각각 하나뿐이다(DB 유일 제약).
- **결과 제출의 결과를 모를 때:** broker는 DM 출력을 (요청 키, 결과 digest)와 함께 제출한다. route는 같은 쌍을
  다시 받으면 기존 행을 돌려주고, 같은 요청 키의 다른 digest는 거절한다. 응답을 잃으면 다시 제출하지 않고 그
  쌍으로 조회해서만 확정한다. 조회로도 확정하지 못하면 `result_unknown`으로 두고 그 요청은 운영자에게 간다.
- **timeout 층:** route 트랜잭션은 기존 AMUX DB 경계(`lib/amux/dbBoundary.ts`)를 그대로 쓴다.
  `statement_timeout` 200 ms, 예산 계산의 호출당 유휴 간격 100 ms(설치되는
  `idle_in_transaction_session_timeout`은 2026-11-15부터 1,000 ms), commit 예비시간 200 ms다. **문장 수는 코드
  구조로 정한다.** DM store의 각 연산은 반복 없는 문장열이고, 설정문·fence·`writeSystemAuditLog()`의 문장을
  **가장 많은 경우(무결성 키가 있어 잠금·시계·이전 hash·삽입을 모두 실행하는 경우)로 세어 12개 이하**다. 연산마다
  키가 있는 경우와 없는 경우의 실제 SQL 문장 수를 테스트가 고정하고, 숫자가 바뀌면 테스트가 실패한다. 런타임
  계수기는 두지 않는다. 그 셋에서 유도한 12 × (200 + 100) + 200 = 3,800 ms는 **timeout 설정문이 끝난 뒤의**
  트랜잭션 예산이며, 앱이 유도한 값이고 DB 상한이 아니다. `transaction_timeout`은 걸지 않는다. CI에 PostgreSQL
  16이 있고 16에는 그 설정이 없으며, 기존 경계도 같은 이유로 걸지 않는다. route 예산은 `AMUX_ROUTE_BUDGET_MS`
  (15초)다. 남은 route 시간이 3,800 ms보다 짧으면 트랜잭션은 거절되지 않고 남은 시간에서 연결 대기를 뺀
  만큼을 자기 마감으로 쓴다(`amuxDbTransactionBudgetWithinRouteMs`, 2026-11-18). 그만큼도 호출 하나를 담지
  못할 때만 시작하지 않는다. 연결 대기도 남은 시간에서 그 예산을 뺀 만큼으로 묶는다(`amuxDbConnectionWaitMs`). DB 상한 없이 남는 구간은
  `BEGIN`부터 timeout 설정문이 끝날 때까지와 COMMIT 검사 뒤의 기록·flush다.
- worker에게 확정된 답을 전달한 결과가 불명확하면 다시 보내지 않는다. 그 요청을 `delivery_unknown`으로
  두고, **그 worker 세션을 일시 정지**(AMUX pause)한 뒤 로컬 메시지 멱등 키로 전달 영수증을 조회한다. 확정되지
  않으면 운영자에게 "전달 여부 미확인"을 보인다. 운영자가 확인하고 재개하기 전에는 다른 답을 보내지
  않는다(원칙 7).

## 10. 기록, 본문, 보존 — 공통 기반 r16 §4 예외

- **결정 원장(변경 불가):** 요청, 배정, DM 결과, 운영자 판정과 선언 정확도, 전달 영수증, 스위치 기록을
  append-only 행으로 둔다. 상태는 새 행으로 남기며(요청 열림·닫힘), UPDATE·DELETE는 DB trigger가 막는다.
  본문은 원장에 넣지 않는다. 본문 식별은 서버 키의 keyed digest로 하며 평문 hash를 두지 않는다.
- **digest 키:** 키는 30일 단위로 바꾸고 서버 비밀 저장소에만 두며 로그에 남기지 않는다. 한 기간의 본문
  행이 모두 지워지면 그 기간의 키를 파기해, 원장의 digest를 더는 본문과 대조할 수 없게 한다. legal hold가
  걸린 행이 남은 기간의 키는 hold가 풀릴 때까지 둔다. 키 교체·파기는 시스템 감사로 남긴다.
- **본문 저장소(분리):** 운영자가 Admin에서 판단하려면 본문이 필요하다. 별도 표에 다음 다섯 필드만 둔다.
  질문 카드 텍스트, DM 제안 답 본문, DM 근거, DM 이관 사유, 운영자가 고친 답. 필드마다 256 KiB, 요청당 합계는 그 다섯의 합
  (1,280 KiB)이다(2026-11-15, migration `20261115140000_amux_dm_card_text_cap`; 그 전에는 16·8·4·1·8 KiB와 합계 40 KiB). 저장 전에 secret 검사를 통과해야 한다. 본문 행은 고칠 수 없다(UPDATE를
  trigger가 막는다).
- **보존:** 보존 상태는 본문 표가 아니라 **별도의 append-only 보존 사건 표**에 둔다. 사건 종류는
  `retention_set`·`hold_set`·`hold_release` 셋뿐이다. `retention_set`은 요청이 닫힐 때 DB 시계로 계산한
  `retentionUntil`(닫힘 + 90일)을 담으며 요청당 하나다(부분 유일 제약). **열린 hold**는 hold 사건만 세어
  `hold_set` 수가 `hold_release` 수보다 큰 상태이며, `retention_set`은 hold 판정에 들어가지 않는다.
  `hold_set`은 열린 hold가 없을 때만, `hold_release`는 열린 hold가 있을 때만 들어간다. 사건 삽입과 본문 삭제는
  요청 단위 advisory lock으로 직렬화한다. UPDATE·DELETE는 trigger가 막는다. 열린 요청은 생성 30일 뒤 `stale`로
  닫으므로, hold가 없으면 본문은 길어야 120일 남고 hold가 있으면 풀릴 때까지 남는다. hold 걸기·풀기는
  `ops:write`와 최근 step-up의 사람 조작이고 사람 감사로 남는다. 본문 표의 DELETE는 (1) `retentionUntil`이
  지났고 (2) 열린 hold가 없는 요청의 행에만 trigger가 허락한다. 기한 삭제는 시스템 정리 작업이 요청 단위 잠금
  아래 삭제와 `.body_purge` 감사를 한 트랜잭션으로 하며, 결과를 모르면 다시 읽어 행이 남았는지로 확정한다. 예외는 하나다. 개인정보 삭제 요청이 확인되면
  운영자가 해당 행을 `ops:write`와 최근 step-up으로 지우며, 그 삭제는 사람 감사로 남고 열린 hold가 있으면
  먼저 풀어야 한다. 백업은 플랫폼의 백업 보존 기간을 따른다. 본문은 감사 metadata·로그·알림에 넣지 않는다.
  저장소 스냅샷은 앱으로 보내지 않는다.
- **데이터 등록부:** 본문 표(worker가 쓴 자유 텍스트에 개인정보가 섞일 수 있다)와 사람의 id를 가진 원장
  행을 공개 data-domain registry에 운영 기록으로 등록한다. 본문 표에는 사용자 계정 키가 없으므로 계정 단위
  고객 export에 넣지 않으며, 열람·삭제 요청은 운영자가 본문을 검색해 처리한다.
- **전송 기록:** 카드와 스냅샷을 DM 공급사로 보내는 일은 회수할 수 없으므로, broker는 입력을 다 만든
  뒤(§2-4) DM 프로세스를 시작하기 전에 route에 전송 의도(인스턴스, 공급사, 입력 payload digest, 스냅샷
  manifest digest)를 기록하고 그 응답을 받은 뒤에만 시작한다. 프로세스가 끝나면 전송 영수증을 보낸다.
  의도만 있고 영수증이 없으면 `transmit_unknown`으로 두고 보낸 것으로 친다. 그 요청은 다시 보내지 않는다.
  작업 공간(2026-11-15, §0b)이 있으면 의도의 payload digest가 카드와 manifest 줄(commit, 근거 파일마다 경로·blob id·크기)을
  덮고, manifest digest가 `repo`와 그 commit, 근거 파일마다 경로와 blob id를 요청 키로 덮는다(`dmWorkspaceManifestDigest`).
  broker는 payload의 끝이 자기 manifest 줄과 바이트로 같을 때만 그 작업 공간을 만든다. `repo-patched/`와 `WORKSPACE.md`는
  그 commit과 patch에서 고정 코드로 만든 것이다. 공급사에 실제로 가는 것은 stdin과, DM이 도구로 읽은 작업 공간의 내용이다.
- **감사 action**은 다음으로 닫는다. 시스템: `amux.decision.route`, `.assign`, `.assign_discarded`,
  `.transmit_intent`, `.transmit_receipt`, `.transmit_unknown`, `.result`, `.result_rejected`, `.deliver`,
  `.delivery_unknown`, `.result_unknown`, `.cleanup_unknown`, `.latch`, `.digest_key_rotate`, `.digest_key_destroy`,
  `.stale_close`, `.body_purge`. 사람: `.confirm`, `.edit_confirm`,
  `.reject`, `.mode`, `.latch_release`, `.legal_hold`, `.delivery_unknown_resolve`, `.body_erase`.
- **actor:** `amux-decision-router`, `amux-decision-maker-openai`, `amux-decision-maker-anthropic`을 닫힌
  시스템 actor 목록에 리뷰로 추가한다. 모든 쓰기는 `writeSystemAuditLog()` 또는 사람 감사와 같은 트랜잭션이다.
- 단일 writer 모듈이 위 표들에 쓴다.

## 11. 비용, 데이터, 법규

- DM은 구독형 CLI 계정을 쓴다. 공급사 청구액을 측정한다고 주장하지 않는다. 사용자 크레딧·플랜·Chat
  provider 예산과 닿지 않는다(원칙 5). `budget` 질문의 지출은 운영자가 확정할 때 운영자의 결정이다.
- 질문 카드와 스냅샷은 묻는 worker의 공급사와 **다른** 공급사로 간다. 그 공급사가 같은 바이트를 이미
  받았다고 가정하지 않는다. 스냅샷은 GitHub에 이미 공개된 내용이다. **카드는 공개되지 않은 자유 텍스트이며,
  worker가 쓴 질문·선택지·맥락·인용 발췌 전체가 그 출처와 무관하게 배정된 DM 공급사에 대한 새 전송이다.**
  출처를 검증할 수 없으므로 공통 기반 r16의 원칙 2·§3 승인은 이 넓은 범위를 그대로 승인하는 것이고, secret
  검사는 방어 장치일 뿐 출처 통제가 아니다. 전송 의도 기록과 S0의 처리위탁·국외 이전(APP 포함) 검토도 카드와
  스냅샷의 전체 payload를 범위로 한다. 이 정책은 처리 region을 보장한다고 쓰지 않는다. 중국 본토 접속·처리
  region·그 지역 공급자는 쓰지 않는다.
- DM은 고객 대면 문구를 만들지 않는다.

## 12. 단계

1. **S0(유료 turn 포함, 2026-10-07 운영자 승인. 실제 유료 turn을 보내기 전에 보낼 내용을 운영자에게 한 번 더
   보인다):** 두 CLI의 두 모델 가용성, 계정 격리의 양방향 실측(DM 계정의
   작업 디렉터리 밖 읽기·다른 공급사 CLI 실행·공급사 밖 네트워크가 실패하고, worker 계정의 DM 디렉터리·
   프로세스 읽기가 실패), 명령 실행을 끄는 모드의 유무와 효과, 고정 argv와 설정 digest, 구조화 출력, 강제 종료, 재시도·중복 응답 형태, 두 공급사의 처리위탁 조건 → CLI별
   복구 계약 표.
2. **S1:** 앱 DB(원장·본문 표·trigger·단일 writer), 라우팅 route, 시스템 actor, 스위치(기본 `off`, 값은
   `off`·`proposal`뿐), 선언 정확도 기록과 보고, 용어 목록의 테스트. DM 호출 없음.
3. **S2:** 로컬 AMUX(typed ask의 선택지·효과 등급·경로·맥락 경로·`resolution` 필드, DM 대기 표시의 비교·
   교체와 결과와 무관한 해제, (카드 id, 질문 revision) 유일 키의 답변 기록), bridge 경로, DM 계정과 전용
   launcher, Admin 제안 화면. 카드 입력만. 선행 조건은 오케스트레이션 정책의 새 버전, r16 원칙 2·11·§3·§4
   승인, 그리고 S0의 양방향 계정 격리 실측 증거다(명령 실행을 끄는
   모드가 없는 CLI도 계정 격리 증거로 들어올 수 있다). 서버 반영은 운영자 승인.
4. **S2b:** 저장소 스냅샷. S2가 선행 조건이다. 코드는 2026-10-19에 들어갔고(§5의 S2b 구현), Box의 broker 재설치와 GitHub egress 확인은 운영자 몫이다.

자율 답변은 이 정책의 단계가 아니다. v2 정책과 공통 기반 원칙 3의 별도 개정이 필요하며, 그 근거는 §4의
기록이다.

차단 기준(되돌릴 수 없는 것): DM이 승인 게이트에서 사람으로 인정되지 않는다는 테스트, **운영자 확정 없이는
어떤 DM 출력도 worker 세션에 전달되지 않는다는 테스트**(§0a의 DM 승인자는 세션이 아니라 앱이 적용하는 질문만 다룬다), 스위치가 `off`·`proposal` 밖의 값을 거부한다는 DB
테스트, 용어 목록·`resolution`·카드 secret 검사 라우팅 테스트, 검사 시점에 마감을 넘긴 COMMIT 거부 DB
테스트, 요청당 종결 결과 1개 테스트, 직접 답과 확정 답이 함께 와도 하나만 전달된다는 로컬 테스트, 확정 전
카드 상태가 DM 출력 종류(`select`·`free_text`·`escalate`·실패)와 무관하다는 테스트, 연산별 SQL 문장 수(감사
append 포함, 12 이하)를 고정하는 테스트, 보여 준 digest와 다른 본문은 확정되지 않는다는 테스트, 전용 launcher가
금지 플래그를 거부한다는 테스트, 양방향 계정 격리의 S0 증거, 스냅샷이 자격증명 없이 GitHub 공개 경로의 고정 SHA에서만
받고, 404만 `develop`로 대체하며, symlink·submodule을 받지 않고, blob id가 tree와 다른 파일을 빼며, 경로 문법
위반을 거절한다는 테스트, 비밀 경로 제외 테스트, kill switch 표의 동작별 허용·거부 테스트, 요청 디렉터리가 모든 종료 경로에서 지워지고
확인 실패 시 latch되는 테스트, 결과 제출 응답 유실 시 재제출 없이 조회로만 확정하는 테스트, 대상 SHA 형식·
commit id 대조와 tree 항목 없는 파일·비 blob mode를 받지 않는 테스트, 고정 환경과 다른 환경의 시작 거부 테스트, 보존 사건 표의 삽입 조건(`retention_set` 하나, hold 전이 순서)과 본문 삭제 조건 테스트, 전송 의도 없이는 DM 프로세스가 시작되지 않는다는 테스트.

## 13. 이 정책이 하지 않는 것

- 자율 답변을 하지 않는다. DM의 출력은 운영자가 확정하기 전에는 worker에게 가지 않는다.
- 공통 기반 원칙 3을 개정하지 않는다.
- 승인 계약, 오케스트레이션 정책의 게이트·승격·자동 승격·확인된 provider 목록을 바꾸지 않는다.
- 터미널의 대화형 질문(`AskUserQuestion` 등)에 키를 눌러 답하지 않는다(AMUX의 기존 규칙 유지). 도구
  실행 승인 화면에도 답하지 않는다.
- worker의 권한을 넓히지 않는다.

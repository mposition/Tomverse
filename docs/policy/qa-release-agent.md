# QA·릴리스 Agent 정책

상태: **승인됨(버전 7).** 최초 작성 2026-10-02, 버전 1 승인 2026-10-02, 버전 2 승인 2026-10-02, 버전 3 승인 2026-10-03, 버전 4 승인 2026-10-03, 버전 5 기록 2026-10-05, 버전 6 기록 2026-10-05, 버전 7 승인 2026-10-07.
approvedBy: mposition · approvedAt: 2026-10-07 · 정책 버전: 7
allowlistGenesisCommit: 8e3dbf64452ab75e3c6f080c8f5f531c02ace387

| 버전 | 승인 | 변경 |
|---|---|---|
| (미부여) | (미승인) | 최초 초안 |
| (미부여) | (미승인) | 두 번째 초안 — 독립 검토 반영: main은 사람이 병합하고 레인은 표시만, develop 제외 목록 보강, latch 전용 알림 |
| 1 | 2026-10-02 mposition | 최초 승인(세 번째 초안). 세 번째 초안 — 독립 검토 반영: App의 main 병합을 ruleset으로 막음(bypass는 저장소 관리자 역할만), 게이트 범위를 `package.json`과 `scripts/**`로, 제외는 후보 선정에서 건너뜀, 승인 판정 단계를 본문에, 모든 secret·키 회전 기록, staging migration 복구, 스위치 off, 단일 점유 |
| 2 | 2026-10-02 mposition | 버전 1의 독립 검토 반영 — 저장소 루트 파일 전체와 이 Agent의 테이블을 바꾸는 migration을 게이트로, develop 직접 push를 GitHub 설정으로 막고 그 관측을 S-M1 진입 조건으로, main ruleset은 시험 브랜치 관측 뒤에, 지시는 현재 revision·스위치·latch에 결속해 GitHub 호출 직전에 본 앱이 소비, 세 서비스 모두 revision 번호, kill switch는 "값이 있으면 정지", staging 복구 runbook을 S-M2 진입 조건으로, timeout의 문장 수와 Prisma 값, 승인 판정 0·4번 보강, glob 의미 |
| 3 | 2026-10-03 mposition | 버전 2의 독립 검토 반영 — 승인 판정 0번에서 genesis PR을 순환 밖으로, 4번을 기록으로 판정 가능한 조건으로, 지시 소비가 PR 번호·head SHA·base를 다시 확인하고 병합 호출은 head SHA로 고정, 본 앱은 자기가 읽을 수 있는 스위치만 판정하고 서비스 변수는 서비스가 스스로 판정, 시험 브랜치는 실제 보호 설정을 그대로 복제, App 갱신 제한을 develop 밖 모든 브랜치로 넓혀 base 변경 경쟁을 막고 병합 뒤 base를 확인, 모든 경로의 `package.json`·lockfile·`.npmrc`를 게이트로, 어느 문장이 규범인지 헤더에 명시, staging 복구 runbook의 내용 정정, kill switch 판정을 문장으로 고정, 시험용 App 자격증명과 실제 키 설정의 순서, timeout 식의 유휴 칸. S0 구현에서 확정된 값(경로, 문장 수, Monitor cron) 반영 |
| 4 | 2026-10-03 mposition | S-M0 구현 전에 확정할 병합 레인 값 — cron 10분, 서비스 hard timeout 10분, 본 앱 트랜잭션을 둘이 아니라 서비스가 부르는 셋(지시 발급, 지시 소비, 결과 보고)과 사람의 latch 해제로 바로잡고 각 문장 수와 유도 최대, 시도는 배포 결과(merge train의 deploymentOutcome 판정)까지 열어 두고 latch는 시도를 닫지 않으며 불명이거나 결과 보고가 오지 않은 시도는 순서 있는 PR 재조회(조상 판정은 비교 API의 관계로만)로 정하고, 규칙으로 끝나지 않는 시도는 사람이 latch 해제에서 확인한 사실(상태마다 두 가지)을 골라 조건부로 끝내며 0행이면 되돌림(A = 9), 비교 API는 `{merge commit}...develop` 방향, 4항의 SKIPPED 판정을 deploymentOutcome(연속 3건)으로 맞춤, unknown·대기 상한(15분·120분)에서 latch하고 열어 둠, 시도를 닫거나 옮긴 회차는 다른 일을 하지 않음, 결과 보고는 revision이 달라도 거절하지 않고 latch, 마감 검사는 서비스가 부르는 route의 것임을 명시, S-M2 7일. develop classic protection의 필수 승인 0건 유지(8절 10항의 운영자 결정, 2026-10-03 관측 기록) |
| 5 | 2026-10-05 mposition | 부록 A에 `components/admin/QaRelease*`를 더함 — S-M0에서 만든 병합 레인 Admin 화면(`components/admin/QaReleaseMergeLaneSection.tsx`, latch 표시와 사람의 latch 해제 양식)이 기존 패턴(`components/admin/AdminAgentDigests*`) 밖에 있어, 이 Agent의 판정 표시를 바꾸는 PR이 무인 병합 제외에서 빠지던 것을 바로잡음. 그 밖의 본문 변경 없음 |
| 6 | 2026-10-05 mposition | 버전 5의 재기록, 본문 변경 없음 — 버전 5 승인 기록(#2093)이 2026-10-04 23:53 UTC에 병합되어 승인 판정 5번(`approvedAt`과 병합의 UTC 날짜)을 통과하지 못했으므로, 같은 내용을 새 버전으로 다시 기록함 |
| 7 | 2026-10-07 mposition | 버전 5·6의 재기록, 본문 변경 없음 — 버전 6 승인 기록(#2102)이 2026-10-06 22:18 UTC에 병합되어 승인 판정 5번(`approvedAt`과 병합의 UTC 날짜)을 통과하지 못했으므로, 같은 내용을 병합할 UTC 날짜로 다시 기록함 |
| 7 (버전 유지) | 2026-10-19 mposition | 운영자 결정(AGENTS.md Frontier 절, 버전 증가 없음): develop의 배포 환경은 2026-10-13부터 Railway `dev`이므로 8절이 dev를 가리킴, S-M2에 필요한 S-M1 기간 7일 → 3일, 8절 3항의 복구 runbook은 `docs/ops/qa-release-merge-lane-dev-recovery.md`, 머리말의 개정 규칙을 AGENTS.md에 맞춤 |
| 7 (버전 유지) | 2026-10-20 mposition | 운영자 결정(AGENTS.md Frontier 절, 버전 증가 없음): 릴리스 열차(1절 5항, 8절 12항) — `main:next` 라벨, AEST 출발 시각, `release/train-*` push와 main PR 생성, 기본 꺼진 `QA_RELEASE_TRAIN_ENABLED` |
| 7 (버전 유지) | 2026-11-03 mposition | 운영자 결정(AGENTS.md Frontier 절, 버전 증가 없음): CI 자동 수정은 예외 없이 모든 열린 PR을 고침 — workflow·action 파일도, PR당 시도 상한도 없음(8절 3항). 레인의 제외 목록은 그대로 |
| 7 (버전 유지) | 2026-11-16 mposition | 운영자 결정(대화, 버전 증가 없음): 병합 레인이 develop의 latch를 스스로 풂(8절 5항) — 결과 불명, dev 배포 실패·불명·대기 초과·읽기 실패, 결과 보고 침묵으로 걸린 latch를 다시 읽어 그 시도가 레인이 읽은 결과로 닫혔고 열린 시도가 없으며 dev 배포가 정상일 때만. 다른 base 병합, develop 밖 merge commit, revision 불일치와 main 병합·production 배포는 그대로 사람만. 레인의 제외 목록과 DM 병합 범위는 그대로 |
| 7 (버전 유지) | 2026-11-16 mposition | 운영자 결정(대화, 버전 증가 없음): main 병합·production 배포와 유료 호출에 닿는 서비스 스위치(`QA_RELEASE_*_ENABLED`, `MERGE_LANE_KILL_SWITCH`, `TRAIN_MODEL_RESOLVE`, `MODEL_VERDICT`, `CI_ADVICE_ENABLED`, `CI_ADMISSION_MODE`)는 그대로 둔다. 값은 `enabled`/`disabled`로 적고 기존 `true`·`false` 값도 같은 뜻으로 읽는다. CI 입장의 브랜치 갱신 끄개(`CI_ADMISSION_UPDATE_BRANCH`)는 없앴다. |
| 7 (버전 유지) | 2026-11-15 mposition | 운영자 결정(AGENTS.md Frontier 절, 버전 증가 없음): DM 승인 PR의 병합 범위에 차단 목록을 추가(8절 3항 예외 하나) — 앱의 `TOMVERSE_AMUX_DM_MERGE_SCOPE`가 정확히 `blocklist`일 때만 켜지고, 기본은 2026-11-13의 허용 목록(운영자 결정 2026-11-16: 기본 꺼짐으로 배포). 레인의 다른 제외와 main 제외는 그대로 |

**규범은 이 파일의 `develop` 현재 내용 하나입니다.** 이전 버전의 본문은 그 버전을 병합한 PR(버전 1 #1946, 버전 2 #1950,
버전 3 #1986, 버전 4 #2042, 버전 5 #2093, 버전 6 #2102)의 git 기록에 있으며, 효력이 없습니다. 이 버전의 승인 기록이 `develop`에 병합되는 순간 이 파일 전체가
버전 7로 효력을 갖고, 그 전까지는 버전 4가 효력입니다(버전 5와 버전 6의 기록은 승인 판정 5번을 통과하지 못해 효력을 갖지 않았습니다).

운영자 `mposition`이 2026-10-02 대화 세션에서 버전 1과 버전 2를, 2026-10-03 대화 세션에서 버전 3과 버전 4를, 2026-10-05 대화 세션에서 버전 5와 버전 6을, 2026-10-07 대화 세션에서 버전 7을 승인했다. 이 문서는 이 Agent 구현의 규범 근거다. 다만
**아래 승인 판정이 통과하기 전에는(이 승인 기록이 `develop`에 병합되기 전을 포함해) 그 버전이 처음 허용하는 단계의 어떤 코드도
작성·병합하지 않는다.** 이 문서는 Claude가 설계하고 독립 검토(교차 vendor)로 `accept` 판정을 받은 비공개 설계서를 공개 계약으로
옮긴 것이다. 새 권한·자격증명·외부 행위를 늘리는 변경은 운영자 승인이 필요하다. 구현 세부가 바뀌어 낡은 서술은 AGENTS.md의
Frontier 절에 따라 정책 버전 증가 없이 코드와 같은 PR에서 고친다(운영자 결정 2026-10-19). 승인은 단계별 착수 조건을 없애지 않으며, 어떤
workflow·secret·branch protection·ruleset·GitHub App·Railway 변경도 그 자체로 허가하지 않습니다.

승인은 아래 단계를 **모두** 통과해야 인정합니다. 판정은 기록(git·GitHub)만으로 재현할 수 있어야 하며, script
(`npm run report:agent-policy-approval -- --policy docs/policy/qa-release-agent.md`)로 자동화해도 게이트가 아니라 보고입니다.

| # | 판정 |
|---|---|
| 0 | `approvedBy`의 계정이, 이 정책 파일을 바꾼 PR의 **base에 있던** `docs/policy/agent-operator-allowlist.md` 목록에 있다. 그 목록 파일의 최초 commit이 위 `allowlistGenesisCommit`과 같다. **최초 commit을 넣은 PR(genesis PR)의 commit은 그 파일 4절의 genesis이며 이전 목록이 없으므로 3절의 판정 대상이 아니다.** genesis PR 뒤로 base까지 그 목록 파일의 모든 변경은 그 파일 3절의 규칙(version 증가, 그 파일만 바꾼 PR, 이전 목록에 있는 계정의 병합, `to-develop` 브랜치 아님)을 따랐다 |
| 0a | 이 정책 파일의 `approvedBy`·`approvedAt`·정책 버전이 채워져 있고, 정책 버전이 직전 승인 버전보다 크다 |
| 1 | 이 정책 파일을 마지막으로 바꾼 commit을 찾는다 |
| 2 | 그 commit을 `develop`에 넣은 PR이 **정확히 하나**다 |
| 3 | 그 PR의 브랜치 이름에 `to-develop` 경로 조각이 없다 |
| 4 | 그 PR의 GitHub 병합자 계정이 `approvedBy`와 같다 |
| 5 | `approvedAt`이 그 병합의 UTC 날짜와 같다 |
| 6 | 그 PR이 이 정책 파일 하나만 바꾸고, 모든 commit의 작성자가 `approvedBy`이며 bot이 아니다 |
| 7 | 그 뒤 이 정책 파일이 다시 바뀌면 1번부터 다시 판정한다 |

**이 판정이 증명하는 것은 절차이지 사람이 아닙니다.** 이 저장소의 Agent 세션은 운영자 명의로 commit하고 그 계정의 토큰을 쓰므로
(승인자 목록 5절), 병합자가 사람인지는 기록으로 가릴 수 없습니다. 그래서 판정 4는 계정만 봅니다. 사람이 병합했다는 것은 운영
규칙으로 지킵니다: **정책 PR은 운영자가 GitHub 화면에서 직접 병합하고, Agent 세션은 정책 PR을 병합하지 않습니다.** 이 규칙은 판정이
아니며, 판정이 통과했다는 사실이 이 규칙이 지켜졌다는 증거도 아닙니다.

운영자가 내린 결정을 담습니다.

- 공통 기반은 모든 Agent가 따르는 **공유 정책**이고, 인프라는 Agent마다 따로 만들어도 된다(2026-10-02).
- 침묵 감시의 두 번째 실행 지점은 **전용 QA Release Monitor**로 둔다(2026-10-02).
- 알림은 기존 운영자 알림 queue를 쓰고, 그 queue에서 생기는 잔여를 7절대로 수용한다(2026-10-02).
- 운영자 제어(활성화·secret·IaC)의 감사는 이 Agent가 **자기 기록**으로 갖는다(6절, 2026-10-02).
- PR **병합 레인**을 이 Agent에 둔다. **develop만 무인으로 병합하고, main은 사람이 GitHub에서 병합한다**(8절, 2026-10-02).
- Monitor cron은 30분이다(10절, 2026-10-03).

## 1. 무엇을 하는가

1. **일일 릴리스 준비 digest.** 하루 한 번, 저장소의 보고 script(`report:release-gate-evidence`,
   `report:issue-backlog`)와 무자격증명 정적 검사, GitHub Actions job 결론을 읽어, 서로 다른 상황을 구분한 digest
   하나를 본 앱에 제출합니다. 소유자는 Admin의 공통 Agent digest 영역에서 읽고, 알림에는 링크만 실립니다.
2. **CI 실패 분류.** `infra` · `undetermined` · `flaky_suspected` · `consecutive_repro`. digest 안의 열거값이며 GitHub
   label이 아닙니다. 결정적 규칙이고 판정이 아닙니다. 근거가 없으면 `undetermined`이며 소유자 할 일을 만들지 않습니다.
3. **재실행 권고.** 최대 2건, 7일 만료. 실행은 사람이 합니다.
4. **병합 레인.** 8절.
5. **릴리스 열차.** 8절 12항. 정해진 출발 시각에 운영자가 Admin에서 고른 develop PR을 모아 main PR 하나를 엽니다.

**LLM을 쓰지 않습니다.** 모든 판정은 결정적 코드입니다. 외부 텍스트(CI 로그, issue·PR 문장)는 판정의 입력일 뿐
명령이 아니며, **digest에 들어가지 않습니다.** digest schema는 닫혀 있고 숫자·열거값·이슈 번호·SHA만 담습니다. CI 로그,
issue·PR 제목·본문, test 제목, 오류 문장을 담을 필드가 없고, 저장 전에 secret scan을 거칩니다.

## 2. 하지 않는 것

- 통과·조건부·실패의 판정, 서명, 동결, "release ready"라고 말하기.
- release-gate registry(`docs/release-gates/**`)의 어떤 쓰기도.
- 유료 turn 실행, 크레딧 소비 결정.
- auto-merge 켜기, workflow rerun·dispatch, golden 재기록, back-merge 충돌 해결.
- **main 병합.** develop 밖의 어떤 병합도 하지 않고, develop에서도 8절 3항의 제외 대상은 병합하지 않습니다.
- 이미 병합된 commit 되돌리기(되돌림은 사람의 revert PR).
- 테스트 코드·앱 코드 수정, 운영 DB 읽기.
- GitHub issue·label·comment·artifact·status·check 쓰기. 결과·대기열은 본 앱 DB와 Admin에만 둡니다.

## 3. 실행 위치와 자격증명

| 서비스 | 하는 일 | 가진 자격증명 | 없는 것 |
|---|---|---|---|
| `QA Release Digest` (Railway cron) | digest 생성·제출 | 본 앱 제출 secret, **읽기 전용** GitHub token, 운영자 제어 revision 번호, 활성화 변수 | 제품 DB, GitHub 쓰기, 알림·LLM 키 |
| `QA Release Monitor` (Railway cron) | 침묵 감지 호출 | Monitor 전용 secret, 운영자 제어 revision 번호 | 그 밖의 모든 것 |
| `QA Release Merge Lane` (Railway cron) | 병합 레인의 사실 수집·develop 병합 실행 | GitHub App key(Contents·Pull requests write, Checks·Commit statuses·Metadata read), Railway 조회 토큰, 전용 secret, 운영자 제어 revision 번호, 활성화 변수, kill switch 변수 | 제품 DB, Workflows·Administration 권한 |

- 세 서비스는 변수를 공유하지 않습니다. 각 서비스는 자기 목록과 런타임·Railway의 정확한 이름 목록 밖의 변수가 하나라도 있으면
  시작하지 않습니다(이름 접두사로 허용하지 않음). 그래서 서비스는 `npm run`이 아니라 `node`로 직접 시작합니다 — npm은
  `npm_*`·`INIT_CWD`·`NODE`를 환경에 더합니다. IaC 선언의 변수 집합과 시작 검사의 목록은 test가 같은 목록으로 고정합니다.
- Test(`staging`)에서 Monitor cron만 생성되고 전용 secret과 control revision이 모두 아직 선언되지 않은 경우에는
  `unconfigured`로 종료하며 호출하지 않습니다. 일부 설정만 있거나 빈 값이 선언되거나 예상 밖 변수가 있으면 기존처럼 실패합니다.
  production에서는 미설정도 기존처럼 실패하여 감시자 설정 누락이 드러나게 합니다.
- 판정은 본 앱 내부 route에서 합니다(LLM 없음, 외부 텍스트 실행 없음). 본 앱에는 GitHub 쓰기 토큰이 없습니다.
- **병합 레인 서비스는 스스로 고른 PR을 병합하지 않습니다.** 본 앱이 발급한 지시(attempt id, PR 번호, head SHA, base `develop`,
  발급 당시 운영자 제어 revision, 만료 시각 — 발급 뒤 2분)를 받습니다. 순서는 다음과 같습니다.
  1. 서비스가 PR을 다시 읽어 PR 번호·head SHA·base·mergeable·check 결과가 지시와 같은지 보고, **자기 활성화 변수와 kill switch를
     스스로 판정**합니다(8절 6항). 하나라도 어긋나면 소비를 요청하지 않습니다.
  2. 서비스가 본 앱에 소비를 요청하며 PR 번호·head SHA·base를 함께 보냅니다. 본 앱은 **자기가 읽을 수 있는 것만** 다시
     확인합니다: attempt가 아직 소비되지 않았음, 보낸 PR 번호·head SHA·base가 지시와 같음, 최신 revision이 지시의 revision과
     같음, develop 레인 스위치(운영자 제어 기록)가 켜짐, latch 없음, 만료 전. 소비는 조건부 갱신으로 **한 번만** 성공합니다.
  3. 소비에 성공한 지시만 병합하며, 병합 호출은 GitHub 병합 API의 `sha` 인자에 **지시의 head SHA**를 넣어 head를
     compare-and-swap으로 고정합니다(기존 merge train의 `--match-head-commit`과 같은 역할). head가 그 사이 바뀌었으면 GitHub가
     병합을 거절하고, 레인은 그 시도를 실패로 보고합니다. head 고정은 base 변경을 막지 못하므로(소비 뒤 PR의 base가 다른
     브랜치로 바뀌어도 head SHA는 그대로입니다), **base는 GitHub 설정이 막습니다**: 8절 7항의 갱신 제한 ruleset을 main만이 아니라
     **develop을 뺀 모든 브랜치**에 걸어, App은 develop 밖의 어떤 브랜치도 병합·갱신하지 못합니다.
  4. 결과는 그 attempt id로 보고합니다. 병합에 성공하면 서비스는 그 PR을 다시 읽어 **병합된 base가 `develop`이고 merge commit이
     develop의 이력에 있는지** 확인하고, 아니면(위 ruleset이 동작하지 않은 경우) 레인을 latch하고 결과 불명으로 보고합니다. 그 뒤의
     처리는 8절 5항의 순서 있는 재조회가 정합니다(버전 4).
  서비스 코드는 base가 `develop`이 아닌 병합 호출, `sha` 인자가 없는 병합 호출, 병합 API 밖의 쓰기(직접 push, ref 갱신)를
  하지 않으며, 정적 test가 이를 고정합니다.
- **App 키의 쓰기 권한은 저장소 전체입니다.** 그래서 코드가 하지 않는 쓰기를 GitHub 설정으로도 막습니다 — develop 밖의 모든 브랜치는 8절 7항,
  develop의 직접 push는 8절 9항.
- 서비스는 hard timeout에 강제 종료됩니다. **서비스가 부르는** 본 앱 route의 트랜잭션은 DB가 강제하는 문장·유휴 timeout과 마지막 문장의
  DB 시계 마감 검사로 묶이고, 늦은 실행은 성공으로 기록되지 않습니다. 마감은 DB 시계로 잡습니다(그 회차에서 DB가 읽은 시각에,
  그 읽기가 끝난 뒤 남은 예산을 더함). 트랜잭션당 최대 시간은 그 둘에서 **유도한 애플리케이션 값**이고 DB 상한이 아닙니다. 사람이 Admin에서 하는 쓰기(운영자 제어 기록,
  latch 해제)에는 회차가 없으므로 마감 검사가 없고, 문장·유휴 timeout으로만 묶입니다(버전 4에서 범위를 명시).
- **Monitor의 한계:** Monitor도 Railway cron이므로 Railway의 cron 실행 자체가 멈추면 digest와 함께 멈추고, 그 침묵은
  이 Agent가 보지 못합니다. 그 층은 운영·SRE Agent의 영역입니다.

## 4. 저장과 표시

- 결과는 공유 `AgentDigestItem` 계약(운영자 결정, 다섯 팀 공통)을 따릅니다: `agentKey = qa-release`, payload 직렬화
  16 KiB 이하, 닫힌 schema, 단일 writer, 본문 보존 **90일**, 그 뒤 meta 행은 공통 규칙.
- Admin은 QA·릴리스 메뉴(`/admin/qa-release`, 2026-10-23 운영자 결정으로 공통 Agent digest 영역에서 독립. 옛
  `/admin/agent-digests?tab=qa-release`·`?tab=ci-admission`은 redirect) 하나를 씁니다. 병합 레인은 회차마다 결과 코드와
  열린 develop PR별 판정(다음 병합·대기·사람 몫·고쳐야 함·draft, 사람 몫이면 그 이유가 된 파일)을 `round` 경로로 보내고, 앱은
  최신 회차만 `AppSetting` 한 행에 덮어써 `병합 레인` 탭에 보입니다. 표시 전용이며 레인의 선택에 쓰이지 않고 감사 이벤트도 아닙니다. 이 Agent의 쓰기 행위는 둘입니다: 운영자 제어
  revision 기록, 병합 레인 latch 해제. 둘 다 owner·ops 권한(`ops:write`)과 최근 로그인(step-up)을 요구합니다.
  **승인 버튼은 없습니다.**

## 5. 감사

사람 행위는 `writeAdminAuditLog`, 시스템 행위는 `writeSystemAuditLog`로 같은 해시 체인에, **상태 변경과 같은 트랜잭션**에
남깁니다. 감사 테이블에 직접 쓰지 않습니다. 새 system actor는 `qa-release-intake`, `qa-release-merge-lane`입니다(닫힌 목록
추가는 리뷰 대상). digest 기록과 침묵 알림 기록은 본 앱 쪽 행위이므로 `qa-release-intake`가 남깁니다.

## 6. 운영자 제어 기록

- 운영자가 정하는 상태(활성화 여부, **이 Agent의 모든 secret과 키** — digest 제출 secret, Monitor secret, 병합 레인 secret,
  GitHub App key, Railway 조회 토큰, 읽기 전용 GitHub token — 의 **회전 시각**(값 아님), 적용할 IaC commit, develop 병합 레인
  스위치)를 append-only 기록으로 둡니다. 기록은 Admin 행위이고 같은 트랜잭션에 감사됩니다. revision 번호는 1부터 빠짐없이
  늘고, 각 행은 같은 트랜잭션에서 사람이 남긴 감사 행을 가리키며, 이 둘은 DB가 강제합니다.
- 운영자는 Railway 변경과 같은 변경에서 **세 서비스 모두에** 그 revision 번호를 설정합니다. 본 앱은 세 서비스의 모든 호출
  (digest 제출, Monitor 호출, 병합 레인의 지시 발급·지시 소비)에서 번호가 최신 revision과 다르면 그 호출을 거절하고 알립니다.
  병합 레인의 **결과 보고는 거절하지 않습니다** — 거절하면 이미 일어난 병합의 기록이 사라지기 때문입니다. 결과는 기록하고, 번호가
  최신 revision과 다르면 같은 트랜잭션에서 레인을 latch하고 알리며, 그 보고로는 시도를 **성공으로 닫지 않습니다**(버전 4).
  digest 제출은 이 확인을 저장 트랜잭션 안에서 다시 하여, 본문이 오는 동안 기록된 새 revision도 놓치지 않습니다.
  결과를 모르면 진행하지 않고 사람이 확인합니다.
- 기록되지 않은 외부 변경(같은 commit의 재배포)과, 알림이 멎는 회복은 감사 행에 남고, 설명할 revision이 없으면
  알립니다. 활성 상태로 기록된 동안 본 앱 secret이 없어지거나 32자보다 짧아지면 조용해지지 않고 알립니다.

## 7. 알림

- 알림 kind는 다섯이고 모두 **고정 제목 + 고정 문장 + Admin 링크**만 싣습니다: digest 기록, digest 침묵, 감시 실패,
  확인 필요(제출 충돌·운영자 제어 불일치), **병합 레인 latch**. 각 kind는 UTC 날짜당 1건이므로 이 Agent의 알림은 하루
  최대 5건입니다. 날짜는 DB 시계의 UTC 날짜입니다.
- 알림은 기존 운영자 알림 queue를 씁니다. **이 문서가 승인되면 다음 잔여를 수용한 것으로 기록합니다.** 그 queue의 기존
  포기 incident(`NOTIFICATION_DELIVERY_ABANDONED`)는 이 Agent의 행이 포기될 때도 올라가며, 그 내용은 본 앱 코드가 조립하는
  닫힌 이름과 정수뿐입니다(이 Agent가 만든 문장·외부 텍스트 없음). 이 Agent의 행은 공용 깊이 수치에 하루 최대 5행 들어가
  이 Agent 행만으로 깊이 경보 100에 닿으려면 20일이 걸립니다. 전송이 매우 느리면 공용 backlog 신호가 켜질 수 있습니다.
  이 잔여가 받아들여지지 않으면 답은 공용 queue 수정이 아니라 이 Agent의 알림을 queue 밖으로 옮기는 새 설계입니다.

## 8. 병합 레인

1. **범위.** develop(→ Railway `dev`)만 병합합니다. develop은 2026-10-13부터 `dev` 환경이 배포하고 staging(Test)은
   `test` 브랜치를 배포합니다(`docs/ops/dev-test-lanes.md`). 한 번에 하나씩 병합하고, CI를 기다리는 dev 배포가 둘 이상 쌓이지
   않게 합니다(이미 빌드 중인 배포 위에는 병합할 수 있음, 4항). **main(→ `production`)은 사람이 GitHub에서 병합합니다**(`.github/RELEASE_CHECKLIST.md`의 7.9절, `docs/policy/trace-feedback-automation.md`
   §9.3, `docs/policy/engineering-agent.md`의 승인 증거와 같음). 레인은 "main으로 향하는 열린 PR"(`mainPullRequestDecision()`이
   허용한 head)과 production 상태를 Admin에 표시만 합니다. **이 목록은 병합 준비 판정이 아닙니다** — hotfix의 7.9.2 항목이나
   각 자동화의 자기 게이트는 사람이 봅니다. 이 Agent는 auto-merge를 켜지 않습니다.
2. **후보.** base가 develop, draft 아님, 운영자의 `ci:hold` 라벨 없음(운영자 결정 2026-12-16, 라벨이 있으면 사람 몫으로 표시),
   check가 모두 끝났고 실패 없음, PR Fast Gate 성공 run이 하나 이상, mergeable인 PR 중
   운영자가 CI 입장에서 정한 우선순위가 가장 높은 것(목록에 없으면 뒤로, 우선순위를 못 읽으면 가장 오래된 것부터, 운영자 요청 2026-10-22). 판정 코드는 `scripts/merge-train-core.mjs`(`refusalReason`·`pickNextPullRequest`·`inFlightDeployments`·
   `deploymentOutcome`)를 재사용하고, **3항의 제외 판정을 후보 선정 안에 넣습니다** — 제외 대상은 실패 PR과 똑같이 이유와 함께
   건너뛰고 다음으로 오래된 PR을 봅니다. 그래서 제외 대상이든 실패 PR이든 **뒤의 PR을 막지 않습니다.**
3. **제외.** 아래 PR은 레인이 **병합하지 않고** Admin에 "사람 처리 대상"으로 표시만 합니다. 사람이 GitHub에서 각자의 계약대로
   처리합니다.
   - 변경 경로에 게이트 파일: `.github/workflows/**`, `.github/actions/**`(CI가 비밀값을 들고 도는 곳), 저장소 루트의 `package.json`(운영자와
     CI가 실행하는 script 이름을 정함)·`tsconfig*.json`·`next.config.*`(셋 다 루트에 있는 것만; 뒤의 둘은 import가 어느 파일로
     풀리는지 정함), 정책 테스트(PR base의
     `AGENTS.md`·`CLAUDE.md`·`docs/policy/qa-release-agent.md`가 경로로 이름 댄 `tests/**` 파일), `AGENTS.md`, `CLAUDE.md`,
     `docs/policy/qa-release-agent.md`, `lib/adminAuth*`, `lib/adminAuditSystemActors.ts`, `lib/agentAuthorityFiles.ts`.
     **이것이 전부입니다**(운영자 결정 2026-10-23 "최소한의 장치만": revert로 되돌릴 수 없는 것과 Agent가 자기 게이트를 넓힐 수
     있는 것만 남김). 나머지 `.github/**`(감사 기록 등), 부록 A 밖의 `scripts/**`, 그 밖의 저장소 루트 설정, 하위 패키지의 `package.json`과 lock 파일, 다른 기능의
     정책·UI 계약 문서는 되돌릴 수 있는 코드로 보고 레인이 병합합니다 — PR의 CI가 이미 그 내용으로 돌았습니다. CI 자동 수정은
     예외 없이 모든 열린 PR의 CI를 고칩니다(운영자 결정 2026-11-03, workflow·action 파일 포함, `lib/prCiAutoFixGuardCore.ts`). 자동 수정이 게이트 파일을 고친 PR도 이 목록에 따라 레인이 병합하지 않고 사람에게 남깁니다.
     같은 check가 같은 head에서 여러 번 돌면 가장 최근 run만 봅니다.
   - 변경 경로에 이 Agent 자신의 파일(부록 A, 판정은 PR base의 목록으로).
   - 이 Agent의 테이블(`AgentDigestItem`, `QaRelease`로 시작하는 테이블)을 이름 대는 migration. 판정은 변경된
     `prisma/migrations/**/migration.sql` 본문에 그 테이블 이름이 나오는지로 하고, 본문을 읽지 못하면 제외합니다.
   - head 브랜치 `agent/**`, `marketing-agent/**`, `feedback-autofix/**`, `feedback-autofix-main/**`, `autofix/**`,
     `visual-baseline/**`, `dependabot/**`.
     **예외 하나(운영자 결정 2026-11-13, "develop 병합 권한은 DM에게 승인합니다. main은 안됩니다."):** 엔지니어링 에이전트의
     `agent/engineering/<run>` PR 가운데 앱이 "Decision Maker가 승인했고 조건을 지금 다시 확인했다"고 넘겨준 것만 후보가 될 수
     있습니다. 레인은 제품 DB가 없으므로 앱이 상태 읽기(`lib/qaReleaseMergeLaneRoutes.ts`)의 `dmApproved`로 PR 번호·head·브랜치를
     넘겨 줍니다. 앱은 상태 읽기마다 가장 오래 확인하지 않은 승인 한 건만 골라 그 PR의 현재 변경 digest와 파일 목록을 GitHub에서 다시
     읽어, digest가 승인 때와 같고 파일이 모두 아래 병합 범위 안일 때만 싣습니다(읽지 못하거나 다르면 싣지 않고, 그 승인은 다음
     차례로 넘어갑니다). 변경 digest는 v2(merge base·head commit·head tree, 운영자 결정 2026-11-18)이며 크기와 binary를 가리지
     않습니다. 그 전에 기록된 승인은 v1(diff 바이트의 SHA-256)으로 비교합니다. 앱이 DM 승인 PR을 ready로 바꾸는 것은 사람이 ready로 바꾸는 것과 같습니다(CI 입장 예약 없음, 앞선 DM
     ready의 CI가 보이기 전에는 다음 ready를 하지 않으므로 넘침은 PR 한 건으로 묶입니다). 사람이 `ci:hold`를 붙인 PR은 ready로
     바꾸지 않습니다. **fork PR은 제외합니다**: 앱은 head 저장소가 base 저장소와 다르면 싣지 않고, 레인도 GitHub의
     `isCrossRepository`가 `false`일 때만 이 예외를 씁니다. 레인은 지금 GitHub가 보여 주는 번호·head commit·브랜치가
     셋 다 같고 base가 develop일 때만 이 예외를 쓰고, 4항대로 그 head를 `sha`로 고정해 병합합니다. 앱은 병합 직전의 지시 소비에서
     엔지니어링 PR이면 DM 승인을 같은 트랜잭션에서 다시 판정해(T2 스위치, DM kill switch, applied·approve 행, binding, Task, 그 head와 base,
     저장된 patch가 앱의 병합 범위를 통과하는지) 하나라도 맞지 않으면 소비를 거절하고(`dm_approval_not_holding`), 레인은 소비 없이는 병합하지 않습니다. 레인은 소비 직전에
     그 PR의 현재 변경 digest를 GitHub에서 엔지니어링 에이전트와 같은 함수(`lib/pullDiffDigestCore.ts`의 `readPullChangeDigest`)로
     읽어 소비 요청의 `changeDigest`에 싣고, diff를 읽을 수 있으면 v1 `diffDigest`도 함께 싣습니다. 앱은 승인 digest의 버전으로
     비교해 같을 때만 소비를 허락합니다(없거나 다르면 `dm_diff_changed`). 변경 digest를 읽지 못하면 그 PR은
     건너뜁니다
     (`TOMVERSE_AMUX_DM_T2_MERGE=enabled`, 기본 꺼짐; 꺼져 있으면 목록 자체가 없습니다). 그런 PR도 이 3항의 다른 제외(게이트
     파일, 정책 테스트, 부록 A, 보호 테이블 migration, 목록 미완)와 2항의 CI 판정을 그대로 받습니다. 그리고 **변경 파일이 모두
     병합 범위 안에 있어야 합니다**(운영자 결정 2026-11-15, "내부 개발용 Flow입니다. 제한을 줄 이유가 없습니다. 로컬 CLI처럼
     편리한 Flow였으면 합니다."). 범위는 앱 서비스의 `TOMVERSE_AMUX_DM_MERGE_SCOPE`가 정합니다(`lib/qaReleaseMergeLaneExclusionCore.ts`):
     - **차단 목록(정확히 `blocklist`일 때만. 기본 꺼짐, 운영자 결정 2026-11-16).** 엔지니어링 에이전트 권한 manifest의 product 경로이고
       정책 테스트가 아니며 아래 어느 목록에도 걸리지 않으면 `lib/**`·`app/api/**`·`app/**`의 다른 파일·`packages/**`·`types/**`도
       병합합니다. 허용 목록이 받던 경로는 그대로 받습니다. 사람에게 남는 것: control-plane 전부(AMUX `lib/amux/**`·`app/api/internal/**`·
       `crates/**`·`apps/**`, 에이전트 자신 `lib/agent*`·`lib/engineeringAgent*`, `app/api/admin/**`·`components/admin/**`,
       `scripts/**`·`bin/**`·`config/**`·`docker/**`·`tools/**`·`.github/**`, 루트 파일과 루트 dot-directory, `docs/policy/**`·
       `docs/ui-contracts/**`·`docs/agents/**`, `prisma/**`, 가격·모델·앱 기본값·제품 식별자 파일), 게이트 파일
       (`QA_RELEASE_MERGE_LANE_GATE_PATTERNS`), `QA_RELEASE_DM_MERGE_BLOCK_PATTERNS`, 어느 디렉터리든 raw SQL·키 파일·패키지
       manifest·lockfile·`tsconfig*.json`·`*.config.*`, 공개 읽기·공유 route, 객체 저장소, 계정 route, Code managed route
       (`QA_RELEASE_DM_MERGE_BLOCKLIST_SCOPE_PATTERNS`), 그리고 경로 어디에든 차단 이름 조각(`QA_RELEASE_DM_MERGE_BLOCK_NAME_TOKENS`,
       대소문자 무시: 실제 비용·외부 발송·사용자 데이터 삭제·자격증명과 보안 경계·감사 체인·병합과 배포·에이전트 권한·DB의
       단어)이 든 허용 목록 밖 경로입니다. 레인은 patch 본문을 보지 못하므로, 앱이 승인을 기록할 때와 ready·레인 목록·소비마다
       저장된 patch의 바뀐 줄과 hunk 문맥에 사람에게 예약된 값(`creditWeight`·`maxOutputTokens`·`reservationOutputTokens` 등),
       돈·환경 변수·저장된 스위치·삭제·raw SQL·인증·비밀·메일의 단어, 스스로 하는 외부 전송(`fetch(`·URL·WebSocket 등)·다른
       프로세스 실행·실행 중 조립한 코드, DB 질의와 파일 쓰기, binary·실행 비트·symlink·submodule이 있는지 봅니다
       (`AMUX_DM_T2_MERGE_CONTENT_ALARMS`; 있으면 사람에게 남깁니다). hunk의 바뀌지 않은 문맥 줄과 함수 이름에 인가·소유권·접근 검사가 있어도 사람에게
       남깁니다(`AMUX_DM_T2_MERGE_HUNK_ALARMS`). 그리고 ready와 레인 목록에서는 허용 목록 밖의 바뀐 파일 **전체**를 승인된 head에서
       엔지니어링 읽기 토큰으로 읽어(`lib/amux/dmT2MergeFileRead.ts`), 파일 어디에든 위 경보가 하나라도 울리거나, Node 내장 모듈·
       허용된 소수 패키지(`AMUX_DM_T2_MERGE_SAFE_IMPORTS`) 밖의 npm 패키지·이 범위가 경로로 받지 않는 저장소 모듈을 import하거나,
       읽지 못하면 사람에게 남깁니다(`amuxDmT2MergeFileGate`, `amuxDmT2MergeImportAlarms`). 앱에는 실행 중 쓸 수 있는 파서가
       없으므로 import는 원문과 주석을 지운 본문에서 두 번 읽고, 키워드 바로 뒤의 주석이나 `+`로 이은 specifier처럼 읽을 수 없게
       쓴 import는 그 자체로 사람에게 남깁니다. 그래서 이 범위가 새로 병합하는 코드는 돈·환경 변수·삭제·인증·비밀·메일·소유권·
       접근을 전혀 말하지 않고, 네트워크·다른 프로세스·DB·파일 시스템에 스스로 닿지 않는 파일뿐입니다. 레인은 앱이 넘긴 PR을 늘 차단 목록 범위로 다시
       판정합니다(`QA_RELEASE_LANE_DM_MERGE_SCOPE`).
     - **허용 목록(기본: 값이 없거나 빈 값이거나 다른 모든 값).** 2026-11-13의 규칙 그대로입니다(`QA_RELEASE_DM_MERGE_ALLOW_PATTERNS`: `tests/**`,
       `docs/**`, `locales/**`, `components/**`, `app/**`의 `page.tsx`·`layout.tsx`·`loading.tsx`·`error.tsx`. 그 가운데
       `docs/policy/**`·`docs/ui-contracts/**`·`docs/agents/**`·`app/api/**`, control-plane 경로, 정책 테스트, 게이트 파일과
       `QA_RELEASE_DM_MERGE_BLOCK_PATTERNS`는 제외). 앱만 읽으면 됩니다: 앱의 승인 기록·ready·레인 목록·소비가 모두 이 범위로
       판정하므로 레인에 변수를 둘 필요가 없습니다(레인의 시작 검사는 새 이름을 받지 않습니다).

     하나라도 밖이면 `dm_outside_allowlist`로 사람에게 남깁니다. **대상은 develop뿐이고 main은 제외입니다** — main 병합과 배포는 1항대로
     사람이 합니다.
     **예외 둘(운영자 결정 2026-11-15, "dependabot이 생성한 PR들 모두 자체 병합 가능하게 권한 주세요"):** head가
     `dependabot/npm_and_yarn/develop/`로 시작하는 Dependabot npm 업데이트 PR도 후보가 됩니다. 레인이 GitHub에서 읽어
     다음이 모두 맞을 때만입니다(`QA_RELEASE_DEPENDABOT_HEAD`, `lib/qaReleaseMergeLaneGithub.ts`):
     - 작성자가 `dependabot[bot]`입니다.
     - head 저장소가 base 저장소와 같습니다(fork가 아님).
     - 판정한 head까지의 모든 커밋이 `dependabot[bot]`의 것이고, GitHub가 서명했습니다(committer `web-flow`, verified).
     - 변경 파일이 모두 `package.json`·`package-lock.json`(어느 디렉터리든)입니다. 이때 루트 `package.json`의 게이트를 이
       PR에 한해 풉니다.

     사람이 그 브랜치에 커밋을 얹었거나, 다른 경로를 바꾸면 사람에게 남깁니다. 다른 경로의 사유는
     `dependabot_outside_manifests`입니다. workflow를 바꾸는 `github_actions` 업데이트도 사람에게 남습니다. 나머지 3항의
     제외와 2항의 CI 판정은 그대로 받습니다.
   - 변경 파일 목록(전체 페이지, rename은 이전·이후 경로 둘 다)을 끝까지 읽지 못한 PR.
   **migration을 포함한 PR도 무인 병합 대상입니다**(dev의 preDeploy가 적용합니다). git revert는 적용된 migration과 실패한
   migration 기록을 되돌리지 않습니다. 그래서 dev 배포가 실패하면 레인은 latch하고, 운영자가 dev DB를 복구한 뒤에만
   latch를 풉니다. **복구 절차는 S-M2 진입 전에 runbook으로 있어야 합니다.** runbook은 다음을 새로 적습니다(기존 문서의 절을
   빌려 쓰지 않습니다): 대상 환경이 dev임을 확인하는 단계, dev DB를 재생성하거나 백업에서 복원해 migration 이력을
   병합 직전 상태로 되돌리는 절차, **적용되지 않고 실패로 남은** migration 행에만 `prisma migrate resolve --rolled-back`을
   쓰는 조건(이미 적용된 migration은 resolve로 되돌릴 수 없으므로 DB 복원이 답입니다), 복구 뒤 schema 비교(drift 0) 확인. 그
   runbook이 없으면 S-M2에 들어가지 않습니다.
4. **hold와 추적.** dev 환경의 모든 Railway 서비스 중 하나라도 `WAITING`·`NEEDS_APPROVAL`·`QUEUED`·`INITIALIZING`이면
   병합하지 않습니다(이미 `BUILDING`·`DEPLOYING`인 배포는 CI를 통과한 것이라 막지 않습니다). 병합 직전에 다시 읽고 head를 고정해
   병합합니다(3절의 `sha` 인자). develop을 배포하는 서비스 **전부**가 merge commit을 배포해야 완료이고, `FAILED`·`CRASHED`·`SKIPPED`는
   실패입니다. **(버전 4) 완료와 실패는 merge train과 같은 `deploymentOutcome`의 `succeeded`·`failed`이고, 그 밖의 상태는 5항이
   다룹니다.** 이 판정에 대해서는 앞 문장이 아니라 그 함수가 규범입니다. **CI 통과로 다음 병합(운영자 결정 2026-10-23):** Railway는
   commit의 check가 모두 통과해야 "Wait for CI" 배포를 빌드하므로, merge commit의 배포가 모든 서비스에서 `BUILDING`·`DEPLOYING`
   이후로 넘어가면 레인은 시도를 성공으로 닫고(`ci_passed`) 빌드·배포를 기다리지 않고 다음 PR로 넘어갑니다(병합당 약 50분 → 약
   35~40분). 그 뒤의 빌드·pre-deploy(migration) 실패는 develop을 배포하는 서비스 중 하나라도 최신 배포가 `FAILED`·`CRASHED`이면
   레인이 새 병합을 하지 않고 `dev_deploy_failed`(종료 코드 1)로 멈추는 것으로 잡습니다. 다음 develop 배포가 성공하면 풀립니다.
   판정은 develop을 배포하는 서비스 **전부**(`servicesDeployingBranch`)가 merge commit이나 그것을 담은 뒤의 commit을 CI 이후 단계로
   배포 중이어야 하며, 아직 그 commit의 배포가 없는 서비스가 있으면 기다립니다(독립 검토 반영).
5. **결과 불명.** 병합 전에 "시도 중"을 기록하고, 결과를 모르거나 배포가 실패하면 레인을 latch합니다. latch는 사람이 Admin에서
   풀거나(10절의 "사람의 latch 해제" 트랜잭션, Admin 행위로 같은 트랜잭션에 사람 감사), **레인이 스스로 풉니다(운영자 결정
   2026-11-16, develop만)**. 레인은 열린 시도가 없는 latch 회차에서 dev 배포 목록을 읽어 develop을 배포하는 서비스의 최신 배포가
   실패가 아니고 배포 중인 것도 없을 때만 본 앱에 해제를 요청하고, 본 앱은 마지막 해제 뒤의 latch 사유가 **모두** 레인이 다시 읽는
   것(`merge_result_unknown`, `deploy_failed`, `deploy_unknown`, `deploy_wait_exceeded`, `deploy_unreadable`,
   `result_not_reported`)이고 각 사유가 이름 댄 시도가 레인이 읽은 결과(`deployed`, `deploy_failed`, `merge_refused`,
   `not_merged`)로 닫혔으며 최신 운영자 제어 revision의 호출일 때만 풉니다(10절의 "레인의 latch 해제", 같은 트랜잭션에 레인의
   system 감사, migration `qa_release_merge_lane_latch_system_release`가 같은 조건을 강제). `merged_off_develop`,
   `merge_commit_off_develop`, `revision_mismatch`와 사람이 끝낸 시도가 있는 latch는 그대로 사람이 풉니다. 해제한 회차는
   병합하지 않고, 다음 회차가 평소대로 고릅니다. **레인당 시도는 하나입니다** — "시도 중" 행은 레인당 하나만 존재할 수 있게 DB가 강제하고(조건부 단일 점유), 두 회차가
   겹쳐 둘 다 유휴를 읽어도 두 번째는 점유에 실패해 병합하지 않습니다. **(버전 4) 시도는 배포 결과가 나올 때까지 열려 있습니다** — 2026-10-23부터 "결과"는 4항의 CI 통과(`ci_passed`)를 포함합니다.
   "레인당 하나"는 닫히지 않은 시도 전체(지시 발급됨, 소비됨, 병합됨·배포 대기)에 대한 DB 제약입니다. 시도는 다음처럼만 닫히거나 옮깁니다.
   - **병합 결과 성공**이면 GitHub가 돌려준 **merge commit SHA를 시도에 기록하고** "병합됨, 배포 대기"로 옮깁니다. 레인은 다음 PR을
     고르지 않습니다.
   - **배포 대기**인 시도는 다음 회차들이 merge train과 같은 방법으로 판정합니다: 그 merge commit, 그것을 담은 뒤의 develop
     commit 목록(`containing`), check run이 취소된 commit 목록(`cancelled`)을 `scripts/merge-train-core.mjs`의
     `deploymentOutcome`에 넣습니다. `succeeded`면 성공으로 닫고, `failed`면 닫으면서 latch합니다. `unknown`(알 수 없는 상태, rollback,
     자리를 찾지 못한 교체)이면 latch하고 열어 둡니다. `not_seen`은 병합 뒤 15분, `in_progress`·`partial`은 120분까지 대기이고(merge
     train의 기본값과 같음), 그 시간이 지나면 latch하고 열어 둡니다. 두 목록이나 Railway를 읽지 못하면 latch하고 열어 둡니다.
   - **병합 결과 실패**(GitHub가 병합을 거절)이면 닫습니다.
   - **병합 결과가 불명**이거나 **결과 보고가 오지 않은 시도**(지시 발급·소비 상태로 지시 만료와 hard timeout을 합한 12분이 지난
     것)는 latch하고, 다음 회차부터 PR을 다시 읽어 **아래 순서대로, 처음 답이 나는 단계에서** 정합니다. (1) PR을 읽지 못하면 열어 둔 채 다음 회차에 다시 읽습니다.
     (2) 병합되지 않았으면(열려 있든 닫혀 있든) 닫습니다. (3) 병합되었고 base가 develop이 아니면 닫으면서 latch하고 알립니다.
     (4) 병합되었고 base가 develop이면 PR이 이름 댄 merge commit이 develop의 조상인지 GitHub의 비교 API로 묻습니다 — 목록을 읽어
     없음을 판정하지 않습니다. 호출은 **`compare/{merge commit}...develop`**(base가 merge commit, head가 develop)이고, 돌려준 `status`가
     `ahead`나 `identical`일 때만 조상입니다(`behind`·`diverged`는 조상이 아님). 조상이면 **그 merge commit SHA를
     기록하고** "병합됨, 배포 대기"로 옮깁니다. 조상이 아니거나, merge commit이 없거나, 비교 API가 답하지 않으면 latch하고 **열어
     둡니다**(3절의 결과 불명과 같은 처리). 열린 채 latch된 시도는 다음 회차들이 같은 순서로 다시 읽고, 끝내 정해지지 않으면 사람이
     닫습니다(아래).
   - **latch는 시도를 닫지 않습니다.** 사람이 latch를 풀어도 열린 시도가 있으면 레인은 새 지시를 발급하지 않고, 위 규칙으로 그
     시도를 먼저 끝냅니다. 위 규칙으로 끝나지 않는 시도는 **사람이 latch 해제에서, 자기가 GitHub와 Railway에서 확인한 사실을 고르는 것으로**
     끝냅니다. 고를 수 있는 것은 상태마다 둘뿐입니다.
     - 지시 발급·소비 상태: "PR이 develop에 병합되지 않았음"(닫음), 또는 "develop에 병합되었음"과 그 merge commit SHA(배포 대기로
       옮김 — 배포 추적은 위 규칙대로 계속됩니다).
     - 배포 대기 상태: "develop을 배포하는 dev 서비스 전부가 이 merge commit이나 그것을 담은 뒤의 commit을 서비스 중"(성공으로
       닫음), 또는 "3항의 runbook으로 dev를 병합 직전 상태로 복구했음"(실패로 닫음).
     Admin은 그 시도의 attempt id·상태·PR·merge commit(있으면)·dev 배포 목록을 보여 주고, 시도를 바꾸는 갱신은 **보여 준
     attempt id와 상태가 그대로일 때만** 한 행을 바꿉니다. **0행이면 트랜잭션 전체를 되돌리고**(latch도 풀리지 않음) 화면을 다시
     읽게 합니다. 고른 사실과 입력한 SHA는 같은 트랜잭션의 사람 감사에 남습니다. 확인은 사람의 판정이고 이 Agent는 그것을
     검증하지 않습니다. 그래서 배포가 남아 있는 동안 다음 병합이 쌓이지 않습니다. 위 규칙들은 latch가 걸린 동안에도 시도를
     판정하고 기록하며(병합 호출은 하지 않음), 다시 latch가 필요하면 알립니다. 그렇게 시도가 레인이 읽은 결과로 닫히면 위의
     레인의 latch 해제가 사람 없이 이어집니다.
   **시도를 닫거나 옮긴 회차는 다른 일을 하지 않습니다** — 다음 PR은 그다음 회차가 고릅니다. **예외 하나(운영자 결정
   2026-11-13):** 배포 판정이 시도를 배포됨으로 닫았고(`succeeded`, 또는 CI 통과를 뜻하는 `ci_passed`), 회차 시작부터 그
   보고까지 90초 이내였고, 본 앱을 다시 읽어 열린 시도도 latch도 없으면, 같은 회차가 처음부터와 같은 순서(dev 배포 확인,
   후보 선택, 지시 발급·소비, 병합)로 다음 PR을 진행합니다. 배포 실패·불명·대기 초과로 닫거나 latch한 회차는 이어 가지 않습니다.
6. **스위치.** 병합은 다음이 **모두** 성립할 때만 합니다. 각 스위치는 **그것을 읽을 수 있는 쪽이 판정**합니다.
   - 서비스 활성화 변수가 `enabled`(이미 들어 있는 `true`도 같은 뜻) — 병합 레인 서비스가 판정합니다.
   - kill switch 변수가 **선언되어 있고 비어 있음** — 병합 레인 서비스가 판정합니다. 공백을 포함해 어떤 문자든 들어 있으면
     정지이고, 선언되지 않은 것은 읽지 못한 것으로 보아 정지입니다.
   - develop 레인 스위치(운영자 제어 기록)가 켜져 있음 — 본 앱이 판정합니다.
   서비스는 자기 변수의 판정을 지시 소비를 요청하기 전과 병합 호출 직전에 하고, 본 앱은 자기 스위치의 판정을 지시 발급과
   지시 소비에서 합니다. 본 앱은 서비스 변수의 값을 받아 판정하지 않습니다(자기 보고가 되기 때문입니다). **운영자가 본 앱
   쪽에서 레인을 멈추는 수단은 develop 레인 스위치를 끄는 revision 기록이며**, 이것은 다음 소비부터 모든 병합을 거절합니다.
   kill switch 변수는 서비스를 그 자리에서 멈추는 별개의 수단입니다.
7. **App은 develop 밖의 어떤 브랜치도 갱신하지 못하게 둡니다.** 필수 리뷰는 App도 지켜야 할 규칙일 뿐이라, 사람이 리뷰를 남긴
   main PR은 App도 병합 API로 병합할 수 있습니다. 그리고 지시를 소비한 뒤 PR의 base가 다른 브랜치로 바뀌면 head 고정만으로는 그
   병합을 막지 못합니다(3절). 그래서 **develop을 뺀 모든 브랜치**(main 포함)에 **갱신 제한 ruleset**(`update`)을 두고 **bypass는
   저장소 관리자 역할과 관측으로 확인한 필수 자동화만**(아래), **이 App은 넣지 않습니다**. App이 브랜치를 만들 일은 없으므로 생성 제한(`creation`)도 함께 둡니다. **순서는
   시험 먼저입니다.** S-M0에서 시험 브랜치로 먼저 관측합니다(아래 10항). 관측 항목: 리뷰가 없는 PR의 App 병합 거절, **리뷰가 끝난
   PR의 App 병합 거절**, App의 직접 push 거절, **base가 develop도 main도 아닌 PR의 App 병합 거절**, **운영자의 병합 성공**. 다섯이
   모두 기대대로일 때만 실제 저장소에 같은 ruleset을 겁니다. 하나라도 다르면(예: 개인 계정 저장소에서 관리자 역할 bypass가 동작하지
   않으면) ruleset을 걸지 않고, **S-M1에도 들어가지 않으며**, 운영자가 다음을 정합니다. 이 보호를 바꾸는 것은 이 정책의 개정입니다.
   ruleset은 bypass 목록 밖의 **모든** actor에게 걸리므로, 브랜치를 갱신해야 하는 기존 자동화(Dependabot, 저장소 workflow의
   GitHub Actions 등)는 bypass에 넣고 **이 App만 넣지 않습니다**. 관측에는 그 자동화의 브랜치 갱신 성공도 포함하며, 거는 날과
   bypass 목록은 운영자가 관측 결과를 보고 정합니다. 2026-10-26 운영자 결정으로 CI 입장 App(`tomverse-ci-admission`,
   integration 5391627)을 "no updates outside develop" ruleset의 bypass에 더했습니다 — 뒤처진 draft의 브랜치를 base 기준으로
   업데이트(update-branch)하기 위해서입니다. 2026-10-30 운영자 결정으로 엔지니어링 에이전트 게시 App(`tomverse-engineering-publisher`,
   integration 5224114)을 같은 bypass에 `always`로 더했습니다 — `creation` 규칙이 이 App의 `agent/engineering/*` 브랜치 생성을 거절해
   게시가 한 번도 되지 않았기 때문입니다. 병합 레인 App은 여전히 넣지 않습니다.
8. **병합 주체의 전환(2026-11-04 완료).** develop 레인을 켜는 변경에서 로컬 `scripts/merge-train.mjs`의 develop 레인을 삭제하고, AGENTS.md의
   "workflow는 PR을 열기만 하고 auto-merge를 켜지 않습니다" 절이 develop 병합 주체를 이 레인으로 고쳐 적습니다. 둘 다 게이트
   파일이므로 사람이 병합합니다.
9. **develop의 직접 push도 막습니다.** 필수 check는 이미 check를 통과한 commit의 직접 push를 막지 못합니다. 그래서 develop에
   **PR 필수 ruleset**(`pull_request` 규칙, 필수 승인 0건)을 두고 bypass는 저장소 관리자 역할만 둡니다. App은 PR 병합만 할 수
   있고 직접 push는 거절됩니다. S-M0의 시험 브랜치에서 **check를 통과한 commit의 App 직접 push 거절**과 App의 PR 병합 성공,
   운영자의 직접 push 성공을 관측하고, 기대대로일 때만 실제 develop에 겁니다. 관측이 다르면 S-M1에 들어가지 않습니다.
   다른 세션의 브랜치가 develop에 직접 push하던 경로가 있다면 이 규칙이 그것도 막으므로, 거는 날을 운영자가 정합니다.
10. **시험 브랜치는 실제 보호를 그대로 복제합니다.** 관측 전에 대상 브랜치(main 또는 develop)의 **현재 유효한 보호 전부** —
    classic branch protection(필수 승인 수, strict, 필수 check, `enforce_admins`)과 이미 걸린 ruleset — 를 GitHub API로 읽어
    기록하고, 시험 브랜치에 같은 설정과 이번에 더할 ruleset을 함께 겁니다. 관측 결과는 그 기록과 함께 남기며, 대상 브랜치의
    보호가 관측 뒤에 바뀌면 그 관측은 효력을 잃습니다. develop에 classic protection의 필수 승인이 1건 이상 남아 있으면 App의 PR
    병합이 거절되므로, 그 값을 무엇으로 둘지는 S-M0 관측 전에 운영자가 정하고 이 정책의 개정으로 적습니다. **(버전 4) 필수 승인은
    0건을 유지합니다.** 2026-10-03 GitHub API 읽기로 관측한 develop의 classic protection: PR 필수(필수 승인 0건,
    `dismiss_stale_reviews`·`require_code_owner_reviews`·`require_last_push_approval` 꺼짐), 필수 check 3개(`Security, unit, build,
    and Chromium smoke tests`, `Admin Console E2E (PostgreSQL)`, `Build and test the Rust workspace`), `strict` 꺼짐,
    `enforce_admins` 꺼짐, 걸린 ruleset 없음. 이 관측은 시험 브랜치 관측(7항·9항) 직전에 다시 읽어 같을 때만 쓰며, 다르면 그 관측이
    효력을 잃는 것과 같은 규칙을 따릅니다.
11. **App 자격증명의 순서.** S-M0의 관측에는 App 인증이 필요합니다. 그래서 S-M0에서는 운영자가 **관측용 App 설치와 키**를
    로컬에서만 쓰고, 그 키를 Railway 서비스나 저장소 secret에 넣지 않습니다. main·develop ruleset이 모두 걸린 뒤(S-M1 진입
    조건) 실제 서비스용 키를 발급해 병합 레인 서비스에만 설정하고, 관측용 키는 폐기합니다. 어느 단계에서도 ruleset이 걸리기
    전에 App 키가 Railway에 있지 않습니다.

12. **릴리스 열차**(운영자 결정 2026-10-20). main 선택 release(`.github/RELEASE_CHECKLIST.md` 7.9.1)를 기능마다 따로
    열면 runner를 한꺼번에 차지합니다(2026-10-20 측정: 동시에 열린 main release PR 5개가 runner 시간의 54%). 그래서 병합 레인
    서비스가 develop 회차 뒤에 **열차 회차**를 돕니다. 판정은 `lib/qaReleaseTrainCore.ts`, 순서는 `lib/qaReleaseTrainService.ts`입니다.
    - **출발 시각**은 AEST 08·11·14·17·20시이고 `QA_RELEASE_TRAIN_SLOTS`(쉼표로 나눈 시) 하나로 바꿉니다. 출발 뒤 한 시간 안의
      회차만 그 출발을 시작하며, 그 출발의 브랜치 `release/train-YYYYMMDD-HHMM`(AEST)이 GitHub에 있으면 다시 시작하지 않습니다.
    - **실을 PR**은 운영자가 Admin › QA·릴리스 › 릴리스 열차 탭의 "다음 열차"에서 고른 develop 병합 PR입니다(운영자 결정
      2026-10-23, 그 전에는 `main:next` 라벨). 선택은 앱이 감사 기록(`qa_release.train_cargo_selected`, owner·ops와 최근
      로그인)으로 남기고, 서비스는 출발 때 앱에서 읽기만 하며 GitHub에서 그 PR이 develop에 병합됐는지 확인합니다. 선택은 그 뒤
      처음 승인된 출발이 가져가고 소진됩니다. 그 열차가 보고하면 충돌·정원 초과로 빠진 PR과, PR을 열기 전에 실패한 열차가
      실었던 PR은 운영자가 새로 저장하기 전까지 다음 열차에 다시 실립니다(운영자 2026-10-24; 보고 감사 기록에서 계산하며 새로
      쓰는 기록은 없습니다). workflow를 바꾼 PR은 이월하지 않습니다. 열린 열차 PR이 있으면 이번 출발은 건너뛰고, 고른 PR이 없으면 열지 않습니다. 한
      열차는 최대 30개를 싣습니다. 서비스는 30분마다 돌고(운영자 2026-10-23) 출발 창 한 시간 안에서 두 번 기회가 있습니다.
      Dependabot(`dependabot[bot]`)이 만든 패키지 업데이트 PR은 후보에 올리지 않습니다. 같은 업데이트의 main PR을 Dependabot이 따로
      엽니다(운영자 2026-10-27).
      운영자는 후보를 목록에서 숨기거나 다시 보이게 할 수 있습니다(운영자 2026-10-27, `qa_release.train_cargo_hidden` 감사 기록,
      owner·ops). 화면 표시만 바꾸며 열차는 읽지 않고, 고른 PR은 숨겨도 목록에 남아 실립니다.
    - **후보 판정**(운영자 2026-10-29, `lib/qaReleaseTrainVerdict.ts`): 열차 서비스가 열차 회차 뒤에, main이 바뀌었거나 새 후보가
      있을 때 목록의 후보마다 내용을 대조합니다. "main에 있음"은 증명된 것만입니다: 파일이 main에서 PR이 남긴 그대로(모드 포함)이거나
      develop의 지금 파일과 같거나, PR의 hunk마다 문맥을 포함한 결과 블록이 main에 통째로 있을 때입니다. 그러면 "내용 대조로 main에
      있음"이 되어 목록에서 빠집니다. 나머지는 "확인되지 않은 변경"으로 남고, 모델이 PR 본문, 그 변경, 그 파일을 나중에 건드린 main
      PR 본문을 보고 "릴리스 필요·불필요·운영자 판단"과 이유를 답하며, 근거로는 보여 준 PR만 인정합니다. 모델은 열차
      전용 키로 돌며 한 회차 10건까지, 같은 차이는 한 번만 묻습니다(실패는 6시간 뒤 다시). `QA_RELEASE_TRAIN_MODEL_VERDICT=disabled`(이미 쓰던 `false`도 같은 뜻)로
      끕니다. 결과는 표시 전용 AppSetting 하나이고 열차는 읽지 않습니다. Admin은 판정과 근거를 후보마다 보여 주고, 모델이 불필요로 본
      후보를 한 번에 숨기는 버튼을 둡니다(숨김은 위의 감사 기록 그대로).
    - **조립**은 서비스가 공개 저장소를 임시 디렉터리에 새로 clone한 main 위에서 develop 병합 순서대로 `cherry-pick -m 1`을
      합니다. main에 이미 있는 PR(main에서 도달 가능하거나, 적용할 변경이 없음)은 건너뜁니다. 충돌한 PR은
      `QA_RELEASE_TRAIN_MODEL_RESOLVE=enabled`(`true`도 같은 뜻)이고 열차 전용 키 `QA_RELEASE_TRAIN_ANTHROPIC_API_KEY`가 있을 때 모델에 넘깁니다(운영자
      2026-10-28, `lib/qaReleaseTrainResolve.ts`, 기본 꺼짐, 호출마다 과금). 모델은 PR의 diff와 충돌 구간(diff3, 앞뒤 20줄)을 보고
      각 구간이 main에서 될 줄만 씁니다. main의 줄에 이 PR의 변경만 더하고, main에 없는 다른 PR의 줄은 들이지 않습니다. 모든
      구간에 답하지 않았거나 충돌 표시가 남은 답은 쓰지 않습니다. 텍스트가 아닌 파일, 한쪽에서 지운 파일은 넘기지 않습니다. 한 열차에서
      모델에 넘기는 충돌은 6개까지이고, 조립 시작 15분이 지나면 더 넘기지 않으며, workflow를 바꾸는 PR은 넘기지 않습니다. 이렇게 실린 PR은 커밋 trailer `Release-train-model-resolved:`와 PR 본문에 파일과 모델의
      설명이 "확인" 표시와 함께 붙고, CI와 운영자의 병합이 그 뒤에 그대로 있습니다. 모델이 풀지 못하거나 스위치가 꺼져 있으면
      abort하고 뺍니다. 모델이 말한 이유는 PR 본문과 Admin에 보입니다. 사람이 짠 선행 PR 탑승과 인접 줄 정리는 이 경로로 대체되어
      지웠습니다. `.github/workflows/**`를 바꾸는 PR도
      되돌려 뺍니다: App에 workflows 권한이 없어 그 파일이 든 push는 GitHub이 거절하고, 열차 전체가 실패하기 때문입니다. 그런 PR은
      `release/**`나 `hotfix/**`로 따로 냅니다.
    - **긴급 열차**(운영자 2026-10-25): owner·ops가 최근 로그인으로 릴리스 열차 탭에서 PR과 사유(5~300자)를 적어 요청하면
      (`qa_release.train_emergency_requested`, 감사 기록) 서비스가 출발 시각을 기다리지 않고 다음 회차(30분 안)에 출발합니다. 열린 열차가
      있어도 기다리지 않습니다. 열차 번호는 출발한 AEST 분(`release/train-YYYYMMDD-HHMM`)이고, 정기 출발과 같은 이름(`HH00`)이
      되면 `HH01`을 씁니다. 승인은 따로 기록(`qa_release.train_emergency_admitted`)되며, 서비스가 읽은 요청(감사 행 ID)이 아직
      대기 중인 바로 그 요청일 때만 승인하므로 그사이 바뀌거나 취소된 요청으로는 출발하지 않고 정기 열차의 선택도 소진하지 않습니다.
      긴급 열차는 clone 전에는 출발할 정기 열차를 막지 않습니다: 긴급 요청의 PR이 develop에 병합된 것이 없거나, 읽기가
      실패하거나, 그 분에 이미 출발했거나, 승인이 거부되면 그 회차는 정기 출발로 넘어갑니다(요청은 출발하거나 취소될 때까지 대기로
      남습니다). 요청한 PR이 모두 이미 열린 열차에 있으면 clone 없이 승인·"공차" 보고로 요청을 소진하고 정기 출발로 넘어갑니다.
      clone해서 조립했는데 실린 PR이 없으면 그 회차는 거기서 끝납니다(두 번째 clone이 서비스의 시간 제한을 넘기면 정기 선택만
      소진될 수 있으므로). 대기 요청이 없을 때의 취소는 아무것도 기록하지 않습니다. 사유는 감사 기록에만 남고 공개 PR 본문에는 나오지 않습니다. 빈 요청은 대기 중인
      요청을 취소합니다. 요청·취소는 화면이 본 대기 요청 ID를 함께 보내고, 감사 잠금 안에서 그것이 아직 대기 중인 요청이 아니면
      거부됩니다(이미 출발했거나 다른 운영자가 바꾼 요청을 오래된 화면이 덮어쓰지 않도록). 이미 열린 열차 PR의 Included 목록에 있는
      PR은 긴급 열차에 다시 싣지 않고 "열린 열차에 이미 있음"으로 보고합니다. 긴급 열차에서 빠진 PR은 이월하지 않습니다(요청이
      소진되므로). 조립·제외·보고는 정기 열차와 같습니다.
    - **출발 전광판**: 릴리스 열차 탭은 승인·보고 감사 기록과 각 main PR의 GitHub 상태로 최근 7일(AEST 날짜)의 열차를 한 줄씩
      보입니다(편성 중, 탑승 중, 도착, 운행 취소, 공차, 결항, 보고 없음, 상태 모름). 날짜별로 한 쪽씩 넘기며(열차가 있던 가장 최근
      날부터), 쪽마다 그날의 열차·실림·못 실림·도착 수를 보입니다. 그 이전 열차는 감사 기록과 GitHub의 release/train-* PR에
      남습니다. GitHub는 CI 입장 App 토큰(있을 때)으로 읽습니다: 열린 main PR
      전체를 페이지 끝까지 읽어 열린 열차를 그 목록에서 정하고, 그 목록에 없는 열차는 PR마다 병합·닫힘을 읽습니다. 읽지 못한 상태는
      "상태 모름"이고, 열린 PR 목록을 읽지 못하면 요약과 긴급 패널이 열린 열차를 "확인 못 함"으로 알립니다. 탭의 "GitHub 다시 읽기"는
      다음 열차 후보, 긴급 패널과 전광판을 공유 캐시 없이 새로 읽습니다(30초 안의 읽기는 재사용, 주소에는 아무것도 남기지 않음).
      다음 열차 후보와 열차 서비스는 열린 main PR 중 이 저장소 브랜치에서 온 것만 믿습니다. 열린 열차가 실은 PR은 Included 항목 맨
      앞의 번호로만 셉니다(서비스). 다음 열차 후보는 거기에 릴리스 PR 제목의 번호를 더하고, 병합된 main PR은 커밋으로도 봅니다(fork PR이나
      항목 제목 속 번호는 세지 않음). 다음 열차 후보, 전광판, 열차 서비스 모두 열린 main PR을 페이지 끝까지(300개까지, 넘으면 읽지
      못함) 읽습니다. 보고 없는 열차는 서비스의 25분 강제 종료를 고려해 승인 뒤 26분까지만 "편성 중"이고 그 뒤로는 "보고 없음"입니다.
      줄을 누르면 실린 PR, 못 실린 PR과 이유(모델이 풀지 못한 이유 포함), 이미 main에 있던 PR, RC SHA와 걸린 시간이 펼쳐집니다. 긴급 승인이 거부되면
      그 회차는 출발할 정기 열차를 이어서 출발시킵니다.
    - **GitHub 쓰기는 둘뿐**입니다: `release/train-*` 브랜치 push와 그 브랜치의 main PR 생성(ready). PR 본문은 탑승·제외 목록과
      7.9.1 기록 칸(RC SHA, Rollback SHA = 출발 시점의 main head, Verified·Back-merge 칸)입니다. **main 병합은 하지 않습니다**
      — 운영자가 GitHub나 `npm run merge-train -- --include-main`으로 합니다. label·comment·status는 쓰지 않습니다.
    - **스위치**: 별도 Railway 서비스 "QA Release Train"(production, 30분마다, `.railway/agent-runners.ts`)에서 `QA_RELEASE_TRAIN_ENABLED`가 `enabled`(또는
      `true`)일 때만 돕니다(기본 꺼짐). 2026-10-22 운영자 결정으로 병합 레인 서비스에서 분리했습니다 — train 실패가 develop
      레인을 함께 멈추지 않게 하기 위해서입니다. 레인의 App과 앱 secret을 같이 쓰므로 앱 쪽에 새로 둘 것은 없습니다. 출발마다 본 앱이 먼저 승인합니다: 서비스가 든
      revision이 최신 운영자 제어 revision과 같고 같은 출발을 전에 승인하지 않았을 때만이며(레인 latch는 보지 않습니다 —
      운영자 결정 2026-10-23, train은 레인과 독립), 승인과 결과를 병합 레인 actor의 시스템 감사
      행(`qa_release.train_admitted`, `qa_release.train_reported`)으로 남깁니다. 전용 테이블은 없습니다.
      서비스는 돌 때마다 읽은 출발 시각(`QA_RELEASE_TRAIN_SLOTS`)을 본 앱에 알리고, Admin 다음 열차는 그 값으로 출발 시각과
      다음 출발을 보입니다(운영자 2026-10-25). 표시용 AppSetting 한 행이며 감사 행이 아니고, 이 알림이 실패해도 열차는 그대로 돕니다.
    - **ruleset**: 7항의 update ruleset은 App의 develop 밖 브랜치 생성을 막으므로, 켜기 전에 운영자가 `refs/heads/release/train-*`를
      그 ruleset의 제외 목록에 더합니다. 이것은 보안 경계 변경이라 운영자의 승인 대상입니다.

## 9. 단계

| 단계 | 내용 | 진입 조건 |
|---|---|---|
| S0 | digest·Monitor·운영자 제어 기록 구현, 전부 dark | 이 정책 승인, 승인자 목록 절차 통과 |
| S1 | staging에서 digest 활성 | S0 test 통과, 운영자 제어 revision 1 기록, IaC apply·secret 설정(운영자) |
| S2 | production 활성 | S1 30일, 침묵 오탐 0 |
| S-M0 | 병합 레인 구현(dark), 시험 브랜치 관측(8절 7항·9항·10항, 관측용 App 키는 로컬만 — 11항) 뒤 develop 밖 모든 브랜치·develop ruleset 설정 | 이 정책 버전 3 승인, 공통 기반의 병합 레인 예외 반영 |
| S-M1 | develop shadow(판정만, 병합 안 함) | S-M0 test 통과, **8절 7항·9항의 관측이 모두 기대대로이고 ruleset이 걸림**, 그 뒤에 실제 App 키·Railway 토큰 설정(8절 11항) |
| S-M2 | develop 무인 병합 | S-M1 3일 이상 판정과 실제가 어긋난 건 0, 8절 8항의 변경 병합, 8절 3항의 dev 복구 runbook(`docs/ops/qa-release-merge-lane-dev-recovery.md`) |
| S-M3 | main 후보·production 상태 표시 | S-M2 운영 중. 병합 호출 없음 |

되돌림: develop 레인 스위치를 끄는 revision을 기록하거나(본 앱이 다음 소비부터 거절), 서비스 활성화 변수를 끄거나, kill switch
변수에 값을 넣습니다(서비스가 그 자리에서 멈춤). 진행 중인 병합 시도는 GitHub 기록으로 확인될 때까지 latch로 남습니다. 이미
병합된 commit은 사람이 revert PR로 되돌립니다.

## 10. 값

"승인"은 이 문서의 승인으로 확정된 값이고, "제안값"은 적힌 기한 전에 이 문서의 개정으로 확정합니다.

| 값 | 내용 | 상태 |
|---|---|---|
| timeout | 문장 2,000 ms, 유휴 1,000 ms(DB가 강제, 문장마다·유휴 구간마다 다시 걸림). 트랜잭션당 최대는 그 트랜잭션의 **문장 수 A의 상한**으로 유도한 애플리케이션 값 `3A + 5`초입니다. 문장마다 2초, 유휴 구간마다 1초(실제 유휴 구간은 A − 1개이므로 이 식은 1초 여유를 더 둡니다), 시작·끝 왕복과 여유 5초. digest 제출 저장 A = 9 → 32초, 침묵 판단 읽기 A = 2 → 11초, 침묵 알림 기록 A ≤ 9 → 32초, 감시 실패 기록 A = 7 → 26초, **운영자 제어 기록 A = 8 → 29초**. 문장 수에는 감사 기록의 네 문장(잠금, 시각, 직전 항목, 삽입)을 넣으며, 무결성 키가 없으면 직전 항목을 읽지 않아 한 문장 적습니다. 침묵 감지 한 회차의 최악은 읽기·알림·감시 실패의 합 69초(11 + 32 + 26)이고, 제출 저장은 다른 route입니다. **Prisma interactive transaction의 timeout은 각 트랜잭션의 최대보다 5초 길게 명시하고**(기본 5초를 쓰지 않음), 상수 순서 `Prisma > transaction > statement > idle`을 test가 고정합니다. 감사 체인 잠금은 timeout을 거는 문장과 **별도의 다음 문장**으로 잡습니다(같은 문장 안의 `set_config`는 그 문장에 timeout을 걸지 못합니다). 문장 수가 바뀌면 이 값도 이 문서의 개정으로 바뀝니다. PostgreSQL 17에서만 있는 `transaction_timeout`은 그 서버가 지원할 때만 걸고, 16에서는 걸지 않습니다 | 승인 |
| digest | cron `0 21 * * *` UTC, hard timeout 15분, 침묵 기준 28시간, 본문 보존 90일, 재실행 권고 상한 2건·7일, issues 배열 40 / 30 / 30, CI 행은 job마다 창 안의 최신 실행 하나(상한 16) | 승인 |
| CI | PostgreSQL 17 전용 job 하나(17 경로의 시험용) | 승인 |
| Monitor | cron `*/30 * * * *`, 호출자 timeout 120초(route의 한 회차 예산 110초보다 김) | 승인(2026-10-03) |
| 병합 레인 | cron `*/10 * * * *` UTC, 서비스 hard timeout 10분, S-M2 진입에 필요한 S-M1 기간 3일(운영자 결정 2026-10-19, 이전 7일). **서비스가 부르는** 본 앱 트랜잭션은 셋이며 위 timeout 행의 식을 따릅니다. **지시 발급** A = 9 → 32초: timeout 설정, 감사 체인 잠금, 최신 revision·스위치·latch·열린 시도를 한 문장으로 읽기, 시도 행 삽입(레인당 하나는 DB 제약), 감사 네 문장, 마감 검사. **지시 소비** A = 12 → 41초: timeout 설정, 감사 체인 잠금, 지시 행을 잠그고 최신 revision·스위치·latch와 함께 한 문장으로 읽기, 엔지니어링 PR이면 DM 승인 재판정(엔지니어링 PR인지, DM 스위치, 아직 유효한 승인 — 세 문장), 소비하지 않은 행만 바꾸는 조건부 갱신, 감사 네 문장, 마감 검사. **결과 보고** A = 10 → 35초: timeout 설정, 감사 체인 잠금, 열린 시도만 바꾸는 조건부 갱신(최신 revision을 같은 문장에서 읽음), latch 기록, latch 알림 큐 행(한 문장), 감사 네 문장, 마감 검사. latch가 없는 경로는 문장이 더 적지만 **한도는 항상 A = 10으로 겁니다** — 같은 호출이 revision 불일치로 latch 경로가 될 수 있기 때문입니다. 결과 보고는 병합 결과, 배포 판정, 불명·미보고 시도의 PR 재조회 판정 세 종류이고 구성이 같습니다(8절 5항). merge commit SHA는 시도를 바꾸는 같은 조건부 갱신에서 기록합니다. **사람의 latch 해제**(Admin 행위) A = 9 → 32초: timeout 설정, 감사 체인 잠금, latch 행과 열린 시도를 한 문장으로 읽기, 사람이 고른 경우 보여 준 attempt id와 상태에 묶인 조건부 갱신으로 시도를 닫거나 옮기기(0행이면 트랜잭션을 되돌림), 사람 감사 네 문장, 그 감사 행을 가리키는 latch 해제 갱신(8절 5항). 시도를 건드리지 않는 경로는 문장이 하나 적지만 한도는 A = 9로 겁니다. 마감 검사는 없습니다(3절). **레인의 latch 해제**(서비스가 부름, 운영자 결정 2026-11-16) A = 9 → 32초: timeout 설정, 감사 체인 잠금, 최신 revision·latch·열린 시도·마지막 해제 뒤의 latch 사유와 그 시도를 한 문장으로 읽기, system 감사 네 문장, latch 해제 행 삽입, 마감 검사. 열린 시도가 없는 latch 회차에서만 부르므로 다른 호출과 한 회차에 겹치지 않습니다. 서비스 한 회차의 본 앱 호출은 **발급·소비·병합 결과 보고 셋(최악 108초 = 32 + 41 + 35)이거나, 열린 시도에 대한 결과 보고 하나(35초)**입니다. 둘을 한 회차에서 함께 하는 것은 8절 5항의 예외(배포됨으로 닫은 보고가 회차 시작 90초 안에 끝난 경우)뿐이고, 그때도 앞의 90초에 병합 경로의 최악을 더한 값이 hard timeout 안에 있습니다 | 승인(버전 4) |

## 11. 사람에게 남는 일

정책 승인과 병합, IaC apply, secret 설정과 회전 기록, GitHub App 발급(관측용과 실제용), 시험 브랜치 관측, ruleset 설정, latch 해제,
**main 병합**, 제외된 develop PR의 처리, 병합된 commit의 revert, dev 복구, 판정과 서명. 그 밖에 이 Agent가 사람에게 일을
만들지 않습니다.

## 부록 B. CI 개선안 (LLM 제안)

열차 서비스가 하루 한 번, develop 커밋의 check별 소요 시간과 CI 입장의 러너 부하 기록(이름과 숫자뿐, 로그와 diff는 보내지 않음)을
모델에 보내 대기 시간을 줄일 방안을 받아 Admin 개요에 보여 줍니다(`lib/qaReleaseCiAdvice.ts`). 제안 생성은 아무것도 자동으로
바꾸지 않으며 감사 이벤트가 아닙니다. 유료 호출이라 `QA_RELEASE_CI_ADVICE_ENABLED`가 `enabled`(또는 `true`)일 때만 돌고(기본 꺼짐), 열차의
Anthropic 키로 24시간에 최대 1회입니다. 호출 전에 시각을 먼저 기록하고 기록에 성공한 회차만 호출하므로, 어떤 실패도 호출을 되풀이하지 않습니다.

2026-11-13 운영자 요청: 개선안 목록에 완료·거절·AMUX 전송·작업문 복사를 제공합니다. 항목은 내용별 고정 ID와 처리 이력을
앱 DB에 보존하며, 새 회차가 이전 열린 항목이나 처리 결과를 덮어쓰지 않습니다. owner·ops가 최근 재인증 후 완료·거절할 수
있고, AMUX 전송은 owner만 기존 intake·전송/조회 스위치·고정 요청 ID를 거칩니다. 전송 예약과 상태 변경은 동일 트랜잭션의
사람 감사 기록으로 남습니다. 전송 결과가 불명이면 예약을 보존하고 동일 요청 ID로 조회합니다. 복사는 상태를 바꾸거나 외부로
전송하지 않습니다. CI 개선안은 Daily Agent의 작업 원천에 포함하지 않습니다.

## 부록 A. 이 Agent의 파일 (병합 레인의 제외 판정에 쓰는 경로 목록)

병합 레인은 아래 경로를 바꾸는 PR을 무인 병합하지 않습니다(8절 3항). 판정은 그 PR의 base에 있던 이 목록으로 합니다.
패턴에서 `**`는 디렉터리를 넘고, `*`는 한 경로 조각 안에서 맞추되 **패턴 끝의 `*`는 그 이름으로 시작하는 더 깊은 경로까지**
맞춥니다(`lib/qaRelease*`는 `lib/qaRelease` 디렉터리 아래 파일도 맞춤). 8절 3항의 `lib/adminAuth*`도 같습니다.
목록을 바꾸는 것은 이 정책 문서를 바꾸는 것이고, 정책 문서는 게이트 파일입니다. 2026-10-23 운영자 결정("최소한의 장치만")으로
이 Agent의 **서버 쪽 코드 전체**만 남깁니다: 병합과 열차, 운영자 제어와 그 Admin API, 서비스 진입점과 그 runner, 비밀값을 실어
보내는 목적지 허용 목록, 감사 기록 store와 그 비밀값 검사·정규화, GitHub ruleset 생성, 운영자 merge train script, IaC. 이 파일들은
비밀값이나 감사 기록, GitHub 설정처럼 revert로 되돌릴 수 없는 것에 닿거나 레인 자신을 통제합니다(독립 검토 두 차례 반영).
**QA 화면 컴포넌트, Admin 문구, 테스트는 레인이 병합합니다.**

```
lib/qaRelease*
lib/agentDigest*
lib/agentPolicyApproval*
lib/prCiAutoFixGuardCore.ts
app/api/internal/agents/qa-release/**
app/api/admin/agent-digests/qa-release/**
scripts/merge-train*
scripts/qa-release-*
.railway/**
```

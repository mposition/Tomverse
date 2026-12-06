# 제품·리서치 Agent 운영

정책: `docs/policy/product-research-agent.md`. 이 문서는 **운영자가 하는 일만**
적습니다. 판정·보존·침묵 검사는 앱이 하고, 여기 있는 어떤 단계도 그것을
대신하지 않습니다.

**정책이 아직 미승인입니다.** 아래 어떤 단계도 승인 전에는 실행하지 않습니다.
승인 판정은 정책 문서 머리의 7단계입니다.

## 무엇이 있는가

| 서비스 | project | 환경 | 진입점 | 일정 | 강제 종료 |
|---|---|---|---|---|---|
| Product Research Observation | Tomverse Agents | production·staging | `npm run agent:product-research-observation` | 매일 21:30 UTC | 15분 |
| Product Research Probe | Tomverse Agents | production·staging·dev | 같은 script `--probe` | 없음(손으로 실행) | 15분 |

- 두 서비스는 **별도 Railway project**(`Tomverse Agents`)에 있습니다. reference
  변수는 자기 project 안에서만 해석되므로, DB 서비스와 공유 변수가 없는 project는
  `${{ Postgres.DATABASE_URL }}`가 가리킬 대상 자체가 없습니다.
- 그 project의 IaC 파일은 `.railway/agents-railway.ts`이고 **partial을 export하지
  않습니다.** 즉 project 전체를 소유하므로, 누가 손으로 DB 서비스를 추가하면
  다음 apply가 지웁니다. 그것이 이 분리의 요점입니다.
- 기존 `Tomverse` project의 cron은 `.railway/railway.ts`가 named partial로
  소유합니다. **두 파일을 섞지 않습니다** — `railway:iac:*` script는 공유
  project를, `railway:agents:*`는 Agent project를 대상으로 합니다.
- **probe는 환경마다 하나씩 있습니다.** 그것이 재는 것은 *이미지*이고 환경마다
  이미지를 따로 빌드하므로, 한 환경의 측정은 다른 환경에 대해 아무 말도 하지
  않습니다. production에 없던 동안 production 이미지는 아무도 잴 수 없는 유일한
  이미지였고, 그 답이 필요한 단계가 P2입니다(정책 §9의 첫 조건이 production
  실행입니다). 거기서 알게 되면 측정이 아니라 단계 보류가 됩니다.
- probe에는 제출 URL과 제출 secret이 **없습니다.** 이미지가 무엇을 할 수 있는지
  재는 데에는 행을 쓸 권한이 필요하지 않습니다.

## 스위치는 둘이고 둘 다 기본 꺼짐입니다

| 스위치 | 어디 | 무엇을 막는가 |
|---|---|---|
| `PRODUCT_RESEARCH_AGENT_ENABLED` | Agent project의 서비스 변수 | unset이면 clone·GitHub 조회·제출을 하지 않고 exit 0 |
| `PRODUCT_RESEARCH_AGENT_ENABLED` | 본 앱 환경변수 | unset이면 제출 route는 404, Admin 섹션은 꺼짐 안내 |

**꺼짐은 unset 또는 빈 문자열뿐입니다.** 값이 있으면 `false`든 `0`이든 켜짐입니다 —
끄려면 변수를 **지웁니다**. 스위치가 답하는 질문은 "운영자가 설정했는가"이고,
그 단어의 뜻을 해석하기 시작하면 아무도 읽을 수 없는 스위치가 됩니다.

**전체 정지는 둘 다 지우는 것입니다.** 자동 정지 트리거는 없고, 해제는 운영자가
변수를 다시 설정하는 것뿐입니다.

앱 스위치를 처음 켠 시각은 `AppSetting`의 `productResearch.enabledSince`에
maintenance가 **한 번** 기록합니다. 손으로 지우지 마십시오 — 그 값이 없으면
"한 번도 성공하지 못한 Agent"를 경보할 기준 시각이 사라집니다.

## 처음 켤 때 (운영자)

정책 승인 뒤, 이 순서대로 합니다. 각 단계는 앞 단계 없이는 의미가 없습니다.

### 1. migration 적용 (본 앱)

`prisma/migrations/20261002150000_product_research_observation`. 행을 하나도
만들지 않고 아무것도 켜지 않습니다. 평소 릴리스 경로로 적용합니다.

### 2. Agent project 만들기 (Railway 대시보드)

프로젝트 이름은 `Tomverse Agents`, 환경은 `production`과 `staging`.
**DB 서비스를 만들지 말고, 공유 변수를 하나도 만들지 마십시오.**

### 3. 토큰과 secret 발급

- **GitHub 읽기 토큰**: 이 저장소 하나만 대상으로 하는 fine-grained token,
  권한은 Issues: read 하나. 다른 권한이 붙어 있으면 발급을 다시 합니다.
  **이 토큰은 clone에 쓰이지 않습니다.** 대상 저장소가 공개이므로 clone은 익명
  fetch이고, 토큰이 있는 이유는 접근이 아니라 REST rate limit입니다(익명 60회/시간,
  인증 5,000회/시간). clone이 실패할 때 Contents 권한을 붙이는 것은 답이 아닙니다 —
  `RAILPACK_DEPLOY_APT_PACKAGES`를 먼저 보십시오.
- **제출 secret**: 32자 이상, 환경별로 **서로 다른 값**. 본 앱과 Agent 서비스
  양쪽에 같은 값을 넣습니다(환경 안에서만 같습니다).

### 4. 변수 설정 (Railway 대시보드)

IaC는 값을 만들지 않고 **보존만** 합니다. apply 전에 대시보드에서 아래 이름만
설정하십시오. 목록 밖의 이름은 다음 apply가 지웁니다.

- Product Research Observation: `PRODUCT_RESEARCH_AGENT_ENABLED`,
  `PRODUCT_RESEARCH_INGEST_URL`, `PRODUCT_RESEARCH_INGEST_SECRET`,
  `PRODUCT_RESEARCH_GITHUB_READ_TOKEN`, `RAILPACK_DEPLOY_APT_PACKAGES`
- Product Research Probe: `PRODUCT_RESEARCH_AGENT_ENABLED`,
  `PRODUCT_RESEARCH_GITHUB_READ_TOKEN`, `RAILPACK_DEPLOY_APT_PACKAGES`

`RAILPACK_DEPLOY_APT_PACKAGES`에는 `git`을 넣습니다. **배포 이미지에는 git이
없습니다.** 이 변수가 없으면 clone 단계에서 실패합니다.

실행 서비스의 변수는 이것이 전부입니다. 서비스는 시작할 때 자기 환경의 변수
**이름**을 검사하고, 목록 밖의 이름이 하나라도 있으면 아무 일도 하지 않고
종료합니다(값은 출력하지 않습니다).

### 5. S0 — 이미지가 무엇을 할 수 있는지 재기

Product Research Probe를 **손으로 실행**합니다. 출력에 적힙니다.

**환경마다 따로 재야 합니다.** probe가 말하는 것은 그 환경의 이미지이고 환경마다
이미지를 따로 빌드하므로, staging에서 잰 값은 production에 대해 아무 말도 하지
않습니다. S0은 staging에서 하지만, **P2 전에는 production에서도 한 번 돌립니다** —
정책 §9의 P2 첫 조건이 production 실행이고, git 없는 이미지는 그 실행을
`clone_failed`로 끝냅니다.

```
git available: true|false
git version: …
partial clone supported: true|false
node version: …
slot this run would answer for: …
```

**S0은 넷을 측정하고 넷 다 통과해야 합니다**(정책 §9).

| # | 측정 | 어디서 보는가 | 통과 못 하면 |
|---|---|---|---|
| 1 | git 사용 가능·버전 2.19 이상 | probe 출력 | 멈춤. 4번의 apt 변수를 확인하고 다시 재십시오 |
| 2 | partial clone 결과의 byte 동치 | 저장소의 `tests/issueBacklogPartialClone.test.mjs` | 멈춤 |
| 3 | 읽기 토큰이 대상 저장소 하나·Issues: read 하나 | GitHub 토큰 설정 화면 | 멈춤. 토큰을 다시 발급합니다 |
| 4 | Agent project에 DB 서비스 0개·공유 변수 0개 | Railway project 화면 | 멈춤 |

**앞의 둘만 보고 넘어가지 마십시오.** 3번과 4번이 어긋난 채로도 probe는 통과를 출력합니다 — probe가 보는 것은
이미지이고, 토큰 권한과 project 경계는 화면에서 사람이 보는 것입니다.

probe가 답하는 것은 1번뿐입니다 — "이 이미지에서 clone이 되는가".

### 6. apply

로컬 PC의 PowerShell, 이 저장소 clone 폴더 안. Node 22와 `npm run
railway:iac:install`이 끝나 있어야 하고, Railway CLI 로그인이 필요합니다.
production 자격증명은 필요하지 않습니다 — Railway 계정 권한만 씁니다.

읽기 전용으로 먼저 봅니다. **무엇이 지워지는지 반드시 확인하십시오.**

```bash
npm run railway:agents:use-staging && npm run railway:agents:plan
```

계획이 의도와 같으면 적용합니다. 쓰는 명령이며, 되돌리는 방법은 대시보드에서
서비스를 되살리는 것이 아니라 **IaC 파일을 고쳐 다시 apply하는 것**입니다.

```bash
npm run railway:agents:apply
```

production도 같은 순서입니다(`railway:agents:use-production`).

### 6a. region은 apply가 고치지 못합니다

서비스의 region은 `.railway/agent-runners.ts`의 `AGENT_RAILWAY_REGION`에 적혀
있고 승인된 정책의 APP 8 기록과 같아야 합니다. 그런데 **Railway CLI는 이미
존재하는 서비스의 region을 diff하지 않습니다.** 2026-10-03에 확인했습니다 —
`railway config plan --json`의 `desiredGraph`는
`{"asia-southeast1-eqsg3a":{"numReplicas":1}}`, `currentGraph`는
`{"sfo":{"numReplicas":1}}`인데 `changeSet.changes`가 비어 있고 출력은
`Your Railway configuration is already up to date.`였습니다.

두 가지를 뜻합니다.

- **잘못 만들어진 region은 대시보드에서 고칩니다.** apply로는 안 됩니다.
- **apply가 대시보드 설정을 되돌리지도 않습니다.** 관리되지 않는 필드이기
  때문입니다. 그래서 고친 뒤 다시 apply해도 안전합니다.

**생성 시점에는 선언이 반영되고, 그 뒤로는 반영되지 않습니다.** 2026-10-03에
양쪽을 다 봤습니다 — region을 선언하기 전에 만들어진 staging 두 서비스는
Railway 기본값 `sfo`로 생겼고 apply로 고칠 수 없었으며, 선언을 넣은 뒤 만들어진
production 서비스는 처음부터 `asia-southeast1-eqsg3a`였습니다.

그래서 순서가 전부입니다. **region은 그 project에 처음 apply하기 전에
`AGENT_RAILWAY_REGION`에 적혀 있어야 합니다.** 늦으면 손으로 고치는 수밖에
없고, 그 수정은 서비스마다 환경마다 따로 해야 합니다.

apply 뒤에는 **반드시 region을 확인하십시오.** 대시보드의 각 서비스 →
Settings → Regions, 또는 아래 읽기 전용 조회로 봅니다.

```bash
railway status --json
```

맞지 않으면 각 서비스의 Settings에서 `asia-southeast1-eqsg3a`로 바꾸고
재배포합니다.

### 7. 스위치 켜기

staging의 앱 스위치 → staging의 서비스 스위치 순서로 켭니다. 반대로 하면 서비스가
제출할 곳이 404입니다.

## 매일 보는 곳

Admin Console → Operations → **Product research** (`/admin/product-research`). 개선 제안, 실행과 비용, 이슈 관찰 기록 세 탭이고, 관측 기록은 세 번째 탭입니다. 예전 주소 `/admin/engineering-agent?tab=product-research`는 이 화면으로 redirect됩니다.

**관측 섹션에는 버튼이 없습니다.** 이 Agent는 아무것도 제안하지 않으므로 승인할
것도 거절할 것도 없습니다. 보이는 것은 예정 회차 목록(행이 없는 회차 포함), 가장
최근 기록 회차의 행들, 그리고 두 단계 창의 계산값입니다.

**창 계산값은 보고입니다.** 단계 전환은 운영자가 서명하고, 화면은 어떤 단계도
옮기지 않습니다.

표 머리의 문장은 정책이 고정한 것입니다. 이 표는 추천이 아니고, `open_work`는
"완료 신호 없음"이며 미완료 증거가 아닙니다.

## 상태를 어떻게 읽는가

| 화면이 말하는 것 | 뜻 | 할 일 |
|---|---|---|
| 꺼져 있음 | 앱 스위치 unset | 없음. 운영자가 고른 상태입니다 |
| 처음 켜진 시각 기록 중 | 기준 시각이 아직 없음 | 이 탭을 한 번 열면 적힙니다. 새로 고쳐도 남아 있으면 **이상 상태**입니다 -- 아래 |
| 기록된 회차 없음 | 켠 지 26시간 안이고 성공 없음 | 기다립니다 |
| `…시간 동안 기록된 회차 없음` | 26시간 이상 침묵 | 아래 분기 |
| 마지막 기록 회차 … | 정상 | 없음 |

### "처음 켜진 시각 기록 중"이 남아 있으면

기준 시각(`enabledSince`, `AppSetting`의 `productResearch.enabledSince`)은 **침묵
경보가 재기 시작하는 지점**이고, 행을 쓰는 것과는 다른 장치입니다. 둘을 섞지
않습니다 -- 기준 시각이 없어도 21:30 회차는 평소대로 행을 남깁니다.

**이 탭을 여는 것 자체가 기준 시각을 적습니다.** 스위치가 켜져 있으면
`readProductResearchConsole()`이 `readProductResearchEnabledSince(now)`를 부르고,
행이 없으면 그때 만듭니다. maintenance 통과(`Maintenance Cron`, 매일 03:00 UTC)도
같은 함수를 쓰므로, 먼저 일어난 쪽이 적습니다.

그래서 **한 번 열고 새로 고친 뒤에도 이 문구가 남아 있으면 기다릴 상태가
아닙니다.** 원인은 둘이고, 함수가 둘 다 `null`로 돌려주므로 화면만 보고는
구분되지 않습니다. `AppSetting`에서 `productResearch.enabledSince` 행을 찾아
가릅니다.

- **행이 있다** — 저장된 값이 시간으로 읽히지 않습니다. 함수는 그 행을 고치지
  않고 `null`을 돌려주므로, 사람이 그 값을 보고 정해야 합니다.
- **행이 없다** — 생성이 계속 실패하고 있습니다. 함수는 `create()`의 오류를
  모두 삼키고 재조회도 비어 있으면 `null`을 돌려주므로, 읽기는 되는데 INSERT가
  안 되는 상태(권한, DB 쓰기)가 이 문구로만 나타납니다. 앱 로그를 보십시오.

둘 중 어느 쪽이든 cron을 기다리는 것으로 안내하면 그 상태를 놓칩니다.

15분은 runner의 강제 종료 시간이고 이것과 무관합니다.

침묵 경보(`PRODUCT_RESEARCH_OBSERVATION_SILENT`)의 `measuredFrom`을 봅니다.

- `enabled_since` — **한 번도 성공한 적이 없습니다.** 서비스 스위치, 제출 secret,
  읽기 토큰, apt 변수 중 하나입니다. probe를 먼저 돌리십시오.
- `last_success` — 되던 것이 멈췄습니다. Railway cron은 실행 중인 회차가 있으면
  다음 회차를 건너뛰고 멈춘 회차를 죽이지 않으므로, **멈춘 실행 하나가 이후 모든
  실행을 막습니다.** Agent 서비스의 마지막 배포 로그를 보십시오. 15분 강제 종료가
  걸려 있으므로 24시간 이상 살아 있는 실행은 있을 수 없고, 그렇다면 cron 자체가
  뜨지 않은 것입니다.

**행이 둘 이상인 회차**가 보이면 정합성 이상입니다. DB의 unique 제약이 그것을
막으므로 정상 경로로는 생길 수 없고, 생겼다면 제약이 없는 경로가 생겼다는
뜻입니다. 그 창은 단계 판정에 쓰지 않습니다.

## 실패한 회차의 단계가 가리키는 것

회차는 성공이거나 실패이고, **실패한 회차도 행을 남깁니다.** 그래야 "오늘은
실패했다"와 "아무도 돌리지 않았다"가 구분됩니다. 실패한 행은 내용을 담지 않고
단계 하나만 담습니다 — 절반만 관측한 것을 저장하는 것이 이 모양이 막는 결함입니다.

| 단계 | 어디서 멈췄는가 | 먼저 볼 것 |
|---|---|---|
| `clone_failed` | 저장소를 clone하지 못함 | 이미지에 `git`이 있는지(probe), `RAILPACK_DEPLOY_APT_PACKAGES` |
| `release_branch_unavailable` | clone은 됐지만 `develop`·`main` tip을 읽지 못함 | 저장소의 branch 이름. partial clone이 약속한 만큼 가져오지 못한 경우입니다 |
| `issue_fetch_failed` | 이슈 목록 조회 | 읽기 토큰의 만료·권한(Issues read), GitHub 상태. 토큰 값은 로그에 없습니다 |
| `issue_input_too_large` | 조회는 됐지만 이 회차가 들 수 있는 바이트를 넘음 | 열린 이슈의 본문 총량. 상한을 올리는 것은 정책 변경입니다 |
| `row_count_exceeded` | 열린 이슈가 행 상한보다 많음 | 같습니다. 잘라서 저장하지 않습니다 |
| `issue_backlog_failed` | `report:issue-backlog` 자식 프로세스가 비정상 종료 | 배포 로그의 그 줄. 대개 `lib/modelPricing.ts` 해석이 실제 module과 어긋난 경우입니다 |
| `schema_invalid` | report가 이 표가 모르는 모양을 냄 | report와 payload builder 중 한쪽만 바뀐 것입니다. 코드 변경입니다 |
| `set_mismatch`·`count_mismatch` | 같은 이슈 번호가 둘, 또는 재계산한 수가 다름 | 코드 변경입니다 |
| `timeout` | 자식 프로세스가 자기 deadline에 죽었거나, 회차 전체가 준비 시한(14분)을 넘김 | 배포 로그가 어느 쪽인지 말합니다. 자식이면 clone 시간을 S0 측정값과 비교하고, 준비 시한이면 `preparation deadline reached`가 찍혀 있습니다 |

**멈춘 회차는 멈춘 채로 두지 않습니다.** 자식 프로세스는 자기 deadline에
`SIGTERM`을 받고, 5초 안에 나가지 않으면 `SIGKILL`을 받습니다. 그 kill은 프로세스
**그룹**에 가므로 `git clone`이 띄운 `git-remote-https`도 함께 끝납니다. 15분 강제
종료와 14분 준비 시한도 각각 살아 있는 자식을 먼저 끝낸 뒤 진행하며, 준비 시한은
`timeout` 행을 제출합니다 — 멈춘 회차가 침묵으로 보이면 Railway cron이 이후 회차를
건너뛰는 것과 구분되지 않기 때문입니다.

**재시도하지 않습니다.** 같은 회차에 두 번째 답을 보내는 것이 한 회차가 서로 다른
두 답을 갖는 경로이고, 서비스의 restart policy가 `NEVER`인 이유입니다. 실패한
회차는 실패로 남고, 원인을 고친 다음 회차가 답합니다.

**제출이 끝났는지 모르는 경우**가 하나 있습니다. 배포 로그에 `submission: the
submission did not complete`가 있으면 요청이 route에 닿았는지 알 수 없습니다. 그
회차에 행이 있는지 Admin 화면에서 확인하고, 없으면 그 회차는 침묵입니다 — 손으로
제출하지 않습니다.

## 하지 않는 일

- **행을 손으로 고치지 않습니다.** DB가 update를 거절합니다. 고칠 것이 없습니다 —
  회차의 답은 그 실행이 본 것이고, 나중의 편집은 어떤 실행도 관측하지 않은 내용을
  저장된 행이 말하게 만듭니다.
- **보존 기간 전에 지우지 않습니다.** DB가 거절합니다. 최신 행 예외도 없습니다.
- **실패한 회차를 성공으로 다시 제출하지 않습니다.** 같은 회차에는 행이 하나뿐이고,
  이미 답이 있는 회차의 재제출은 409입니다.
- **GitHub에 아무것도 쓰지 않습니다.** 이슈·label·comment·PR·check 전부. 토큰은
  읽기 전용이고, 쓰기 권한이 붙은 토큰을 넣으면 그 자체가 정책 위반입니다.

## 개선 탐색 Chromium sandbox (정책 §12)

Railway 호스트 일부는 Chromium sandbox를 거부합니다
(`product_research_scout_browser_launch_failed`의 `source`·`fatal`). 그때 walker는 sandbox 없이 한 번 더 띄우고
`product_research_scout_browser_unsandboxed`와 실행 줄의 `sandbox: off`를 남깁니다(정책 §12). 재시도를 끄려면 walker에
`PRODUCT_RESEARCH_SCOUT_SANDBOX_FALLBACK=off`를 넣습니다.

## Scout 테스트 계정 켜기 (정책 §14)

owner가 합니다. dev에서 먼저 확인합니다.

walker는 page origin과 `PRODUCT_RESEARCH_SCOUT_INGEST_URL`의 origin이 같을 때만 앱이 발급한 session을 씁니다. 기본 page origin은 production이므로, **dev나 Test에서는 아래 "Scout로 dev·Test 화면 보기"를 먼저 끝냅니다.** 순서가 바뀌면 `origin_mismatch`로 로그인을 건너뛰고 그날의 허가만 소모됩니다. production에서는 이 단계가 필요 없습니다. Railway 변수는 그 뒤의 배포부터 적용되므로, 변수를 바꾼 서비스는 Deploy한 다음 진행합니다.

1. **[브라우저 — 쓰기]** 그 환경의 사이트에서 관리자가 아닌 새 계정을 일반 가입 절차로 만들고, 필요한 만큼 크레딧을 넣습니다. 이미지까지 보려면 Pro 또는 Max여야 합니다.
2. **[Railway 대시보드 — Tomverse 프로젝트, 그 환경의 앱]** `PRODUCT_RESEARCH_SCOUT_TEST_ACCOUNT_EMAIL`에 그 주소를 넣습니다. 이 단계부터 로그인 화면을 봅니다.
3. **[Admin › 제품 리서치 › 실행과 비용]** 실제 생성 하루 횟수를 정합니다(0이면 생성 없음, 한 번 실행에 5. 아래 "첨부 요청·모델이 정한 요청"을 켜면 그만큼 더). 모델 호출 상한은 약 39회로 올립니다.
4. **[Railway 대시보드 — Agents 프로젝트, Scout 서비스]** Run now 후 실행 줄의 `signedInPages`와 `generated`를 읽습니다.

끄기: 2의 변수를 지우면 다음 실행부터 로그인하지 않습니다. 이미 받은 session은 발급 후 1시간에 끝납니다.

## Scout로 dev·Test 화면 보기 (정책 §12)

**[Railway 대시보드 — Agents 프로젝트, 그 환경의 Scout 서비스]** `PRODUCT_RESEARCH_SCOUT_PAGE_ORIGIN`에 `https://dev.tomverse.app`이나
`https://staging.tomverse.app`을 넣고, Cloudflare Zero Trust에서 만든 서비스 토큰을 `PRODUCT_RESEARCH_SCOUT_ACCESS_CLIENT_ID`와
`PRODUCT_RESEARCH_SCOUT_ACCESS_CLIENT_SECRET`에 넣습니다. Access 앱에 그 토큰을 허용하는 Service Auth 정책이 있어야 합니다. 토큰이 없으면 walker는
`product_research_scout_misconfigured`(`access_token`)로 시작하지 않습니다. 비밀값은 대화에 붙이지 않습니다.

## Scout walker (정책 §10, §13)

`Product Research Scout`는 매일 18:00 UTC(04:00 AEST)에 도는 cron입니다. production 공개 page 20개, 생성 파일 4종,
카탈로그를 모아 그 환경 앱의 `/api/internal/product-research/scout`로 하나씩 보내고, **앱이 모델을 부릅니다.** walker에는
모델 키도 DB 자격증명도 없습니다. 이미지는 `docker/product-research-scout.Dockerfile`입니다.

### 켜는 순서 (운영자)

1. **앱 변수**(그 환경의 Tomverse 서비스): `PRODUCT_RESEARCH_SCOUT_ENABLED`(아무 값),
   `PRODUCT_RESEARCH_SCOUT_INGEST_SECRET`(32자 이상, 새로 만든 값). 꺼져 있으면 route는 404입니다.
2. **walker 서비스**(Tomverse Agents의 그 환경: dev는 `develop`, production은 `main`에서 빌드): IaC apply로 만들지 대시보드에서 만들지는 운영자가 정합니다
   (`docs/ops/dev-test-lanes.md`는 서비스 생성이 보이는 plan을 apply하지 말라고 적습니다). 대시보드라면 아래를 모두 맞춥니다.

   | 설정 | 값 |
   |---|---|
   | 환경 | Tomverse Agents → **dev** 또는 **production** |
   | 이름 | `Product Research Scout` |
   | Source | GitHub `mposition/Tomverse`, branch `develop`(dev) 또는 `main`(production), Root directory 비움 |
   | Build → Builder | **Dockerfile**, 경로 `docker/product-research-scout.Dockerfile`(앞에 `/` 없이) |
   | Deploy → Start command | `npm run agent:product-research-scout` |
   | Deploy → Cron schedule | `0 * * * *` (매시; 18:00 UTC만 전체 실행, 나머지는 배포 점검, 14:00 UTC는 배포 점검 뒤 전날 실패 정산 검토) |
   | Deploy → Restart policy | **Never** |
   | Region | `asia-southeast1-eqsg3a`, replica 1 |
   | Networking | 공개 domain을 만들지 않음 |
   | Build → Watch paths | `docker/product-research-scout.Dockerfile`, `scripts/agents/product-research-scout.mjs`, `scripts/report-product-consistency-core.mjs`, `lib/productResearchScout*`, `lib/generatedArtifact*`, `package-lock.json` |
   | Variables | `PRODUCT_RESEARCH_SCOUT_ENABLED`, `PRODUCT_RESEARCH_SCOUT_INGEST_URL`(그 환경 앱의 `https://…/api/internal/product-research/scout`), `PRODUCT_RESEARCH_SCOUT_INGEST_SECRET`(1과 같은 값). 선택으로 `PRODUCT_RESEARCH_SCOUT_SANDBOX_FALLBACK`(`off`면 sandbox 없는 재시도를 끔). 이 넷 말고는 없음 |

3. **Admin에서 모델과 하루 상한**: Admin › 제품 리서치 › 실행과 비용의 "모델과 하루 상한"에서 이미지를 읽는
   모델을 고르고 하루 호출 수를 정합니다(owner, 최근 로그인). 하루 약 25회면 한 번 실행을 다 판정합니다. 0이면 비용이 들지
   않고, 모델이 없으면 walker는 돌아도 판정하지 않습니다.

실행 결과는 walker 로그의 마지막 줄 `product_research_scout_run`(보낸 수, 저장한 제안 수, `model_off`·상한 도달·거절·실패
수)과 Admin의 오늘 사용량에서 봅니다. 한 실행은 45분에 강제로 끝나고, 결과를 모르는 전송은 다시 보내지 않습니다.

## Scout 이슈 정리 켜기 (정책 §10)

기본 꺼짐입니다. 켜면 walker의 마지막 단계가 `/api/internal/product-research/scout/issues`를 부르고, 앱이 최신 관측 행의
열린 이슈마다 "닫기 / 진행 / 대기" 제안을 하나씩 만듭니다(Admin › 제품 리서치 › 개선 제안, 대상 "이슈 #번호").

1. **[Railway 대시보드 — Tomverse 프로젝트, 그 환경의 앱]** `PRODUCT_RESEARCH_SCOUT_ISSUE_TRIAGE_ENABLED`에 아무 값을 넣습니다.
   walker 변수는 바꾸지 않습니다. 없으면 route는 404이고 walker는 이 단계를 조용히 건너뜁니다.
2. 비용은 하루 모델 호출 1회(텍스트만, 출력 상한 6,000 token)이고 Admin의 같은 하루 호출 상한에서 차감됩니다. 상한이
   이미 빠듯하면 1을 올립니다(owner).

같은 이슈에 열린 제안이 있거나 14일 안에 제안이 있었으면 다시 묻지 않고, 물을 이슈가 없거나 48시간 안의 성공 관측이
없으면 호출하지 않습니다. 끄려면 변수를 지웁니다.

## 전날 실패 정산 검토 (매일 00:00 브리즈번)

별도 스위치가 없습니다. Scout 스위치(`PRODUCT_RESEARCH_SCOUT_ENABLED`)·secret·선택 모델이 켜져 있으면, 매시 walker 중
14:00 UTC(00:00 브리즈번) 회차가 그 시각의 배포 점검 뒤 마지막으로 `/api/internal/product-research/scout/settlement-failures`를 부릅니다(운영자 결정
2026-12-06). 앱은 전날 브리즈번 하루에 정산되거나 재정산된(예약 시각이 아니라 끝난 시각 기준) 크레딧 예약(`ChatCreditReservation`: Chat·음성·외부 API·검토, source로 구분) 중 Refunded, outcome `failed`·`empty`, 또는 재정산된 것을 읽기만 하고
(사용자가 멈춘 `cancelled`는 제외) 원인별로 묶습니다: source, outcome·status, 저장된 사유 코드, 마지막 실패 routing attempt의
`failureLayer/errorClass`. 공급자 비용은 사용자 정산에 쓰인 시도만이 아니라 모든 시도의 비용 원장(`ChatAttemptUsage`와 조정분)으로 합산하고, 그중 공급자 사용량 없이 추정으로 매겨진 비용이 있는 그룹이 맨 앞이며, 하루에 우선순위 상위 5개 그룹만 모델에 보입니다(나머지는 개수만). 판정은 정산 검토 전용 시스템 프롬프트로 합니다. 모델과 저장되는 제안에는 집계만 갑니다. 제안은 공개되는 idea·PR이 되므로 trace id·사용자 id·이메일·대화 내용은 넣지 않고, 모델이 쓴 UUID·cuid도 가립니다(정책 trace-feedback-automation §8a). 공급자가 직접 알린 비용(`provider_response_cost`)과 나중에 실제값으로 조정된 비용은 추정으로 세지 않습니다.

모델 호출은 브리즈번 날짜마다 1회이고 Scout의 같은 하루 호출 상한에서 차감됩니다(실패가 없으면 호출하지 않습니다). 결과는 대상
`settlement.failures`의 개선 제안으로 저장되고, 09:00 브리즈번의 일일 제품 에이전트가 다른 Scout 제안처럼 가져가 draft
PR을 엽니다. 이 단계는 예약을 고치거나 환불하지 않습니다. 끄려면 Scout 스위치를 끕니다.

## Scout 첨부 요청·모델이 정한 요청 켜기 (정책 §14)

모두 기본 꺼짐이고, 테스트 계정(위 "Scout 테스트 계정 켜기")이 켜져 있어야 의미가 있습니다. 테스트 계정 크레딧과 모델 호출을
쓰므로 owner가 켭니다. walker 변수는 바꾸지 않습니다.

- **첨부 요청**(`generated.attachment-pdf`): walker가 그린 예시 이미지 두 장(막대 차트 PNG, 카페 영수증 JPEG)을 새 대화
  초안에 첨부하고 "두 이미지를 하나의 PDF로" 요청합니다. 하루 생성 1회와 판정 호출 1회가 더 듭니다.
- **같은 대화에서 첨부 두 번**(`generated.attachment-follow-up`): 같은 요청을 보낸 뒤 같은 대화에 새 이미지 두 장을 붙여 다시
  요청합니다(유료 턴 2번). 하루 생성 1회와 판정 호출 1회가 더 듭니다.
- **모델이 정한 요청**(`generated.explore`): 앱이 Scout 모델에게 실제 사용자가 할 법한 요청 하나를 받아(텍스트 호출 1회, 출력
  상한 1,000 token) walker가 그대로 보냅니다. 첨부가 필요하면 위 두 이미지와 예시 CSV 중에서 고릅니다. 하루 생성 1회와 모델 호출 2회
  (요청 작성, 판정)가 더 듭니다.

1. **[Railway 대시보드 — Tomverse 프로젝트, 그 환경의 앱]** 첨부 요청은 `PRODUCT_RESEARCH_SCOUT_ATTACHMENT_TASK_ENABLED`,
   같은 대화에서 첨부 두 번은 `PRODUCT_RESEARCH_SCOUT_ATTACHMENT_FOLLOW_UP_TASK_ENABLED`,
   모델이 정한 요청은 `PRODUCT_RESEARCH_SCOUT_EXPLORE_TASK_ENABLED`에 아무 값을 넣고 Deploy합니다.
2. **[Admin › 제품 리서치 › 실행과 비용]** 생성 허가는 고정 5종 다음 순서로 나가므로 실제 생성 하루 횟수를 켠 수만큼 올립니다(셋 다면 8).
   올리지 않으면 스위치가 켜져 있어도 허가가 없어 생성하지 않습니다. 모델 호출 상한도 켠 만큼(첨부 요청 1, 첨부 두 번 1, 모델이 정한 요청 2) 올립니다.
3. 다음 실행의 `product_research_scout_run`에서 `generated`가 늘었는지 보고, Admin › 개선 제안에서 대상
   "실제 생성 · 첨부 이미지를 PDF로", "실제 생성 · 같은 대화에서 첨부 이미지 PDF 두 번", "실제 생성 · 모델이 정한 요청"을 봅니다.

끄려면 1의 변수를 지웁니다. 다음 실행부터 그 허가를 내주지 않습니다.

## 가져온 대화의 최종 결정·예외 평가

배포 및 운영 활성화 후 기존 Product Research Scout가 매일 18:00 UTC(브리즈번 04:00)에 8개 제품 언어를 한 번씩 평가합니다. 앱 서비스의 `PRODUCT_RESEARCH_SCOUT_MEMORY_ENABLED=1`과 기존 Scout 스위치·인증·선택 모델·호출 여유분이 모두 필요합니다. 새 cron, 사용자 계정이나 별도 API 키는 필요하지 않습니다. 기본은 꺼짐입니다.

Admin → Product research → 개선 제안에서 언어별 브리즈번 측정 시각·모델·시나리오·결과를 확인하고 가져온 대화 권장안만 필터링합니다. 누락은 원문 발췌에 최종 결정이 없었다는 뜻입니다. 미측정은 성공이 아닙니다. 제안의 실제/기대 결과를 비교한 뒤 기존 권한으로 해제·완료·AMUX 전송을 선택합니다. 미반영 시 제안 상태로 남습니다.

Scout 전체 호출 상한을 공유합니다. 이 단계는 최대 8회 측정 + 1회 종합을 쓸 수 있으므로 다른 리서치 항목까지 처리할 호출 여유를 확인하세요. 상한은 자동 변경되지 않습니다. 언어 순서를 매일 순환하며 한도에 이르면 멈춥니다. 같은 UTC 날짜의 불명확·실패 호출은 재시도하지 않고 다음 날 새로 측정합니다. 중단하려면 메모리 전용 스위치를 끕니다.

### 8개 언어의 근거 검색 방식 비교

Admin → Product research → 개선 제안에서 **기록된 비교 실험**은 합성 사례 32개로 얻은 실제 답변 96개를 보여줍니다. **일일 Scout · 최근 7일**은 선택 모델·언어·원문이 같은 세 응답이 모두 완료된 날만 비교합니다. 언어별 완료 사례 수와 개별 응답 수로 부분 실행을 구별할 수 있습니다. 선택 모델의 최근 측정이 없으면 마지막으로 측정한 모델명을 표시합니다.

배포 후 앱에 기존 Scout·메모리 스위치와 `PRODUCT_RESEARCH_SCOUT_MEMORY_COMPARISON_ENABLED=1`을 설정하면 기존 일일 워커가 언어별 한 사례를 측정합니다. 네 시나리오는 4일에 걸쳐 순환합니다. 앱은 `PRODUCT_RESEARCH_SCOUT_COHERE_API_KEY` 또는 웹서비스의 `COHERE_API_KEY`를 사용해 고정된 Cohere Rerank API에 합성 원문과 질의만 보냅니다. 워커에는 이 키가 필요하지 않습니다. 기본은 꺼짐입니다.

8개 언어의 전체 비교는 기존 Scout 공유 한도에서 하루 최대 32회(답변 24회, 검색 8회)를 추가로 사용합니다. 최근 7일의 측정치를 보관하며, 같은 UTC 날짜·언어·방식의 중복 예약을 거절합니다. 사용량이 모자라면 부분 완료로 남습니다. Admin의 비용은 완료된 요청의 공급자 사용량에 단가를 적용한 평균 추정 USD입니다. Rerank 5 Fast는 청구 입력 토큰 100만 개당 US$0.02이며, 답변에는 앱의 모델별 단가를 적용합니다. 사용량이나 검증된 단가가 없으면 대시를 표시합니다. 별도의 사용자 크레딧 차감은 없습니다.

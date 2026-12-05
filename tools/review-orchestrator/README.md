# review-orchestrator

작업을 끝낸 앱(Claude Code, Codex, Cursor)이 **자기 이름만 밝히고** 독립 검토를
요청하면, Ubuntu 서버가 작성자와 **모델 공급사가 다른** reviewer를 부하에 따라
골라 실행하는 개발 도구입니다.

- 외부 게시, PR 코멘트, 병합을 하지 않고 앱 DB에 직접 쓰지 않습니다. 사람이 개발
  세션에서 부르는 도구이며, 결과는 서버 디스크에만 남습니다. 앱으로 나가는 것은
  설정했을 때의 **내용 없는 상태 보고 하나**뿐이고, 그것도 daemon이 아니라 별도 계정의
  sender가 보내며, 앱이 그 최신값 한 행을 씁니다(아래 "Agent office 상태 보고").
- 판정은 결정적 코드가 합니다. reviewer의 답은 마지막 ```json 블록(fence가 없어도
  `verdict`가 든 JSON 객체)에서 읽습니다. 지적 개수와 길이에 한도가 없고, 모양이 조금
  다른 지적(다른 severity 이름, 문자열 지적, 문자열 line)은 버리지 않고 읽을 수 있는
  만큼 살립니다(운영자 결정 2026-11-15). 판정 자체를 읽을 수 없으면 `unknown`이고
  accept로 짐작하지 않습니다. blocker·major 지적이 있으면 reviewer가 accept라고 해도
  reject입니다.
- reviewer는 diff를 prompt에서 받지 않고, 서버가 자기 checkout에 써 둔
  `.review-orchestrator/change.diff`(검토 범위 전체, `git diff --output`)를 파일 도구로 읽습니다.
  저장소에 그 경로가 이미 있으면 지우지 않고 `.review-orchestrator-1/`처럼 빈 이름에 쓰며, prompt가 쓴 경로를 알려 줍니다.
  shell이 있는 reviewer는 `git diff <base> <head>`로 읽어도 됩니다. Claude(`Read`·`Grep`·`Glob`)와
  Antigravity(`view_file`)는 shell이 없어 2026-11-22까지 diff를 읽지 못하고 "검토할 수 없음"으로
  reject했습니다. 그래서 diff 크기와 파일 목록 개수에 서버가 두는 한도가 없고, scope도
  서버가 자르지 않습니다. scope는 SSH 명령 인자 하나로 오므로 전송 한계(RPC token 120,000자,
  scope 약 60,000바이트)만 남습니다. AMUX는 20,000자 안에서 보냅니다.
  지침 파일(AGENTS.md 등) 변경만 checkout이 base 판이라 prompt에 통째로 보여 줍니다.
- **reviewer가 답하지 못한 것은 끝이 아닙니다.** 시간을 넘김(`timeout`)·출력 한도 초과·비정상 종료·실행
  실패, 그리고 reviewer가 변경을 읽을 수 없었다며 `"verdict":"unknown"`으로 답한 것(`reviewer_could_not_review`,
  지적이 major여도 reject로 세지 않음)은 그 slot을 이미 실패한 vendor와 이 job의 다른 slot이 쓰는 vendor를 뺀 채 대기열에 되돌려
  다른 vendor가 맡게 합니다. 시도할 vendor가 남지 않으면 제외 목록을 비우고 1분, 2분, 4분 …
  최대 30분을 기다린 뒤 다시 돕니다(`unknown`으로 끝내지 않습니다). worktree 준비나 prompt 파일 쓰기처럼
  이 서버의 문제는 vendor를 탓하지 않고 같은 방식으로 기다리기만 합니다. 운영자가 reviewer를 지정한
  slot은 그 reviewer가 다시 맡습니다. 서버 재시작은 실행 중이던 slot을 그대로 대기열에 되돌려 처음부터
  다시 돌리고, 배정할 수 있는 reviewer가 지금 없으면(provider를 껐거나 vendor가 모두 제외됨)
  slot은 `unknown`으로 닫히지 않고 대기열에서 기다립니다. 대기열 길이에도 상한이 없습니다.
  `unknown`은 reviewer가 답했지만 판정을 읽을 수 없을 때, 그리고 운영자가 `cancel`한 slot뿐입니다.
- **운영자 결정 2026-11-16 (대화):** 검토 서버와 CI 자동 수정의 대기열 상한·재시작 unknown·배정 불가 unknown·head당 1회·라벨 재시도·48시간 폐기·전송 20회·시간당 상한을 없앴습니다. 실패는 다른 vendor나 backoff로 다시 돕니다.
- **같은 reviewer만 반복되지 않게 합니다.** `submit --avoid-vendor <vendor>[,<vendor>]`는
  그 vendor를 피하라는 선호입니다. 다른 vendor의 provider가 있고 쓸 수 없는 상태가 아니면
  (바빠도 기다립니다) 피하고, 없으면 원래대로 배정하므로 검토가 불가능해지거나 멈추지
  않습니다. 서버는 capabilities에 `reviewer-avoid-vendors-v1`을 보이고, 오래된 서버는 이
  필드를 무시합니다. AMUX는 같은 vendor가 한 Task의 최근 두 검토를 연달아 거절하면 이
  선호를 보냅니다(늘 보냅니다).

## 배정 규칙

1. 작성자의 모델 공급사와 같은 공급사의 reviewer는 제외합니다. CLI 이름이
   아니라 `vendor`로 판정합니다. Cursor로 Claude 모델을 써서 작업했다면
   `--author cursor --author-vendor anthropic`이고, Claude reviewer는 제외됩니다.
2. `vendor`가 `unknown`이거나 `enabled: false`인 provider는 배정하지 않습니다.
   enabled인데 vendor를 모르면 설정 오류로 서버가 시작하지 않습니다.
   새 배정에는 해당 **서버 계정**의 사용 가능 잔액도 필요합니다. `quotaProbe`가 없거나
   조회가 실패한 계정, 소진된 계정은 대기시키고 이미 시작한 검토는 끝까지 진행합니다.
3. 순서: `priority`(기본 0, 작을수록 먼저) → 진행 중 건수 → 최근 24시간 배정 수 → 가장 오래 쉰
   provider → id. provider마다 동시 실행은 `maxConcurrent`(기본 1)까지이고, 모두 바쁘면 대기합니다.
   막힌 작업이 뒤의 작업을 막지 않습니다. 요청마다 credit을 쓰는 provider(Copilot, 검토 1건 약
   34 credit)는 `priority: 1`로 두어 **예비**로 씁니다 — 다른 공급사가 모두 상한이거나 독립성 규칙으로
   빠질 때만 배정되므로, 배정 수가 적다는 이유로 일을 끌어오지 않습니다(2026-10-03, 첫 50분에
   12건·412 credit을 쓴 뒤 도입).
4. reviewer는 기본 1명입니다. 바뀐 파일이 `contractPaths`(되돌릴 수 없는 코드: migration·가격·크레딧·
   제품 귀속. 정책·UI 계약 문서는 되돌릴 수 있으므로 넣지 않습니다, 2026-10-19)에 걸리면 서버가 2명으로
   올리며, 두 명은 반드시 서로 다른 공급사입니다. 집계는 reject 하나라도 있으면
   reject, 그다음 unknown, 모두 accept여야 accept입니다.
5. 운영자가 예외로 특정 검토자를 요청한 경우 `--reviewer <providerId>`로 지정합니다.
   지정은 기본 배정 순서에 우선하지만 독립성·잔액·동시 실행 한도와 계약 검토자 수는
   그대로 적용합니다. 지정된 검토자가 대기하면 다른 검토자로 대체하지 않습니다.

## Windows에서 쓰기

**로컬 PC, 저장소 clone 폴더 안(PowerShell 또는 각 앱의 shell).** SSH key로
서버에 접속할 수 있어야 합니다. 접속 대상은 기본으로 아래의 SSH 별칭 `review-orch`이고,
다른 대상을 쓸 때만 `REVIEW_ORCH_HOST`를 설정합니다(환경변수가 필요 없으므로 앱을 다시
시작할 일도 없습니다).
자격증명은 SSH key뿐이며 production 자격증명은 필요 없습니다. 읽기 전용입니다:
로컬 저장소에는 임시 ref 하나를 만들었다 바로 지웁니다.

처음 한 번은 키와 SSH 별칭을 준비합니다(**로컬 PC의 PowerShell, 아무 폴더**).

```powershell
ssh-keygen -t ed25519 -f $HOME\.ssh\review_orch -C windows-pc   # 암호 질문에는 Enter만 두 번
ssh-keygen -y -P "" -f $HOME\.ssh\review_orch > $null; "no-passphrase-exit=$LASTEXITCODE"   # 0이어야 합니다
notepad $HOME\.ssh\config   # 아래 블록을 추가
ssh -o StrictHostKeyChecking=accept-new review-orch   # 서버 지문 등록. rpc_missing JSON이 나오면 정상
```

```
Host review-orch
  HostName <서버 주소>
  User <CLI가 로그인된 계정>
  IdentityFile ~/.ssh/review_orch
  IdentitiesOnly yes
```

- `-N '""'`로 빈 암호를 주지 않습니다. PowerShell 7은 따옴표 두 글자를 암호로 넘기고,
  클라이언트는 `BatchMode`라 암호를 물을 수 없어 `Permission denied`가 납니다.
- 지문을 등록하지 않으면 같은 이유로 `Host key verification failed`가 납니다.
- 클라이언트는 이 도구가 들어 있는 checkout(현재 develop)에서만 `npm run review`로 부를 수
  있습니다. `npm run -s`는 "Missing script" 오류도 숨기므로 `$LASTEXITCODE`를 봅니다.

```powershell
npm run -s review -- submit --author codex --scope "무엇을 왜 바꿨는지 한두 줄"
npm run -s review -- wait r-20261002-061500-a1b2c3
```

- `-s`는 npm의 머리글 출력을 끄므로 stdout이 JSON 하나만 남습니다.
- `submit`은 바로 jobId를 돌려줍니다(종료 코드 3 = 대기 중).
- `wait`는 최대 9분 기다립니다. 아직이면 `"status": "pending"`과 종료 코드 3을
  돌려주므로 같은 명령을 다시 부릅니다.
- 종료 코드(submit·wait): 0 accept · 1 reject · 2 unknown · 3 pending · 64 요청 오류 · 65 서버 오류.
  `report`와 jobId 없는 `status`는 성공하면 0입니다(accept라는 뜻이 아닙니다).
- 검토 대상은 **commit된 것**뿐입니다. base는 `origin/develop`·`origin/main`(그리고 `--base`를
  줬다면 그것)과 HEAD의 분기점 중 **가장 가까운 것**이고, 원격에 있어야 합니다(head는 push하지
  않아도 됩니다). 먼 분기점은 이미 병합된 남의 변경을 diff에 끌고 와서 계약 경로 판정으로
  reviewer를 둘로 늘립니다.
- `--focus`가 **이 서버에서 검토를 마친 job의 head**이면 계약 경로 판정도 `focus..HEAD`로 합니다.
  검토받은 적 없는 focus는 base..HEAD 전체로 셉니다(focus 앞에 계약 변경을 숨길 수 없게).
- 원문은 `npm run -s review -- report <jobId> --slot 0`으로 봅니다.
- `--focus <rev>`: reviewer에게 `<rev>..HEAD`만 보여 줍니다. 같은 브랜치를 여러 round에 걸쳐
  검토할 때 지난 round 이후의 변경만 판정받는 용도입니다. base는 그대로 신뢰 이력의
  분기점이고, `<rev>`는 base와 HEAD 사이에 있어야 합니다(`focus_not_in_range`). 지시 파일
  diff와 계약 경로 판정은 범위를 좁히지 않고 base..HEAD 전체로 합니다 — checkout에 base
  버전이 들어 있으므로, 좁히면 그 이전의 지시 파일 변경이 보이지 않게 됩니다.

### 예외 상황에서 특정 검토자 지정

자동 배정이 기본입니다. 운영자가 특정 검토자를 요청한 경우 서버 설정의 provider ID를
`--reviewer`로 전달합니다. 옵션 반복 또는 쉼표로 최대 3명을 지정할 수 있고, 지정 순서대로
검토 슬롯에 연결됩니다. 지정 수보다 `--reviewers`나 계약 규칙의 최소 인원이 크면 나머지
슬롯은 자동 배정합니다. 예를 들어 계약 변경에 `--reviewer claude` 하나만 지정해도
검토자는 2명이며, 두 번째는 다른 공급사에서 자동으로 고릅니다.

**로컬 PC의 PowerShell, 저장소 clone 폴더 안.** Node 22 이상, 지정 기능이 포함된
클라이언트와 서버, `review-orch` SSH key가 필요합니다. production 자격증명은 필요 없습니다.
명령은 서버에 검토 작업을 만들고 배정 후 계정의 사용량을 소비할 수 있습니다. 대기 중인
작업을 취소하려면 운영자가 아래 서버 운영 절의 `cancel`을 사용합니다. 실행된 검토의
사용량은 되돌릴 수 없습니다.

```powershell
npm run -s review -- submit --author codex --reviewer claude --scope "운영자가 지정한 예외 검토"
npm run -s review -- submit --author codex --reviewer claude --reviewer copilot --scope "운영자가 지정한 두 검토자"
```

- ID는 `status`의 provider 목록에서 확인합니다. 없는 ID, 비활성 provider, 작성자와 같은
  공급사, 중복 ID 또는 같은 공급사의 검토자 두 명은 요청 오류로 거절합니다.
- 지정 계정이 동시 실행 한도에 도달했거나 잔액이 없거나 조회 결과를 확인할 수 없으면
  해당 슬롯은 대기합니다. 다른 작업은 계속 배정할 수 있습니다.
- `status <jobId>`와 `wait <jobId>`의 `reviewerProviders`·`requestedProvider`는 지정한
  검토자를, 슬롯의 `provider`는 실제 배정된 검토자를 보여 줍니다.
- 클라이언트와 서버를 모두 업데이트해야 합니다. 새 클라이언트는 서버의
  `reviewer-selection-v1` capability를 먼저 확인하고, 구버전 서버이면 작업을 보내기 전에
  거절합니다. 구버전 클라이언트는 이 옵션을 지원하지 않습니다.

### 앱 지시 파일에 넣을 문장 (서버 가동 후)

> 작업을 마치고 독립 검토가 필요하면 `npm run -s review -- submit --author <claude|codex|cursor>`
> 를 실행하고(Cursor는 `--author-vendor`로 사용한 모델 공급사를 함께 적습니다),
> 결과가 나올 때까지 `npm run -s review -- wait <jobId>`를 반복합니다. reviewer는
> 기본으로 서버가 고르고, 운영자가 특정 검토자를 명시한 경우에만 `--reviewer <providerId>`를
> 사용합니다. `reject`는 지적을 고친 뒤 새로 submit하고, `unknown`은
> 다시 보내지 말고 사람에게 알립니다.

## 서버 설치 (Ubuntu)

**Ubuntu 서버의 bash, 서비스 계정 `review`.** Node 22 이상과 git이 필요하고,
reviewer CLI(`claude`, `codex`, `cursor-agent`)가 그 계정으로 로그인돼 있어야
합니다. 저장소가 공개라 mirror는 자격증명 없이 받습니다.

```bash
sudo useradd --create-home --shell /bin/bash review
sudo git clone https://github.com/mposition/Tomverse.git /opt/review-orchestrator
sudo install -d -o review /var/lib/review-orchestrator /etc/review-orchestrator
sudo cp /opt/review-orchestrator/tools/review-orchestrator/config.example.json /etc/review-orchestrator/config.json
sudo cp /opt/review-orchestrator/tools/review-orchestrator/deploy/review-orchestrator.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now review-orchestrator
```

SSH는 key를 forced command로 묶어 이 도구 말고는 아무것도 실행하지 못하게 합니다.
`~review/.ssh/authorized_keys` 한 줄:

```
command="REVIEW_ORCH_CONFIG=/etc/review-orchestrator/config.json node /opt/review-orchestrator/tools/review-orchestrator/bin/review-orchestrator.mjs ssh-dispatch",no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty ssh-ed25519 AAAA... windows-pc
```

forced command를 쓰면 클라이언트가 보낸 원격 명령은 무시되고 마지막 `rpc <token>`만
읽힙니다. 상태 확인은 서버에서 `node .../bin/review-orchestrator.mjs status`.

### 계정 잔액 확인과 배정 재개

**AMUX와 같은 구독 계정을 쓰면 `quotaProbe: "amux"`를 씁니다.** AMUX는 같은 기계에서
모든 구독 계정의 사용량을 이미 속도를 지켜 조회·캐시하고 `GET /api/usage`로 내놓습니다
(`crates/amux-server/src/api/usage.rs`). 검토 서버가 같은 계정을 공급사에 따로 물으면
조회자가 둘이 되고, Claude 사용량 API는 그때 HTTP 429로 막힙니다. `amux`는 그 응답을
읽기만 합니다.

- 설정 최상위의 `amuxUsageUrl`(예: `https://127.0.0.1:8824/api/usage`)을 읽습니다.
  **이 기계의 loopback 주소만** 받고, 다른 주소는 설정 오류입니다.
- **https는 인증서를 검증합니다.** AMUX의 자체 서명 인증서 하나만 신뢰하고, 이름은 AMUX가
  서명한 `localhost`로 확인합니다(`crates/amux-server/src/tls.rs`). 그래서 https URL에는
  `amuxCaFile`이 필요합니다. 이 값은 AMUX를 실행하는 계정의 `~/.amux/tls/cert.pem`을 검토
  계정이 읽을 수 있는 곳에 복사한 파일의 절대 경로입니다(예:
  `/etc/review-orchestrator/amux-cert.pem`). 인증서는 공개 정보이므로 복사해도 됩니다.
  `key.pem`은 복사하지 않습니다.
  인증서를 읽지 못하거나 서명이 맞지 않으면 `unknown`으로 보류합니다. 파일은 1분마다 하는
  조회 때마다 다시 읽습니다. 그래서 AMUX가 인증서를 새로 만들었으면 복사만 다시 하면 되고
  재시작은 필요 없습니다. 실패한 조회도 1분 동안 재사용되므로, 반영은 다음 조회부터입니다
  (최대 1분).
- 이 URL을 쓰는 모든 provider가 **1분에 한 번 읽은 한 응답**을 함께 씁니다(AMUX 자체 캐시와
  같은 주기). 동시에 묻는 provider는 진행 중인 한 요청을 함께 기다립니다.
- provider id(다르면 `amuxProvider`)와 같은 AMUX provider의 창들 중 **가장 적게 남은
  비율**이 잔액입니다. Claude는 5시간·주간·모델별 주간 창, Codex는 7일 창, Copilot은
  account entitlement 창입니다. 0이면 배정을 보류합니다.
- 그 provider 항목을 AMUX가 측정하지 않았거나(`measured`가 아님), 사용할 수 없거나, stale이거나,
  읽을 수 없는 창이 하나라도 있거나, 응답이나 `providers[]`가 없으면 `unknown`으로 보류합니다.
- 판정은 **provider 항목만** 봅니다. 응답 최상위의 `available`·`stale`·`stale_reason`·`cache_age_s`·
  `limits` 등은 Claude probe 결과를 그대로 둔 옛 필드라 Claude에만 해당합니다. Claude 사용량 조회가
  429로 멈춰도 Claude만 보류되고 Codex·Copilot 같은 다른 검토자는 계속 배정됩니다. AMUX는 Claude
  외 공급자에는 이전 값을 대신 내보내지 않습니다: 캐시를 갱신할 때마다(60초) 새로 읽고, 실패하면 그
  항목이 `available: false`가 됩니다. Claude의 이전 값을 내보낼 때는 Claude 항목에도 `stale`이
  붙습니다(`crates/amux-server/src/api/usage.rs`).
- `stale` 항목도 **AMUX가 읽은 시각(`observed_at`, 초)이 30분 이내이고 모든 창이 20% 이상 남았으면**
  그 값으로 배정합니다(`AMUX_STALE_MAX_S`, `AMUX_STALE_MIN_REMAINING_PERCENT`). 구독 창은 천천히
  움직이는데, Anthropic 사용량 API는 계정에 여유가 많아도 오래 429를 냅니다(2026-11-09, 주간 92%
  남은 채로 Claude 검토가 몇 시간 보류됨). 30분보다 오래됐거나, 읽은 시각이 없거나 숫자가 아니거나,
  어느 창이든 20% 미만이면 `unknown`으로 보류합니다.
- AMUX가 공급사 항목에 `credit_usd`를 보고하면(Cursor의 크레딧 grant 잔액) Cursor probe와 같은
  규칙을 씁니다: 포함 사용량이 소진돼도 크레딧이 남아 있으면 배정하고, 크레딧 0이면 보류하며,
  크레딧을 못 읽었으면 소진으로 봅니다. `status`와 Agent office에 크레딧 금액도 함께 보입니다.
- **Cursor는 AMUX가 `credit_usd`를 보고하는 빌드로 바뀐 뒤에 `amux`로 옮깁니다.** 그 전 빌드는
  크레딧을 읽지 않아, 포함 사용량이 소진되면 크레딧이 남아도 소진으로 보입니다. 그때까지는
  `quotaProbe: "cursor"`에 둡니다.
- **Codex 크레딧으로 계속 배정(`useCredits`, 기본 꺼짐).** Codex는 플랜 창(5시간·7일)을 다 쓴 뒤에도
  계정에 선불 크레딧이 있으면 크레딧으로 계속 처리합니다. 크레딧은 실제 돈이므로 provider에
  `"useCredits": true`를 둔 때만 씁니다(운영자 결정 2026-11-13). 켜면 AMUX Codex 항목의
  `buckets[].credits`(또는 `quotaProbe: "codex"`의 `account/rateLimits/read` 응답의 `credits`)를 읽어,
  `hasCredits`가 참이고 잔액이 0보다 크거나 `unlimited`이면 창이 0%여도 배정합니다. 잔액을 못 읽었거나
  형식이 숫자가 아니면 크레딧이 없는 것으로 봅니다. `unknown`이나 30분을 넘긴 stale 값은 크레딧으로
  되살리지 않습니다. 잔액은 `status`의 `credits`에 보입니다. 끄려면 `false`로 바꾸고 재시작합니다.

아래의 공급사별 probe는 AMUX가 없는 기계나 AMUX가 보지 않는 계정을 위한 것입니다.

`quotaProbe: "claude"`는 reviewer가 쓰는 OAuth 토큰으로 Claude 사용량의 5시간·7일
창을 조회합니다. `CLAUDE_CODE_OAUTH_TOKEN`을 `passEnv`로 전달하는 설정이면 그 토큰을
우선하고, 그렇지 않으면 `~review/.claude/.credentials.json`을 읽습니다.
이 사용량 API는 요청 수를 엄격히 제한하고(HTTP 429), 같은 구독 계정을 AMUX도
조회합니다. 그래서 Claude만 따로 속도를 지킵니다: 정상 조회 뒤 5분 동안 다시 묻지
않고, 429면 `Retry-After`나 2·4·8…분(최대 30분) 중 긴 쪽만큼 기다리며, 그동안은
30분 이내의 마지막 정상값을 씁니다. 그보다 오래되면 `unknown`으로 배정을 보류합니다
(AMUX의 `provider/claude/usage_cache.rs`와 같은 방식).
`quotaProbe: "codex"`는 reviewer와 같은 `codex` 실행 파일의 app-server에서
`account/rateLimits/read`를 조회합니다. 각 창의 남은 비율이 0이면 배정하지
않습니다. 조회 실패·응답 형식 불명·설정 누락도 새 배정을 대기시킵니다.

`quotaProbe: "antigravity"`는 reviewer와 같은 `agy` 실행 파일로 `agy -p /usage --output-format json`을
실행해(모델 호출 없음, 토큰 0) `quotaGroups`에 적은 그룹들의 bucket 중 가장 적게 남은 쪽을 잔액으로 봅니다
(기본 "Gemini Models"). 그룹은 모델마다 다릅니다(agy 1.5.4, 2026-11-19 박스 실측): "Gemini Models"는
Gemini 4 모델 전부(Argon 포함 — Argon만의 그룹은 2026-11-23까지 없어졌습니다)와 3.8 Flash, "Claude and GPT models"는
Claude Opus·Sonnet 5.5와 GPT-OSS입니다(2026-11-28 실측). 모델을 바꾸면 `quotaGroups`도 같이 바꿉니다. 적은 그룹이 응답에 없으면 `unknown`입니다. 리셋 시각이 지난 bucket, 형식이 다른 응답, 실패는 `unknown`입니다. 아직 아무도 쓰지 않은 창은 남은 비율 1, 리셋 시각 1970-01-01로 오는데 이것은 가득 찬 창입니다(첫 요청 때 창이 시작됩니다). AMUX는 Antigravity를
측정하지 않으므로(`measured: false`) `amux`로는 배정되지 않습니다. 이 probe는 review 계정 자신의 agy
로그인만 읽습니다.

`quotaProbe: "cursor"`는 Cursor CLI 2026.10.01의 [`/usage`](https://cursor.com/docs/cli/changelog)가
쓰는 `DashboardService/GetCurrentPeriodUsage`를 조회합니다. Ubuntu에서는
`~review/.config/cursor/auth.json`의 로그인 access token을 사용하며, `CURSOR_API_KEY`를
reviewer에게 전달하는 설정이면 저장된 토큰이 그 API key의 계정과 일치해야 합니다.
이어서 같은 토큰으로 `DashboardService/GetCreditGrantsBalance`를 조회해 크레딧 잔액
(`creditBalanceCents`)을 읽습니다. **포함 사용량 pool이 소진됐어도 크레딧이 남아 있으면
배정합니다**(Cursor는 포함 사용량 뒤 크레딧으로 계속 처리합니다). 포함 사용량 소진과
크레딧 0이 함께일 때만 보류하고, 크레딧 조회가 실패하면 크레딧을 모르는 것으로 보아
포함 사용량 소진만으로 보류합니다. 크레딧 금액은 `status`의 `creditUsd`와 Agent office
quota 카드에 함께 표시됩니다.
이 경로는 공개 Admin API가 아닌 CLI 내부 API이므로 응답이 바뀌거나 로그인 토큰이
만료되면 `unknown`으로 보류하며, probe는 로그인·토큰 갱신을 하지 않습니다.
종량제 추가 지출 한도(`GetHardLimit`)는 보지 않습니다.

`quotaProbe: "copilot"`는 reviewer와 같은 CLI를 `--headless --stdio`로 띄워 공식
SDK의 [`account.getQuota`](https://docs.github.com/en/copilot/how-tos/copilot-sdk/features/usage-and-billing)를
호출합니다. 검토 세션이나 모델 호출 없이 같은 `COPILOT_GITHUB_TOKEN`으로 현재
계정의 남은 할당량을 읽습니다. `quotaKey`는 기본 `premium_interactions`이고,
서버의 실제 응답에서 다른 계정 quota key를 확인했다면 설정으로 지정할 수 있습니다.
남은 비율이 0이면 추가 과금이 허용된 계정도 새 배정을 보류합니다. 이 수치를 AI Credits
금액으로 변환하지 않으며, `--max-ai-credits 50`은 별도의 한 검토 제한입니다.
GitHub의 [AI Credit 사용량 REST 보고서](https://docs.github.com/en/rest/billing/usage?apiVersion=2026-03-10)는
별도 `Plan` 읽기 권한이 필요해 기존 reviewer 토큰의 권한을 넓히지 않았습니다.

자동 probe는 60초마다(Claude는 위의 간격으로) 갱신하고 `status`는 데몬의 최근 관측 파일만 읽습니다.

reviewer가 실행 중에 스스로 사용 한도를 알리면("You've hit your weekly limit · resets Nov 26, 1am (UTC)"처럼)
그 응답이 probe보다 우선합니다. 슬롯은 `reviewer_usage_limit`으로 다른 공급사에 다시 가고, 그 provider는
메시지의 리셋 시각까지 `exhausted`(`reason: "usage_limit_reported"`, `until`)로 막힙니다. 리셋 시각을
읽지 못하면 1시간 막습니다. 이 보류는 데몬 메모리에만 있어서, 재시작 뒤에는 다음 거절이 다시 기록합니다
(`lib/usage-limit.mjs`). 2026-11-23에 Claude probe가 "available 80%"를 읽는 동안 모든 Claude 검토가
주간 한도로 2초 만에 실패한 일 때문에 생겼습니다.
Cursor 내부 API와 Copilot CLI quota 응답은 운영 서버의 `review` 계정으로 실측한 뒤
가동합니다. 확인 불가한 계정은 `unknown`이 되어 대기하며 검토를 시험 호출하지 않습니다.

**Ubuntu 검토 서버의 관리 계정 bash, 저장소 clone 위치와 무관.** Node 22와
`review` 서비스 계정으로 실행할 권한이 필요합니다. production 앱 자격증명은
필요 없습니다. 아래 명령은 계정 사용량만 조회하며 검토 배정·모델 호출·설정 변경을
하지 않습니다. 변수는 이 셸에서만 유지됩니다.

```bash
RO="sudo -u review env REVIEW_ORCH_CONFIG=/home/review/.config/review-orchestrator/config.json /usr/bin/node /home/review/review-orchestrator/tools/review-orchestrator/bin/review-orchestrator.mjs"
$RO quota check cursor
$RO status
```

`quota check`는 비활성 provider도 읽기 전용으로 확인할 수 있으며 그 provider의
배정을 활성화하지 않습니다. Copilot 토큰을 systemd `EnvironmentFile`에서 받는
설정이면 같은 서비스 환경에서 실행해야 합니다. 토큰을 명령 인자에 붙이지 않습니다.

**Ubuntu 검토 서버의 관리 계정 bash, 저장소 clone 위치와 무관.** 위의 권한과 Node 22가
필요하며 production 앱 자격증명은 필요 없습니다. 현재 검토 서버의 Copilot 환경 파일을
읽는 일회성 서비스를 만들고 계정 사용량만 조회한 뒤 제거합니다. 계정·배정·설정은
변경하지 않으며 토큰 값은 인자나 출력에 넣지 않습니다.

```bash
sudo systemd-run --wait --pipe --collect \
  --property=User=review \
  --property=EnvironmentFile=/home/review/.config/review-orchestrator/copilot.env \
  --setenv=REVIEW_ORCH_CONFIG=/home/review/.config/review-orchestrator/config.json \
  --setenv=PATH=/home/review/.local/bin:/usr/local/bin:/usr/bin:/bin \
  /usr/bin/node /home/review/review-orchestrator/tools/review-orchestrator/bin/review-orchestrator.mjs quota check copilot
```

자동 조회가 없는 계정의 fallback은 `quotaProbe: "manual"`입니다. 그 설정을 먼저
지정한 provider에만 아래 명령을 쓰며, **review 서버에 로그인된 바로 그 계정**의
사용량 화면에서 확인한 잔액을 기록합니다.

**Ubuntu 검토 서버의 관리 계정 bash, 위의 `RO`를 설정한 같은 셸.** production 앱
자격증명은 필요 없습니다. 아래 명령은 `review` 계정의 상태 폴더에 관측값을 쓰며,
0으로 다시 기록하면 배정을 멈출 수 있습니다.

```bash
$RO quota record cursor 25 percent
$RO quota record copilot 100 credits
$RO status
```

수동 관측은 5분 동안만 유효하며 **한 번 기록하면 검토 한 건만** 시작합니다. 다음
배정 전에는 다시 확인해 기록해야 합니다. `status`의 provider별 `quota`와
`remaining`을 보되, 수동 기록을 사용한 뒤에는 `quota: "unknown"`으로 돌아갑니다.
대기열의 작업은 삭제되지 않으며 새 관측값이 들어오면 자동으로 배정됩니다.
`quota record`는 서버 로컬 명령이고 forced-command SSH RPC에는 열려 있지 않습니다.

### 설치 후 실측할 것

- 각 CLI가 **헤드리스로, stdin 프롬프트를 받아, 파일을 쓰지 않고** 끝나는지.
  `codex exec --sandbox read-only -`와 `cursor-agent --print --mode ask --trust`는
  Windows에서 쓰던 형태입니다. `claude -p`는 Read·Grep·Glob만 허용하고 Bash를 막습니다
  (`git diff --output=`으로 파일을 쓸 수 있으므로 git 명령도 열지 않습니다). subagent
  도구(`Agent`, `Task`)도 막습니다. `--strict-mcp-config`는 구독 계정에 붙은 claude.ai
  커넥터(결제·배포 도구 포함)를 검토 세션에 아예 싣지 않습니다. 2026-10-02 Ubuntu 서버에서
  세 CLI 모두 쓰기 요청을 거절하고 json 블록으로 끝나는 것을 확인했고, Codex는 stdout에
  최종 답만 냅니다.
- Claude 로그인: SSH 터미널에 붙여 넣기가 안 되면 브라우저가 있는 PC에서
  `claude setup-token`으로 1년짜리 토큰을 만들어 `CLAUDE_CODE_OAUTH_TOKEN`으로 줍니다
  (provider의 `passEnv`와 systemd `EnvironmentFile`). 1년 뒤 만료되면 Claude reviewer만
  `unknown`을 돌려주므로 같은 방법으로 갱신합니다. Codex는 `codex login --device-auth`로
  붙여 넣기 없이 로그인합니다.
- **Antigravity CLI(`agy`, 2026-11-13 추가).** Gemini 4 Argon lane은 `vendor: "google"`로
  둡니다(다른 네 공급사와 겹치지 않음). 인자는 AMUX v22 worker가 박스에서 실측한 agy 1.5.4 형식을 따릅니다
  (`lib/amux/v22ChannelRun.mjs`): 프롬프트는 stdin의 NDJSON user 이벤트 하나(`io: "antigravity-stream-json"`가
  감쌉니다), 출력은 stream-json이고 판정은 마지막 `result` 이벤트의 `response`에서 읽습니다. 원본 스트림은
  `reviews/<slot>.stream.jsonl`, `report`에는 최종 답만 남습니다. `--settings`의 deny 규칙이 명령 실행·쓰기·URL·MCP를
  막고, agy의 파일 도구는 `request-review` 권한 모드에서만 작업 폴더 밖을 읽지 못하므로 첫 `init` 이벤트가
  그 모드가 아니거나, `read_file` 외 도구를 부른 실행은 `unknown`입니다. 처음 보는 이벤트·단계 종류는 이름과 키에
  도구·명령·파일·경로·권한을 뜻하는 말이 없으면 통과합니다(2026-11-21, app의 `lib/amux/cliStreamUnknownKind.mjs`와
  같은 규칙). 켜는 순서(review 계정, 박스 root):
  1. agy를 review 계정 PATH에 설치하고 `agy` 로그인(Google AI 계정; tommy의 로그인은 review 계정이 읽을 수 없음).
  2. 읽기 전용 agent 파일 `~review/.gemini/config/agents/review-read/agent.md`:
     ```
     ---
     name: review-read
     description: Independent code reviewer, read-only
     mainAgent: true
     tools:
       - view_file
     ---
     Work only in the current workspace and only with the tools you have.
     ```
  3. 새 unit 파일(`AGY_CLI_DISABLE_AUTO_UPDATE=true`; 값 `1`은 무시됨)을 복사하고 `systemctl daemon-reload`.
  4. config에 예시의 `antigravity-argon` 항목을 넣고 `"enabled": true`, `quota check antigravity-argon`으로 잔액이 읽히는지 본 뒤
     drain 재시작합니다. **첫 실제 검토 한 건이 판정을 돌려주는지 확인합니다**(셸 pipe 시험만으로 판단하지 않음).
  - **모델별 lane(2026-11-19).** 같은 agy 로그인의 그룹 한도는 서로 따로 줄어들므로 모델 하나가 lane 하나입니다.
    `antigravity-argon`(Gemini 4 Argon, "Gemini Models"), `antigravity-hydrogen`(`gemini-4-hydrogen-high`,
    "Gemini Models"), `antigravity-opus`(`claude-opus-5-5-high`, "Claude and GPT models"). 인자·agent 파일·deny
    규칙은 셋이 같고 `model`과 `quotaGroups`만 다릅니다. 독립성은 CLI가 아니라 모델 공급사로 정하므로 Opus lane은
    `vendor: "anthropic"`입니다: Claude가 쓴 작업은 검토하지 않고, Codex·xAI 등이 쓴 작업에서 `claude` provider와
    같은 공급사로 번갈아 배정됩니다. 두 Gemini lane은 같은 `google`이라 한 job에는 하나만 들어가고, 한도가 남은
    쪽이 받습니다(Argon 주간 한도가 0%면 `exhausted`로 막히고 Hydrogen이 받음). 켜기: 각 항목을 `"enabled": true`로
    두고 `quota check antigravity-hydrogen`, `quota check antigravity-opus`로 잔액을 확인한 뒤 drain 재시작합니다.
    사용량도 lane마다 따로 읽어 Agent office에 lane별 행으로 보입니다: Argon 주간 한도가 0%여도 그 행만 `소진`이고
    Antigravity 전체가 0%로 보이지 않습니다. 박스 config의 기존 `antigravity` 항목은 `antigravity-argon`으로 이름을
    바꿉니다(id는 상태 파일 이름일 뿐이라 바꿔도 잃는 것은 지난 배정 순번 정도입니다).
    두 모델 모두 박스에서 짧은 읽기 프롬프트로 같은 stream-json 형식(`request-review`, `read_file`만, `result.response`)을
    돌려주는 것을 확인했습니다(2026-11-19, tommy 로그인). review 계정의 첫 실제 검토는 아직입니다.
- **코딩 플랜 검토자(2026-12-05, `zai`·`kimi`).** Z.ai GLM Coding Plan과 Kimi Code 플랜을 Claude Code로
  씁니다. AMUX의 `zai-impl`·`kimi-impl` 워커와 같은 연결입니다(공급사 공식 안내, 국제판 주소만:
  `api.z.ai`, `api.kimi.ai`). 항목은 `plan`(`zai`·`kimi`), `planKeyFile`, `quotaProbe: "plan"`, `model`을 둡니다.
  공급사(vendor)는 플랜이 정합니다: `zai`는 `zai`, `kimi`는 `moonshot`(Copilot의 Kimi K3 lane과 같은 공급사라
  한 job에 함께 들어가지 않습니다).
  - 키는 review 계정의 파일(`~/.config/review-orchestrator/plan-keys/<plan>.key`, review 소유, 600)입니다.
    검토와 쿼터 읽기를 시작할 때 읽어 CLI 환경 변수로만 넘깁니다. 인자와 로그에는 남기지 않습니다.
    키가 없거나 권한이 넓으면 그 검토는 `plan_key_unavailable`로 끝나고 다른 검토자가 받습니다.
  - 검토마다 빈 Claude 프로필(`CLAUDE_CONFIG_DIR`, 상태 폴더의 `plan-profiles/`)을 새로 만들고 끝나면 지웁니다.
    `--setting-sources user`로 프로젝트 설정 파일은 읽지 않습니다. Claude Code는 root 소유 사본
    (`/opt/tomverse-amux-v22/claude-<version>`)을 씁니다.
  - 파일 도구는 `--allowedTools "Read(/{workdir}/**)"`로 검토 checkout 안만 읽습니다. 그 밖은 묻는 단계가 되고,
    print 모드는 묻지 않으므로 거부됩니다. `/proc`와 키 폴더는 이름으로도 막습니다.
  - 쿼터: Z.ai는 공식 glm-plan-usage 플러그인과 같은 `quota/limit`, Kimi는 kimi-code CLI와 같은
    `coding/v1/usages`입니다. 아는 형식이 아니면 `unknown`입니다.
  - 켜기: 키 파일을 두고 `"enabled": true`, `quota check zai`, `quota check kimi`로 잔액을 확인한 뒤 drain 재시작합니다.
- Devin CLI(2026-10-03 실측, v3000.11.3): `devin -p --prompt-file {promptFile}
  --respect-workspace-trust false --sandbox --permission-mode auto --model swe-2-high`.
  공급사는 모델로 정해지므로 Anthropic·OpenAI·xAI와 겹치지 않는 Cognition의 SWE-2를 고정해
  `vendor: "cognition"`으로 둡니다. 모델을 바꾸면 `vendor`도 같이 바꿉니다. 설치 직후
  `~/.local/share/devin/credentials.toml`이 644로 만들어지므로 `chmod 600`합니다.
  - **`/dev/stdin`을 쓰지 않습니다.** daemon이 띄운 프로세스의 stdin은 Linux에서 pipe가 아니라
    socket이라, 경로로 다시 열면 `ENXIO`로 실패합니다(셸 pipe로 한 시험은 통과했고 운영에서는
    모든 검토가 `reviewer_exit_1`이었습니다). `{promptFile}`을 쓰면 서버가 프롬프트를 상태 폴더의
    owner-only 파일로 넘기고 끝나면 지웁니다.
  - `auto`는 읽기 전용 도구만 승인하고, `-p`에서 거절된 도구 호출은 **그 자리에서 실행을 끝냅니다**
    (`no_verdict_block`). 그래서 Devin 쪽 사용자 설정(`~/.config/devin/config.json`)에 읽기용 셸
    명령만 `permissions.allow`로 열고(`Exec(grep)`, `Exec(rg)`, `Exec(git log)` 등 — `git diff`는
    `--output`으로 쓸 수 있어 제외), `sandbox.allowed_domains`를 존재하지 않는 도메인 하나로 두어
    네트워크를 막고, `promptNote`로 그 목록만 쓰라고 알립니다.
  - **경로별 읽기 deny(`Read(~/.config/**)`)는 지켜지지 않았습니다**(canary 파일이 읽혔음). 막히는 것은
    허용 목록 밖의 명령과 sandbox의 네트워크뿐이고, 읽기 범위의 경계는 reviewer 전용 계정입니다.
  - 브랜치의 `.devin/` 설정은 사용자 설정보다 우선하지만, 지시 파일로 취급되어 base 버전으로
    되돌려집니다.
  - **결과: 예시 설정에서 꺼 두었습니다.** 2026-10-02~03 서버에서 devin 검토 27건이 모두 판정 없이
    끝났습니다 — 11건은 `/dev/stdin`(ENXIO), 11건은 거절된 도구 호출, `--sandbox`와 허용 명령
    지시문을 넣은 뒤의 5건도 `no_verdict_block`. 다시 켜려면 서버의 실제 job 하나가 판정까지
    나오는 것을 먼저 확인합니다(셸 pipe로 한 시험은 운영과 달랐습니다).
- GitHub Copilot CLI(2026-10-03 실측, v1.0.91, Copilot Pro+): **Kimi K3**(`kimi-k3`, Moonshot)로
  고정해 `vendor: "moonshot"`으로 둡니다. GitHub 문서상 Kimi K3는 GitHub이 Fireworks AI에서 운영하고,
  데이터 미보관 계약이 있으며 프롬프트가 Moonshot에 가지 않습니다. Copilot의 GPT·Claude·Grok은
  기존 공급사와 겹칩니다.
  - 프롬프트는 `-p` 인자로만 받습니다. 인자 하나는 Linux에서 약 128KB가 한계라, `{promptFile}`에
    프롬프트를 쓰고 `-p`에는 그 파일을 읽으라는 지시만 주며 `--add-dir {promptDir}`로 그 job의 폴더
    하나만 읽게 합니다.
  - 인증은 **권한이 "Copilot Requests"(Read-only) 하나뿐인 fine-grained PAT**(`github_pat_`)을
    `COPILOT_GITHUB_TOKEN`으로 줍니다(systemd `EnvironmentFile` + provider `passEnv`). classic 토큰은
    지원되지 않습니다. `--disable-builtin-mcps`로 내장 GitHub MCP를 끕니다.
  - 실측: 허용한 `shell(grep)`은 실행, `bash`의 curl과 `web_fetch`는 `--deny-tool url`로 거절(JSON
    이벤트로 확인 — 응답 문장의 HTML은 모델이 지어낸 것이었습니다), 작업 폴더 밖 읽기는 기본 경로
    제한으로 거절, 쓰기는 `--deny-tool write`로 거절. **거절된 뒤에도 답을 마치고 판정 블록을 냅니다**
    (Devin과 다른 점). 첫 실제 검토 8건이 모두 판정(accept 6, reject 2)으로 끝났습니다.
  - **쓰지 않는 옵션**: `--allow-all`·`--yolo`·`--allow-all-tools`·`--allow-all-paths`·`--allow-all-urls`,
    `--share-gist`, 그리고 환경변수 `COPILOT_ALLOW_ALL=true` — 이 값은 작업 폴더를 신뢰해 그 폴더의
    hooks(셸 명령)까지 불러옵니다. 작업 폴더는 검토 대상 브랜치입니다. 그래서 `.github/hooks`·`skills`·
    `plugins`·`.copilot/`·`.mcp.json`도 base 버전으로 되돌립니다.
  - `--max-ai-credits 50`은 검토 한 건의 상한입니다. 월 credit(Pro+ 3,900, flex 포함 7,000)은
    GitHub의 Copilot 사용량 화면에서 봅니다.
  - **CLI 1.0.107은 `--no-remote`를 없앴습니다.** 이 옵션을 주면 `error: --no-remote was removed`를
    내고 exit 1로 끝나므로 검토는 `unknown`이 됩니다. 2026-11-09 재부팅 때 AMUX 계정(`tommy`)의 CLI가
    `--no-auto-update`를 주었는데도 1.0.107로 바뀌어, AMUX의 Copilot 잔량 조회가 그때부터 실패했습니다.
    잔량 조회(AMUX `agent_quota.rs`, `copilot-quota.mjs`, `lib/amux/v22ChannelQuota.mjs`)와 검토 실행
    인자(`config.example.json`) 모두에서 이 옵션을 뺐고 `--no-remote-export`는 남겼습니다. 같은 날
    `review` 계정의 CLI도 `copilot update`로 1.0.107이 되었습니다. 1.0.107에서 들어오는 원격 연결은
    `~/.copilot/config.json`의 `ahpEnvironment.acceptRemoteConnections`와 `/environments`로 관리하므로,
    `review` 계정 설정에 이 값이 `true`로 켜져 있지 않은지 확인합니다. 서버 설정
    (`/home/review/.config/review-orchestrator/config.json`)의 검토 인자에 `--no-remote`가 남아 있으면
    Copilot 검토가 모두 `unknown`이 되므로 함께 뺍니다. 1.0.91 이하로 되돌린 CLI에서는 이 옵션이 다시
    필요한지 확인하지 않았습니다.

## 서버 업데이트 (drain)

재시작하면 실행 중이던 검토는 끊겨서 대기열에 되돌아가 처음부터 다시 돕니다(`orchestrator_restarted`).
쓰는 사람이 많으면 서버가 비는 순간이 오지 않고 끊긴 만큼 시간과 구독 quota를 다시 씁니다. 그래서
**drain으로 새 배정을 멈추고, 실행 중인 검토가 끝난 뒤** 재시작합니다. drain 중에도 요청은 받아서 대기열에 쌓이고, 잃지 않습니다.
drain 표시는 상태 폴더의 파일이라 재시작해도 남으므로, 마지막에 직접 풉니다.

**서버의 관리 계정 bash.** 첫 줄은 이 창에서만 쓰는 변수입니다.

```bash
RO="sudo -u review env REVIEW_ORCH_CONFIG=/home/review/.config/review-orchestrator/config.json /usr/bin/node /home/review/review-orchestrator/tools/review-orchestrator/bin/review-orchestrator.mjs"
$RO drain on
$RO drain wait --timeout 3600        # 실행 중인 검토가 0이 되면 0으로 끝납니다. 시간 초과는 3
sudo -u review git -C /home/review/review-orchestrator fetch origin main
sudo -u review git -C /home/review/review-orchestrator checkout --detach origin/main
sudo -u review git -C /home/review/review-orchestrator log -1 --oneline
sudo systemctl restart review-orchestrator
$RO drain off
```

다음 round가 이미 들어와 쓸모가 없어진 대기 작업은 `$RO cancel <jobId>...`로 닫습니다. 대기 중인
slot만 `unknown`(`cancelled_by_operator`)이 되고, 실행 중인 검토는 끝까지 갑니다. cancel된
검토는 검토로 치지 않으므로 이후 `--focus`의 계약 경로 판정을 좁히지 않습니다.

`drain`은 서버에서만 쓸 수 있고 SSH로 들어오는 요청에는 열려 있지 않습니다. 상태는
`$RO status`의 `draining`, `runningReviews`, `queuedReviews`로 봅니다.

## 작성자가 reviewer에게 지시하지 못하게

reviewer CLI는 작업 디렉터리의 지시 파일(`AGENTS.md`, `CLAUDE.md`, `.claude/`, `.codex/`,
`.cursor/`, `.cursorrules` 등)을 스스로 읽습니다. 그래서 이번 변경이 그 파일을 고쳤다면,
reviewer의 checkout에서는 **base 버전으로 되돌리고** 고친 내용은 diff로만 보여 줍니다.
그래도 diff 본문 속 문장이 reviewer를 흔들 수는 있으므로, 판정은 마지막 json 블록과
결정적 규칙으로만 하고 reviewer의 결론 문장을 그대로 믿지 않습니다.

base는 `trustedBaseRefs`(기본 `develop`·`main`)의 이력 안에 있어야 합니다. 지시 파일이
base에서 오므로, 아무 브랜치에나 push한 commit을 base로 지정해 지시를 심을 수 없게
하는 장치입니다(`base_not_trusted`). 기본 base(`origin/develop`과의 분기점)와
`--base origin/main`은 항상 통과합니다.

## reviewer가 읽을 수 있는 것

reviewer CLI는 자기 계정이 읽을 수 있는 파일을 모두 읽을 수 있습니다. 주입된 지시가
그것을 검토 답에 담으면 유출이고, 유출은 되돌릴 수 없습니다. 그래서 **reviewer 전용
계정**으로 돌립니다. 그 계정에는 reviewer CLI의 로그인 세션만 두고, 다른 계정의 홈은
읽을 수 없게 둡니다. 같은 구독 계정으로 로그인해도 그 세션은 따로 해지할 수 있고,
SSH 키·다른 작업의 소스는 보이지 않습니다.

## 디스크 상한

대기열 길이에는 상한이 없습니다(`maxPendingJobs`와 `queue_full`은 없어졌고, 옛 설정 파일에 남은 그 키는
무시합니다). 아래는 이 서버의 디스크와 메모리를 지키는 값뿐입니다. 모델의 한도가 아닙니다. reviewer는 diff를 자기
checkout에서 읽습니다.

| 설정 | 기본값 | 넘으면 |
|---|---|---|
| `maxBundleBytes` | 1 GiB | 전송 중에 `bundle_too_large` |
| `maxChangeBytes` | 1 GiB (압축 해제 기준 새 객체 총량) | worktree를 만들기 전에 `change_too_large` |
| `maxOutputBytes` / `maxStderrBytes` | 8 MiB / 1 MiB | stdout이 넘으면 reviewer를 죽이고 다른 vendor로 다시 보냅니다. stderr는 앞부분만 보관 |
| `retentionDays` | 365 | 끝난 작업과 `refs/review/<id>`를 daemon이 한 시간마다 지움 |

## Agent office 상태 보고

앱은 이 서버에 접속할 수 없으므로(SSH 뒤에 있음), 1분마다 앱의
`POST /api/internal/review-orchestrator/status`로 상태를 보냅니다. 운영자는 Admin의
Agent office "독립 검토실"에서 그것을 봅니다.

**보내는 일은 두 프로세스가 나눠 하고, 둘은 계정이 다릅니다.**

- **daemon(`review` 계정)은 자격증명을 갖지 않습니다.** reviewer CLI가 모두 같은 `review`
  계정으로 돌고, 검토 대상 변경은 reviewer에게 그 계정이 읽을 수 있는 파일이나 프로세스
  환경을 출력하라고 시킬 수 있습니다. 그래서 daemon은 `statusSnapshot.dir`에 내용 없는
  `snapshot.json` 하나만 씁니다(1분마다, 원자적 교체, 0644).
- **sender(`bin/review-status-sender.mjs`)는 systemd `DynamicUser`의 별도 계정으로 돕니다.**
  secret은 root만 읽는 파일에서 systemd가 이 서비스 환경에만 넣으므로, `review` 계정은 그
  파일도 그 프로세스 환경도 읽을 수 없습니다.
- **sender가 실행하는 코드는 `review` 계정이 고칠 수 없는 곳에 있습니다.** sender는 Node
  내장 모듈만 import하는 파일 하나이고, 운영자가 GitHub에서 root 소유 경로
  (`/usr/local/lib/review-status-sender/`)로 직접 받습니다. `review` 계정의 checkout을 실행하거나
  그곳에서 복사하지 않습니다 — 그 계정이 고친 코드가 재시작 때 secret을 가진 채 실행되기
  때문입니다. unit 파일도 같은 이유로 GitHub에서 받습니다.
- **보내는 것**: reviewer별 id·vendor·켜짐 여부·실행 중 건수/동시 실행 상한, 계정 quota
  (`quota check`와 같은 probe가 마지막으로 읽은 상태 하나와 남은 양 하나 — 퍼센트, credits 또는
  USD — 그리고 읽었을 때만 크레딧 잔액 USD), reviewer를 기다리는 job 수, drain 여부, 최근 24시간 판정 수(accept·reject·unknown),
  그리고 CI 자동 수정 ledger가 있을 때 최근 시도 12건(PR 번호, head 커밋 id, 종류, 결과, 모델의 결과 코드
  — 모두 정해진 목록의 이름)과 최근 1시간 수정안 수.
  **보내지 않는 것**: jobId, 작성자, 브랜치, scope, diff, 지적, reviewer 원문, 모델의 답·로그·patch, probe가 읽은
  계정 정보. daemon이 그런
  값을 snapshot에 넣지 않고, sender는 review 설정·job·reviewer 원문을 읽지 않으며 파일을
  필드 단위로 다시 만들어 그 밖의 것은 버리고, 앱도 모르는 필드를 거절합니다.
- **`review` 계정이 할 수 있는 최악은 검토실 숫자와 CI 입장 화면의 자동 수정 상태를 틀리게 보이는 것입니다**
  (snapshot 파일을 고쳐 쓰는 것). 앱에서 이 값으로 결정되는 것은 "다시 분석" 버튼을 보일지와, 입장 라운드가
  `ci:fix-again` 라벨을 뗄지뿐입니다. 다시 시도할지는 이 서버가 자기 ledger로 정합니다.
- **배포 순서**: 앱이 `ciFix` 필드를 받는 버전이 먼저 배포되어야 합니다. 그 전의 앱은 모르는 필드를
  거절하므로, sender를 먼저 바꾸면 그동안 상태 보고 전체가 400으로 거절됩니다.
- **검토에 영향을 주지 않습니다.** daemon은 작은 파일 하나를 쓸 뿐 네트워크를 기다리지
  않고, 쓰기에 실패해도 검토는 그대로 진행합니다. 로그는 결과가 바뀔 때만 한 줄입니다.
- **daemon이 멈추면 sender도 조용해집니다.** snapshot이 3분보다 오래되면(1분 쓰기 세 번
  누락) 보내지 않으므로, 앱은 마지막 보고 뒤 5분이 지나면 검토실을 "보고 없음"으로
  바꿉니다. 앱은 받은 시각을 **앱의 시계로** 적습니다. 이 시간들이 서로 맞물려 있으므로
  주기는 설정으로 바꾸지 않습니다.
- **기본은 꺼짐입니다.** config에 `statusSnapshot`이 없으면 파일을 쓰지 않고, sender
  서비스를 설치하지 않으면 아무것도 보내지 않습니다.

### 켜기

앱 쪽 route와 이 sender가 **main**에 들어가 production에 배포된 뒤에 합니다(sender 파일을
main에서 받습니다). 먼저 켜도 해는 없고, sender 로그에 `http_404` 한 줄이 남습니다. 아래
경로는 이 서버의 현재 배치(`/home/review/...`) 기준입니다.

**① Ubuntu 검토 서버의 관리 계정 bash, 아무 폴더.** secret을 root만 읽는 파일에 바로
씁니다. 값은 화면에 나오지 않습니다.

```bash
sudo install -d -m 0700 /etc/review-status
sudo sh -c 'umask 077; printf "REVIEW_ORCHESTRATOR_STATUS_SECRET=%s\n" "$(openssl rand -hex 32)" > /etc/review-status/secret.env'
```

**② Railway 대시보드, production 앱 서비스의 Variables.** 같은 값을
`REVIEW_ORCHESTRATOR_STATUS_SECRET`로 넣습니다. 값은 ①의 서버에서
`sudo cat /etc/review-status/secret.env`로 보고 대시보드에 직접 붙입니다(대화나 문서에
옮기지 않습니다). 변수 저장은 재배포를 일으킵니다.

**③ 같은 서버 bash.** snapshot 폴더를 만들고 daemon config에 적은 뒤, 코드 업데이트와
재시작을 위 "서버 업데이트 (drain)" 절차로 합니다.

```bash
sudo install -d -o review -m 0755 /var/lib/review-status
sudo -u review nano /home/review/.config/review-orchestrator/config.json
#   "statusSnapshot": { "dir": "/var/lib/review-status" }
```

`dir` 하나만 받습니다. 절대 경로여야 하고, URL·secret·주기 필드를 넣으면 설정 오류로
시작하지 않습니다. 재시작 뒤
`sudo journalctl -u review-orchestrator --since "5 min ago" | grep "status snapshot"`에
`status snapshot written`이 보이면 됩니다.

**④ 같은 서버 bash.** sender와 unit 파일을 GitHub의 main에서 root 소유로 받고 켭니다.
`review` 계정의 checkout에서 복사하지 않습니다.

```bash
RAW=https://raw.githubusercontent.com/mposition/Tomverse/main/tools/review-orchestrator
sudo install -d -m 0755 /usr/local/lib/review-status-sender
sudo curl -fsSL -o /usr/local/lib/review-status-sender/review-status-sender.mjs "$RAW/bin/review-status-sender.mjs"
sudo curl -fsSL -o /etc/systemd/system/review-status-sender.service "$RAW/deploy/review-status-sender.service"
sudo chmod 0644 /usr/local/lib/review-status-sender/review-status-sender.mjs /etc/systemd/system/review-status-sender.service
sudo systemctl daemon-reload && sudo systemctl enable --now review-status-sender
sudo journalctl -u review-status-sender --since "5 min ago"
```

`status sender started` 다음에 `status report ok`가 나오면 끝입니다.

- `http_401`: ①과 ②의 값이 다릅니다.
- `status snapshot is stale`: ③의 daemon이 파일을 쓰지 않습니다.
- `status snapshot unreadable: ENOENT`: ③의 `dir`과 unit의 `REVIEW_STATUS_SNAPSHOT`이
  다릅니다.
- `status sender not started: ...`: 그 줄이 말하는 설정이 빠졌습니다(종료 코드 64, 재시작하지
  않습니다).
- 서비스가 아예 시작하지 않고 `Failed to load environment files`가 보이면 ①의
  `/etc/review-status/secret.env`가 없습니다.

sender를 업데이트할 때는 ④의 `curl` 두 줄과 `chmod`를 다시 실행하고
`sudo systemctl daemon-reload && sudo systemctl restart review-status-sender`를 합니다.
끄려면 `sudo systemctl disable --now review-status-sender`입니다. 검토실은 5분 뒤 "보고
없음"이 됩니다.

## CI 자동 수정 (PR CI Auto-Fix)

2026-11-16 운영자 요청: 같은 모델 호출에 최신 base와 PR의 diff, 다른 열린 PR의 실제 diff 스냅샷,
이전 처리 결과를 제공합니다. 모델은 기능이 이미 충족됐는지 먼저 확인하고, 충돌을 푼 뒤에도 남는
동작을 재평가합니다. 번역 파일이나 테스트만 바뀐다는 이유로 일괄 거절하지 않습니다.
이미 충족됐으면 `RESULT: obsolete`로 기록하고 dispatch하지 않습니다. base와 완전히 같은 결과도
게시하지 않습니다. 같은 head는 CI·conflict 두 경로에서 모두 멈추며 코드/설정 갱신으로 재개하지 않습니다.
원본 PR은 operator가 검토해 닫으며 Agent는 닫기·라벨 변경 권한을 얻지 않습니다. 운영자의 기존 `ci:fix-again`
명시 요청은 같은 head를 한 번 재검토할 수 있으며 코드/설정 변경만으로 자동 재개하지 않습니다. 새 head는 다시 판단합니다.
Git만으로 깨끗이 병합되는 경우도 남는 변경이 있으면 기존 구독 모델로 필요성을 한 번 확인한 뒤에만
기존 empty-resolution 경로를 게시합니다. pass당 모델 호출은 최대 한 번이며 기존 quota·시간·게시 상한을 유지합니다.
새 상태를 받는 앱/상태 sender와 proposer의 호환성을 맞춘 뒤 운영 프로그램을 갱신해야 합니다.

이 저장소의 열린 PR이면 base·브랜치·draft와 상관없이, 그 PR에서 돈 CI(pull_request run)가 실패하면 이 서버의
구독 Claude CLI가 가장 작은 수정을 만들고 `.github/workflows/pr-ci-auto-fix.yml`이 검사한 뒤
그 PR 브랜치에 `auto-fix(ci):` 커밋 하나로 push합니다(API key 과금 없이 구독 quota를 씁니다,
운영자 결정 2026-10-23). 시도 횟수에는 상한이 없습니다. 실행 쪽 사유로 끝난 시도(모델 실패·시간 초과, 오류, 게시되지
않은 수정안, registry 무응답)는 사람이 라벨을 붙이지 않아도 서버가 알아서, 매번 더 늦춰 다시 시도합니다(아래 "다시 시도").

**예외 없이 고칩니다(운영자 결정 2026-11-03).** 대상은 열린 PR 전부입니다(main으로 가는 PR, release·hotfix·Dependabot
브랜치, draft 포함). 모델은 테스트, 삭제, `scripts/`, 정책·계약 문서, `package.json`·lock, 루트 설정, `.github/workflows`·`actions`까지
고칠 수 있고 크기 상한과 PR당 시도 상한도 없습니다(workflow 수정은 저장소 secret을 읽을 수 있고, 상한 없는 재시도는
CI 시간을 쓴다는 설명을 듣고 운영자가 정함). workflow 파일을 push하려면 `GH_AUTOMATION_PAT`에 workflow 권한이 있어야 합니다. 병합은 그대로 사람이 합니다. merge lane은 Dependabot 브랜치와
게이트 경로를 건드린 PR을 병합하지 않습니다. 남은 제한은 셋입니다.
- head가 배포되는 브랜치(`main`, `develop`, `test`)인 PR(예: main→develop back-merge): 그 브랜치에 push하면 사람이
  승인하지 않은 병합·배포가 되므로 push하지 않습니다. 브랜치 이름은 평범한 ref(`A-Za-z0-9._/-`)여야 합니다.
- binary 변경, fork 브랜치(push할 수 없음).
- 전송 상한 60KB(`workflow_dispatch` 입력 한계).
지시·설정 파일(AGENTS.md, `.claude/` 등)은 PR의 base와 상관없이 언제나 develop의 것으로 바꿔 둡니다. base는 이제 아무 브랜치나 될 수 있어서, 누가 push한 브랜치의 설정 hook이 이 계정으로 실행되면 안 되기 때문입니다(검토 r-20261103-034611-998356). 그 파일의 수정은 patch에 들어가지 않습니다.

**이미지 digest(#2971, 운영자 결정 2026-11-03).** 모델은 명령도 네트워크도 쓸 수 없어 이미지 digest를 알 수 없습니다.
그래서 `name:tag@sha256:<digest>`로 고정된 이미지의 tag를 바꿔야 하면 digest 자리에 `RESOLVE`를 씁니다.
이 서버가 모델 뒤에 그 tag의 digest를 registry의 `Docker-Content-Digest` 헤더로 읽어(OCI `HEAD /v2/<repo>/manifests/<tag>`)
채웁니다. registry는 `mcr.microsoft.com`만 허용합니다(`CI_FIX_IMAGE_REGISTRIES`). 다른 host면 `image_registry_refused`,
registry가 `sha256:` + 64자리 digest로 답하지 않으면 `digest_unresolved`(다시 분석 가능)로 남기고 아무것도 보내지 않습니다.
`RESOLVE`가 남은 patch는 마지막 검사에서 막습니다.

**base와의 충돌(운영자 결정 2026-10-27, 기본 꺼짐).** 실패한 CI가 없을 때, 열린 PR이 GitHub에서 자기 base(develop,
main 등)와 충돌하면 이 서버가 mirror의 그 base를 head에 merge하고(커밋하지 않음) 모델이
충돌 파일의 표시만 풉니다. 서버를 떠나는 것은 각 충돌 구간을 대신할 줄과 merge한 base 커밋뿐이고,
workflow는 자기가 merge한 같은 파일(sha256이 같아야 합니다)에 그 줄을 다시 끼워 넣습니다. 파일 전체를 보내면
`package-lock.json` 충돌이 전송 상한(60KB)을 넘어 `patch_too_large`로 멈췄습니다(#2969, #2976). 줄을 찾지 못하면
예전처럼 파일 전체를 보냅니다.
workflow는 그 커밋을 직접 merge한 뒤 다음을 검사하고 `auto-fix(conflict):` merge 커밋으로 push합니다.
- 충돌 파일만 바꿨는지, 충돌 표시가 남지 않았는지 봅니다.
- git이 충돌 구간 밖에 합쳐 둔 내용은 공백까지, 순서까지 그대로 남아야 합니다. 바뀌는 것은 충돌 구간뿐입니다.
- 양쪽 모두 일반 파일이어야 하고, 링크를 따라가지 않고 씁니다.
- 한쪽이 지운 파일, symlink, 지시 파일이 걸린 충돌은 풀지 않습니다(`no_change`, `outside_rules`).
- head 하나에는 요청 하나만 보냅니다. 같은 head의 CI 수정이 진행 중이거나 보내졌으면 충돌 해결은 기다립니다(반대도 같습니다).
- GitHub은 충돌로 보는데 git merge는 깨끗한 경우가 있습니다. 병합 베이스가 둘이면(쌓은 PR의 부모가 먼저 병합됐을 때, #3314)
  베이스 하나로는 충돌하고 git이 합친 베이스로는 충돌하지 않습니다. 이때도 모델이 남는 변경의 필요성을 확인한 뒤 빈 해결안을 보내며,
  workflow가 자기가 만든 merge를 그대로 커밋합니다. 그 뒤로는 베이스가 하나가 되어 GitHub도 충돌로 보지 않습니다.
  head에 base가 이미 들어 있어 merge할 것이 없으면 전처럼 `no_change`입니다.
켜는 방법(둘 다 필요): 이 서버의 `/etc/pr-ci-auto-fix/read.env`에 `PR_CI_AUTO_FIX_CONFLICTS=enabled`(기존 `on`도 같은 뜻),
그리고 GitHub 저장소 변수 `PR_AUTO_FIX_CONFLICTS_ENABLED=true`. workflow는 main의 것이 돌므로 이 변경이
main에 들어간 뒤에 켭니다. base 쪽에서 workflow 파일이 바뀐 merge는 `GH_AUTOMATION_PAT`에
workflow 권한이 없으면 push가 거절됩니다.

**보낸 수정의 확인.** 다음 pass가 PR의 새 head를 보고, 그것이 자동 수정 커밋(접두사가 맞고 부모가 시도한
head)이면 ledger를 `pushed`로, 다른 무엇이 브랜치를 옮겼으면 `superseded`로 바꿉니다. 입장 화면의
"push됨"은 `pushed`이고 그 자동 수정 커밋이 지금도 head일 때만 나옵니다(보고의 `settled`). 보낸 지 12시간이
지나도 head가 그대로면 workflow가 거절했거나 push가 실패한 것으로 보고 `not_published`로 적습니다. 이 상태는
서버가 알아서 다시 시도하고(아래 "다시 시도"), 같은 head의 다른 종류 수정을 더 막지 않습니다.

**marketing admission manifest 재생성(기본 꺼짐, 켜려면 운영자 승인).** 모델은 명령을 실행할 수 없어
`config/marketing-admission-code-manifest.json`의 digest를 만들 수 없습니다. 목록의 파일을 고친 PR은 그래서 `not_found`로 멈췄습니다(#3328).
`read.env`에 `PR_CI_AUTO_FIX_REGENERATE=enabled`(기존 `on`도 같은 뜻)을 두면 모델이 끝난 뒤 이 서버의 코드가 작업 checkout의 파일을 읽어 manifest를 다시 씁니다. 브랜치의 코드는 실행하지 않습니다.
- 파일 내용만 바뀐 경우에만 씁니다. 목록에 파일이 들어오거나 빠지면(`paths_changed`) 스스로 나가는 게시를 결정하는 코드가 바뀐 것이므로 그대로 두어 사람이 읽게 합니다.
- 스키마나 root가 다른 manifest(`other_schema`), 찾지 못한 import(`unresolved`)도 쓰지 않습니다. checkout 밖이나 일반 파일이 아닌 곳을 가리키는 import는 읽기 전에 `unresolved`가 됩니다.
- 결과는 ledger의 `manifest`와 서버 로그에 남습니다. 병합은 여전히 운영자가 하고, 그 diff에 manifest 변경이 보입니다.
- 이 코드는 `scripts/marketing-admission-code-core.mjs`에 있는데, 서버 checkout은 sparse(`tools/review-orchestrator`만)라 `scripts/`가 없습니다.
  켜기 전에 한 번 `sudo -u review git -C /home/review/review-orchestrator sparse-checkout add scripts`를 실행합니다. 없으면 재생성만
  `core_unavailable`로 남고 review 서버와 CI 수정은 그대로 돕니다. 2026-11-07에는 이 파일을 정적으로 import해서 review 서버까지 뜨지 못했습니다.
  `tools/review-orchestrator`는 자기 폴더 밖을 정적으로 import하지 않습니다(`tests/reviewOrchestratorCiFix.test.mjs`가 검사합니다).
- 운영자 승인 2026-11-07(채팅): 이 스위치를 켭니다.

**Dependabot PR(운영자 결정 2026-10-26).**
- 수정은 업데이트된 패키지에 맞춰 코드를 고치는 것입니다. 업데이트를 되돌리지 말라고 프롬프트에 적습니다.
- 다른 계정의 커밋이 들어간 PR은 Dependabot이 더 이상 자동 rebase하지 않습니다. `@dependabot recreate`를
  쓰면 자동 수정 커밋은 지워집니다.
- merge lane은 `dependabot/**`를 병합하지 않으므로, 수정된 Dependabot PR의 병합은 사람이 합니다.
- **패키지 설치(기본 꺼짐).** 메이저 업데이트는 새 API를 봐야 고칠 수 있습니다(#2969: 모델이 v11의
  `.d.ts`를 볼 수 없어 `not_found`). `read.env`에 `PR_CI_AUTO_FIX_INSTALL=enabled`(기존 `on`도 같은 뜻)을 두면 모든 head에서(2026-11-03부터,
  그 전에는 Dependabot head만) 모델을 부르기 전에 작업 checkout에 `npm ci`를 돌립니다. 설치는 다음 조건으로 돌고, 막히면 모델은 패키지 없이 돕니다.
  - 패키지 코드는 실행하지 않습니다(`--ignore-scripts`).
  - lockfile은 허용 목록으로 검사합니다. npm은 git이나 로컬 경로에서 패키지를 받을 때 `--ignore-scripts`와
    상관없이 git이나 prepare script를 실행하기 때문입니다. lockfile의 모든 항목은 다음 셋 중 하나여야 합니다.
    - registry(`registry.npmjs.org`) tarball과 integrity, 또는 registry에서 받는 버전 번호
    - checkout 안의 workspace 폴더
    - 그 폴더로 가는 link

    아니면 설치하지 않습니다(`non_registry_package`, `no_integrity`, `link_outside`, `path_outside`).
    `npm-shrinkwrap.json`이 있으면 npm이 그것을 먼저 쓰므로 설치하지 않습니다. 자기 shrinkwrap을 가진 패키지(`hasShrinkwrap`)가 있어도 설치하지 않습니다(`shrinkwrap`).
  - npm이 도는 동안 브랜치의 `.npmrc`는 모두 옆으로 치워 둡니다. `.npmrc`는 npm이 실행할 프로그램(`git`, `node-gyp` 등)을
    지정할 수 있는데, 명령줄 flag가 이기는 것은 그 flag가 지정한 키뿐이기 때문입니다.
  - registry, user config, global config, `git`(`/bin/false`)은 명령줄에서 고정합니다. 계정의 npm 설정과 토큰도 쓰이지 않습니다.
    두 config는 임시 폴더의 서로 다른 빈 파일입니다. npm 9는 같은 파일(`/dev/null`)을 둘 다로 주면 거부합니다(2026-10-31).
  - npm에는 `PATH`·`HOME`·`LANG`·`TMPDIR`만 넘깁니다. GitHub 토큰, `npm_config_*`, `NODE_OPTIONS`는 넘기지 않습니다.
  - lockfile은 브랜치의 것이라 임의의 경로로 가는 링크를 만들 수 있습니다. 그래서 설치 뒤 모델 앞에서 한 번 검사합니다.
    링크가 checkout 밖을 가리키거나(`link_outside`), hard link·특수 파일이 있으면 설치한 패키지를 지웁니다.
    패키지가 가진 지시 파일(`CLAUDE.md`, `.claude/` 등)은 지웁니다.
  - 설치는 15분 안에 끝나야 합니다. 모델의 시간 제한은 provider의 `timeoutSeconds`(기본 7200초 = 2시간)이므로
    unit의 `TimeoutStartSec`는 그 둘과 checkout·patch 작업까지 넘기는 150분입니다. systemd가 모델이 아직 일하는
    pass를 먼저 죽이지 않게 하려는 값이라, `timeoutSeconds`를 7200보다 올리면 함께 올립니다.
  결과는 ledger의 `packages`(`installed` 또는 사유)와 로그 `packages not installed: …`에 남습니다.
  켜려면 갱신된 `pr-ci-auto-fix.service`를 ④처럼 다시 설치한 뒤, `read.env`에 한 줄을 더합니다.
  - **npm은 10 이상이어야 합니다**(CI는 npm 10.9). Ubuntu 패키지의 npm 9.2는 이 저장소 lockfile의 workspace를
    "package.json과 맞지 않는다"(`Missing: @tomverse/mobile-auth`)고 거부합니다. 그래서 설치 전에 `npm --version`을 읽고,
    10 미만이면 `npm_too_old:<버전>`으로 기록한 뒤 설치하지 않습니다.
  - unit의 PATH는 auto-fix 전용 npm(`/usr/local/lib/pr-ci-auto-fix-npm/bin`)을 맨 앞에 둡니다. 다른 계정의 npm은 바뀌지 않습니다.
    관리 계정에서 한 번 설치합니다. root 소유라 review 계정은 바꿀 수 없습니다. 관리 계정의 umask가 077이면
    폴더가 root만 읽는 `drwx------`로 생기고, review 계정은 그것을 건너뛰어 9.2를 씁니다(2026-11-02). 그래서
    `chmod`로 읽기와 실행만 엽니다. 확인 줄은 `10.9.9`여야 합니다.

    ```bash
    sudo npm install -g --prefix /usr/local/lib/pr-ci-auto-fix-npm --ignore-scripts --no-audit --no-fund npm@10.9.9
    sudo chmod -R go+rX,go-w /usr/local/lib/pr-ci-auto-fix-npm
    sudo -u review env PATH=/usr/local/lib/pr-ci-auto-fix-npm/bin:/usr/bin:/bin npm --version
    ```

**두 프로세스가 나눠 하고, 둘은 계정이 다릅니다.** 상태 보고와 같은 이유입니다. 모델은 `review`
계정으로 돌고, CI 로그와 브랜치 내용은 모델에게 그 계정이 읽을 수 있는 파일이나 프로세스 환경을
출력하라고 시킬 수 있습니다.

- **제안 pass(`bin/pr-ci-auto-fix.mjs`, `review` 계정, 5분마다 timer)**: GitHub를 **읽기 전용
  토큰**으로 읽고, 대상 PR을 하나 고르고, daemon이 마지막으로 읽은 Claude quota가
  `PR_CI_AUTO_FIX_MIN_REMAINING_PERCENT`(기본 30) 이상일 때만 모델을 부릅니다. 이 문턱은 구독 계정을 AMUX·검토와
  나눠 쓰는 몫을 지키는 값입니다. pass 하나가 몇 시간까지 돌 수 있고 재시도가 저절로 반복되므로 계정의 나머지를
  남겨 둡니다. 0으로 두면 문턱이 없어지고(`read.env`나 drop-in), 소진된 계정은 그래도 멈춥니다. 시간당 수정안 상한은
  없습니다(sender의 전송 상한은 요청을 늦출 뿐 버리지 않습니다).
  로그를 읽지 못하면 시도로 치지 않고 다음 pass가 다시 합니다.
- **모델이 받는 로그.** 실패한 job마다 로그 끝 16MB를 읽어, 실패를 말하는 줄만 앞뒤 몇 줄과 함께 뽑습니다.
  우선순위는 실패한 step의 마지막 출력(`##[error]Process completed with exit code N` 바로 위, 가까우면
  그 step의 `Run` 머리부터 최대 60줄)과 node:test의 `✖ failing tests:` 요약, 그다음 `##[error]`·`error TS…`,
  그다음 실패한 테스트 줄, 마지막으로 일반 `Error` 줄입니다. TAP의 `not ok … # TODO`·`# SKIP`은 실패가
  아니라서 뽑지 않습니다. step 출력을 맨 앞에 두는 것은 release record 검사나 `npm ci`처럼 결과를 평문으로만
  쓰는 실패가 다른 실패 줄을 남기지 않기 때문입니다(#3089·#2997, 2026-10-29). job 끝부분만 자르지 않습니다.
  실패 뒤에 이어지는 정리 단계 로그가 오류 줄을 밀어냈기 때문입니다(#3048, 2026-10-27). 실패 줄이 앞 job과
  같은 job은 이름만 적습니다(실패 줄이 없으면 실패한 step 이름으로 비교합니다). 전체는 600,000자(구독 CLI의 200,000 token 문맥 안에 들어가는 크기이고, 비용 한도가 아닙니다) 안에서 job마다
  몫을 나눕니다. 보통의 실패는 이보다 훨씬 작습니다.
- **모델의 답.** 모델의 마지막 답이 서버 로그(`ci-fix: #PR model said: ...`)와 ledger의 `answer`에 남습니다.
  실행이 실패하면 stderr도 `stderr`에 남습니다. `no_change`의 이유는 여기서 봅니다.
  답의 마지막 줄 `RESULT: fixed|transient|outside_rules|not_found`는 ledger의 `reason`이 되고, 상태 보고로
  Admin › QA·릴리스 › CI 입장 화면에 PR별로 보입니다(2026-10-27). 모델의 문장 자체는 앱으로 가지 않습니다.
- **기능이 바뀌면 저절로 다시 시도.** ledger는 시도마다 그때의 능력(`ability`)을 남깁니다. 이 모듈
  (`lib/ci-fix.mjs`, 프롬프트와 설치 경로)의 내용과, CI 수정이면 설치·manifest 스위치(`PR_CI_AUTO_FIX_INSTALL`, `PR_CI_AUTO_FIX_REGENERATE`)의 digest입니다.
  고치지 못했거나 검사에 거부된 head도, 그 뒤 능력이 바뀌면 라벨 없이 **한 번 더** 시도합니다. 스위치를
  켜거나 서버 checkout을 갱신한 경우입니다. 같은 능력으로는 다시 시도하지 않습니다. 보낸 수정은 대상이
  아니고, 한 pass에 하나·quota 문턱은 그대로입니다. 이 기록이 없던 예전 항목은 첫
  갱신 뒤에 한 번 다시 시도합니다(운영자 결정 2026-11-02: 운영자가 라벨을 붙여야만 다시 시도하는 것은
  자동화가 아니다).
- **다시 시도(운영자 결정 2026-11-16, 횟수 상한 없음).** 시도가 끝난 사유에 따라 셋입니다.
  - **저절로(`auto`).** `model_failed`·`model_timeout`·`error`·`not_published`·`digest_unresolved`와, 시작만 하고 끝을 못 적은
    시도(pass가 죽음)는 head에 대해 아무것도 말해 주지 않으므로, 사람이 라벨을 붙이지 않아도 다시 시도합니다.
    기다리는 시간은 시도마다 두 배입니다(30분, 1시간, 2시간, 4시간, 최대 6시간. ledger의 `attempts`).
    죽은 시도는 1시간이 지난 뒤부터입니다. 한 번 더 시도하는 데 쓰는 것은 구독 quota뿐이고, quota 문턱이 그 총량을 막습니다.
  - **모델의 답(`no_change`·`patch_refused`·`patch_too_large`)은 저절로 다시 시도하지 않습니다.** 같은 로그를 다시 읽으면
    같은 답이 나오므로 시도마다 quota만 씁니다. 라벨이나 능력 변화(위)가 있을 때만 다시 시도합니다.
  - **다시 분석(라벨, 횟수 제한 없음).** 운영자가 입장 화면에서 "다시 분석"을 누르면 입장 App이
    PR의 `ci:fix-again` 라벨을 뗐다가 다시 붙이고, 다음 pass가 그 head를 다시 시도합니다(ledger에 `retried`, 그 시도에만).
    서버는 PR의 이벤트에서 라벨이 붙은 시각을 읽어, 그 head의 **마지막** 시도보다 나중에 붙은 라벨만 요청으로 봅니다.
    그래서 예전 head나 예전 시도에서 남은 라벨은 다시 시도하게 하지 않고, 몇 번이든 다시 누를 수 있습니다.
    고치지 못함·분석 실패·검사 거부가 대상입니다. 입장 라운드는 보고에서 현재 head의 재시도가 **돌고 있는 것**
    (`started`)을 확인했을 때만 라벨을 뗍니다(보고가 없거나 기록이 빠진 것, 끝난 시도는 근거가 아닙니다. 끝난 뒤에
    운영자가 다시 눌렀을 수 있습니다). 라벨이 남아도 서버는 마지막 시도보다 새 라벨만 보므로 해롭지 않습니다.
- **모델이 볼 수 있는 것.** 이 계정에는 구독 자격증명(`~/.claude/.credentials.json`)이 있고, 모델이
  만든 patch는 공개 브랜치로 push되므로, 읽힌 비밀은 되돌릴 수 없이 유출됩니다. 그래서:
  - 도구는 Read/Edit/Write/Grep/Glob뿐이고 shell·MCP·네트워크는 막혀 있습니다.
  - `--settings`로 **인라인** deny 규칙을 줍니다(모델이 고칠 수 있는 파일이 아닙니다). 홈 전체,
    `/proc`(이 프로세스의 환경 = 읽기 토큰), `/etc`, `/run`, `/sys`, review 상태 폴더, outbox를
    읽기·쓰기 모두 막습니다. deny 규칙은 symlink 경로나 그 대상 중 하나만 맞아도 막습니다.
  - 그래서 checkout과 로그는 그 밖(`PR_CI_AUTO_FIX_WORK`)에 둡니다. 겹치면 pass가 시작하지 않습니다.
  - 지시·설정 파일(AGENTS.md, `.claude/` 등)은 PR base와 상관없이 develop의 것으로 바꾸고, 브랜치가 넣은 symlink는 모델을 부르기
    전에 모두 지웁니다.
  - patch가 서버를 떠나기 전 마지막 검사: binary·symlink 변경, 이 계정이 아는 비밀값(읽기 토큰,
    CLI에 넘기는 환경 변수, 자격증명 파일의 문자열 — 원문과 base64), 추가된 줄의 비밀 형태
    문자열(`sk-ant-`, `ghp_`, `github_pat_`, private key), 채우지 못한 `@sha256:RESOLVE`가 있으면 내보내지 않습니다.
  - 결과 patch는 outbox에 `<head sha>.json`으로 남깁니다. dispatch 토큰은 갖지 않습니다. 읽기
    토큰이 새어도 공개 저장소와 CI 로그를 읽는 것이 전부입니다.
- **sender(`bin/pr-ci-auto-fix-sender.mjs`, systemd `DynamicUser`)**: workflow를 dispatch할 수
  있는 유일한 토큰을 갖습니다. Node 내장 모듈만 쓰는 파일 하나이고, 운영자가 GitHub main에서
  root 소유 경로로 받습니다. outbox 파일은 `review` 계정이 쓰므로 필드 단위로 다시 만들고,
  GitHub가 받을 때까지 요청 하나를 보냅니다(head와 생성 시각으로 기록합니다). POST 전에 기록하므로 시간 초과, 연결 끊김,
  5xx처럼 결과를 모르는 요청(run이 시작됐을 수도 있음)은 다시 보내지 않고(제안 쪽이 head가 그대로인 것을 보고 `not_published`로
  새 요청을 만듭니다), GitHub가 4xx로 **거절한** 요청(run이 시작되지 않음)만 기록에서 빼고 1분, 2분, 4분 … 최대 30분 간격으로
  outbox에 있는 동안 계속 다시 보냅니다. 오래된 요청을 버리지 않고
  head당 전송 횟수 상한도 없습니다. 남은 상한은 한 시간에 최대 60건이며 이것은 늦출 뿐 버리지 않습니다(outbox를 쓰는 `review` 계정이
  위조해도 이 계정이 보낼 수 있는 양의 한계입니다). 예전 sender가 head만으로 남긴 기록은 그 시각 이전에 만든 요청을 보낸 것으로 봅니다.
  outbox의 30일 지난 파일은 제안 pass가 지웁니다(디스크 정리일 뿐, 보내는 쪽의 마감이 아닙니다).
- **판단의 경계는 workflow입니다.** dispatch 입력을 믿지 않고 GitHub 기록으로 다시 확인합니다
  (PR이 그 head에서 열려 있고 브랜치가 이 저장소의 것인지, 넘겨받은 run이 그 커밋에서 실패한 pull_request run이면서 그 workflow의
  최신 run인지 — reopen 등으로 같은 커밋에 새로 돈 green run이 있으면 거절합니다 —, 충돌이면 base 커밋이 PR의 base 브랜치에 있는지). 그 뒤 `scripts/pr-ci-auto-fix-guard.mjs`가 patch를 검사하고
  (binary 금지) 통과할 때만 `GH_AUTOMATION_PAT`으로 push합니다. 위조된
  outbox 요청이 할 수 있는 최악은 나쁜 모델 patch와 같고, guard가 둘 다 같은 기준으로 판단합니다.
- **기본은 꺼짐입니다.** 저장소 변수 `PR_AUTO_FIX_ENABLED`가 정확히 `true`가 아니면 workflow가
  아무것도 하지 않고, timer와 sender를 설치하지 않으면 서버도 아무것도 하지 않습니다.

### 켜기

이 변경이 **main**에 들어간 뒤에 합니다. `workflow_dispatch`는 기본 브랜치의 workflow를 돌리고,
sender 파일도 main에서 받습니다.

**① GitHub 웹(운영자).** fine-grained token 두 개를 `mposition/Tomverse` 하나에만 만듭니다.
값은 대화나 문서에 옮기지 않습니다.

- 읽기용: Actions **Read**, Pull requests **Read**(Metadata Read는 자동).
- dispatch용: Actions **Read and write**만. 이 권한은 workflow를 끄거나 run을 취소·삭제할 수도
  있으므로 sender 계정 밖으로 나가면 안 됩니다.

**② Ubuntu 검토 서버의 관리 계정 bash, 아무 폴더.** 토큰을 root만 읽는 파일에 씁니다. `read -s`라
값이 화면에 나오지 않고, `printf`는 bash 내장이라 프로세스 목록에도 나오지 않습니다.

```bash
sudo install -d -m 0700 /etc/pr-ci-auto-fix
read -rs -p "read token: " T; echo; printf 'PR_CI_AUTO_FIX_READ_TOKEN=%s\n' "$T" | sudo sh -c 'umask 077; cat > /etc/pr-ci-auto-fix/read.env'; unset T
read -rs -p "dispatch token: " T; echo; printf 'PR_CI_AUTO_FIX_DISPATCH_TOKEN=%s\n' "$T" | sudo sh -c 'umask 077; cat > /etc/pr-ci-auto-fix/dispatch.env'; unset T
sudo install -d -o review -m 0755 /var/lib/pr-ci-auto-fix /var/lib/pr-ci-auto-fix/outbox /var/lib/pr-ci-auto-fix/work
```

**③ 같은 서버 bash.** sender와 그 unit을 GitHub main에서 root 소유로 받고 켭니다.

```bash
RAW=https://raw.githubusercontent.com/mposition/Tomverse/main/tools/review-orchestrator
sudo install -d -m 0755 /usr/local/lib/pr-ci-auto-fix-sender
sudo curl -fsSL -o /usr/local/lib/pr-ci-auto-fix-sender/pr-ci-auto-fix-sender.mjs "$RAW/bin/pr-ci-auto-fix-sender.mjs"
sudo curl -fsSL -o /etc/systemd/system/pr-ci-auto-fix-sender.service "$RAW/deploy/pr-ci-auto-fix-sender.service"
sudo chmod 0644 /usr/local/lib/pr-ci-auto-fix-sender/pr-ci-auto-fix-sender.mjs /etc/systemd/system/pr-ci-auto-fix-sender.service
sudo systemctl daemon-reload && sudo systemctl enable --now pr-ci-auto-fix-sender
sudo journalctl -u pr-ci-auto-fix-sender --since "5 min ago"     # ci-fix sender started
```

**④ 같은 서버 bash.** "서버 업데이트 (drain)" 절차로 checkout을 갱신한 뒤 제안 pass를 설치합니다.
unit은 `/opt/...` 배치를 기준으로 쓰여 있으므로, 이 서버의 현재 배치(`/home/review/...`)로 경로를
바꿉니다(`systemctl cat review-orchestrator`의 `ExecStart`·`REVIEW_ORCH_CONFIG`와 같아야 합니다).
관리 계정은 `/home/review`를 읽지 못하므로 파일은 review 계정으로 읽습니다. 읽기가 실패해도
`sudo tee`는 unit을 빈 파일로 덮어쓰므로(2026-10-31에 실제로 그랬습니다), 임시 파일에 먼저 만들고
비어 있지 않고 `ExecStart`가 맞을 때만 설치합니다. `INSTALLED`가 나오지 않으면 `daemon-reload`를
하지 않습니다. reload 전까지 systemd는 이전 unit으로 계속 돕니다. 서버에 둔 drop-in(예:
`PR_CI_AUTO_FIX_MIN_REMAINING_PERCENT`)은 이 설치가 건드리지 않습니다.

```bash
D=/home/review/review-orchestrator/tools/review-orchestrator/deploy
T=$(mktemp)
sudo -u review cat "$D/pr-ci-auto-fix.service" | sed -e 's#/opt/review-orchestrator#/home/review/review-orchestrator#' \
  -e 's#/etc/review-orchestrator/config.json#/home/review/.config/review-orchestrator/config.json#' > "$T"
test -s "$T" && grep -q '^ExecStart=/usr/bin/node /home/review/review-orchestrator/' "$T" \
  && sudo install -m 0644 -o root -g root "$T" /etc/systemd/system/pr-ci-auto-fix.service && echo INSTALLED
rm -f "$T"
sudo cp "$D/pr-ci-auto-fix.timer" /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl start pr-ci-auto-fix && sudo journalctl -u pr-ci-auto-fix --since "5 min ago"
sudo systemctl enable --now pr-ci-auto-fix.timer
```

pass 로그 끝에 `ci-fix: {"outcome":"nothing_to_fix"}`(또는 `queued` 등)가 보이면 됩니다.
`ci-fix not started: ...`는 그 줄이 말하는 설정이 빠진 것입니다(종료 코드 64).

**⑤ GitHub 웹(운영자), 마지막.** 저장소 Settings › Secrets and variables › Actions ›
Variables에 `PR_AUTO_FIX_ENABLED` = `true`. 이것을 켜기 전에는 sender가 dispatch해도 workflow가
`skipped`로 끝납니다. 켜면 자동 push가 시작됩니다(승인 목록 6, 운영자 승인 2026-10-20).

**끄기**: 변수를 지우면 바로 멈춥니다. 서버 쪽은
`sudo systemctl disable --now pr-ci-auto-fix.timer pr-ci-auto-fix-sender`입니다. 시도 기록은
`<stateDir>/ci-fix/ledger.json`(14일), sender가 보낸 기록은
`/var/lib/private/pr-ci-auto-fix-sender/sent.json`에, GitHub이 거절한 전송의 시각(시간당 60건 상한에 함께 셈)은 같은 디렉터리의 `refused-posts.json`에 있습니다.

## 알려진 한계

- `--author`와 `--author-vendor`는 요청자가 스스로 밝히는 값입니다. 세 앱이 같은 Windows
  계정에서 돌기 때문에 앱마다 키를 나눠도 강제할 수 없습니다. 잘못 밝히면 같은 공급사가
  검토할 수 있으므로, 지시 파일의 호출 규칙이 앱마다 자기 이름을 쓰게 합니다.

## 저장 위치

`stateDir/jobs/<jobId>/` 아래에 `job.json`(접수 내용), `slots/<n>.json`(배정·결과),
`reviews/<n>.txt`(reviewer 원문)가 남습니다. 검토마다 `stateDir/worktrees/`에 새
worktree를 만들고 끝나면 지웁니다. reviewer 프로세스는 daemon의 환경을 물려받지
않고 허용 목록(`PATH`, `HOME` 등과 provider별 `passEnv`)만 받습니다.

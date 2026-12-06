# 이메일 알림 시스템 아키텍처 의사결정 문서

- 기준일: 2026-08-21
- 상태: **승인됨 (ADR).** 아키텍처·제공자·데이터 모델 결정이 확정되었습니다.
  marketing 계열은 **production 비활성**을 유지합니다(아래 결정 3).
- 작성 범위: 규제 요구사항 조사 + 저장소 현황 조사 + 아키텍처 권고
- 개정: **v29 (2026-09-21).** marketing 권한을 전역 opt-in에서 **국가 rule +
  호주 발신자 authority의 이중 판정**으로 개정합니다(승인 A·C·F). 0절 참조.
- **`R1`·`R2`·`R3`은 초안 §13의 미해결 질문 번호입니다.** 20절 위험 표의
  R1·R2·R3과 **다른 것**이며(그쪽은 위험 항목), 그래서 이 문서에서는 이름을
  함께 적습니다.
- 법적 성격: **법률 자문이 아닙니다.** 21절의 질문 목록 중 **아직 열린 것이 막는
  범위**를 전제로 씁니다 — 2026-09-16 개정(승인 A) 이후 전체 활성화의 선행 조건은
  **발송 도메인 평판**(초안 §13 R2)과 **싱가포르 수신거부 주소**(초안 §13 R3)이고,
  **EEA·영국은 그
  위에 두 가지가 더** 있습니다: soft opt-in을 근거로 쓰는 것은 **G**가, DE·FR·
  AT·CH 밖 국가로 보내는 것은 **21절 Q1의 잔여 국가별 확인**이 각각 막습니다(15.2).

---

## 0. 개정 이력

### v29 (2026-09-21) — marketing 권한은 국가 rule이 정합니다(S0, 승인 A·C·F 반영)

제품 소식 재설계 초안(docs/policy/email-product-news-redesign-draft.md) §11에서
소유자가 2026-09-16에 승인한 것을 **상위 계약에 반영**합니다. 결정은 그날
내려졌고, 이 개정은 그 결정을 계약이 말하게 하는 일입니다 — **새로 정하는 것이
없습니다.**

1. **C1이 바뀝니다.** "marketing은 전역 opt-in"에서 **"수신자 국가 rule + 호주
   발신자 authority, 둘 다 통과해야 발송"** 으로. 출발 값 표는 5.1.1에 새로
   넣었습니다. 값의 출처는 초안 §4.3이지만 **정본은 5.1.1의 표**이고, 거기에
   고정된 것은 **2026-09-16에 승인된 그 시점의 값**(초안 §11 A·C·F)입니다.
   초안은 문서 전체가 승인되지 않은 상태이므로 **그쪽 편집이 이 계약을 바꾸지
   못합니다** — 바꾸려면 이 ADR의 새 개정과 승인이 필요합니다. 표를 옮겨 적는
   것은 두 번째 진실을 만드는 일이므로, **무엇이 정본이고 값이 어디서 왔는지를
   표 옆에 적었습니다.**

2. **C8이 바뀝니다.** "묵시적 동의 미사용"에서 **"국가 rule이 허용하는 곳에서만"**
   으로. 실질은 **호주의 추론 동의 하나**입니다(초안 4.4의 관계 lifecycle).
   **EEA·영국 soft opt-in은 열리지 않았습니다** — G(외부 자문, 초안 §13 R1)가 회원국별로
   확인하기 전까지 `express_consent`로 닫혀 있습니다.

3. **5.6의 논거는 지우지 않고 범위를 좁혔습니다.** 그 절이 든 이유들 — 취득 맥락을
   사용자마다 저장해야 한다, 회원국별 해석이 갈린다 — 은 **EEA·영국에 대해서는
   그대로 유효하고**, 그래서 그곳이 닫혀 있는 이유이자 G의 질문지입니다. 바뀐 것은
   "전역"이라는 범위뿐입니다. 호주에서는 그 "맥락 저장"이 회피 대상이 아니라
   **설계 그 자체**(사건을 저장하는 관계 모델)이고, 미국·싱가포르는 원래 그 절의
   대상이 아니었습니다. **틀린 논거를 지우는 것과 옳은 논거의 적용 범위를 줄이는
   것은 다른 일이고, 이것은 뒤쪽입니다.**

4. **D4가 개정으로 표시됩니다.** 2026-09-15 승인(v8, Q2 해소)은 **그 시점의
   결정으로 유효**하고, 2026-09-16 승인 A·C가 그것을 개정했습니다. 21절 Q2는
   개정 이전 상태에 대한 해소로 남습니다 — 승인 기록을 지우면 "왜 한 번 그렇게
   정했었나"에 답할 수 없게 됩니다.

5. **`risk_accepted`는 국가 rule의 값이 아닙니다.** 승인 F(기존 78계정 전원 발송)는
   국가 rule **위에서** 내린 결정이고 초안 5.6에 따라 그렇게 기록됩니다. 근거가
   아니라 기록이며, **동의 기록을 지어내지 않습니다.** 5.1.1이 이것을 표 밑에
   적습니다 — 표 안에 한 줄로 넣으면 국가 rule처럼 읽히기 때문입니다.

6. **분류표가 우회로를 닫습니다.** 3.1의 6행(기능 업데이트)이 `service(동의 기반)`
   으로 적혀 있었습니다. `classification === "marketing"` **하나**가 발송 스트림·
   kill switch·한국 `(광고)`·싱가포르 `<ADV>`·unsubscribe 강제·관할권 fail-closed를
   켜므로, 낮춰 적으면 그 전부가 꺼집니다 — 제품 소식이 새 C1·C8을 지나지 않고
   나가는 길이 계약 안에 있었다는 뜻입니다. `release_notes`의 classification은
   **`marketing`**입니다(초안 §3). purpose는 여전히 뉴스레터와 별개이고, 분류가
   같다는 것과 스위치가 같다는 것은 다른 이야기입니다.

7. **권한 층과 표시·운영 층을 가릅니다.** 5.1의 "가장 엄격한 요건을 전역
   기본값으로"와 5.2의 "국가별 분기는 일곱 개가 전부"는 **표시·운영에 대해서는
   그대로 참**이고, 권한에 대해서만 거짓이 됐습니다. 두 절에 그 구분을 적었습니다 —
   한 표에 섞으면 "수신거부 링크를 어떻게 그리는가"와 "보내도 되는가"가 같은
   무게로 읽힙니다.

8. **15.2와 21절 Q1이 Q1을 전역 차단으로 말하고 있었습니다.** 전역 차단은
   아닙니다. 다만 **Q1 안에는 질문이 둘** 있고 개정이 답한 것은 하나뿐입니다 —
   승인 A/G가 정한 것은 **근거**(EEA·영국에서 soft opt-in을 쓸 수 있는가)이고,
   Q1이 남긴 **"DE·FR·AT·CH 밖 국가의 첫 캠페인 전 국가별 확인"은 근거가 아니라
   공통 baseline으로 아직 입증하지 못한 국가별 의무**에 대한 것이라
   `express_consent`로 보내는 EEA 발송에도 그대로 걸립니다. 활성화 전에 닫아야
   하는 것은 싱가포르 수신거부 주소(초안 §13 R3)와 발송 도메인 평판(초안 §13 R2)이고, **EEA·영국은
   그 위에 G와 Q1 잔여를 각각** 닫아야 합니다. 22절 A5는 전제가 사라져 개정 전
   기록으로 표시했습니다.

9. **A18을 아직 열린 결정으로 말하던 다섯 곳을 정정했습니다.** A18은 2026-09-14에
   **별도 Resend 계정**으로 결정됐고(22절), 1절 요약 8번·8.1·8.5·8.8·R23은 그
   전의 문장을 그대로 갖고 있었습니다. marketing 활성화의 선행 조건 목록에서 이것이 빠지므로,
   15.2의 남은 선행 조건은 발송 도메인 평판·싱가포르 수신거부 주소(초안 §13
   R2·R3, 그리고 EEA·영국의 G와 Q1 잔여)입니다.

**이 개정은 S0의 전부가 아닙니다.** 초안 §12의 S0 행이 담은 것 중 여기서 한
것은 **권한 계약(C1·C8·5.1.1·5.6)과 분류표, 그리고 그 둘이 만든 층 구분**입니다.
나머지는 아래 표에 있고, 각자의 gate와 함께 남습니다. (§12 자체는 일정이라
5.1.1의 snapshot이 고정하지 않으므로, 그 행이 늘어나면 이 표를 다시 맞춥니다.)

| 남은 S0 항목 | 언제까지 |
|---|---|
| ~~**IP 추정 국가** — 6.1·6.2와 `AGENTS.md`~~ | **개정됨(소유자 승인 2026-09-29).** 기록된 IP 추정은 더 강한 신호가 없고 모순이 없을 때 `estimated`로 판정에 쓰입니다(6.2 4단계). profile 없는 국가의 추정은 여전히 marketing을 열지 않습니다 |
| **기록 세 층과 승인 원장** — 10.2의 데이터 모델 | **S3 구현 전에** |
| **7.7·7.8** 한국 의무와 의무 상태 기록 | 해당 단계(S6) 전에 |
| **webhook·suppression 절 동기화** — 9.6, 12.3, 12.4, 13.5, 13.7, 14.4 | 해당 단계 전에. 13.2·13.3·10.1·10.2는 v26~v28이 이미 옮겼습니다 |

**코드는 이 개정으로 바뀌지 않습니다.** `CONSENT_REQUIRED_PURPOSES`는 여전히 세
marketing purpose를 기본 off로 두고, 국가 rule을 읽는 모델(`ReleaseNotesCountryRule`)은
아직 존재하지 않습니다(초안 §12 S5). 계약이 먼저 바뀌고 구현이 따라옵니다 —
반대로 하면 구현이 무엇을 구현하는 것인지 적힌 곳이 없습니다.

### v28 (2026-09-21) — 설정 행은 당분간 남깁니다(deploy D-2 보류)

v27 2번은 판정 기준 설정의 `AppSetting` 행을 "그 다음 배포(D-2)"가 지운다고
적었습니다. 그 문장은 **순서**에 대해서는 맞습니다 — 코드가 먼저고 행이 나중
입니다. 다만 그보다 앞선 질문에는 답하지 않았습니다: **지울 필요가 있는가.**
지금은 아니오입니다.

1. **저장된 값이 `causes`이므로 그 행은 지금 안전장치입니다.** 행이 없을 때
   무슨 일이 일어나는지는 **어느 build가 서비스 중인가에 따라 다르고**, 초안은
   그것을 "D-1 이전 build"로 뭉뚱그렸습니다. 독립 검토가 갈라서 보라고 했고,
   갈라 보니 **지금 production이 가장 나쁜 칸에 있습니다.**

   | 서비스 중인 build | 행이 없을 때 |
   |---|---|
   | A·B 이전 | key를 모르므로 읽지 않음. cutover 이후 롤백 금지 대상인 것은 그대로 |
   | **B ~ 현재 main(`9e4fd0c5`)** | send가 **entry로 복귀**. 콘솔은 거절하지 않고 **legacy entry 해제 경로를 실행**. preference 켜기가 purpose 원인을 **전부** 해제할 수 있음. 삭제 접수가 purpose별 사본 생성 |
   | C-1 | send가 entry로 복귀. 콘솔은 `authority_changed`로 거절. preference의 넓은 해제, privacy 중복 |
   | C-2 | send는 계속 원인을 읽되 incident. 콘솔 거절, 좁은 preference blocker, privacy 중복 |
   | D-1 이후 | reader 없음 |

   **초안은 "콘솔이 거절한다"고 적었는데 그것은 C-1·C-2의 이야기이고 현재
   main에는 틀립니다.** main은 거절하는 대신 legacy 해제 경로를 타므로 더
   위험합니다.

   **그리고 reader가 셋이 아니라 넷입니다.** B부터 C-2까지는 **cutover 도구**도
   이 행을 읽습니다. 행이 없으면 `entry`로 판단해 얼어붙은 entry와 원인을
   대조하고, `--repair`가 **그 사이 해제된 억제를 "빠진 원인"으로 읽어
   `reconcile:entry:` 출처로 되살립니다**(v26 5번). 누군가 의도적으로 푼
   주소가 다시 막힙니다.

   **지우는 쪽이 위험을 만들고 남기는 쪽이 롤백을 지킵니다.** 값이 `causes`인
   것은 cutover가 적용된 환경이라는 뜻이고, v26 6번이 **이 build는 cutover가
   적용·검증된 환경에만 갈 수 있다**고 못박았으므로 여기서 다루는 환경은 전부
   그 환경입니다.

2. **지금 특히 그렇습니다 — main에 C-1·C-2·D-1이 하나도 없습니다**(2026-09-21
   확인, main `9e4fd0c5`). production은 아직 entry 시대 코드이고, 그 build에게
   이 행은 **"원인을 보라"고 말해 주는 유일한 것**입니다. 지금 지우는 것은
   production을 *아직 오지도 않은 배포의 롤백 상태*로 만드는 일입니다.

3. **지울 수 있게 되는 조건은 둘이고, 둘 다 관측으로 확인합니다.** 초안은
   "rollback floor가 올라가 있다"로만 적었는데, v24 12번의 rollback floor는
   **정책 문장이지 관측값이 아닙니다.** 두 번째 초안은 그것을
   `.github/RELEASE_CHECKLIST.md`의 `Rollback SHA` 칸으로 바꿨는데 **그것도
   증거가 아닙니다** — 그 파일은 빈 템플릿이고, 그 칸은 selective release와
   hotfix 구획에만 있습니다. 평범한 `develop → main` 릴리스는 그 칸을 요구하지
   않습니다. **템플릿에 칸이 있다는 것은 어떤 릴리스의 rollback 대상을 관측한
   것이 아닙니다.** 독립 검토가 두 번 짚었고, 두 번 다 제가 "적을 자리"를
   "적힌 값"으로 착각한 것입니다.

   실제로 물어야 하는 것은 둘입니다.

   - **지금 무엇이 도는가** — `GET /api/build-info`가 보고하는 production의
     실제 SHA가 설정 reader 없는 트리이다. 관측 시각·deployment id와 함께
     적습니다.
   - **되돌리면 무엇이 도는가** — D-1을 production에 넣은 릴리스의 기록
     (`.github/audits/release-<날짜>__<sha>.md`, 7.9.1이 정한 이름)이 그 답을
     **채워진 값으로** 갖고 있고, 그 대상 역시 reader 없는 트리이다. 그 기록의
     rollback 칸이 SHA가 아니라 결정문인 경우도 있습니다(2026-08-16 기록이
     그렇습니다 — "이 릴리스의 rollback은 SHA가 아니다"). 그때는 **그 결정이
     D-1보다 오래된 대상을 가리키지 않는다**는 것이 조건입니다.

   그 릴리스 기록에 되돌릴 대상이 아예 적혀 있지 않다면, **D-2를 하기 전에
   그것부터 적습니다** — 공통 릴리스 머리글에 칸을 더하든 D-2 전용 증거 기록을
   남기든, 없는 값을 추론으로 메우지는 않습니다.

   **develop의 D-1 commit에 대한 ancestry만으로 판단하지 않습니다.** selective
   release나 cherry-pick이면 계보가 달라지고, 그때 ancestry는 참인데 서비스
   중인 코드는 아닐 수 있습니다. 묻는 것은 계보가 아니라 **지금 무엇이 돌고
   무엇으로 되돌아가는가**입니다.

   둘 다 참이면 이 행은 **어떤 build도 읽지 않는 행**이 되고, 삭제는 비로소
   정리가 됩니다. 그 전까지는 남깁니다.

4. **정적 gate를 둡니다.** 초안은 "읽는 코드도 지우는 코드도 없으니 막을 기계가
   없다"고 적었는데, 그것은 **지금 상태**에 대한 말이고 위험은 미래에
   있습니다 — 원래 계획을 기억한 사람이 D-2 migration을 쓰고, 그것이 D-1과
   **같은 production release에 실리는 것**입니다. migration은 새 build보다 먼저
   돌므로 그 순간 서비스 중인 것은 B 시대 build이고, 위 표의 두 번째 줄이
   그대로 일어납니다 — **send가 entry로 복귀하고, 그만 보내라고 한 사람에게
   메일이 나갑니다. 그것은 되돌릴 수 없습니다.**

   그래서 `tests/emailSuppressionAuthorityRowRetention.test.mjs`가 **활성
   migration 전체에 `email.suppressionReadAuthority`가 등장하지 않는다**는 것을
   고정합니다. 주석에 적힌 key도 거절합니다 — fail-safe 쪽이 맞고, 주석을 골라
   내는 parser는 이 gate가 막으려는 것보다 큰 물건입니다.

   3번의 조건이 충족되면 **이 테스트를 지우는 것이 D-2의 첫 단계**이고, 그
   commit이 두 가지를 인용합니다: D-1 릴리스 기록의 경로와 그 안의 되돌릴 대상,
   그리고 `/api/build-info` 관측값(SHA·deployment id·관측 시각). 테스트를 지우는
   행위가 곧 "조건을 확인했다"는 선언이 되도록, 그리고 그 선언이 무엇에
   기대는지가 같은 commit에 남도록.

   행이 남아 있어도 이 build에 아무 효과가 없다는 사실은
   `tests/integration/email-suppression-authority.db.test.ts`의
   `a setting row left behind by an earlier deploy changes nothing`이 계속
   고정합니다.

5. **7.4 설계표와의 차이가 하나 더 늘었습니다.** 표의 D 행은 설정 제거를 한
   배포로 적었고, v27이 그것을 D-1·D-2로 나눴으며, v28은 D-2를 조건부로
   미룹니다. 표는 그대로 두고 갈라진 지점을 여기에 적습니다.

### v27 (2026-09-21) — 판정 기준 설정을 없앱니다(deploy D-1)

deploy D의 앞쪽입니다. v26이 send 경로를 설정과 무관하게 만들었고, 이 배포는
**설정을 읽는 코드를 없앱니다.** 행 자체는 다음 배포(D-2)가 지웁니다.

1. **설정을 읽는 곳이 없어집니다.** `readSuppressionAuthority`,
   `SUPPRESSION_READ_AUTHORITY_KEY`, `suppressionReadAuthorityFromValue`,
   `SuppressionReadAuthority`가 사라집니다. v26이 읽기를 남긴 이유는 `entry`로
   되어 있는 것이 **조용하지 않고 시끄럽도록** 하는 것이었고, 그 경고
   (`EMAIL_SUPPRESSION_AUTHORITY_BELOW_FLOOR`)가 가리킨 것은 **되돌릴 수 있는
   상태**였습니다. v26이 배포된 순간 되돌리는 길은 이미 없어졌으므로, 지금 그
   경고가 하는 일은 **고칠 것이 없는 설정을 고치라고 말하는 것**입니다. 경고도
   함께 사라집니다.
2. **행 삭제는 이 배포가 아닙니다.** migration은 새 코드보다 **먼저** 돌므로,
   D-1의 migration이 행을 지우면 그 사이 서비스 중인 build는 v26입니다.

   **발송은 그 창에서도 안전합니다.** v26의 `suppressionCheck`는 설정과 무관하게
   원인을 읽습니다. 이 항목의 초안은 그 몇 분을 "그만 보내라고 한 사람에게 메일이
   나가는 시간"이라고 적었는데 **그것은 틀렸습니다** — 그렇게 되려면 C-1 이전
   build가 살아 있어야 하고, 배포 순서가 그것을 막습니다. 독립 검토가 잡았고,
   틀린 근거로 옳은 순서를 지키는 것은 그 순서를 다음에 아무나 바꿀 수 있게
   두는 일이라 여기 적습니다.

   **실제로 걸리는 것은 v26이 아직 설정을 보는 세 경로**이고, 셋 다 메일이 아니라
   상태입니다.

   - 콘솔의 해제가 `authority_changed`로 거절합니다. 운영자에게는 화면이 고장 난
     것으로 보이고, 그동안 어떤 suppression도 해제할 수 없습니다.
   - `applyPreferenceChange`가 좁은 목록으로 떨어집니다. 그 목록은
     `privacy_request`만 알아보므로, 전역 complaint나 purpose의 manual hold가
     있는 사람이 marketing purpose를 **다시 켤 수 있게** 됩니다. 메일은 나가지
     않지만(발송 판정은 원인을 봅니다) preference 행과 동의 기록이 잘못 쓰입니다.
   - 삭제 접수가 purpose마다 분류 정지의 사본을 다시 씁니다.

   셋 다 되돌릴 수 있지만 셋 다 **사용자 상태에 대한 잘못된 쓰기이거나 운영자
   화면의 중단**이고, 창을 만들지 않으면 전부 일어나지 않습니다. 그래서 순서는
   **코드 먼저, 행은 그 다음 배포(D-2)**입니다.

   **이것은 7.4 설계표와의 차이이므로 여기 적어 둡니다.** 그 표의 D 행은 설정
   제거를 한 배포로 적었고, C가 C-1·C-2로 나뉘기 전에 쓰였으므로 위의 세 경로가
   앞 build에 남는다는 것을 전제하지 않았습니다. 나누는 쪽이 창을 없앱니다.

   행이 남아 있어도 — 그리고 `entry`라고 적혀 있어도 — 이 build에는 아무 효과가
   없다는 것은 `tests/integration/email-suppression-authority.db.test.ts`가 그
   키를 문자열로 직접 써 넣고 고정합니다. **그 테스트가 고정하는 것은 한 방향
   뿐입니다** — 이 build가 서비스 중이면 행이 남아 있어도 무해하다는 것이고,
   반대 순서를 안전하게 만들어 주지는 않습니다.
3. **cutover 도구를 지웁니다.** `npm run email:suppression-cutover`와 그것이
   부르던 module·script, 그리고 그 게이트였던 `suppressionParity`입니다(경로는
   commit에 있고 여기 적지 않습니다 — 없는 파일을 가리키는 문장은 안내가 아니라
   오안내입니다). 그 도구가 하던 일은 설정을
   바꾸는 것 하나였고, 바꿀 설정이 없습니다. parity는 entry와 원인을 비교하는
   것인데 entry는 2026-09-21 이후로 갱신되지 않으므로, **비교할 두 번째 답이
   없습니다** — 남겨 두면 그 사이에 해제된 억제를 "빠진 원인"으로 읽는 보고서가
   됩니다(v26 5번).
4. **fence도 사라집니다.** `holdSuppressionFence`는 **cutover만이 배타로 잡는**
   키를 공유 모드로 잡는 것이었습니다. 배타로 잡는 쪽이 없어지면
   `pg_advisory_xact_lock_shared`는 아무것도 막지 않고 매 획득이 즉시 성공합니다.
   **없는 보호를 여덟 곳이 주장하는 것은 보호가 없는 것보다 나쁩니다** — 다음에
   읽는 사람이 suppression 쓰기가 무언가에 대해 직렬화된다고 믿게 됩니다. 실제로
   직렬화하던 것은 `lockSuppressionAddress`이고, 이제 그것이 첫 번째입니다.
   잠금이 하나가 되면서 **두 잠금 사이의 순서 계약과 그 순서를 어겨서 생기는
   교착도 같이 없어집니다.** §9의 "cutover는 in-flight 발송만큼 fence를
   기다립니다"는 해당 없음이 됩니다.
5. **해제 거절은 네 상황에서 세 상황이 됩니다.** `authority_changed`가
   사라집니다 — 판정 기준이 바뀔 수 없으면 "진행 중에 바뀌었다"는 답이 나올 수
   없습니다. 남는 것은 digest가 달라졌거나 손잡이가 더 이상 활성이 아니면
   `approval_stale`, 그런 id가 아예 없으면 404, 그리고 `unliftable`입니다
   (v25 6번).
6. **preference 켜기의 entry 시대 목록이 사라집니다.** v16 7번은 판정 기준이
   `entry`일 때도 `privacy_request`면 거절하라는 **좁은 목록**이었고, 그 좁음의
   이유는 entry 판정이 분류 원인을 볼 수 없다는 것뿐이었습니다. 이제 목록은
   하나이고 그것이 넓은 쪽입니다 — purpose의 unsubscribe가 아닌 모든 원인,
   marketing 분류 정지, soft bounce가 아닌 전역 원인.
7. **삭제 접수가 purpose마다 쓰던 분류 원인의 사본이 사라집니다.** 같은 이유로
   있던 것이고(entry 판정에 분류 원인이 보이지 않음), 분류 원인 하나가 marketing
   전부를 막습니다. purpose마다 복제된 privacy request는 보증이 아니라 **나중에
   질문에 답하기 어려운 기록**입니다.
8. **모듈 이름은 그대로 둡니다.** `lib/emailSuppressionAuthority.ts`와
   `lib/emailSuppressionAuthorityCore.ts`에는 더 이상 권위가 없지만, 두 경로는
   `PROMPT_REFINER_RUNTIME_SOURCE_PATHS`와 20260918130000의 CHECK 제약이 고정하고
   있습니다 — 이름을 바꾸는 것은 durable approval contract를 바꾸는 일이고, 더 나은
   이름이 값할 만한 결정이 아닙니다. 두 파일의 머리말이 그 사실을 적습니다.
9. **되돌리기.** 이 배포의 rollback은 이전 코드를 다시 배포하는 것이고 데이터는
   건드리지 않으므로 되돌릴 수 있습니다. 원인으로 돌아갈 수 없게 된 것은 v26이며
   (entry 쓰기가 멈춘 시점), D-1이 새로 만드는 비가역성은 없습니다.

### v26 (2026-09-21) — entry 쓰기가 멈춥니다(deploy C-2)

deploy C의 뒤쪽입니다. 앞쪽(C-1, v25)이 콘솔을 원인 기준으로 옮겼고, 이제
`SuppressionEntry`를 쓰는 곳이 없어집니다.

1. **보내도 되는지는 원인이, 설정과 무관하게 정합니다.** 이것이 이 배포가
   send 경로에 가하는 변경이고 단순화가 아닙니다. 아무도 entry를 쓰지 않으므로
   그 표는 **쓰기가 멈춘 순간의 스냅샷**입니다 — 그 뒤에 기록된 hard bounce,
   complaint, privacy 요청이 전부 빠져 있고, 그것을 읽으면 **그만 보내라고 한
   사람에게 메일이 나갑니다.** 그 표를 고르는 설정을 존중하는 것은 틀리라는
   요청을 존중하는 것입니다.
   설정은 그래도 읽습니다 — `entry`로 되어 있는 것이 조용하지 않고 시끄럽도록
   (`EMAIL_SUPPRESSION_AUTHORITY_BELOW_FLOOR`). 설정 자체는 deploy D가 없앱니다.
2. **entry 쓰기 여덟 곳이 사라집니다.** `recordSuppression`의 upsert,
   `removeSuppression` 전체, 해제 시 selector 삭제, preference 복구의 삭제,
   provider 이벤트의 `syncSoftBounceEntry`(생성·수정·삭제), 영구 bounce 복구의
   생성·수정입니다.
3. **entry의 병합 규칙도 같이 사라집니다.** `privacy_request`는 덮어쓰지 않는다,
   영구 사유를 일시 사유로 낮추지 않는다 — 이 규칙들은 **한 행이 여러 사실을
   대신해야 했기 때문에** 있었습니다. 원인은 각자 한 행이고 판정이 전부를
   읽으므로, complaint 뒤에 온 soft bounce는 complaint를 **대체하지 않고 옆에
   섭니다.** 적어야 하는 규칙은 잘못 적을 수 있는 규칙입니다.
4. **거울을 만들던 trigger를 제거합니다**(20260921090000). 쓰기가 없으면 비출
   것도 없고, 아무도 하지 않는 쓰기에 걸린 trigger는 **없어진 것을 아무도
   눈치채지 못하는 장치**입니다. **표는 남깁니다** — 원인이 생기기 전의 억제
   목록을 담은 유일한 기록이고, 쓰지 않는 표는 싸지만 되살릴 수 없는 표는
   비싸기 때문입니다.
5. **cutover 도구는 이미 전환된 환경에서 거절합니다**(`already_cut_over`).
   그 도구는 entry와 원인을 비교하고 `--repair`로 원인을 **씁니다.** 전환 뒤의
   entry는 스냅샷이므로, 그 비교는 그 사이에 해제된 억제를 "빠진 원인"으로 읽고
   복구가 그것을 되돌려 놓습니다 — 누군가 의도적으로 푼 주소가 다시 막히고,
   출처에는 `reconcile:entry:`가 적힙니다. 던지지 않고 보고로 거절하므로 dry
   run은 여전히 상태를 답합니다.
6. **배포 순서가 계약입니다.** 이 build는 cutover가 **적용되고 검증된** 환경에만
   갈 수 있습니다. staging·production 모두 2026-09-17에 전환했고, 그것이 이
   배포의 전제입니다. A/B와 같은 promotion에 C를 실을 수 없다는 규칙은 그대로
   입니다.
7. **deploy A·B의 거울을 고정하던 테스트는 지웁니다**, 약한 주장으로 고쳐 쓰지
   않고. trigger가 옮겨 준다는 테스트, 병합 규칙이 거절해도 원인은 남는다는
   테스트, entry를 해제하면 뒤의 원인이 풀린다는 테스트가 그것입니다. 없어진
   장치를 계속 시험하는 테스트는 초록색인 채로 아무것도 지키지 않습니다.

### v25 (2026-09-20) — 운영 콘솔이 원인을 읽습니다(deploy C-1)

재설계 초안(docs/policy/email-product-news-redesign-draft.md) 7.4의 deploy C를
둘로 나눈 앞쪽입니다. 뒤쪽(C-2)은 `SuppressionEntry` 쓰기 전부와 A 단계의
trigger를 걷습니다.

**왜 나눴는가.** 콘솔이 entry를 읽는 동안 entry 쓰기를 멈추면, 그 순간부터
새 hard bounce·complaint·privacy 요청이 **화면에 나타나지 않고 해제할 수도 없는**
창이 생깁니다. 차단은 원인이 하고 있으므로 메일은 멈춰 있는데, 운영자는 왜
멈췄는지 볼 수 없습니다. 그래서 콘솔을 먼저 옮깁니다 — entry와 원인이 **아직
일치하는 동안** 하는 이동이라 동작이 바뀌지 않고, 되돌리기도 쉽습니다.

1. **목록은 selector 단위입니다.** 한 줄은 주소·scope·purpose 하나이고, 그 위의
   **활성 원인 전부**를 함께 보여 줍니다. 차단 효과는 원인들의 합이므로 원인마다
   한 줄을 그리면 같은 주소가 세 번 나오고, 운영자가 차단의 3분의 1을 해제하도록
   부추깁니다. 화면은 원인마다 표 행을 그리되 주소와 범위가 그 행들을 `rowSpan`
   으로 덮습니다 — 한 칸 안에 목록 넷을 세로로 쌓으면 하나가 줄바꿈하는 순간
   이유와 날짜의 대응이 어긋납니다.
2. **행 수 상한은 selector에 걸고 DB가 겁니다.** 원인을 `limit × n`개 읽어
   메모리에서 묶으면 **행이 아니라 행 안이 잘립니다** — 창 경계에 걸친 selector는
   원인 일부만 가진 채 표시됩니다. 빠진 것이 하필 `privacy_request`면 운영자는
   **해제 뒤 주소가 깨끗해진다고 믿고** 누르는데 그 원인은 그대로 남고, 빠진 것이
   `complaint`면 두 번째 관리자가 필요하다는 사실이 누른 뒤에야 나타납니다.
   해제는 행이 아니라 **행렬이 허용하는 원인들**에 걸리므로, 잘린 행이 만드는 것은
   예상 밖의 거절이 아니라 예상 밖의 결과입니다. 그래서 selector를 먼저 고르고, 그
   selector들의 원인은 **상한 없이** 다시 읽습니다.
3. **만료된 원인은 목록에서 빠집니다.** `expiresAt`가 지난 soft bounce는 아무
   메일도 막지 않으며, 그것을 계속 보여 주는 화면은 없는 것을 해제하라고 시키는
   화면입니다. 판정은 읽는 쪽에 있습니다.
4. **손잡이는 cause id이고, 그 자신이 활성이어야 합니다.** entry id는 C-2가
   쓰기를 멈추는 행을 가리키므로 그때 콘솔이 눈먼 상태가 됩니다. 다만 해제·만료된
   cause도 **selector 이름은 계속 맞으므로**, 그것을 따라가면 지금 그 자리에 살아
   있는 다른 원인을 읽게 됩니다. 열린 채 방치된 화면에서 오래된 soft bounce를
   해제하면 그 사이 생긴 unsubscribe가 풀리고, 그만 보내라고 한 사람에게 다시
   메일이 갑니다. 그래서 죽은 손잡이는 아무것도 해석하지 못합니다.
5. **해제 요청은 화면이 본 원인 집합의 이름을 함께 보냅니다**(`causeSetDigest`,
   필수). 서버가 그 순간 스스로 읽은 집합은 **정의상 승인된 집합**이라 비교가
   아무것도 비교하지 않습니다. 목록 조회 뒤에 추가된 원인이 아무도 보지 못한 채
   해제되는 경로가 바로 그것입니다. 보낸 이름과 현재 집합의 이름이 다르면
   `approval_stale`이고, **판정은 주소 잠금 안에서 다시 계산한 값으로** 합니다 —
   route의 이른 거절은 승인을 요청하기 전에 멈추기 위한 것이지 판정이 아닙니다.
   **id 목록이 아니라 digest입니다.** `SuppressionCause`는 append-only이고 한
   selector가 가질 수 있는 활성 원인 수에 제한이 없는데(공급자가 soft bounce를
   재시도할 때마다 행이 늘어납니다) 목록은 그 전부를 돌려줍니다. 그래서 id를
   실어 보내는 계약은 **본문 한도가 떨어지는 자리에 개수 상한을 만들고**, 그
   너머의 selector는 보이지만 영원히 해제할 수 없게 됩니다 — 전부 보내면 본문이
   거절되고, 덜 보내면 집합이 다르며, 그 사이의 요청은 존재하지 않습니다. 한도를
   올리는 것은 벽을 옮길 뿐입니다. 64자 hex는 움직이지 않습니다.
   digest는 정렬 후 계산하므로 어느 쪽의 순서에도 기대지 않고, 비밀도 서명도
   아닙니다 — 집합의 이름일 뿐이고 서버는 DB에서 다시 계산합니다.
6. **거절 코드는 네 상황을 구분합니다.** 보낸 digest가 현재와 다르면
   `approval_stale`, 손잡이가 **해석은 됐지만 더 이상 활성이 아니면**도
   `approval_stale`, 그런 id가 **아예 없으면** 404, authority가 `entry`이면
   `authority_changed`입니다. 죽은 손잡이를 404로 답하면 화면이 낡았을 뿐인
   운영자에게 **suppression이 사라졌다**고 말하는 것이 됩니다.
   네 갈래는 `tests/integration/admin-suppression-lift-route.db.test.ts`가
   route에서 직접 고정하며, 거절 전후의 **원인·entry·감사·승인 행 전체를 비교**해
   suppression 상태가 바뀌지 않았음까지 봅니다(개수가 아니라 diff입니다 — 죽은
   손잡이 사례는 이미 해제된 원인을 갖고 시작합니다). 거절도 rate limit은
   소비하므로 그 bucket은 이 비교의 **범위 밖**이며, 공짜로 재시도할 수 있는
   거절은 거절이 아니기 때문에 그렇게 둡니다.
7. **감사의 대상은 손잡이가 아니라 원인 집합입니다**
   (`targetType: "SuppressionCauseSet"`, `targetId`는 digest). 손잡이는 목록이
   맨 앞에 놓은 cause일 뿐이고 해제 행렬은 그것으로 해제하지 않습니다 —
   `manual`과 나중에 생긴 `privacy_request`를 가진 주소는 manual만 해제되고
   privacy request는 남는데, **손잡이는 privacy request**입니다. 그것을 대상으로
   적으면 **법적 기록이 제거된 것처럼 읽히는 불변 기록**이 남습니다.
   그래서 metadata는 실제로 해제된 것과 남은 것을 나눠 적고, 그 값은 **결정이
   내려지는 transaction 안에서** 넘어옵니다. 손잡이는 `viaCauseId`로, 운영자가
   어느 줄에서 눌렀는지로만 남습니다.
8. **주소 공개(D10)는 활성 원인에만 답합니다.** entry는 해제될 때 삭제되므로 그
   id는 suppression이 끝나는 순간 주소로 풀리지 않게 됐습니다. cause는 append-only
   라 영원히 남고, 그대로 두면 화면에 찍혔던 모든 id와 감사 기록 속 id가 **가린
   주소를 되돌리는 영구 손잡이**가 됩니다. 공개는 지금 화면에 있는 줄을 위한
   것이고, 해제·만료된 원인은 그 줄이 아니므로 모르는 id처럼 답합니다.
9. **entry는 selector로 지웁니다**, id가 아니라. C-2 이후에는 지울 행이 없고,
   0건 삭제는 실패가 아닙니다 — 이 경로가 그 변화를 넘어 계속 동작해야 합니다.
10. **authority가 `entry`이면 해제를 거절합니다.** 이 build의 콘솔은 cause id를
   나눠 주므로 entry 경로는 그 id를 해석하지 못하고, 404는 "그 suppression은
   사라졌다"로 읽힙니다. 실제로 일어난 일은 설정이 이 build의 바닥 아래로
   되돌아간 것이므로, 그렇게 말하고 아무것도 바꾸지 않습니다.
   **이 배포의 rollback floor는 원인 전환(2026-09-17)입니다.** 이 조합은 route
   테스트로 고정돼 있고 readiness가 거부하지는 않습니다 — 그 상태에서 GET은
   원인을 보여 주고 POST만 거절하므로, 되돌린 운영자는 **권위 없는 목록을 보며
   해제 수단을 잃습니다.** D 이전에 readiness 판정을 붙이는 것이 남은 일입니다.
### v24 (2026-09-20) — 계정 분리의 축소(contraction)

v20(S1b-2b)이 확장 전용으로 남긴 비계를 걷습니다. 재설계 초안
(docs/policy/email-product-news-redesign-draft.md) 7.4의 C56·C72입니다.

**한 migration이 아니라 셋이고, 나눈 기준은 테이블입니다.**

| | 파일 | 대상 |
|---|---|---|
| 1 | `20260920100000_email_delivery_message_id_unique` | `EmailDelivery`에 unique 생성 |
| 2 | `20260920100100_email_webhook_account_contraction` | `ProviderWebhookEvent`의 옛 unique와 default 제거 |
| 3 | `20260920100200_email_delivery_drop_redundant_index` | `EmailDelivery`의 중복 일반 index 제거 |

1. **한 transaction은 한 테이블만 잠급니다.** 이것이 나눈 이유이고 정리가 아닙니다.
   webhook 처리는 `ProviderWebhookEvent`를 쓰고 나서 `EmailDelivery`를 갱신합니다.
   한 migration이 `EmailDelivery`의 SHARE를 commit까지 쥔 채
   `ProviderWebhookEvent`의 ACCESS EXCLUSIVE를 요청하면 **반대 순서**가 되고, 처리
   중인 webhook 하나와 정확히 교착합니다. 지는 쪽은 긴 index 빌드가 통째로 버려지거나
   기록되지 못한 bounce입니다. `lock_timeout`은 이것의 답이 아닙니다 — 보통
   deadlock detector가 먼저 둘 중 하나를 abort합니다.
2. **중간 상태는 어느 것도 나쁘지 않습니다.** 1만 적용된 상태는 webhook 비계가
   그대로인 채 delivery unique만 생긴 것이고, 2만 더해진 상태가 계약이 말하는 끝이며,
   3은 중복 index 제거일 뿐입니다.
3. **옛 `(provider, providerEventId)` unique를 제거합니다.** 계정이 다르면 같은
   provider 사건 id라도 **다른 사건**이고, 그것을 말하는 것이 계정 포함 unique입니다.
   옛 것은 marketing 사건을 transactional 사건과 충돌한다며 거절할 수 있었습니다.
   그것은 20260821090000이 `CREATE UNIQUE INDEX`로 만든 **index**이지 constraint가
   아니므로 `DROP INDEX`가 지우는 문장입니다. migration은 그래도 `DROP CONSTRAINT`를
   **먼저** 두는데, 만약 어딘가에서 constraint로 존재한다면 `DROP INDEX`는 건너뛰는
   것이 아니라 dependency 오류로 **실패**하고 `IF EXISTS`는 그것을 덮지 않습니다.
   **이로써 아래 v20이 적은 동작이 바뀝니다.** 다른 계정에 같은 사건 id가 있을 때
   `EMAIL_WEBHOOK_EVENT_ID_COLLISION`으로 실패하고 provider가 재시도하던 경로는
   더 이상 정상 경로가 아닙니다 — 그 사건은 이제 **자기 행으로 저장됩니다.**
   handler의 그 분기는 남아 있지만, 이제는 "삽입되지도 않았고 읽히지도 않았다"는,
   계정 포함 unique 아래에서는 일어날 수 없어야 하는 상태를 시끄럽게 알리는
   역할입니다. incident 문구도 그렇게 바뀌었습니다.
4. **`ProviderWebhookEvent.providerAccount`의 default를 제거합니다.** writer는 하나이고
   항상 계정을 말합니다. default는 그것이 조용히 참이 아니게 되는 경로입니다.
5. **`EmailDelivery(providerAccount, providerMessageId)`를 unique로 만듭니다.**
   메시지 id는 **계정 안에서** delivery 하나를 가리키고, S1b-2b의 결속이 그렇게 읽습니다.
   **부분(partial)이 아니라 일반 unique입니다.** `WHERE 둘 다 NOT NULL` 술어는 일반
   unique가 이미 보장하는 것과 정확히 같은 것을 말합니다 — Postgres는 NULL을 비교하지
   않으므로 provider에 닿지 못한 발송은 어차피 아무와도 충돌하지 않습니다. 그리고 그
   술어는 이 저장소에서 비싼 것 하나를 요구합니다: Prisma는 7.4부터 `partialIndexes`
   preview로 표현할 수 있지만 이 schema는 preview를 하나도 켜지 않으므로,
   그대로는 `db push`가 만들지 않고 `migrate diff`가 매번 drift로 보고합니다.
   20260801190000_plan_change_pending_slot이 같은 교훈이며, 그때는 테스트가 검증한다고
   믿은 제약이 실제 DB에 없었습니다.
6. **1번은 눈감고 적용할 수 없습니다.** unique index 빌드는 처음 만나는 중복에서
   **배포 도중** 실패하고, 답은 파일이 아니라 데이터에 있습니다.
   `npm run email:check-message-id-duplicates`가 읽기 전용으로 묻고 개수만 출력합니다
   (주소·메시지 id 없음; `providerAccount`는 `EmailDelivery_provider_account_check`가
   가두는 닫힌 lane 이름입니다). **그 판독은 멈출 근거이지 가도 된다는 보증이 아닙니다** —
   읽은 시점과 migration 실행 시점 사이에 잠금이 없으므로, 필드 이름은
   `noDuplicatesAtReadTime`입니다. 판정하는 것은 index 빌드 자신입니다.
7. **셋 다 명시적 transaction으로 스스로를 감쌉니다**(`BEGIN`/`COMMIT`).
   `prisma migrate deploy`는 migration 파일을 transaction으로 감싸지 않으므로, 그냥
   두면 **절반만 적용된 상태**가 만들어지고 그 상태에서는 좋은 수가 없습니다 —
   `resolve --rolled-back` 후 재실행은 이미 있는 객체에서 실패하고, `--applied`는
   **실행되지 않은 문장들을 실행된 것으로** 표시합니다. 모든 문장이 transactional
   DDL이므로 파일이 직접 말하게 합니다.
   이 `BEGIN`은 조건을 하나 답니다 — **파일을 transaction으로 감싸지 않는 runner만
   이것을 재생할 수 있습니다.** 감싸는 runner에서는 안쪽 `BEGIN`이 경고만 내고 안쪽
   `COMMIT`이 **바깥 transaction을 끝내** 되돌릴 수 있다고 믿은 DDL을 commit합니다.
   Prisma 8의 경로는 기존 DB를 baseline하지 이 이력을 재생하지 않지만, 재생하는
   환경은 7.10 runner에 고정합니다.
8. **실패 후 복구는 가정이 아니라 카탈로그를 보고 정합니다**, 그리고 무엇을 볼지는
   각 migration 머리말에 SQL로 적혀 있습니다. Prisma는 실패를 `_prisma_migrations`에
   남기고 다음 deploy가 자동으로 재시도하지 않으며, `COMMIT` 응답 전에 연결이 끊기면
   결과는 **클라이언트가 모릅니다.**
   **1번의 판정은 이름이 아니라 index의 모양으로 합니다** — 같은 이름의 INVALID·
   non-unique·partial·`NULLS NOT DISTINCT`·키가 다른 index가 있는 상태도 "있다"는
   검사는 통과하며, 그것을 `--applied`로 봉인하면 **없는 보장을 있다고 기록하는 것**
   입니다. 그래서 `indisunique`·`indisvalid`·`indisready`·`indislive`·
   `indimmediate`·`indnullsnotdistinct`·키 개수·expression 유무·predicate·access
   method를 전부 확인하고, 하나라도 어긋나면 **멈춥니다.** 통합 테스트가 검사하는
   속성과 같은 목록입니다.
   **3번은 재생이 안전합니다** — `DROP INDEX IF EXISTS`는 멱등이므로 lock timeout으로
   아무것도 못 지웠든 지우고 응답을 잃었든 `resolve --rolled-back` 후 재배포가 맞습니다.
   중요하지 않아서가 아니라 문장이 멱등이어서이고, "실패할 리 없는" drop에도
   `IF EXISTS`를 남기는 이유입니다.
9. **모든 잠금 대기에 상한을 겁니다**(`SET LOCAL lock_timeout`; 1번 15초, 2·3번 5초).
   상한이 없으면 잠금 요청은 무한히 기다리고, `ACCESS EXCLUSIVE` 요청은 **새 읽기보다
   앞에 줄을 서므로** 긴 `SELECT` 하나가 그 테이블을 모두에게 막습니다. 상한은 **잠금을
   기다리는 시간**만 제한하며 index 빌드 시간의 상한이 아닙니다.
10. **잠금 종류는 문장마다 다릅니다.** 1번의 빌드는 `EmailDelivery`에 SHARE —
    읽기는 계속되고 쓰기가 기다립니다. 2번의 두 문장과 3번의 drop은 ACCESS EXCLUSIVE로
    읽기까지 막지만 카탈로그 편집이라 문장 자체는 순식간입니다. `CONCURRENTLY`는
    잠금을 피하지만 transaction 안에서 Postgres가 거부하므로 쓸 수 없고, 7번의
    `BEGIN`이 바로 그 transaction입니다.
    **`IF NOT EXISTS`는 쓰지 않습니다.** 이름만 같은 index가 빌드를 건너뛰게 하고,
    그것들을 구분하는 카탈로그 검사는 **정확히 맞아야 하는 두 번째 물건**입니다.
    이름 충돌에서 시끄럽게 실패하는 쪽이 더 쌉니다.
11. **index를 지우기 전에 소유 테이블을 확인합니다**(2·3번의 `DO` 블록).
    `DROP INDEX`는 이름을 relation namespace에서 해석할 뿐 **어느 테이블의 것이어야
    하는지 말할 방법이 없습니다.** 그리고 이것은 multi-schema 문제가 아닙니다 —
    한 schema 안에서도 의도한 index가 사라지고 **다른 테이블의 index가 그 이름을
    가져가면** 충분합니다. 그러면 drop은 그 index를 지우고 **성공하며**, migration은
    applied로 기록되고, 옛 unique는 남아 있으며, 이상을 알아챌 복구 쿼리를 실행할
    계기가 아무에게도 생기지 않습니다. **실패한 뒤에만 도는 분기는 실패하지 않는
    경로를 막지 못합니다.** 그래서 삭제 전에 `pg_index.indrelid`를
    `to_regclass(대상 테이블)`과 대조하고, 다른 테이블이면 `RAISE EXCEPTION`으로
    transaction을 중단합니다.
12. **rollback floor는 20260917180000을 들여온 commit입니다.** 그 아래로 내려가면 이
    schema는 느려지는 것이 아니라 **일을 거부합니다** — 그 이전 build는 계정을 말하지
    않고 insert하며 2번이 지운 default에 기댔으므로 모든 `ProviderWebhookEvent`
    insert가 `NOT NULL`로 실패하고, 충돌 해소는 2번이 지운
    `(provider, providerEventId)` unique를 지목합니다. 비용은 수신 webhook 전량 거절과
    bounce·complaint 처리 정지입니다. 더 내려가야 하면 2번을 **먼저** 되돌리며
    (default 복원 + 옛 unique 재생성), 그 재생성 자체가 계정이 다른 같은 사건 id에서
    실패할 수 있습니다. 복구 절차이지 일상 경로가 아닙니다.

### v23 (2026-09-18) — 발송 진입점 allowlist와 로그인 방법 안내의 lane 이동(S1b-3b)

재설계 초안(docs/policy/email-product-news-redesign-draft.md) 7.4의 C41·C35·C36·C49입니다.
전체 계약은 9.8에 있고, 여기에는 바뀐 판정만 적습니다.

1. **provider에 닿을 수 있는 파일은 목록 하나입니다.** `deliverEmailOnce`·
   `sendTransactionalEmail`·`emailProvider().send`를 쓰는 파일은 `lib/email.ts`,
   helper, `lib/operationalMonitoring.ts`, `lib/providerMonitoring.ts`, 분리된 운영자
   발송 module, 관리자 테스트 메일뿐입니다. `npm run check:send-entry-points`가 PR
   Fast Gate에서 강제하며, 항목마다 **왜 허용되는지**를 함께 적습니다.
2. **검사가 파일 단위라는 것이 코드 모양을 정했습니다.** 파일 단위 목록은 잠금 안의
   제출과 그 옆의 제출을 구분하지 못합니다. 그래서 (a) lane은 helper에 callback이
   아니라 **렌더된 메시지**를 넘기고 제출은 helper가 하며, (b) 알림 큐의 운영자
   경보는 자기 module로 갈라졌습니다 — 두 종류를 담은 파일을 허용하면 같은 파일의
   고객 발송이 잠금을 건너뛰어도 통과하기 때문입니다.
3. **알림 큐는 allowlist에 없습니다.** 고객 kind는 helper, 운영자 kind는 분리된
   module을 부릅니다.
4. **로그인 방법 변경 안내가 standard lane으로 옮겨졌습니다.** template은 둘
   (`login_method_linked`·`login_method_unlinked`, 둘 다 transactional·security·
   purpose 없음)이고, **변경과 enqueue는 같은 transaction**이며 version은 그 앞에서
   확정합니다. 지금까지는 응답 뒤 `after()`에서 보내고 실패하면 incident만 남겼으므로,
   **모든 기기에서 로그아웃된 사람이 아무 통보도 받지 못할 수 있었습니다.**
5. 부수적으로 닫힌 결함 둘 — OAuth callback을 다시 태우면 **이미 연결된 계정에도**
   "추가됨"을 보냈습니다(이제 실제로 바뀔 때만 큐에 들어갑니다). 그리고 호출자가 없는
   `sendEmailLoginCodeEmail`이 남아 raw 발송 경로를 하나 더 열어 두고 있었습니다.
6. **관리자 테스트 메일은 suppression을 보지 않습니다**(7.4 C35). 수신자는 로그인한
   관리자 자신이고, 막힌 주소에서 "설정은 정상"을 "발송 실패"로 보고하면 시험이 자기가
   재려는 것을 재지 못합니다.
7. **운영자 발송 module은 수신자를 스스로 정합니다.** allowlist에 있으면서 호출자가
   준 주소로 보내 주는 wrapper는 우회를 닫은 것이 아니라 **옮긴 것**입니다 — 어떤
   고객 경로든 그것을 부르면 잠금을 건너뛰면서 검사는 통과합니다. 설정된 운영자
   주소가 아니면 거부하고 구조화 로그를 남깁니다.
8. **검사는 파싱합니다.** 첫 판은 정규식이었고 재export alias·namespace import·
   동적 `import()`·변수 경유 `provider.send()`·`.mjs`와 저장소 root 파일이 전부
   통과했습니다. 전부 발송이고 전부 초록이었을 것입니다. 구문의 문제이므로 구문
   트리로 답합니다. production source의 범위도 한 곳에 정의해 gate와 테스트가
   다시 어긋나지 않게 합니다.
9. **큐의 identity refusal은 terminal이 아닙니다.** "기다린다고 환경변수가 생기지
   않는다"는 기다림에 대해 참이고 **창에 대해서는 거짓**입니다 — 운영자가 설정을
   고치고 재배포하는 것이 이 큐가 재시도하는 이유입니다. 재시도는 그대로 두고,
   기록되는 이름만 `unknown`에서 `identity_*`로 바꿉니다.
10. **로그인 방법 안내는 실제로 바뀐 때만 큐에 들어갑니다.** `update`는 이미 켜져
    있는 행에도 성공하므로, email 검증을 다시 태우거나 두 요청이 경합하면 아무것도
    바뀌지 않은 채 "추가됨"이 나갔습니다 — OAuth에서 고친 것과 같은 거짓 보안
    안내입니다. 조건부 쓰기의 변경 건수가 판정합니다.
11. **language는 한 번만 읽습니다.** 준비할 때와 큐에 넣을 때 각각 읽으면, 그 사이에
    언어를 바꾼 사용자 때문에 **준비하지 않은 version**이 필요해지고, 그 등록이
    로그인 변경 transaction 안으로 들어옵니다 — 미리 준비하는 이유가 사라집니다.

### v22 (2026-09-18) — 발송 직전 주소 잠금(S1b-3a)

재설계 초안(docs/policy/email-product-news-redesign-draft.md) 7.4의 C29입니다. 전체
계약은 9.8에 있고, 여기에는 바뀐 판정만 적습니다.

1. **고객 대상 발송은 `sendWithAddressLock()` 하나를 지납니다.** 주소 전역(→ purpose)
   잠금 안에서 suppression을 다시 읽고, 같은 범위에서 provider에 제출합니다. 철회·
   suppression이 렌더링 도중에 커밋돼도 그 메일은 나가지 않습니다.
2. **잠금 순서는 주소 → purpose 행**이고 앞에 suppression fence(공유)가 옵니다.
   sender는 writer가 먼저 잡는 `User` 행 잠금을 잡지 않습니다 — 계정을 바꾸지 않고,
   그 순서만이 교착을 만듭니다.
3. **시간 예산**(9.8 표) — 잠금 **전체** 대기 2초(credential 300ms), provider
   10초(credential은 남은 예산 − 100ms), transaction 15초. `lock_timeout`은 잠금마다
   다시 적용되므로 절대 deadline 하나로 관리하고, **provider 예산은 transaction의 남은
   수명에서 commit 여유를 뺀 값**을 넘지 않습니다 — transaction timeout은 HTTP 요청을
   중단시키지 못하므로, 그보다 긴 호출은 잠금이 풀린 뒤의 제출이 됩니다.
4. **제출하지 못한 것은 시도가 아닙니다.** `EmailDelivery`는 `deferReason = 'send_not_submitted'`으로
   pending에 남고 기존 backoff로 돌아오며, 알림 큐 행도 시도 횟수를 올리지 않습니다.
   남의 철회가 이 메일의 포기 예산을 쓰지 않습니다.
5. **환불 안내도 suppression 판정을 받습니다**(transactional). 지금까지는 아무것도
   묻지 않아 막힌 주소가 provider 실패로 보였습니다. 운영자 알림은 이 경로를 지나지
   않습니다.
6. transactional complaint 경보는 **세 경로 모두** 잠금 안의 재조회 결과로 올립니다 —
   발송 직전의 판정이 그 메일에 대한 사실이기 때문입니다.
7. 제출이 성공한 뒤 transaction이 실패해도 그 답을 씁니다. 이 transaction은 아무것도
   쓰지 않으므로 rollback이 잃는 것이 없고, 버리면 이미 나간 메일을 다시 보냅니다.

### v21 (2026-09-17) — 잘못 분류된 영구 bounce 복구

v18 7항의 정정 전까지 Resend의 `Permanent` bounce는 soft bounce로 처리되어, 없는 메일함에도
최대 24시간 뒤 다시 발송했습니다. 원본 사건은 90일 보관되므로 그 안의 것은 복구할 수
있습니다.

1. **`npm run email:recover-permanent-bounces`** — 기본은 dry run(읽기만)이고 `--apply`가
   씁니다. 출력은 개수뿐이며 주소·메일 id를 싣지 않습니다.
2. **대상** — 실행 시각까지 받은(스냅샷) 처리된 `email.bounced` 사건 중 `data.bounce.type`이
   정확히 **`Permanent`** 인 것만입니다. `hard`는 원래 올바르게 처리됐으므로 대상이 아닙니다.
   이 사건 키(`webhook:<사건 행 id>`) **또는 같은 메일 id**로 `hard_bounce` 원인이 이미 있으면
   `alreadyRecorded`입니다. 주소는 사건 계정 안에서 정확히 하나로 결속되는 delivery의 주소,
   없으면 payload 수신자입니다. 원인은 정정된 handler와 같은 키·출처로 쓰고 `evidence`에
   `recoveredFrom: permanent_bounce_misclassified_as_soft`를 남깁니다.
3. **보수적 제외** — 살아 있는 메일함을 막는 것이 이 결함보다 나쁘기 때문입니다.
   - provider 사건 시각(`created_at`)이 없거나 믿을 수 없는 사건은 쓰지 않습니다
     (`indeterminateTime`) — 수신 시각으로는 이후 delivery와 선후를 판정할 수 없습니다.
   - 같은 주소에 **bounce 5분 전 이후** delivered가 보고된 적이 있으면 쓰지 않습니다
     (`deliveredSince`). 오래된 delivery 시각은 수신 시각이라 그 오차를 여유로 둡니다.
   - 쓰기는 사건마다 fence와 주소 잠금 안에서 **그 검사를 다시 한 뒤**에만 합니다 —
     delivered 기록도 같은 잠금을 잡으므로, 실행 중에 들어온 delivery를 봅니다
     (`deliveredDuringRun`).
   - 주소가 없는 사건은 `unaddressed`로 셉니다.
4. **entry** — 원인은 항상 추가하지만 entry는 **없거나 soft bounce일 때만** hard bounce로
   올립니다(`entriesRaised`). complaint·manual·privacy request·기존 hard bounce entry는 그대로
   둡니다. 쓰기는 **최신 사건부터** 하므로 한 주소의 entry에는 가장 최근 bounce가 남습니다.
5. **멱등** — 같은 키로 쓰므로 다시 실행하면 `alreadyRecorded`로 건너뜁니다. 한 실행 안에서
   같은 메일 id의 사건이 둘이면 쓰기 직전 재확인으로 하나만 씁니다(`duplicatesInRun`).
   보고의 개수는 쓰기 전 상태 기준입니다.
6. 90일보다 오래된 사건은 purge되어 이 절차로 복구할 수 없습니다(`oldestEventReceivedAt`이
   창을 보여 줍니다).

### v20 (2026-09-17) — 계정별 webhook(S1b-2b)

제품 소식 이메일 재설계 초안(docs/policy/email-product-news-redesign-draft.md) 7.4의
"계정이 둘입니다(C56)", "delivery와의 결속(C72)", 계정별 침묵 incident(C67, C94)를
구현합니다. 운영 절차는 docs/ops/email-sending-domains.md 4.3입니다.

1. **endpoint** — `POST /api/webhooks/email/resend/transactional`과
   `/api/webhooks/email/resend/marketing`. 각각 `RESEND_WEBHOOK_SECRET`,
   `MARKETING_RESEND_WEBHOOK_SECRET`으로만 검증하고 서로의 secret을 빌리지 않습니다(없으면
   503). **두 변수에 같은 secret이 들어 있으면 두 endpoint 모두 503**입니다 — 한 계정용으로
   서명된 사건을 다른 계정의 것으로 기록할 수 있기 때문입니다. 기존
   `/api/webhooks/email/resend`는 transactional 계정으로 계속 받습니다. 그 밖의 경로 조각은
   404입니다. 처리 함수는 계정을 인자로 **반드시** 받습니다.
2. **저장** — `ProviderWebhookEvent.providerAccount`(CHECK `transactional`·`marketing`,
   NOT NULL)에 받은 계정을 남기고, 재전송 guard는 새 unique
   `(provider, providerAccount, providerEventId)`(`ProviderWebhookEvent_account_event_key`)를
   씁니다. **확장만 하는 배포입니다** — 배포가 겹치는 동안 이전 build는 이 컬럼 없이 쓰고
   `(provider, providerEventId)`로 충돌을 판정하므로, 그 unique와 컬럼 default
   `transactional`은 남깁니다(이전 build의 endpoint는 transactional뿐이라 default가 곧
   사실이고, 기존 행의 backfill이기도 합니다). 옛 unique와 default 제거는 이전 build가 없어진
   뒤의 별도 migration입니다. 두 unique가 함께 있는 동안 INSERT는 **충돌 대상을 지정하지 않은
   `ON CONFLICT DO NOTHING`** 입니다 — 대상을 지정하면 다른 unique의 충돌(같은 새 사건의 동시
   도착 포함)은 예외가 됩니다. 삽입되지 않았으면 그 계정의 행을 찾고, 없으면 **다른 계정에 같은
   사건 id가 있는 것**이므로 `duplicate`로 응답하지 않고 incident
   `EMAIL_WEBHOOK_EVENT_ID_COLLISION`과 함께 실패(provider 재시도)합니다. provider 사건 id는
   계정을 넘어 고유하므로 실제로는 일어나지 않을 것으로 봅니다.
3. **결속** — delivery는 `(providerAccount, providerMessageId)`로만 찾습니다. 다른 계정이
   같은 메일 id를 보고하면 그 발송이 아닙니다 — 15분 대기 뒤 주소 기준으로 확정합니다.
   **같은 계정에서 한 메일 id로 delivery가 둘 이상**이면 어느 쪽도 고르지 않고 주소 기준으로만
   적용하며 incident `EMAIL_WEBHOOK_AMBIGUOUS_DELIVERY`를 올립니다. delivery가 없는 사건의
   원인 `sourceStream`·`providerAccount`는 검증된 계정입니다.
4. **침묵** — 15분 sweeper가 API key와 webhook secret이 **둘 다** 있는 계정마다, DB 시계
   기준 지난 24시간에 `EmailDelivery.sentAt`이 있는 그 계정 발송이 **5건 이상**이고 그 계정의
   Resend webhook 수신이 **0건**이면 계정별 incident `EMAIL_WEBHOOK_SILENT_TRANSACTIONAL`·
   `EMAIL_WEBHOOK_SILENT_MARKETING`을 올립니다(cooldown이 code 단위라 한 계정이 다른 계정의
   경보를 가리지 않도록). delivery 행이 없는 발송(운영자 알림, 관리자 테스트 메일)은 세지
   않습니다.
5. `(providerAccount, providerMessageId)` **partial unique는 이번에 두지 않습니다.**
   기존 index로 조회하며, unique는 운영 데이터에 중복이 없음을 읽기 전용으로 확인한 뒤
   별도 migration으로 둡니다 — 확인 없이 만들면 production migration이 실패할 수 있습니다.

### v19 (2026-09-17) — webhook 재처리 상태기계(S1b-2a)

제품 소식 이메일 재설계 초안(docs/policy/email-product-news-redesign-draft.md) 7.4의
"webhook 재처리 상태기계"와 "아직 결속되지 않은 사건"을 구현합니다. 이전에는 적용에
실패한 사건이 `processingError`만 남기고, 재전송은 unique 충돌로 `duplicate`가 되어
**다시 적용되지 않았습니다.**

1. **claim** — 사건 행은 무작위 `processingLeaseId`·`processingStartedAt`과 시도 횟수
   +1을 한 조건부 UPDATE로 가져갑니다(새 사건은 행을 만들 때 claim한 상태). 조건은
   미처리·미포기, 시도 10 미만, lease 없음 또는 60초 지남입니다.
2. **fenced 기록** — 성공(`processedAt`, lease 비움), 실패(lease 비움, 오류 분류, 10번째면
   같은 write에서 `abandonedAt`), 대기(아래)는 모두 `processingLeaseId = 내 lease`이고
   미처리·미포기인 행에만 씁니다. lease를 잃은 worker의 기록은 버려집니다. 적용 자체는
   원인 키와 사건 순서로 멱등입니다.
3. **재전송** — 처리됐거나 포기된 사건은 `duplicate`(200). 미처리면 claim해서 다시
   적용하고, 살아 있는 lease가 있으면 **409**(provider가 다시 보냄)입니다. 시도가 다 됐지만
   아직 포기가 기록되지 않은 행은 `duplicate`로 흡수합니다.
4. **delivery 대기** — 사건이 provider message id를 가졌는데 delivery가 없고 수신 후
   **15분**이 지나지 않았으면 `awaiting_delivery`로 둡니다: lease를 비우고 claim이 올린
   시도를 되돌리며, provider에는 200입니다. 15분이 지나면 주소 기준 효과로 확정합니다.
   경계는 `receivedAt`과 DB `now()`이고, 새 행의 `receivedAt`·lease 시작도 DB 시계로
   씁니다 — 앱 서버 시계가 어긋나도 lease가 곧바로 만료돼 보이거나 새 사건이 15분 지난
   것으로 보이지 않도록.
5. **sweeper** — 15분 runner가 시도가 다 됐고 lease가 없거나 만료된 행에 `abandonedAt`을
   쓰고(오래된 순 최대 50건, incident `EMAIL_WEBHOOK_ABANDONED`), 미처리 행을 오래된
   수신순으로 최대 50건 claim해 적용합니다. 20초는 **새 사건을 시작하는 기준**이며, 이미 시작한
   사건은 자기 transaction timeout 안에서 끝까지 갑니다(초과는 사건 하나만큼). 수신 후
   **1시간** 넘게 미처리인 행이 있으면 incident `EMAIL_WEBHOOK_BACKLOG`입니다.
   재전송이 claim하지 못하면 행을 DB 시계로 다시 읽어 판정합니다 — 끝났거나 시도가 다
   됐고 아무도 쥐지 않았으면 200, 살아 있는 lease면 시도 횟수와 무관하게 409입니다.
   90일 보관 purge는 한 문장으로, 살아 있는 lease가 있는 행은 지우지 않습니다.
   **효과와 기록은 한 transaction이 아닙니다.** lease가 만료된 뒤 늦게 끝난 worker의 효과는
   남을 수 있지만(원인 키·사건 순서로 멱등이고 사실은 참), 행의 처리 기록은 먼저 커밋한
   쪽의 것입니다. 새 index는 두지 않습니다(기존 `processedAt` index, 쓰기 잠금 회피).
6. **CHECK** — `processedAt`과 `abandonedAt`은 함께 있을 수 없고, lease id와 시작 시각은
   함께 있거나 함께 없으며, 시도는 0–10입니다.
7. stream별 endpoint·secret, 계정 기준 delivery 결속, 계정별 침묵 incident는 S1b-2b입니다.

### v18 (2026-09-17) — provider 사건 순서와 만료 기록(S1b-1d)

제품 소식 이메일 재설계 초안(docs/policy/email-product-news-redesign-draft.md) 7.4의
"사건 순서", "delivered 사건", "만료의 기록"을 구현합니다.

1. **사건 시각** — payload의 `created_at`(ISO 8601, 수신보다 5분 넘게 미래가 아닐 때),
   아니면 수신 시각입니다. 원인의 `occurredAt`도 이 값입니다.
2. **순서 키** `(사건 시각, 종류 순위, provider 사건 id)` — 순위는 sent 0, delivered 1,
   지연·soft bounce 2, hard bounce 3, complaint 4. delivery마다 마지막으로 상태를 바꾼
   사건의 키(`providerEventAt`·`providerEventRank`·`providerEventId`)를 두고, **더 뒤인
   사건만** 상태를 바꾸고, 바꿀 때 `lastErrorKind`를 그 상태에 맞게 다시 씁니다(soft
   bounce면 `soft_bounce`, 아니면 비움). 모든 사건 적용은 주소 잠금 안에서 합니다. 기존
   delivery의 키·`softBounceAt`·`deliveredAt`·상태는 migration이 보관 중인(90일) 처리된
   `ProviderWebhookEvent`에서 같은 규칙으로 backfill합니다 — 배포 뒤 늦게 온 오래된 사건이
   도착 순서로 정해졌던 기존 상태를 덮지 않도록.
3. **hard bounce·complaint 원인은 순서와 무관하게 기록**합니다. 상태만 순서를 따릅니다.
4. **soft bounce 원인은 사실에서 계산합니다.** delivery마다 가장 늦은 soft bounce 시각
   (`softBounceAt`)을, 가장 늦은 delivered 시각(`deliveredAt`, 이제 사건 시각)을 둡니다.
   연속은 **주소의 가장 늦은 delivered 이후**(같은 시각 포함) soft bounce가 있는 delivery이고,
   5개 이상이면 시각순(같으면 delivery id순) **5번째가 넘은 시점**이 원인의 `occurredAt`,
   거기서 24시간이 만료입니다. soft bounce와 delivered 사건마다 주소 잠금 안에서 이 기대
   원인과 활성 원인을 맞춥니다 — 같은 delivery·같은 시각·같은 만료인 원인만 유지하고, 나머지는
   해제(`delivered` 또는 `superseded`)한 뒤 기대 원인을 씁니다. 그다음 전역 entry가 soft
   bounce이면 남은 활성 원인으로 다시 맞춥니다(가장 늦게 만료되는 soft bounce, 없으면 삭제). 처리 시점에 threshold를 넘은 사건으로 원인을 만들면 도착 순서에 따라
   결과가 달라지기 때문입니다. 그래서 delivered는 **그보다 뒤에 기록된 원인도, 새 delivered
   기준으로 연속이 모자라면** 해제합니다(설계 초안 C64의 "엄격히 이른 것만"을 순서 무관성
   요구에 맞춰 좁힌 해석 — 늦게 처리된 오래된 delivered는 가장 늦은 delivered를 바꾸지 않으므로
   이후 원인을 지우지 않습니다). 전역에 활성 원인이 남지 않으면 `soft_bounce` entry도 지웁니다.
   이전과 달리 발송 수락(`sent`)은 연속을 끊지 않습니다. **delivery에 결속되지 않은 soft
   bounce는 원인 계산에 쓰지 않습니다**(결속은 S1b-2의 `awaiting_delivery`).
5. **만료 sweep** — 15분 runner가 만료된 soft bounce 원인(만료가 있는 유일한 이유)에
   `releaseKind` `expired`·`releaseEvidence {kind: "expiry"}`를 쓰고, entry를 위와 같은 규칙으로
   맞춥니다. 한 번에 원인 200행(만료 시각·id순), 주소마다 fence와 주소 잠금 안에서, 연결 대기와
   실행을 합쳐 남은 20초 예산 안이며 2초 미만이 남으면 멈춥니다.
6. **배포 중 공존** — 배포가 겹치는 동안 이전 build가 처리한 사건은 순서 키를 남기지 않고
   delivered 해제도 하지 않습니다. 결과는 soft bounce 원인이 만료(24시간)까지 남는 **과차단**이나
   관리 화면의 상태 표시 차이이며, 다음 사건에서 기대 원인으로 다시 맞춰집니다.
7. **hard bounce 판정 정정** — Resend는 hard bounce를 `data.bounce.type` `Permanent`로,
   soft bounce를 `Transient`, 판정 불가를 `Undetermined`로 보냅니다. 이전 판정은 `hard`만
   영구로 읽어 **실제 영구 bounce를 모두 soft bounce로 처리**했습니다. 이제 `Permanent`와
   `hard`가 영구이고 나머지는 soft입니다. 이미 soft로 기록된 과거 영구 bounce를 hard bounce
   원인으로 되살리는 일은 별도 작업입니다(보관 중인 사건에서만 가능).

### v17 (2026-09-17) — privacy request와 complaint의 suppression(S1b-1c)

제품 소식 이메일 재설계 초안(docs/policy/email-product-news-redesign-draft.md) 7.4의
privacy request 표와 "complaint는 목적 opt-out도 함께"를 구현합니다.

1. **삭제 요청 접수** — 요청 행을 만드는 transaction 안에서 classification scope
   `marketing` 원인(`privacy_request`, `privacy:<requestId>:intake`)을 쓰고, 계정의
   marketing purpose를 모두 끕니다(preference `source`·전이 `source` `privacy_request`).
   판정 기준이 아직 `entry`이면 entry는 분류 scope를 읽지 못하므로 marketing purpose마다
   `privacy_request` purpose 원인·entry(`privacy:<requestId>:intake:<purpose>`)도 씁니다.
2. **삭제 요청 갱신** — 갱신 **후** 상태가 `completed && !legalHold`이면 같은
   transaction에서 전역 `privacy_request`(`privacy:<requestId>:completed`)를 씁니다.
   legal hold 해제도 여기에 해당하고, 같은 상태를 다시 저장하면 새 원인이 없습니다.
3. **entry의 `privacy_request`는 어떤 이유로도 덮어쓰지 않습니다.** 뒤이은 hard bounce는
   자기 원인만 남깁니다 — entry가 승인으로 풀 수 있는 이유로 바뀌면 요청의 기록이
   사라지기 때문입니다.
4. **complaint** — 전역 complaint 원인과 한 transaction에서, delivery의
   `TemplateVersion.purpose`가 끌 수 있는 purpose(security·billing 제외)이면 purpose
   `unsubscribe` 원인(`webhook:<eventId>:purpose`)을 씁니다. delivery의 `userId` 계정이
   있고 **현재 주소가 delivery 주소와 같을 때만** 그 purpose preference를 끄고
   (`source` `provider_complaint`), 동의 철회 기록은 `capturedVia` `provider_complaint`,
   delivery가 고정한 `policyVersionId`·`jurisdictionCountry`, `jurisdictionSource`
   `delivery_pinned`입니다.
5. **잠금 순서** — `setPreference`가 fence → User 행 → 주소 → preference 행 순서로
   잡습니다(이전: preference 행 뒤에 주소). CHECK는 `EmailPreference_source_check`에
   `privacy_request`·`provider_complaint`, `ConsentRecord_captured_via_check`에
   `provider_complaint`를 더합니다(확장만).
6. **재전달된 complaint는 preference를 다시 바꾸지 않습니다.** purpose 원인을 먼저 쓰고,
   그 키가 이미 있으면(같은 사건) 철회를 건너뜁니다 — 사이에 다시 켠 preference를 되돌리지
   않기 위해서입니다. 기본 preference 행은 transaction 전에 만들고(계정이 없으면 건너뜀),
   계정 귀속은 User 행 잠금 안에서 판정하므로 삭제된 계정을 가리키는 complaint도 두 원인은
   기록됩니다. 잠금 안에서 행을 만들면 잠금 없는 기존 생성 경로와 순서가 반대라 교착할 수 있습니다.
7. **판정 기준이 `entry`여도 preference 켜기는 `privacy_request` 원인이 있으면 거절합니다**
   (purpose·marketing 분류·전역). 삭제 접수의 분류 원인은 entry 판정에 보이지 않으므로,
   켜기가 purpose entry를 지우면 발송이 다시 열리기 때문입니다. 그 밖의 이유는 v16과 같습니다.
8. **끄기의 `ConsentRecord(withdrawn)`는 실제 동의(확인된 켜짐)가 있을 때만** 씁니다.
   확인 없이 켜져 있던 행을 끄면 전이와 suppression만 남습니다.
9. 삭제 접수의 요청 주소와 suppression 주소는 **잠근 User 행의 현재 주소**입니다.

### v16 (2026-09-17) — suppression 판정 기준 전환(배포 B)

제품 소식 이메일 재설계 초안(docs/policy/email-product-news-redesign-draft.md) 7.4의
배포 B입니다. 배포 A가 원인을 entry 옆에 쌓았고, 이 배포는 **전환할 수 있게**만 합니다.
설정을 바꾸기 전까지 동작은 v15와 같습니다.

1. **판정 기준은 AppSetting `email.suppressionReadAuthority`** 입니다. 없거나
   `causes`가 아니면 `entry`이고, 매 판정마다 읽고 캐시하지 않습니다. `causes`이면
   활성 원인(해제되지 않고 만료되지 않은 것)을 전역·분류·purpose scope에서 읽습니다.
2. **전환 fence** — suppression을 쓰거나 해제하는 모든 transaction(`recordSuppression`,
   `removeSuppression`, 원인 해제, `setPreference`)이 첫 단계에서 공유 advisory 잠금을
   잡고, 전환 작업이 같은 키를 배타로 잡습니다.
3. **전환은 `npm run email:suppression-cutover`** — 배타 fence 안에서 entry와 활성
   원인을 대조하고, **원인이 entry가 막는 발송을 허용하는 selector**(unsafe)가 0이어야
   설정을 `causes`로 바꿉니다. 원인이 entry보다 더 막는 경우(stricter)는 세지 않습니다 —
   entry의 병합이 한 영구 이유를 다른 이유로 덮어 잃어버린 기록이고, 그것을 지키는 것이
   이 변경의 목적입니다. `--repair`는 unsafe selector에 entry의 이유를 원인으로
   **추가**만 하고 해제하지 않습니다. **배포 B가 모든 인스턴스에 반영된 뒤에만** 실행합니다.
4. **`causes`에서의 해제는 행위 × 원인 행렬**입니다. 관리자 1명은 manual·soft bounce,
   승인(이중 또는 1인 예외)은 hard bounce·complaint까지, privacy request는 불가, 사용자의
   unsubscribe는 preference 재활성화만 풉니다. 승인은 **요청 당시 활성 원인 id 집합**에
   묶이고, 해제 transaction 안에서 집합이 달라졌으면 `approval_stale`로 거절합니다.
   해제 감사 행과 원인 해제는 한 transaction이고, 승인 경로는 승인 id와 실행 시작 감사
   id를 해제 작업에 넘깁니다(`AdminApprovalContext`). 남은 활성 원인이 있으면 entry는
   지우지 않습니다 — 이전 build가 entry를 읽는 동안에도 막히도록.
5. **`causes`에서 preference 켜기**는 그 purpose의 unsubscribe만 풀고, 같은 purpose·
   marketing 분류·전역(soft bounce 제외)에 다른 활성 원인이 있으면 `suppressed`로
   거절합니다.
6. **판정 순서 정정** — manual·privacy request를 complaint 분기보다 먼저 봅니다. 기록이
   여러 개일 때 transactional complaint가 먼저 허용으로 답해 운영자 보류를 넘던 순서였습니다.

### v15 (2026-09-16) — 템플릿 metadata, 수신 거부 rate limit, key 보존

제품 소식 이메일 재설계 초안(docs/policy/email-product-news-redesign-draft.md)의
S1a 세 항목입니다. 셋 다 소유자 결정이 필요 없는 기계 보강입니다.

1. **발송 판정 metadata는 `TemplateVersion`에 있습니다(10.2).**
   `ensureTemplateVersion()`이 `EmailTemplate`을 `update: {}`로 upsert하므로, 코드에서
   분류를 바꿔도 행은 옛 값으로 남았습니다. drain은 분류를 코드에서, 수신 거부
   여부를 그 행에서 읽었으므로 **marketing으로 재분류된 템플릿이 수신 거부 링크 없이
   나갈 수 있었습니다.**
   - `classification`·`purpose`·`requiresUnsubscribe`를 각 version에 한 번 쓰고
     trigger로 수정을 거부합니다. 같은 CHECK 두 개를 version에도 둡니다.
   - registry는 이 셋을 조회 조건에 넣으므로, 본문이 같아도 metadata가 다르면 새
     version을 만듭니다.
   - drain과 webhook은 version 값을 씁니다. drain은 코드 정의와 **정확히** 비교해
     다르면 `template_metadata_mismatch`로 실패 처리하고 incident를 올립니다.
   - 기존 version은 **당시 `EmailTemplate` 값**으로 backfill했습니다. 현재 코드값을
     복사하면 과거를 고쳐 쓰게 됩니다. 차이는
     `npm run report:email-template-metadata`가 목록으로 보여 주고 고치지 않습니다.
   - 배포 중 이전 build가 세 컬럼 없이 version을 insert해도 실패하지 않도록, 빈 값을
     템플릿 행에서 채우는 **전환용 trigger**를 둡니다. 컬럼 추가·trigger·backfill·NOT
     NULL은 한 문장(`DO` 블록)으로 원자적으로 실행합니다.
2. **유효한 수신 거부 요청은 출처로 막지 않습니다(11.3).** IP당 20회/분 제한이 token을
   읽기 전에 걸려, 한 NAT나 메일 사업자의 one-click 요청이 실제 수신 거부를 429로
   만들 수 있었습니다. 이제 token을 먼저 열고, **유효하지 않은 요청만** 출처 제한을
   받습니다. 유효한 token은 subject·purpose 단위로 30회/분·300회/일입니다.
3. **1년 안에 발송된 메일이 쓰는 unsubscribe key는 지울 수 없습니다(11.4).** token은 만료되지
   않지만 key version이 목록에 있을 때만 열립니다. 어떤 version으로 보냈는지 기록이
   없었고 token도 보관하지 않으므로, 언제 지워도 되는지 알 수 없었습니다.
   - `EmailDelivery.unsubscribeKeyVersion`에 실제 발송된 링크의 version을 남깁니다.
   - version마다 **아무것도 끄지 않는 canary token**을 한 번 저장합니다.
   - `/api/ready`의 `emailUnsubscribeKeyRetention`이 canary를 **복호화만** 해서,
     **1년**(아래 11.4의 이전 버전 보존 기간) 안에 발송한 version이 빠졌거나 secret이
     바뀌었거나 canary가 없으면 거부합니다. 지워도 되는 version은
     `retirableVersions`로 보고합니다. 이 검사는 읽기만 합니다.
   - **version 기록 이전에 나간 메일**은 어떤 key로 서명됐는지 알 수 없습니다. 그런
     메일이 있으면 **drain이 한 번** 그때 목록에 있는 모든 version을 채택하고
     (`EmailUnsubscribeKeyAdoption`, 단일 행), 이후 그 version들을 그 메일 기준으로
     보존합니다. 채택 전 상태는 경고로만 보고합니다 — 이 코드가 배포되기 전의 일은
     어떤 방법으로도 검증할 수 없고, 오류로 막으면 기록을 시작하는 배포 자체가 막히기
     때문입니다.
   - endpoint를 호출하는 end-to-end 점검은 이것과 별개입니다.

### v14 (2026-09-16) — 운영자가 한 건의 안내를 보류할 수 있음

v12로 처리 결과 답변이 주소만 있으면 나가게 되자, **보내지 않는 선택지가 사라졌습니다.**
중복 신고처럼 같은 사람이 이미 답을 받은 건에도 메일이 한 통 더 갑니다. 그 대안으로
운영자가 택하게 되는 것은 "신고를 닫지 않는 것"이고, 그것은 더 나쁩니다.

- Admin 완료 다이얼로그에 **"이번에는 메일을 보내지 않고 닫기"** 체크박스를 둡니다.
  기본은 해제이며(안내가 기본), 요청 body의 `notifyReporter: false`로 전달됩니다.
- 보류는 **그 호출 한 번**에만 적용됩니다. 신고자의 수신 설정이나 다른 신고에
  영향을 주지 않습니다.
- **lifecycle 이벤트를 만들지 않습니다.** 이벤트는 배달 성공의 증거가 아닙니다
  (주소가 없거나 suppression이면 이벤트가 있어도 발송은 거절됩니다). 이벤트가
  뜻하는 것은 **그 단계의 단 한 번뿐인 안내 시도가 이미 점유되었다**는 것이고,
  `(feedbackId, stage)`가 unique이므로 이벤트 생성만이 메일을 큐에 넣습니다.
  보내지도 않고 그 한 번을 써버리면 그 신고는 영원히 안내할 수 없게 됩니다
  (v12가 없앤 함정과 같은 것입니다). 종료 사실은 `Feedback` 행과 감사 로그에 남고,
  **같은 상태 버튼을 다시 누르면 그때 안내가 나갑니다.** (Admin 화면에서 이미 가진
  상태 버튼은 보통 비활성이지만, 안내하지 않은 종료 건에서는 활성입니다.)
- 보류 여부는 `AdminAuditLog`의 `notifyReporter`로 기록합니다. 화면 토스트도
  "보내지 않았다"를 명시합니다.

### v13 (2026-09-16) — Q4 해소: 이메일은 야간 전송 제한 대상이 아닙니다

- 제50조제3항 단서의 "대통령령으로 정하는 매체"를 **시행령 제61조제2항이
  전자우편으로 정합니다.** 이메일에는 21:00~08:00 별도 동의가 필요 없습니다.
  근거는 방송미디어통신위원회·KISA 「불법스팸 방지를 위한 정보통신망법
  안내서」(KISA-GD-2025-0037, 2025.12)이며, 이유까지 적혀 있습니다 — 전자우편은
  광고 수신 확인의 즉시성이 떨어져 이용자 통제가 비교적 용이하다는 것입니다.
- **KR profile의 `quietHours`를 비웠습니다.** seed 버전이
  `2026-09-16.jurisdictions.2`로 올라갔고, 실제 적용은 새 `EmailPolicyVersion`을
  만들어 활성화하는 사람의 행위입니다(§12.3).
- **지연 기계는 lane에 그대로 둡니다.** 창은 코드가 아니라 정책 버전 데이터이고,
  어떤 관할권이 창을 갖게 되면 seed 한 줄과 새 버전으로 되살아납니다. 기계를
  지우면 그때 다시 만들어야 하고, 캠페인 취소 시 미발송분을 건너뛰는 처리도 같은
  경로에 있습니다.
- **이 결론은 이메일에만 해당합니다.** 같은 내용을 SMS·푸시·알림톡으로 보내면
  그쪽은 여전히 야간 별도 동의 대상입니다.
- 남은 한계: 시행령 원문을 국가법령정보센터에서 직접 읽지 못했고(본문 미렌더링)
  안내서의 조문 재수록과 복수 2차 출처 일치로 확인했습니다. 관보 대조 미실시.
### v12 (2026-09-16) — 피드백 처리 결과 답변은 transactional

계기: 2026-09-15 운영자가 신고를 해결 처리하며 답변을 적고 버튼을 눌렀으나
신고자에게 아무것도 가지 않았습니다. 세 lifecycle 단계가 모두 "이메일 상태
알림" 동의를 요구하고 있었고, 화면은 그 사실을 회색 한 줄로만 말했습니다.
분석과 독립 검토: `.github/audits/support-reply-delivery-truth-design-2026-09-16.md`.

- **처리 결과 답변(`completed`)은 §3 정의상 transactional입니다** — 신고자 본인이
  시작한 요청에 대한 응답이므로 동의가 필요하지 않고, **주소만 있으면 보냅니다.**
  접수(`received`)·검토중(`reviewing`)은 요청에 대한 응답이 아닌 진행 통지이므로
  그대로 동의 기반입니다. 판정은 `feedbackStageRecipient()`
  (`lib/feedbackLifecycleCore.ts`) 한 곳이며 라우트·큐·콘솔이 같은 함수를 씁니다.
- 이 개정으로 **새로 메일을 받는 대상은 로그인 계정으로 신고하고 체크박스를 켜지
  않은 사람의 답변 한 통**뿐입니다. 게스트 주소 수집 방식은 바꾸지 않았습니다 —
  게스트는 지금도 연락을 원할 때만 주소를 남기고, 그 주소가 곧 요청입니다.
  (검증되지 않은 제3자 주소로 발송이 확대되지 않도록 한 결정입니다.)
- **lifecycle 이벤트는 여전히 불변입니다.** 미발송 이벤트를 고쳐서 다시 보내지
  않습니다. 개정 이전에 답변만 저장된 건은 운영자가 명시적으로 누르는
  `feedback_user_completed_resend`가 저장된 답변을 **그대로** 한 번 보냅니다.
- **이 경로도 suppression을 확인합니다.** 지금까지 `sendTransactionalEmail()`을
  직접 부르며 §13.3 판정을 건너뛰었습니다. 이제 `suppressionCheck({ classification:
  "transactional" })`을 통과해야 나갑니다(하드 바운스·manual·privacy_request 차단).
  검사는 **`feedback_user_*` kind에만** 겁니다 — 같은 큐의 운영자 알림과 환불
  알림은 수신자도 기대도 다르고, 그 정책은 이 개정이 정할 일이 아닙니다.
  `manual`과 `privacy_request`는 core 표가 둘 다 `suppressed_complaint`로
  돌려주므로 콘솔에서도 구별되지 않습니다(그대로 표시합니다).
- **미발송 사유를 구분합니다**: `contact_removed`, `not_consented`,
  `suppressed:<reason>`, `source_missing`. 콘솔 수신함이 답변 메일의 상태를
  보여 주며, 표현은 "메일 제공자 접수됨"입니다 — 이 큐는 받은편지함 도달을
  알지 못합니다.

### v11 (2026-09-15) — double opt-in 구현, 운영 비활성

- [확인 단계 설계](email-double-opt-in.md) §11의 11항목이 들어갔습니다. 설계와 달라진
  점과 켜는 순서는 그 문서 §13입니다.
- **확인 링크는 저장되지 않고**(발송 시점 생성, URL fragment), 요청·확인·취소는 한 행 잠금 아래에서 일어나며, 동의 기록은 요청 시점의 정책 버전을 씁니다. 설계 문서 §13.1 #9~#14.
- **marketing purpose는 이제 확인 클릭으로만 켜집니다.** preference centre의 켜기는
  확인 메일 요청이고, 발송 gate(`consentGateVerdict()`)는 `confirmedAt`이 없는 행을
  `no_consent`로 거부합니다. 캠페인 cohort와 대상 추정도 같은 조건을 봅니다.
- `feature.emailConsentConfirmationEnabled`는 기본 off이고, off는 **확인 없는 동의를
  허용한다는 뜻이 아니라 동의를 아직 받지 않는다는 뜻**입니다.
- **배포 순서 제약이 하나 생겼습니다.** `MARKETING_EMAIL_FROM`이 설정된 환경은
  `EMAIL_CONSENT_KEYS`가 없으면 `/api/ready`가 실패합니다. production은 이미
  `MARKETING_EMAIL_FROM`을 가지고 있으므로 **키를 먼저 설정한 뒤 배포합니다**.

### v10 (2026-09-15) — marketing 국가 allowlist 10개국

- EEA 검토 기록 §7 조건 7을 **좁히기**로 결정했습니다. 승인자 `mposition`.
  marketing 허용 국가는 **KR·US·CA·AU·GB·SG·DE·FR·AT·CH**입니다.
- **profile 매핑(37개국)과 marketing allowlist(10개국)는 별도 상수입니다**
  (`JURISDICTION_MAPPED_COUNTRY_CODES`, `MARKETING_ALLOWED_COUNTRY_CODES`).
  매핑은 어떤 규칙으로 렌더링하는가이고, allowlist는 그 규칙이 그 나라에서 충분한지
  누군가 확인했는가입니다. 제외되는 EEA **27개국**(30개국 − DE·FR·AT)의
  transactional·legal footer는 그대로 `EU` profile입니다. CH는 EEA가 아니고 자기
  profile을 가지므로 이 셈에 들어가지 않습니다.
- `recordBillingCountry()`를 update에서 **upsert**로 바꿨습니다. `UserSettings` 행이
  없는 계정의 결제 국가가 조용히 버려지면 resolver가 동의 시점 국가로 떨어져, allowlist
  밖으로 옮긴 사람에게 이전 동의로 발송될 수 있었습니다. 결제 신호와 자기신고가 **같은
  시각**이면 이제 충돌로 남습니다(엄격히 나중일 때만 자기신고 채택).
- 검사는 **두 곳**입니다. opt-in 경계(`marketingOptInCountryDecision()`)가 새 동의를
  거부하고, 발송 lane(`marketingJurisdictionVerdict()`)이 **이미 저장된 동의까지**
  같은 목록으로 다시 봅니다. 새 skip 사유 `marketing_country_not_allowed`.
- 근거와 결정표: [EEA·스위스 검토 기록](email-eea-marketing-review-2026-09-14.md) §7.

### v9 (2026-09-15) — double opt-in 설계 승인

- [marketing 동의의 확인 단계](email-double-opt-in.md)를 승인했습니다. 승인자
  `mposition`, 승인일 2026-09-15. 문서는 `-draft` 접미사를 뗐습니다.
- **승인된 것은 설계이고 구현이 아닙니다.** 설계 §11의 체크리스트 11항목은 아직
  하나도 실행되지 않았고, 착수는 별도입니다. §15.2에
  `feature.emailConsentConfirmationEnabled`가 "만들되 끄는 것"으로 추가됐습니다.
- 결정된 둘: **도입 시점은 marketing 활성화 전**, 그리고 **관할권별 분기를 두지
  않는 전역 적용**(설계 §9).
- **설계 §7이 측정으로 닫혔습니다.** 확인 메일을 돌려야 할 기존 사용자가 0명입니다
  (v8의 실측). 그 절이 가장 어렵게 다룬 문제 — 동의 없는 상대에게 가는 확인
  메일은 그 자체가 상업 전자 메시지라 보낼 수 없다는 것 — 의 대상이 없습니다.
  **금지 자체는 유지됩니다**: 미확인 상태는 앞으로도 생기고 그때 같은 규칙이
  적용됩니다.
- 남은 사실 하나: Q1이 "인증된 세션의 동의로 독일 기준 충족"으로 회신되면 이
  설계는 폐기가 아니라 **재검토** 대상이 됩니다. 승인은 그 회신과 무관하게
  넣는다는 쪽을 고른 것이며, 근거는 설계 §2의 셋입니다.

### v8 (2026-09-15) — Q2 해소: 전역 opt-in과 soft opt-in 미사용 승인

- 선택지 **A — C1 + C8 현행 유지**를 승인했습니다. 승인자 `mposition`, 효력일
  2026-09-15. **코드는 바뀌지 않았습니다** — 이미 구현된 상태를 승인한 것입니다.
- **판정 근거는 운영 실측입니다.** 계정 78개, 세 marketing purpose 모두
  `enabled` 0 · `provable` 0 · `unprovable` 0 · `sendable` 0
  (2026-09-15 03:15Z, `GET /api/admin/marketing-reach`).
- **21절 Q2의 영향란이 전제한 "크게 줄어들 대상"이 존재하지 않았습니다.** 그리고
  대안 둘 다 소급되지 않습니다 — soft opt-in은 취득 맥락 데이터가 없고,
  미국·싱가포르 opt-out은 `ensureDefaultPreferences()`가 `skipDuplicates: true`로
  넣으므로 기존 행에 닿지 않습니다. 어느 쪽을 골라도 오늘 도달 가능한 사람은
  0명이고, 선택은 과거가 아니라 앞으로 모으는 속도에 대한 것이었습니다.
- 부수 확인: `unprovable`이 0이므로 **DOI 도입 시 재동의가 필요한 인구가
  없습니다.** 설계안 §7이 가장 어렵게 다룬 문제(이미 켜 둔 미확인 사용자에게
  확인 메일을 보낼 수 없음)의 대상이 0입니다.
- 이로써 `feature.emailMarketingEnabled`의 21절 선행 조건은 **Q1 하나만**
  남았습니다. 근거는
  [Q2 도달 범위 결정 기록](../ops/q2-marketing-reach-decision.md) §2.1.

### v7 (2026-09-14) — Q12 해소: 방침에 이메일 처리 고지

- `/privacy`에 **"보내 드리는 이메일"** section을 추가했습니다. 승인자 `mposition`,
  효력일 2026-09-14. 7개 언어 전부에 문구가 들어갔고 방침의 시행일도 함께 옮겼습니다.
- **이것은 marketing 선행 조건이 아니라 지금의 공백이었습니다.** `EmailPreference`·
  `ConsentRecord`·`EmailDelivery`·`SuppressionEntry`는 flag와 무관하게 이미 쓰이고
  있는데 방침의 14개 section에 이메일이 한 번도 나오지 않았습니다.
- `retention` section이 "계정 데이터 삭제 시 제거"만 적어 **계정 삭제 후에도 남는
  suppression의 반대를 암시**하고 있었습니다. 예외 한 구절을 넣어 고쳤습니다.
- **일부러 비워 둔 셋**: 보관 기간 숫자(Q6 미결 — 지키지 못할 약속을 적지 않습니다),
  수신 국가·subprocessor 목록(Q11 잔여 — 제28조의8제2항 8개 항목을 채울 사실이
  아직 없습니다), 관할권별 marketing 법적 근거(Q1 §7 — 방침이 코드보다 앞서게
  됩니다). 근거는 [초안 §5](../ops/q12-privacy-email-disclosure-draft.md).

### v6 (2026-09-15) — 국가 확인과 marketing opt-in 원자화

- 가입·서비스 이용 자체에는 국가를 강제하지 않습니다. 국가별 이메일 규칙이 실제로
  필요한 **marketing opt-in 시점**에만 거주 국가 확인을 필수로 요구합니다.
- `PATCH /api/user/email-preferences`는 국가 없이 marketing을 켜는 요청과, 검토된
  `JurisdictionProfile`이 없는 국가의 요청을 서버에서 거부합니다. UI 우회로 동의를
  만들 수 없습니다.
- 국가 자기신고, 목적별 `EmailPreference`, `ConsentRecord.jurisdiction`을 같은
  transaction에서 저장합니다. 설정은 켜졌는데 동의 증거의 국가가 `ZZ`인 상태를
  만들지 않습니다.
- 청구 국가가 나중에 달라져 충돌한 경우, 그 청구 신호보다 나중에 사용자가 현재
  거주 국가를 다시 확인하면 자기신고를 최신 답으로 채택합니다. 외국 발급 카드를
  계속 쓴다는 이유만으로 충돌이 영구 고착되지 않습니다.
- 화면은 검토 완료 국가만 보여주는 선택 목록, 별도 목적별 switch, 사전 선택 없는
  제품 업데이트 CTA, 언제든 한 번에 철회하는 동작을 제공합니다. 선택 문구나 서비스
  이용 제한으로 동의를 압박하지 않습니다.

이 개정은 consent 수집 준비를 완성하는 것이며, 문서 상단의 **production marketing
비활성 결정 자체를 변경하지 않습니다.**

### v5 (2026-09-14) — A18 결정, Q8 확보, Q1 내부 검토

| # | 변경 | 근거 |
|---|---|---|
| 1 | **A18 결정** — marketing은 **별도 Resend 계정**. transactional 계정과 suppression 목록을 공유하지 않습니다 | 5.3.1, `docs/ops/a18-resend-suppression-boundary.md` |
| 2 | **Q8 해소** — 사업자 정보 6개 중 필요한 값이 환경변수로 설정됐습니다(ABN 포함) | `docs/ops/email-business-identity.md` |
| 3 | **한국 profile에서 등록번호 두 블록 제거** — 발송 주체가 호주 법인이고 한국 통신판매업 신고 대상이 아님을 확인 | 5.2 E3 |
| 4 | **Q1 내부 검토 완료(부분)** — EEA는 단일 strict profile, 스위스는 분리. 외부 자문 항목은 따로 남음 | `docs/policy/email-eea-marketing-review-2026-09-14.md` |
| 5 | suppression 범위 표현을 **"region 내 계정 전체" → "team/계정 전체"** 로 정정 | `docs/ops/a18-resend-suppression-boundary.md` §1.1 |

### v4 (2026-08-21) — 승인 및 정합성 정리

**승인 판정 (2026-08-21):**

| # | 결정 | 상태 |
|---|---|---|
| 1 | 전체 아키텍처 (Resend 유지 + 얇은 port, outbox, consent/suppression/jurisdiction 분리) | **승인** |
| 2 | credential lane은 **방식 B** — 자격증명 미저장, 요청 내 재시도, 사용자 재요청으로 복구 | **승인** |
| 3 | marketing은 production 비활성. ~~suppression 경계 결정(A18)~~ **A18은 2026-09-14 해소**(별도 계정). 남은 차단 사유는 Q1 외부 자문, DMARC 관측, warm-up, 관할권 정책 version 활성화입니다(**Q12는 2026-09-14, Q2는 2026-09-15 해소**) | **승인** |
| 4 | 구현 착수는 아래 정합성 5건 반영 후 | **반영 완료** |

**명칭 변경:** `fast lane` -> **`credential synchronous lane`**.
"fast"는 빠른 재시도 worker가 있다는 인상을 주지만 확정된 동작은 요청과
동기적으로 보내고 끝나는 것입니다. lane 값도 `"fast"` -> `"credential_sync"`.

| 정합성 지적 | 반영 | 절 |
|---|---|---|
| 1. `EmailDelivery.status`에 `failed` 없음 | 추가. `failed`(재시도 여지 없이 종료)와 `abandoned`(재시도 소진)의 구분을 명시 — credential lane에는 `abandoned`가 나타나지 않습니다 | 10.2 |
| 2. M1의 eventual delivery 보장이 credential lane에 적용되지 않음 | M1은 **standard lane 한정**으로 축소, M1a는 "발송 기록 보존, 자동 재발송 없음"으로 명시. acceptance criteria도 lane별로 분리 | 15, 18.3 |
| 3. 요청 내 재시도 대상 미명시 | **allowlist 표** 추가 — 네트워크/타임아웃/429/5xx만 재시도, 401·403·422·suppression 거절·그 밖의 4xx는 즉시 중단 | 9.4a-3 |
| 4. HMAC 전환 시 키 버전·회전·보관 기간 필요 | `renderedHashKeyVersion` 추가. 소급 재계산 금지, 검증 키 보관은 **legal 7년이 하한**, 키 분실은 "검증 불가"로 보고 | 10.2, 10.3-7 |
| 5. 방식 B에서 자격증명 미포함 조건 명시 + Q13 잔여 문구 정리 | `EmailEvent.payload`·`renderDataSnapshot`(이 lane에서는 `NULL`)·로그 3곳 금지 표 추가. `verifyUrl` 전체 로깅도 금지. Q13 미확인 문구 제거 | 9.4a-3, 0, 4.3 |

### v3 (2026-08-21) — 2차 검토 반영

| 검토 지적 | 반영 | 절 |
|---|---|---|
| **1. fast lane worker가 로그인 코드를 복원할 수 없음** — DB에는 `codeHash`/`linkTokenHash`만 있고 원문 저장은 금지 | 방식 A(봉투 암호화 + 즉시 파기 + 감사 제외 + claim lease)를 **완전한 계약으로 명세**하고, 그와 별개로 **방식 B(자격증명 payload 미저장)를 권고**로 제시. 방식 C(worker가 새 코드 발급)는 배제. `renderedHash`를 전 분류 HMAC으로 전환 | **9.4a-1~4**, 10.3 |
| **2. Q15가 확인된 제약으로 판명** — Resend suppression은 region 내 전 도메인 적용 | Q15를 질문에서 **확인된 제약**으로 승격. MVP는 Resend transactional 전용, marketing 활성화 전 계정/provider 분리 결정, 한 계정 유지 시 이메일 외 복구 수단 필수화. **13.3의 정책이 한 계정에서 실행 불가능함을 명시** | **5.3.1**, 7.1, 8.1, 8.5, 8.8, 13.3, 20 |
| 3. `SuppressionEntry.reason`에 `soft_bounce` 누락 | 추가. `expiresAt`을 갖는 유일한 reason임을 명시 | 10.2 |
| 4. fast lane 트랜잭션에 세 행이 모두 포함돼야 함 | `EmailLoginAttempt` + `EmailEvent` + `EmailDelivery` 명시 | 9.4a-3 |
| 5. Q13은 시행령상 고지 의무이며 무응답 자동 만료 규정 없음 | **확인 완료로 전환.** 자동 opt-out 기본 OFF 유지가 맞음을 확정 | 4.3, 5.5, 21 Q13 |

**v3에서 방향이 바뀐 것 두 가지 — v4에서 모두 처리됨:**

1. **worker가 자격증명을 재발송하지 않습니다**(방식 B). v2에서 합의한 "전용 상시
   worker가 복구한다"를 뒤집는 제안이었고, **2026-08-21 승인되었습니다.**
   대안이던 방식 A의 명세(9.4a-2)는 근거 기록으로 남겨 둡니다.
2. **"단일 제공자" 권고가 발송 계정 수준에서 완화됩니다.** 제품은 Resend 하나여도
   되지만, marketing을 켜려면 계정(team)이 둘이어야 합니다(5.3.1). MVP는 영향
   없음(D7), 결정은 A18로 이월.

### v2 (2026-08-21) — 1차 검토 반영

| 검토 지적 | 반영 | 절 |
|---|---|---|
| 1. 로그인 코드에 일반 outbox는 부적합 (TTL 10분 vs drain 15분) | **fast lane 신설.** durable enqueue -> 요청 중 즉시 발송 -> 전용 상시 worker 복구. 만료된 credential은 발송하지 않음 | 9.4a, 15 (M1a) |
| 2. 한국 2년 의무를 "동의 만료"로 구현한 것은 오류 | **고지 의무로 정정.** `expiresAt` 폐기 -> `nextConfirmationNoticeAt` / `lastConfirmationNoticeAt`. 자동 opt-out은 별도 사업 정책 flag로 분리 | 4.3, 5.1 C7, 5.2 E7, 10.2, 16, 20 R5 |
| 3. "만 14세가 전역 최고 기준"은 오류 (GDPR 제8조 기본 16세) | **C12 폐기.** 연령 기준은 이메일 시스템의 결정이 아니라 가입·개인정보 처리 정책의 결정. 이메일은 결과를 소비만 함 | 5.1, 21 Q9 |
| 4. `@@unique([eventId, userId])`가 게스트(NULL)에 무효 | **`recipientKey` non-null 도입.** `SuppressionEntry`의 nullable `purpose`도 같은 결함이라 함께 수정 | 10.2 |
| 5. 감사 재현에 개인화 입력 snapshot 누락 | **`renderDataSnapshot` 도입.** 최소화·암호화·보관기간 제한. 재현 가능 창과 검증 전용 창을 구분 | 10.3 |
| 6. complaint 출처 미구분, 도메인 분리는 논리적 분리일 뿐 | `sourceStream`/`sourceDomain`/`sourceMessageId`/`sourceClassification` 기록. **C9의 효과 범위를 정정** (도메인 평판 분리는 실재, IP·제공자 계정 분리는 아님) | 5.1 C9, 10.2, 13.3, 20 R4 |
| 7. "더 엄격한 국가"는 단일 전순서가 아님 | **정렬 시도 폐기.** marketing 동의 시점에 국가를 필수 수집하고, 고신뢰 신호 충돌 시 marketing **보류 + 사용자 확인** | 6.2, 6.3, 11.2 |
| 8. M7("8개 관할권 + ZZ")과 테스트(`8x7=56`)의 개수 불일치 | **country와 profile을 분리.** profile 8개(ZZ 포함), country -> profile 매핑은 데이터. EEA 30개국이 profile 1개로 접힘 | 10.2, 15 M7, 18.3 |

**v1에서 바뀌지 않은 것:** 제공자 결정(Resend 유지 + 얇은 port), outbox 도입,
transactional/marketing 경계, 전역 opt-in(C1)과 soft opt-in 미사용(C8), MVP가
marketing을 포함하지 않는다는 범위 결정.

### 확인 상태

- **시행령 제62조의3 — 확인됨.** 조문상 의무는 수신동의 사실, 동의일,
  유지/철회 방법의 **고지**이며, 무응답 시 자동 만료 규정은 없습니다.
  자동 opt-out은 사업 정책이며 기본 OFF입니다(5.5). 근거는 검토 확인
  (2026-08-21)이며, 이 환경의 egress proxy가 `law.go.kr`을 차단해 원문 대조는
  구현자가 수행합니다.
- **Resend suppression 범위 — 확인됨.** 공식 문서와 API 표면 양쪽에서 region 내
  계정 전체 적용이 확인되었습니다(5.3.1).
- **Next 16.3.0 — 확인됨(2026-08-21).** `node_modules` 설치 후 번들 문서를
  읽었습니다. 결과는 9.7에 기록했고 A13은 해소되었습니다.

---

## 1. Executive summary

**결론 한 줄:** 지금 필요한 것은 새 이메일 제공자가 아니라, 이미 있는 Resend 파이프
앞에 **동의(consent) / 억제(suppression) / 관할권(jurisdiction) 판정 계층**을 세우고,
큐 밖에서 직접 발송되는 경로들을 outbox로 모으는 일입니다.

여덟 가지 판단:

1. **제공자는 바꾸지 않습니다.** Resend를 유지하고, `lib/email.ts` 자리에 얇은
   provider port를 둡니다. 차선책은 Postmark(transactional/broadcast 스트림이 제품
   구조로 분리됨), 데이터 위치가 결정적 제약이 되면 AWS SES(`ap-northeast-2` 서울 /
   `eu-central-1`)입니다. Customer engagement platform(Braze, Customer.io)은 현
   규모에서 **과잉**입니다.
2. **transactional과 marketing은 도메인부터 분리합니다.** 같은 도메인·같은 스트림에서
   보내면 프로모션 한 건의 complaint가 로그인 코드 도달률을 깎습니다. 이것은 규제
   요구이자 deliverability 요구입니다.
3. **관할권은 IP로 정하지 않습니다.** 현재 저장소는 analytics 동의와 결제 통화를 모두
   `cf-ipcountry` 단독으로 판정합니다. 이메일에는 그 방식을 복제하지 않고,
   **청구 국가 > 사용자 신고 국가 > 계정 설정 > IP(약한 신호)** 우선순위와 불일치
   처리를 별도로 정의합니다(6절).
4. **국가별 규칙은 코드가 아니라 버전이 있는 데이터로 운영합니다.**
   `JurisdictionProfile` + `EmailPolicyVersion`을 두고, 규제 변경의 대부분을 배포
   없이 반영할 수 있게 합니다. 다만 "배포 없이 바꿀 수 있는 범위"에는 한계가 있고,
   그 경계를 8절과 15절에서 명시합니다.
5. **MVP는 marketing을 포함하지 않습니다.** 1단계는 transactional/service 경로의
   신뢰성(outbox, suppression, 감사 스냅샷)과 preference center의 뼈대까지입니다.
   marketing 발송은 인프라를 만들되 flag로 잠급니다. **무엇을 기다리는지는
   2026-09-16 개정으로 좁아졌습니다** — 법률 검토 전체가 아니라 발송 도메인
   평판과 싱가포르 수신거부 주소(초안 §13 R2·R3)이고,
   **EEA·영국은 그 위에 G(근거)와 Q1 잔여(국가별 의무 확인)를 각각** 기다립니다
   (15.2).
6. **가장 큰 현재 리스크는 마케팅이 아니라 유실입니다.** 로그인 코드, 환영 메일,
   Stripe 결제 확인 메일이 지금 큐 밖에서 fire-and-forget으로 나갑니다. 실패하면
   사용자는 로그인하지 못하고 아무도 그것을 모릅니다.
7. **그러나 로그인 코드는 일반 큐로도, 재시도 worker로도 구제되지 않습니다.**
   코드 TTL 상한이 10분인데(`lib/emailLogin.ts:15`) 큐 drain은 15분 주기에 얹혀
   있고(`.railway/scheduled-jobs.ts`의 `Credit Reconciliation`, 2026-09-17 전에는 `railway.credit-reconciliation.json:5`), 더 근본적으로 **DB에는 HMAC만
   있어 worker가 메일을 재구성할 수 없습니다.** 권고는 요청 안 재시도 + 실패를
   숨기지 않는 응답 + 상시 노출되는 "다시 보내기"입니다(9.4a).
8. **Resend의 suppression은 계정 전체에 걸립니다.** 서브도메인을 나눠도 marketing
   complaint가 로그인 코드를 막습니다(5.3.1). MVP는 영향받지 않고(marketing 없음),
   ~~marketing을 켜기 전에 계정 분리 여부를 결정해야 합니다~~ — **A18이
   2026-09-14에 결정했습니다: 별도 Resend 계정**(22절). 활성화 전에 남은 것은
   결정이 아니라 **그 분리가 실제로 배포됐는지 확인**하는 일입니다.

**즉시 결정이 필요한 항목(22절 상세):** 서비스 유형(B2C/B2B), 우선 국가 확정,
일본·중국 시장 포함 여부, 예상 발송량, EU 데이터 리전 요구 여부.

---

## 2. 현재 저장소와 기존 기능 조사 결과

### 2.1 기술 스택

| 항목 | 값 | 근거 |
|---|---|---|
| Framework | Next.js **16.3.0**, React 19.2.8 | `package.json` |
| Runtime | Node 22.x | `package.json` engines |
| ORM/DB | Prisma 7.9.1 + `@prisma/adapter-pg`, PostgreSQL | `package.json`, `prisma/schema.prisma` |
| 인증 | next-auth 4.24 (**JWT 전략**, 서버 세션 행 없음), `@auth/prisma-adapter` | `prisma/schema.prisma` User 주석 |
| 결제 | Stripe 22.5 | `lib/stripeWebhookProcessing.ts` |
| 배포 | Railway (`railway.*.json` cron 정의 4종) | 저장소 루트 |
| Edge/CDN | Cloudflare (`cf-ipcountry` 헤더 사용) | `app/(site)/(application)/layout.tsx:56` |
| 관측 | Sentry (server/edge/client config) | 루트 config 3종 |
| 스토리지 | Cloudflare R2 | `check:cloudflare-r2-analytics` |
| **이메일** | **Resend 단일 제공자** | `lib/email.ts` |

> **확인 필요:** 조사 시점에 `node_modules/`가 설치되어 있지 않아
> `node_modules/next/dist/docs/`를 읽지 못했습니다. AGENTS.md가 요구하는 대로,
> 구현 착수 전에 반드시 설치된 Next 16.3.0 문서를 읽고 Route Handler / `after()` /
> cache 관련 API의 현재 시그니처를 확인해야 합니다. 이 문서의 Next 관련 서술은
> 아키텍처 수준(어디에 무엇을 두는가)에 한정하며, 구체 API 사용법을 확정하지
> 않았습니다.

### 2.2 현재 이메일 발송 경로

`lib/email.ts`의 `sendTransactionalEmail()` 하나가 모든 발송의 입구입니다.

- Resend REST(`POST https://api.resend.com/emails`) 직접 호출. SDK 미사용.
- **Idempotency-Key 지원 이미 있음** (256자 절단). 주석이 계약을 명시합니다:
  같은 key + **동일 payload**여야 중복이 억제되므로, 재시도 주체가 안정적인 key를
  쓰고 매 시도 동일 렌더 결과를 만들어야 합니다.
- From 주소는 `TRANSACTIONAL_EMAIL_FROM` -> `EMAIL_FROM` -> 하드코딩 기본값
  `Tomverse Review <hello@tomverse.app>` 순. **스트림/도메인 분리 개념 없음.**
- `RESEND_API_KEY`가 없으면 `{ sent: false, skipped: true }`로 조용히 넘어감.
- 실패는 `throw`. 호출자가 처리하지 않으면 그대로 유실.

### 2.3 이미 있는 것: NotificationDelivery 재시도 큐

`prisma/schema.prisma:1399` + `lib/notificationDeliveries.ts` + `lib/notificationRetryCore.ts`.
**설계 품질이 높고, 이번 작업의 확장 기반이 됩니다.**

- `@@unique([kind, referenceId])` -> 소스 레코드 1건당 큐 행 1건. 중복 enqueue 불가.
- 소스 레코드와 **같은 트랜잭션에서** 큐 행을 씁니다(= 이미 outbox 패턴).
- 재시도 6회, 고정 백오프 `[1m, 5m, 15m, 1h, 4h]` (약 5.5시간). jitter 없음(단건이라
  thundering herd 없음, 운영자가 행 하나로 추론 가능하게).
- 소진 시 `abandoned` + `NOTIFICATION_DELIVERY_ABANDONED` 운영 incident.
- 큐 깊이 임계 초과 또는 시간 예산 미소진 시에도 incident.
- **본문을 저장하지 않습니다.** 발송 시점에 소스 행에서 재렌더링하고, 실패는 짧은
  분류(`http_502`)만 남깁니다.
- drain은 전용 maintenance endpoint + 15분 크레딧 정산 cron 양쪽에서 호출.

**한계: 사용하는 kind가 7개뿐입니다.**
`support_feedback`, `refund_request_{received,approved,rejected}`,
`feedback_user_{received,reviewing,completed}`.

### 2.4 큐 밖에서 직접 나가는 발송 (현재 최대 리스크)

| 발송 | 호출 위치 | 실패 시 |
|---|---|---|
| 로그인 코드/매직링크 | `lib/emailLoginEmails.ts:98,196` | **사용자가 로그인 불가.** 재시도 없음 |
| 계정 환영 메일 | `app/api/user/settings/route.ts:121` | 유실 |
| 계정 삭제 예약 / 복구 안내 | `lib/accountEmails.ts:20,32` | 유실. **법적 통지 성격** |
| Stripe 결제 확인 | `lib/stripeWebhookProcessing.ts:522` | 유실. 영수증 성격 |
| 플랜 변경 / 크레딧 관련 | `lib/billingEmails.ts:901,983,1031` | 유실 |
| provider 카탈로그 리포트 | `lib/providerModelCatalogReport.ts:212` | 운영자 대상 |
| 운영 incident 알림 | `lib/operationalMonitoring.ts:113` | 운영자 대상 |
| 보안 감사 리포트 | `scripts/send-security-audit-report.mjs` | 운영자 대상 |
| 관리자 테스트 메일 | `app/api/admin/test-email/route.ts` | 무해 |

즉 **가장 중요한 두 종류(인증, 영수증)가 가장 약한 경로**에 있습니다.

### 2.5 다국어 현황

- `locales/`: **7개 언어** — `en`, `ko`, `zh`, `fr`, `de`, `es`, `pt`. **`ja` 없음.**
- 이메일 카피는 locale 파일이 아니라 **각 이메일 모듈이 자기 사본을 들고 있습니다.**
  `lib/accountEmails.ts`, `lib/billingEmails.ts`, `lib/emailLoginEmails.ts`가 각각
  동일한 `type EmailLanguage` union과 `normalizeLanguage()`를 재정의합니다.
  -> **drift 위험.** 한 곳에 언어를 추가해도 다른 곳은 조용히 `en`으로 떨어집니다.
- `lib/feedbackLifecycleEmails.ts`만 공용 `lib/language.ts`의 `Language`를 씁니다.
  이쪽이 옳은 방향이고, 나머지를 여기로 모아야 합니다.
- `lib/emailTypography.ts`: 웹세이프 스택 단일 정책. 한/중 시스템 폰트 인라인 포함.
  타이포그래피 계약(`docs/ui-contracts/typography.md`)이 "이메일은 웹폰트를 절대
  로드하지 않는다"를 이미 못박고 있습니다. **이 계약은 그대로 유지합니다.**

### 2.6 관할권 판정의 기존 선례

`lib/analyticsConsentPolicy.ts` — 이미 관할권 인지 동의 정책이 존재합니다.

- `STRICT_OPT_IN_COUNTRIES`: EU/EEA 30개국 + `GB` + `CH` (33개).
- 기본 `notice_opt_out` 허용 국가: `AU` 하나(환경변수로 확장 가능).
- 미확인/판정 불가는 `ZZ` -> `opt_in` (**fail-closed**). 좋은 기본값입니다.
- 그러나 **입력이 `cf-ipcountry` / `x-vercel-ip-country` 단독**입니다
  (`layout.tsx:56`, `app/api/analytics/consent-policy/route.ts:11`,
  `lib/productAnalyticsServer.ts:206`).
- `lib/billingCurrency.ts:48`도 동일하게 IP 헤더로 통화를 정합니다.

**이메일에는 이 방식을 복제하지 않습니다.** 사용자의 요구사항 5번이 명시적으로
금지하며, 실무적으로도 틀립니다: 한국 사용자가 출장 중 미국 IP로 접속했다고 해서
정보통신망법이 적용되지 않는 것이 아닙니다.

### 2.7 시장 신호 (실제 대상 국가 추정)

`lib/billingMarkets.ts`의 `BILLING_CURRENCIES = ["USD", "AUD", "CNY", "EUR", "KRW"]`.
표시 로케일은 `en-US`, `en-AU`, `zh-CN`, `de-DE`, `ko-KR`.

-> 실제로 결제를 받도록 만들어 둔 시장은 **한국, 미국, 호주, EU(유로존 20개국),
중국**입니다. 영국·캐나다·싱가포르는 USD로 유입 가능하지만 전용 통화가 없습니다.
**일본은 통화도 로케일도 없습니다.**

### 2.8 재사용 가능한 기존 인프라

| 필요한 것 | 이미 있는 것 |
|---|---|
| outbox + 재시도 | `NotificationDelivery` (2.3) |
| 관리자 이중 승인 | `AdminActionApproval` (`payloadHash`, `expiresAt`, `consumedAt`) |
| 감사 로그 | `AdminAuditLog`, `writeAdminAuditLog()` |
| feature flag | `AppSetting` (key/value) + `lib/appSettings.ts` |
| 스케줄 잡 기록 | `ScheduledJobRun`, `startScheduledJob()`/`completeScheduledJob()` |
| 개인정보 요청 처리 | `PrivacyRequest` (`dueAt`, `legalHold`, `legalHoldReason`) |
| 데이터 내보내기 | `AccountDataExportRequest` |
| 보관/삭제 배치 | `AdminRetentionRun` |
| 운영 incident | `reportOperationalIncident()` |
| Rate limit | `consumeApiRateLimit()` (`lib/apiSecurity.ts`) |
| 웹훅 중복 방지 선례 | `StripeWebhookEventLog` |

**새로 만들어야 하는 것은 생각보다 적습니다.** 없는 것은 동의, 억제, 관할권,
선호 설정, 템플릿 버전, 그리고 이 다섯을 묶는 렌더러입니다.

### 2.9 지켜야 하는 기존 계약

이 작업이 건드릴 표면에 이미 계약이 걸려 있습니다.

- **Admin Console IA** (`docs/ui-contracts/admin-console-ia.md`): 새 admin 화면은
  `lib/adminNavigation.ts` + `adminNavigationIcons.ts` + 실제 route segment
  **세 곳을 동시에** 등록. catch-all 금지, 퇴역 URL redirect 필수.
- **Settings navigation** (`docs/ui-contracts/settings-navigation.md`): preference
  center는 settings 패널 안의 항목이며, 상세 페이지는 `settingsSectionHref()`로
  올라갑니다. `router.back()` 금지.
- **Accent colour roles** (AGENTS.md): 새 역할은 `app/globals.css`에 token을 먼저
  추가하고 `KNOWN_ROLES`에 등록한 뒤 사용. AI Review gradient는 예약됨.
- **Typography** (`docs/ui-contracts/typography.md`): 이메일은
  `lib/emailTypography.ts` 단일 스택, 웹폰트 금지.
- **브랜치 정책**: develop 자동 PR은 이름에 `to-develop` 경로 조각이 있는 브랜치만.
- **릴리스 게이트**: `docs/release-gates/tomverse-chat-v1.yaml`에 게이트를 추가할 수
  있으나, 승인·증거는 사람이 registry에 기록합니다. 보고 도구가 registry를 쓰지
  않습니다.

---

## 3. 이메일 유형별 분류표

분류 정의:

- **transactional**: 사용자가 시작한 특정 거래/요청에 대한 응답. 동의 불필요.
- **service/legal**: 사용자가 시작하지 않았지만 계약 이행 또는 법적 의무로 반드시
  전달해야 하는 것. 동의 불필요하나 **마케팅을 섞으면 즉시 marketing이 됩니다.**
- **marketing**: 영리 목적 판촉. 대부분의 관할권에서 사전 동의 또는 좁은 예외 필요.

> **핵심 원칙:** 분류는 발신자의 의도가 아니라 **메시지의 주된 목적(primary purpose)**이
> 정합니다. CAN-SPAM의 `16 CFR 316.3`이 이 판정 기준을 두고 있고, 실무에서 오분류가
> 발생하는 지점은 거의 항상 "service 메일에 프로모션 한 줄을 끼워 넣는" 순간입니다.

### 3.1 요약표

| # | 이메일 유형 | 분류 | 동의 없이 발송 | marketing 거부자에게도 | unsubscribe 링크 | 우선순위 | 재시도 | 스트림 |
|---|---|---|---|---|---|---|---|---|
| 1 | 이메일 확인, 로그인 코드, 보안 알림 | transactional | 가능 | 가능 | **금지** | P0 | 공격적(즉시 3회, 짧은 백오프) | transactional |
| 2 | 비밀번호/인증수단 변경 | transactional | 가능 | 가능 | **금지** | P0 | 공격적 | transactional |
| 3 | 영수증, 결제 실패, 환불, 구독 변경 | transactional | 가능 | 가능 | **금지** | P0 | 공격적 | transactional |
| 4 | 서비스 장애, 예정 점검 | service | 가능 | 가능 | 선택(별도 preference) | P1 | 표준 | transactional |
| 4a | 예약 작업 결과(답변 완료, 일시정지) | service | 가능 | 가능 | 선택(별도 preference) — 설정 링크 | P2 | 표준 | transactional |
| 5 | 약관/개인정보처리방침/가격 변경 | service/legal | 가능 | **가능(필수)** | **금지** | P1 | 표준 + 미도달 추적 | transactional |
| 6 | 기능 업데이트 / 릴리스 노트 | **marketing** | **조건부**(아래) | 불가 | **필수** | P2 | 표준 | marketing |
| 7 | 신규 기능 소개, 뉴스레터 | marketing | **조건부**(아래) | 불가 | **필수** | P3 | 관대(1회 재시도) | marketing |
| 8 | 프로모션, 할인, 재참여 | marketing | **조건부**(아래) | 불가 | **필수** | P3 | 관대 | marketing |
| 9 | 관리자 긴급 공지 | 내용에 따라 갈림 | 조건부 | 조건부 | 조건부 | P0 | 공격적 | transactional |
| 10 | 법정 통지 | legal | 가능 | **가능(필수)** | **금지** | P0 | 공격적 + 대체 채널 | transactional |

**marketing 세 행의 "조건부"** — 2026-09-16 개정(승인 A) 전에는 `불가`였고,
전역 opt-in이 사라지면서 조건이 생겼습니다. 조건은 하나의 식입니다.

> `(수신자 authority 통과 AND 호주 발신자 authority 통과) OR 유효한 override`,
> 그리고 `blockers`가 비어 있을 것 (5.1.1, 초안 7.6)

**세 경로를 따로 나열하지 않는 이유**는 그것이 독립된 통과 근거로 읽히기
때문입니다. 미국의 `opt_out`은 **수신자 authority만** 통과시키고, 호주 발신자
authority는 그와 별개로 **여전히 필요합니다.** 호주의 `inferred_consent`는
관계가 활성일 때 한쪽을 채우는 근거이고, 명시적 동의 하나가 양쪽을 다 채우는
경우도 있습니다 — 그때는 그 사실이 기록에 남습니다(초안 §4.2).

승인 F의 `risk_accepted`는 **authority를 통과시키지 않습니다.** 판정에는
`legalAllowed: false`가 그대로 남고 `overrideApplied`가 옆에 붙으며, 위 식의
`OR` 가지에만 들어갑니다.

**"marketing 거부자에게도" 열은 여전히 `불가`입니다** — 거부는 어느 경로로도
넘지 못합니다.

### 3.2 유형별 상세

#### 1. 이메일 주소 확인 / 로그인 / 보안 알림
- **반드시 포함:** 무엇이 요청되었는지, 만료 시각, 1회용임, 요청하지 않았다면
  무엇을 할지, 발신자 신원. 현행 `lib/emailLoginEmails.ts`가 이미 충족합니다.
- **오분류 위험:** unsubscribe 링크를 붙이면 사용자가 눌러 자기 계정 인증 경로를
  차단합니다. **transactional에는 unsubscribe를 절대 넣지 않습니다.**
  단, `List-Unsubscribe` 헤더도 넣지 않습니다(일부 클라이언트가 자동 처리).
- **suppression 상호작용:** hard bounce는 존중해야 하지만, **complaint(스팸 신고)로
  인증 메일을 막으면 계정 복구가 불가능해집니다.** 이 경계는 13절에서 다룹니다.
- **국가별 차이:** 없음. 모든 조사 대상 관할권에서 광고성 정보가 아닙니다.

#### 2. 비밀번호/인증 수단 변경
- 1번과 동일 취급. `emailLoginEnabled`, `sessionsRevokedAt` 변경 시에도 통지가
  필요합니다(현재 통지 없음 — 갭).
- **반드시 포함:** 변경된 항목, 변경 시각(사용자 시간대), "본인이 아니라면" 경로.
- **오분류 위험:** 보안 알림을 preference로 끌 수 있게 만들면 계정 탈취자가 먼저
  꺼버립니다. **끌 수 없어야 합니다.**

#### 3. 결제 영수증, 실패, 환불, 구독 변경
- **반드시 포함:** 금액과 통화(`lib/billingMarkets.ts`의 시장별 표기 규칙 준수),
  기간, 플랜, 다음 청구일, 세금/사업자 정보(관할권별), 결제 수단 마지막 4자리,
  분쟁/문의 경로.
- **국가별 차이 있음:** EU/한국 등은 세금계산서/영수증 표시 요건이 별도 법령
  (부가가치세법, EU VAT Directive)에 있습니다. **이 문서는 그것을 다루지 않으며,
  세무 요건은 별도 검토가 필요합니다(21절 Q7).**
- **오분류 위험:** "업그레이드하세요" CTA를 영수증에 넣는 순간 marketing 논쟁이
  생깁니다. 실패 통지에 대한 "결제 수단 업데이트" 링크는 거래 이행이므로 안전합니다.

#### 4. 서비스 장애 / 예정 점검
- **분류가 미묘합니다.** 계약 이행 정보이므로 대체로 동의 불요이나, 빈도가 높아지면
  사용자는 뉴스레터로 인식합니다.
- **권고:** `service_status` 라는 **별도 preference**를 두고 기본 ON, 끌 수 있게
  합니다. marketing opt-out과는 독립입니다. 단, **보안 사고 통지는 이 preference로
  끌 수 없습니다**(10번으로 분류).
- **반드시 포함:** 영향 범위, 시각(사용자 시간대), 현재 상태, 다음 갱신 시점.
- **국가별 차이:** GDPR 제33/34조의 개인정보 유출 통지는 4번이 아니라 10번입니다.

#### 4a. 예약 작업 결과 (2026-11-28 추가, 기본 꺼짐)
- **무엇**: 예약 작업 실행이 끝났을 때 한 통 — 답변이 대화에 저장됐거나
  (`scheduled_task_run_answered`), 그 실행 때문에 작업이 일시정지됐을 때
  (`scheduled_task_paused`). 다시 시도될 실패, 일시정지하지 않은 건너뜀, 결과 불명은
  보내지 않습니다. 결과 불명으로 끝난 실행은 그것 때문에 작업이 일시정지돼도 보내지
  않습니다. 실행 종료 때와 복구 때 같은 함수(`scheduledRunNoticeKind`,
  `lib/scheduledTaskCore.ts`)로 판정하므로, 어느 쪽이 결정했는지에 따라 결과가 달라지지
  않습니다.
- **분류: service, purpose `scheduled_tasks`.** 사용자가 직접 만든 작업에 대한
  사실이고 판촉이 없으므로 marketing이 아닙니다. 동의가 필요 없고 기본 ON이며,
  4번처럼 **별도 preference**로 끌 수 있습니다(`/settings/notifications`). "모든
  마케팅 수신 거부"는 이것을 끄지 않습니다. DB CHECK가 transactional에 purpose를
  금지하므로, 끌 수 있는 비마케팅 메일은 service입니다.
- **작업마다 끄기**: `ScheduledTask.emailOnFinish`(만들 때 생략하면 true), 예약 작업
  설정의 "끝나면 이메일로 알림". 발송 스위치가 켜진 배포에서만 보입니다. 수정 요청에
  이 필드가 없으면 기존 값을 그대로 둡니다 — 필드를 모르는 옛 화면이나 API 클라이언트가
  사용자가 끈 알림을 다시 켜지 못하게 하기 위해서입니다.
- **스위치를 켜면 기존 작업도 받습니다.** migration이 기존 작업 행을 `emailOnFinish =
  true`로 채우고, `scheduled_tasks` purpose도 행이 없으면 켜짐이므로, 스위치를 켠 **뒤에
  끝나는 실행부터** 기존 작업을 포함한 모든 작업이 메일을 보냅니다. 이것은 동의가 필요
  없는 service 메일의 기본값(위 분류)을 따른 의도된 동작입니다. 켜기 전에 끝난 실행은
  보내지 않습니다(아래 "실행 종료 때의 표시"와 "배포 순간"). 기존 작업의 사용자는 스위치가
  꺼져 있는 동안 체크박스를 본 적이 없으므로, 첫 메일 하단의 끄는 곳 링크가 그 선택지를
  처음 알려 줍니다. 기존 작업만 꺼진 채 시작하려면 별도 제품 결정이 필요합니다.
- **내용은 상태와 링크뿐입니다.** 작업 이름, 실행 시각(계정 언어·작업 시간대), 답변이
  있는 대화 링크(일시정지면 예약 작업 설정 링크), 끄는 곳 링크. **답변도 질문도 넣지
  않습니다.** 이 절에 요약을 넣는 규칙이 없으므로 넣지 않습니다.
- **수신 거부**: service는 unsubscribe가 선택입니다(`EmailTemplate_unsubscribe_check`).
  one-click 링크 대신 본문에 알림 설정 링크를 둡니다(`requiresUnsubscribe: false`).
- **발송 경계** (`lib/scheduledTaskNotice.ts`): `SCHEDULED_TASK_EMAIL_ENABLED`가
  정확히 `true`일 때만 큐에 넣습니다. 꺼져 있으면 발송 큐와 메일 테이블에 아무것도
  쓰지 않습니다.
  **실행 한 번에 한 통**: `ScheduledTaskRun.noticeQueuedAt`은 "이 실행의 알림이
  결정된 시각"입니다(큐에 넣음 또는 보내지 않기로 함). NULL일 때만, outbox 행과 같은
  transaction에서 표시합니다. 재시도·재조정·중복 종료는 표시를 보고 아무것도 넣지
  않습니다. **같은 transaction 안에서** 작업 행을 잠근 채 작업 토글을 읽고
  (`lib/scheduledTaskNoticeGate.ts`, 설정 저장과 직렬화), purpose를
  `consentGateVerdict`로 판정합니다. 거절은 결정이므로 표시를 남기고, DB 오류만
  표시를 되돌립니다. 실행 종료는 알림 실패와 무관하게 먼저 commit됩니다.
- **실행 종료 때의 표시**: 알림 대상이 아니거나(다시 시도될 실패, 일시정지하지 않은
  건너뜀, 결과 불명) 그때 발송 스위치가 꺼져 있으면, 실행 종료 transaction이 바로
  "알림 없음"으로 표시합니다. 그래서 스위치가 꺼져 있던 동안 끝난 실행은 나중에
  스위치를 켜도 보내지 않습니다. NULL로 남는 것은 알림을 보내야 하는데 아직 큐에 못
  넣은 실행뿐입니다.
- **배포 순간과 옛 데이터** (`20261128170000_chat_readout_task_notice`):
  - 열의 DB 기본값은 "결정됨"(`CURRENT_TIMESTAMP`)입니다. NULL은 새 실행기의 claim만
    씁니다. 그래서 배포 중 아직 옛 코드를 돌리는 프로세스가 만든 실행, 손으로 넣은 행,
    복원된 행은 처음부터 결정됨이라 메일도 복구도 되지 않습니다. 배포 시각을 몰라도
    성립하는 코드 쪽 장치입니다.
  - migration은 이미 끝난 실행을 그 종료 시각으로 "결정됨"으로 채웁니다(backfill).
    기능이 없던 때 끝난 실행이 스위치를 켤 때 메일로 나가지 않게 하기 위해서입니다.
  - migration 때 진행 중이던 실행은 NULL로 둡니다. 새 코드가 그 실행을 닫으면 정상
    경로로 결정됩니다. 배포가 겹치는 몇 분 사이에 옛 코드 프로세스가 그 실행을 닫으면
    NULL로 남고, 그 뒤 6시간 안에 스위치가 켜지면 그 실행의 메일이 한 통 갈 수 있습니다.
    그 실행은 이 기능이 생긴 뒤에 끝났으므로 내용은 맞습니다. 이것까지 막으려면
    스위치를 켜는 배포를 이 배포 6시간 뒤에 하면 됩니다(Railway 변수는 다음 배포부터
    적용되므로 스위치를 켜는 일은 별도 배포입니다).
- **복구(재조정)**: 큐 등록 전에 프로세스가 죽었거나 등록이 DB 오류로 실패하면 표시가
  NULL로 남습니다. 예약 작업 tick(15분마다, 기존 lease 재조정 바로 뒤)의
  `reconcileScheduledRunNotices`가 이를 찾아 같은 판정 경로(스위치, 표시 claim, 작업
  토글 행 잠금, purpose)로 큐에 넣습니다.
  - **시간 창: 실행이 끝난 뒤 6시간**(`SCHEDULED_TASK_NOTICE_RECOVERY_WINDOW_MS`).
    그보다 오래된 실행은 복구하지 않습니다. 몇 시간 늦은 결과 알림은 더 이상 소식이
    아니기 때문입니다.
  - 스위치가 켜져 있을 때만 돌고, tick마다 최대 50건(`SCHEDULED_TASK_NOTICE_RECOVERY_BATCH`)을
    오래된 것부터 처리합니다.
  - 어떤 알림이었는지는 실행 행의 기존 값으로 다시 판별합니다(`recoveredNoticeKind`).
    `succeeded`면 답변 알림입니다. `failed`·`skipped`면 작업이 runner 때문에(사용자가
    아니라) 일시정지돼 있고, 같은 revision이며, 그 작업의 가장 최근 실행일 때만
    일시정지 알림입니다. 어느 쪽도 아니면 메일 없이 표시만 남깁니다.
  - 예약 작업 기능 스위치(`feature.scheduledTasksEnabled`)가 꺼지면 tick이 돌지 않으므로
    복구도 멈춥니다.
- **발송 직전 재확인**: drain이 purpose 판정 바로 뒤에서 작업 토글을 다시 읽습니다.
  큐에 든 뒤 토글이 꺼졌거나 작업이 삭제됐으면 보내지 않고 `skipped`로 닫습니다.
  `skipReason`은 닫힌 목록이라 새 값을 만들지 않고 `no_consent`를 쓰며, 구분된 이유
  (`task_email_off`, `task_deleted`)는 로그 `scheduled_task_notice_not_sent`에 남깁니다.
- **발송 경로**: 표준 lane 그대로(Resend, 기존 transactional 도메인, idempotency key,
  재시도 곡선). 새 공급자·도메인이 없습니다. 발송 결과가 불명확한 메일을 다시 보내지
  않는 것은 lane의 기존 규칙입니다.
- **남은 것**: 스위치를 끄기 전에 이미 큐에 들어간 행은 drain이 보냅니다(최대 한 drain
  주기). 발송 시점에 스위치를 다시 읽지는 않습니다.

#### 5. 약관/개인정보처리방침/가격의 중요 변경
- **service/legal. marketing 거부자에게도 반드시 보냅니다.**
- **반드시 포함:** 무엇이 바뀌는지 요약, 시행일, 전문 링크, 동의하지 않을 경우의
  선택지(해지/환불), 정책 버전 식별자.
- **unsubscribe 금지.** 대신 "이 안내는 계약상 필수 통지이며 수신 거부할 수
  없습니다"를 명시합니다.
- **국가별 차이 큼:** 사전 통지 기간이 다릅니다. 한국은 약관 불리 변경 시 30일 전
  공지가 일반적 실무이고(약관규제법/전자상거래법 맥락), EU는 소비자보호 지침 및
  Digital Content Directive 맥락이 별도로 있습니다. **21절 Q3에서 확인.**
- **오분류 위험:** 가격 인상 안내에 프로모션을 붙이면 marketing이 되고, 그러면
  marketing 거부자에게 못 보내게 되어 **법적 통지 의무를 스스로 깨뜨립니다.**
  이것이 이 문서에서 가장 강조하고 싶은 실패 모드입니다.

#### 6. 기능 업데이트 / 릴리스 노트

이 행은 한때 "사용자가 **명시적으로 구독한** 기능 업데이트"였습니다. 그 이름은
권한 근거를 유형 이름에 박아 넣은 것이고, 2026-09-16 개정 이후로는 **승인된 수신
경로를 배제합니다** — 호주의 추론 동의로 받는 사람, 미국의 `opt_out`으로 받는
사람, 승인 F의 `risk_accepted`로 받는 사람은 어느 쪽도 "명시적으로 구독"하지
않았습니다. 유형은 **무엇을 보내는가**이고, 누구에게 보내도 되는가는 5.1.1이
정합니다.

- **classification은 `marketing`입니다**(승인 A, 제품 소식 재설계 초안 §3).
- **이 행의 purpose identifier는 `product_updates`입니다.** v29를 쓸 때는
  열려 있었고 — 초안 §3이 `release_notes`를 **새로 만든다**고 적으면서
  `product_updates`를 언급하지 않았습니다 — **S3의 purpose 분류표가 닫았습니다**
  (10.2.1). 새 purpose를 만들지 않은 이유는 그쪽이 기존 선택을 데려오지 못하기
  때문입니다: 제품 소식을 꺼 둔 사람이 새 이름으로 다시 받게 되고, 그것이
  불변식 5가 막으려는 실패입니다. 초안의 이름은
  `lib/emailPreferenceCore.ts`의 `draftPurposeName`과 `purposeForDraftName()`이
  해석합니다. 이 값이 철회 대상을 가르므로 — `withdrawAllMarketing()`이 그 표로
  대상을 고릅니다 — 정해진 것이 중요하고, 분류가 `marketing`이라는 것은 그와
  무관하게 참이었습니다.
  이 표는 한때 `service(동의 기반)`이라고 적었고 그것은 **우회로**였습니다:
  `classification === "marketing"` **하나**가 발송 스트림·kill switch·한국
  `(광고)`·싱가포르 `<ADV>`·unsubscribe 강제·관할권 fail-closed를 켜므로,
  낮춰 적으면 그 전부가 꺼집니다. 한국 사용자가 동의를 마치고 받은 메일에 라벨이
  붙지 않는 것이 그 결과입니다.
- **purpose는 별개입니다.** 7번(뉴스레터)과 **다른 preference**여야 하고,
  "기능 업데이트만 받고 프로모션은 안 받겠다"가 가능해야 합니다 — 분류가 같다는
  것과 스위치가 같다는 것은 다른 이야기입니다. 이것이 목적별 opt-in의 핵심
  사례입니다.
- **철회의 단일 source는 purpose 표의 classification입니다.**
  `withdrawAllMarketing()`이 `recordsConsent(purpose)`로 대상을 고르므로
  (`lib/emailPreferences.ts`), 템플릿 정의와 purpose 표가 어긋나면 철회가 이
  purpose를 건너뜁니다. 정적 검사가 그 일치를 강제합니다(초안 §3).
- **국가별 차이:** EU/UK/캐나다/일본/싱가포르에서 이 유형이 CEM/특정전자메일에
  해당하는지는 내용에 따라 갈립니다. 판촉 요소가 없는 순수 릴리스 노트라도
  **자사 서비스 홍보로 읽히면 광고성**입니다. 그 불확실성을 매 캠페인마다 판정하지
  않기 위해 분류를 marketing으로 고정합니다.

#### 7. 신규 기능 소개 / 뉴스레터, #8. 프로모션 / 할인 / 재참여
- **완전한 marketing.** 사전 동의 필요(관할권별 예외는 5절).
- **반드시 포함:** 발신자 법인명, 유효한 물리적 우편 주소, 명확한 수신거부 방법,
  왜 이 메일을 받는지, 관할권별 광고 표시(한국 `(광고)`, 싱가포르 `<ADV>`).
- **재참여(re-engagement) 특유의 위험:** 오래 접속하지 않은 사용자를 대상으로
  하므로, **근거가 이미 끝난 사람**에게 보내기 쉽습니다. 다만 그 끝나는 방식은
  관할권마다 다르고, "동의 만료" 하나로 묶으면 세 가지가 섞입니다.

  - **캐나다** — 만료가 없습니다. 5.1.1이 `express_consent`로 두고 해제 조건을
    주지 않으므로, CASL의 2년/6개월 묵시적 동의 시계는 **적용할 대상이 없습니다**
    (E6).
  - **한국** — 2년은 **고지 주기이지 만료가 아닙니다**(5.5, E7). 고지를 보내지
    않은 것이 문제이지 동의가 사라진 것이 아닙니다.
  - **호주** — 추론 동의는 시간이 아니라 **관계 종료 사건**으로 끝납니다. 휴면
    기준 초과가 종료 사건이므로(초안 §4.4), **오래 접속하지 않았다는 사실 자체가
    근거를 끝낼 수 있습니다.** 재참여에서 실제로 걸리는 것은 여기이고, 그래서
    판정을 관계 기록으로 다시 물어야 합니다 — 마지막 발송 때 통과했다는 것은
    근거가 아닙니다.

#### 9. 관리자가 보내는 긴급 공지
- **분류가 내용으로 결정됩니다.** 시스템이 이것을 판단해서는 안 됩니다.
- **권고:** 관리자 발송 UI에서 분류를 **명시적으로 선택**하게 하고, 선택에 따라
  수신자 집합·footer·unsubscribe 유무가 자동으로 달라지게 합니다. 선택은
  `AdminActionApproval`에 payload로 기록되어 감사 대상이 됩니다.
- **오분류 위험이 가장 큰 유형.** "긴급"이라는 라벨로 marketing을 legal로
  올려보내는 것이 가장 흔한 위반 경로입니다. 12절에서 방어책을 다룹니다.

#### 10. 법적으로 반드시 전달해야 하는 통지
- 예: 개인정보 유출 통지(GDPR 제33/34조, 개인정보보호법 제34조), 계정 정지/삭제
  통지, 규제기관 명령에 따른 통지, 서비스 종료 통지.
- **모든 preference와 marketing suppression을 무시합니다.** 단
  **hard bounce suppression은 무시할 수 없습니다**(주소가 존재하지 않으므로).
  이 경우 **대체 채널이 필요**합니다: 앱 내 강제 배너, 로그인 시 확인 모달.
- **반드시 포함:** 법적 근거, 발생 사실, 영향, 사용자가 할 일, 연락처, 규제기관
  안내(관할권별).
- **재시도:** 다른 어떤 유형보다 길게. 도달 실패 시 운영 incident + 수동 후속.

---

## 4. 국가별 규제 요구사항 비교표

> **모든 항목은 아래 명시된 출처를 2026-08-21에 확인한 결과입니다.**
> 법령 원문의 개정일은 출처마다 다르며, 확인 가능한 경우 표기했습니다.
> **이 표는 법률 자문이 아닙니다.** 굵게 표시한 항목은 21절의 법률 검토 대상입니다.

### 4.1 marketing 이메일 핵심 요건

| 관할권 | 법적 근거 | 사전 동의 | 기존 고객 예외 | 동의 만료 | 수신거부 처리 기한 | 제목 광고 표시 | 필수 발신자 정보 |
|---|---|---|---|---|---|---|---|
| **EU/EEA** | ePrivacy Dir. 2002/58/EC 제13조 + GDPR | **원칙 opt-in** | soft opt-in: 자사 유사 상품, 판매 맥락에서 취득, 취득 시점 및 매회 거부 기회 제공 | 명시 규정 없음(GDPR 동의 신선도 논점) | "지체 없이"(구체 일수 없음) | 없음 | 신원, 유효 연락처 |
| **영국** | UK GDPR + PECR reg. 22 | **원칙 opt-in** | soft opt-in(동일 구조). 2026-02-05부터 자선 목적 soft opt-in 신설(reg. 22(3A)) | 명시 규정 없음 | "지체 없이" | 없음 | 신원, 유효 연락처 |
| **미국** | CAN-SPAM 15 U.S.C. 7701 이하, 16 CFR 316 | **불요(opt-out 체제)** | 해당 없음 | 해당 없음 | **10 영업일** | 없음(성적 내용 예외) | **유효한 물리적 우편 주소 필수** |
| **캐나다** | CASL | **원칙 opt-in** | 묵시적 동의: 거래 후 **2년**, 문의 후 **6개월** | 명시적 동의는 만료 없음. **묵시적 동의는 위 기간 후 만료** | **10 영업일** | 없음 | 신원, 연락처, 수신거부 수단 |
| **호주** | Spam Act 2003 | **원칙 opt-in** | 추론된 동의(inferred consent) 가능하나 좁음 | 명시 규정 없음 | **5 영업일** | 없음 | **법인명 또는 이름 + ABN**, 발송 후 30일간 정확 유지 |
| **한국** | 정보통신망법 제50조 | **원칙 opt-in** | 제50조제1항 단서(거래관계 예외)가 있으나 좁음 | **동의일로부터 2년마다 재확인 의무** | 즉시 처리 + 처리 결과 통지 | **제목 앞 `(광고)` 표시** | 명칭·연락처·수신거부 방법(시행령 별표 6) |
| **일본** | 특정전자메일법 | **원칙 opt-in** | 명함 교환 등 좁은 예외 | 명시 규정 없음 | 지체 없이 | 없음 | 송신자 성명/명칭, 거부 통지용 주소 표시 |
| **싱가포르** | Spam Control Act 2007 + PDPA | Spam Control Act는 **opt-out 체제**, PDPA는 개인정보 처리에 동의 필요 | 해당 없음 | 해당 없음 | **10 영업일**(SCA 부칙) | **제목 앞 `<ADV>` 표시** | 신원, 유효 주소 |

### 4.2 개인정보/데이터 측면

| 관할권 | 법적 근거 | 동의 증거 보관 | 국외 이전 | 미성년자 | 삭제/보관 |
|---|---|---|---|---|---|
| EU/EEA | GDPR | 제7조제1항 입증책임(기간 미규정) | 적정성 결정 / SCC / 파생 보호조치 | 정보사회서비스 동의 연령 16세, 회원국별 13~16세 조정 가능 | 제5조(1)(e) 목적 달성 시 삭제 |
| 영국 | UK GDPR + DUAA 2025 | 동일 | 영국 적정성 / UK IDTA / UK Addendum | 13세 | 동일 |
| 미국 | CAN-SPAM + 주별 포괄 개인정보법 | CAN-SPAM은 동의 개념 없음 | 제한 없음(연방 차원) | COPPA 13세 미만 | 주별 상이 |
| 캐나다 | CASL + PIPEDA | **동의 입증책임은 발신자**(CRTC 명시) | PIPEDA 책임 유지 | 주별/사안별 | PIPEDA |
| 호주 | Spam Act + Privacy Act 1988 (APP) | **동의 입증책임은 발신자**(ACMA 명시) | APP 8 국외 공개 | 사안별 판단 | APP 11.2 |
| 한국 | 개인정보보호법 + 정보통신망법 | 동의 기록 보관 필요(구체 기간은 검토 대상) | 개인정보보호법 제28조의8 국외 이전 요건 | **만 14세 미만 법정대리인 동의** | 법 제21조 파기 |
| 일본 | APPI + 특정전자메일법 | **동의 증명 기록 보존 의무(시행규칙)** — 송신 중단 시점 기준으로 산정 | APPI 제28조 외국 제3자 제공 | 16세 미만 관련 가이드라인 | APPI |
| 싱가포르 | PDPA | 동의 기록 | PDPA 이전 제한 규정 | 사안별 | PDPA 보관 제한 |

### 4.3 각 항목의 출처와 확인 결과

**EU/EEA**
- ePrivacy Directive 2002/58/EC 제13조: 직접 마케팅 목적 미요청 통신은 **사전 동의**
  필요. 동의는 GDPR 제4조(11) 기준을 충족해야 함(EDPB Opinion 5/2019).
  soft opt-in 조건: (a) 상품/서비스 **판매 맥락에서** 연락처 취득,
  (b) **자사의 유사한** 상품/서비스, (c) 취득 시점과 **매 메시지마다** 무료·간편한
  거부 기회 제공. 출처: [EUR-Lex 32002L0058](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32002L0058),
  [EDPB Opinion 5/2019](https://www.edpb.europa.eu/sites/default/files/files/file1/201905_edpb_opinion_eprivacydir_gdpr_interplay_en_0.pdf). 확인일 2026-08-21.
- **주의:** ePrivacy는 **지침(Directive)**이므로 회원국별 국내법이 다릅니다. 독일은
  UWG상 더 엄격한 실무, 프랑스 CNIL은 B2B/B2C를 달리 취급합니다.
  **회원국별 차이는 이 문서가 해결하지 못합니다(21절 Q1).**

**영국**
- PECR reg. 22 soft opt-in은 EU와 동일 구조.
- **Data (Use and Access) Act 2025**가 PECR reg. 22(3A)에 **자선 목적 soft opt-in**을
  신설했고 **2026-02-05 시행**. 우리 서비스는 자선단체가 아니므로 직접 적용은
  없으나, PECR이 최근 개정되었다는 사실 자체가 "이 영역은 움직인다"는 신호입니다.
  출처: [ICO — DUAA 2025: privacy and electronic communications](https://ico.org.uk/about-the-ico/what-we-do/legislation-we-cover/data-use-and-access-act-2025/the-data-use-and-access-act-2025-duaa-summary-of-the-changes/privacy-and-electronic-communications/),
  [ICO 보도 2026-04](https://ico.org.uk/about-the-ico/media-centre/news-and-blogs/2026/04/charities-given-new-flexibility-to-contact-supporters-under-data-law-change/). 확인일 2026-08-21.

**미국**
- FTC CAN-SPAM 준수 가이드: **유효한 물리적 우편 주소 필수**(현재 주소, USPS 등록
  사서함, 또는 등록된 상업용 사서함). 수신거부는 **10 영업일 내** 처리, 수신거부
  수단은 발송 후 **최소 30일간** 동작해야 함. 수수료 부과 금지, 이메일 주소 외
  개인정보 요구 금지, "회신 또는 웹페이지 1개 방문" 이상의 단계 요구 금지.
  출처: [FTC CAN-SPAM Act: A Compliance Guide for Business](https://www.ftc.gov/business-guidance/resources/can-spam-act-compliance-guide-business). 확인일 2026-08-21.
- **선점(preemption):** 15 U.S.C. 7707은 상업용 이메일을 명시적으로 규율하는 주법을
  선점하되, **허위·기만을 금지하는 부분은 선점하지 않습니다.** 법원은 이 예외를
  좁게 해석해 왔습니다(제4순회). 실무적 함의: **발신자 정보와 제목의 정확성이
  주법 집단소송의 표적**이며, 특히 캘리포니아 Bus. & Prof. Code 17529.5가
  활발합니다. 출처: [15 U.S.C. 7707](https://uscode.house.gov/view.xhtml?req=granuleid%3AUSC-prelim-title15-section7707),
  [Cornell LII — CAN-SPAM preemption](https://law.cornell.edu/wex/inbox/can-spam_act_preemption). 확인일 2026-08-21.
- **주별 포괄 개인정보법(CCPA/CPRA 등)은 이메일 발송 자체를 규율하지 않지만**,
  개인정보 판매/공유 opt-out, 민감정보 제한, 보편적 opt-out 신호(GPC) 존중을
  요구합니다. **2026년 시점의 시행 주 목록은 확정하지 못했습니다(22절 A6).**

**캐나다**
- 명시적 동의는 만료되지 않음. **묵시적 동의**: 거래(구매/임대 등) 후 **2년**,
  문의/신청 후 **6개월**. 수신거부는 **10 영업일** 내 처리.
  **동의 입증책임은 발신자에게 있음**(CRTC 명시).
  출처: [CRTC — Guidance on Implied Consent](https://crtc.gc.ca/eng/com500/guide.htm),
  [CRTC FAQ](https://crtc.gc.ca/eng/com500/faq500.htm),
  [ISED — Getting consent to send email](https://ised-isde.canada.ca/site/canada-anti-spam-legislation/en/getting-consent-send-email). 확인일 2026-08-21.
- **설계 함의:** 묵시적 동의 만료는 **자동 계산이 가능하고 반드시 자동이어야
  합니다.** 사람이 캠페인마다 판단하면 반드시 틀립니다.

**호주**
- 동의 필요, **입증책임은 발신자**. 발신자 식별: **정확한 법인명 또는 이름 + ABN**,
  이 정보는 **발송 후 30일간 정확해야 함**. 수신거부는 **5 영업일** 내 처리 —
  조사 대상 관할권 중 **가장 짧습니다.** 수신거부에 추가 개인정보 요구 금지,
  **계정 로그인/생성 요구 금지**.
  출처: [ACMA — Avoid sending spam](https://www.acma.gov.au/avoid-sending-spam),
  [ACMA — Email and SMS unsubscribe rules (2024-05)](https://www.acma.gov.au/sites/default/files/2024-05/Fact%20sheet%20-%20email%20and%20SMS%20unsubscribe%20rules.pdf),
  [Spam Act 2003](https://www.legislation.gov.au/C2004A01214/latest). 확인일 2026-08-21.
- **설계 함의:** "로그인 요구 금지"가 **로그인 없는 unsubscribe token을 사실상
  의무화**합니다. 5 영업일이 전역 SLA의 기준선이 됩니다.

**한국**
- 정보통신망법 제50조: 영리목적 광고성 정보 전송은 **명시적 사전 동의** 필요.
- **제50조제8항 + 시행령 제62조의3: 동의를 받은 날부터 2년마다 수신동의 여부를
  확인**해야 하며, 위반 시 **3천만원 이하 과태료**.
  - **이것은 고지 의무이지 동의 만료 규정이 아닙니다.** 시행령은 전송자의 명칭,
    수신동의 날짜와 수신동의 사실, 수신동의의 유지 또는 철회 의사표시 방법을
    **알리도록** 규정하며, 적극적 재동의가 없으면 동의를 소멸시키라는 내용이
    아닙니다. v1은 이를 `expiresAt`으로 잘못 설계했고 v2에서 정정했습니다.
  - 확인 후 수신자가 아무 의사표시를 하지 않아도 **수신동의는 유지됩니다.**
    조문에 무응답 자동 만료 규정은 없습니다(검토 확인, 2026-08-21).
    따라서 자동 opt-out은 법적 의무가 아니라 사업 정책입니다(5.5).
  - 확인 고지 자체는 **광고가 아니라 법정 통지**입니다. 여기에 판촉 문구를 넣으면
    광고성 정보가 되어 `(광고)` 표시와 야간 제한의 대상이 됩니다.
    출처: [국가법령정보센터 — 시행령 제62조의3](https://www.law.go.kr/LSW/lsSideInfoP.do?docCls=jo&joBrNo=03&joNo=0062&lsiSeq=284861&urlMode=lsScJoRltInfoR). 확인일 2026-08-21(검토자 제시).
- 제50조제4항 + 시행령 제61조제3항 [별표 6]: 광고성 정보에 명시할 사항과 방법.
  **전자우편은 제목이 시작되는 부분에 `(광고)` 표시**가 요구됩니다.
- 제50조제3항: **오후 9시~다음날 오전 8시** 전송에는 별도 사전 동의. 다만
  **대통령령이 정하는 매체는 예외**이고, **시행령 제61조제2항이 그 매체를
  전자우편으로 정합니다 — 이메일은 야간 별도 동의 대상이 아닙니다**(Q4 해소
  2026-09-16). 안내서가 이유까지 적습니다: 전자우편은 다른 매체보다 광고 수신
  확인의 즉시성이 떨어져 이용자의 통제가 비교적 용이하다는 것입니다. **같은
  내용을 SMS·푸시·알림톡으로 보내면 그쪽은 여전히 야간 별도 동의 대상이며**,
  시각 판정은 한국 표준시 기준 **수신자 도달 시각**이고 국외 발신에도 적용됩니다.
  출처: 방송미디어통신위원회·한국인터넷진흥원 「불법스팸 방지를 위한
  정보통신망법 안내서」 KISA-GD-2025-0037(2025.12).
  **한계:** 시행령 원문을 국가법령정보센터에서 직접 읽지 못했고(본문 미렌더링),
  위 안내서의 조문 재수록과 복수 2차 출처의 일치로 확인했습니다. 관보 대조는
  하지 않았습니다.
  출처: [국가법령정보센터 — 정보통신망법](https://www.law.go.kr/%EB%B2%95%EB%A0%B9/%EC%A0%95%EB%B3%B4%ED%86%B5%EC%8B%A0%EB%A7%9D%EC%9D%B4%EC%9A%A9%EC%B4%89%EC%A7%84%EB%B0%8F%EC%A0%95%EB%B3%B4%EB%B3%B4%ED%98%B8%EB%93%B1%EC%97%90%EA%B4%80%ED%95%9C%EB%B2%95%EB%A5%A0),
  [시행령 [별표 6] 영리목적의 광고성 정보의 명시사항 및 명시방법](https://www.law.go.kr/flDownload.do?flSeq=41072496),
  [방송통신위원회 법령정보](https://kcc.go.kr/user.do?boardId=1098&dc=K02030400&mode=view&page=A02030400).
  KISA/방통위 「스팸 방지를 위한 정보통신망법 안내서」 참조. 확인일 2026-08-21.
- 개인정보보호법: 만 **14세 미만**은 법정대리인 동의 필요. 국외 이전은 제28조의8.

**일본**
- 특정전자메일법(특정전자메일의 송신 적정화 등에 관한 법률, 2002년 제정,
  2008년 개정으로 **opt-in 규제** 도입): 사전 동의자 외 송신 금지, **표시 의무**
  (송신자 성명/명칭, 거부 통지 수신용 이메일 주소 등이 수신 단말 화면에 올바르게
  표시되어야 함), 송신자 정보 위조 금지, 거부자 송신 금지.
- **동의를 증명하는 기록의 보존 의무**가 시행규칙에 있으며, 보존 기간은 송신을
  중단한 시점 기준으로 산정됩니다(최종 송신일 기준 1개월 또는 1년 — **정확한
  적용은 21절 Q5**).
  출처: [소비자청 — 특정전자메일법](https://www.caa.go.jp/policies/policy/consumer_transaction/specifed_email/),
  [총무성 — 특정전자메일 송신 등에 관한 가이드라인](https://www.soumu.go.jp/main_content/000060967.pdf),
  [총무성 팸플릿(opt-in 방식, 동의 기록 보존)](https://www.soumu.go.jp/main_sosiki/joho_tsusin/d_syohi/pdf/m_mail_pamphlet.pdf),
  [e-Gov — 시행규칙](https://laws.e-gov.go.jp/law/414M60000008066/). 확인일 2026-08-21.
- **범위 결정 필요:** 저장소에 `ja` locale도 JPY 통화도 없습니다(2.5, 2.7). 22절 A3.

**싱가포르**
- Spam Control Act 2007: 미요청 상업용 전자 메시지는 **제목 앞에 `<ADV>` + 공백**
  표시. 수신거부 수단 제공 및 존중. **opt-out 체제**입니다.
- PDPA: 개인정보 수집/이용/공개에는 동의가 필요하므로, **마케팅 목적 이용에 대한
  PDPA 동의와 SCA의 opt-out 체제가 겹칩니다.** 실무적으로는 opt-in으로 운영하는
  것이 안전합니다.
  출처: [Spam Control Act 2007 (SSO)](https://sso.agc.gov.sg/Act/SCA2007),
  [PDPC — Advisory Guidelines on Requiring Consent for Marketing Purposes (2015-05-08)](https://www.pdpc.gov.sg/-/media/Files/PDPC/PDF-Files/Advisory-Guidelines/advisoryguidelinesonrequiringconsentformarketing8may2015.pdf),
  [IMDA — Best Practices for Organisations](https://www.imda.gov.sg/infocomm-regulation-and-guides/unsolicited-communications/best-practices-for-organisations). 확인일 2026-08-21.

### 4.4 범위 조정: 추가/제외 판단

| 관할권 | 판단 | 이유 |
|---|---|---|
| 한국 | **포함(1순위)** | KRW 결제, ko locale, 팀 소재 추정. 가장 요건이 많음 |
| 미국 | **포함(1순위)** | USD 기본 통화, en locale |
| EU/EEA | **포함(1순위)** | EUR 결제, de/fr/es/pt locale |
| 호주 | **포함(1순위)** | AUD 결제, analytics 정책의 유일한 notice_opt_out 국가 |
| 영국 | **포함** | USD 결제로 유입, EU와 요건 거의 동일하여 한계비용 낮음 |
| 캐나다 | **포함** | USD 결제로 유입. CASL 위반 리스크가 큼 |
| 싱가포르 | **포함(저비용)** | `<ADV>` 표시 규칙 하나만 추가하면 됨 |
| 일본 | **결정 필요 — 잠정 제외** | ja locale 없음, JPY 없음. 시장 진입 결정 전에 규제 대응만 만드는 것은 낭비. 22절 A3 |
| **중국** | **결정 필요 — 잠정 제외하되 경고** | **CNY 결제 통화와 zh locale이 이미 있습니다.** 중국은 PIPL(국외 이전에 CAC 보안평가/표준계약/인증 요구), 광고법, 그리고 이메일 관련 별도 규정이 적용됩니다. **본 문서는 중국을 조사하지 않았습니다.** CNY 결제를 받으면서 중국 거주자에게 마케팅을 보내는 것은 별도 검토 없이는 해서는 안 됩니다. 22절 A4 |
| 스위스 | 포함(EU와 동일 취급) | `analyticsConsentPolicy`가 이미 `CH`를 strict opt-in에 넣고 있음. revFADP는 별도이나 이메일 요건은 UWG 제3조(1)(o)로 opt-in |

---

## 5. 공통 규칙과 국가별 예외

### 5.1 모든 곳에 적용하는 공통 규칙 (최대공약수가 아니라 최대공배수)

국가별 분기를 최소화하는 방법은 **가장 엄격한 요건을 전역 기본값으로 삼는 것**입니다.
분기가 필요한 곳은 그렇게 해도 남는 곳뿐이고, 그 수는 놀랄 만큼 적습니다.

**단, 2026-09-16 개정(승인 A) 이후 이 원칙은 두 층으로 갈립니다.**

- **권한**(누구에게 보내도 되는가)은 더 이상 전역 기본값이 아닙니다. 국가 rule이
  정하고 호주 발신자 authority가 함께 걸립니다(C1, 5.1.1).
- **표시·운영 요건**(C2~C14 — 수신거부 수단과 기한, 표시 항목, 스트림 분리,
  기록)은 **그대로 전역 최대공배수**입니다. 개정된 것은 C1과 C8뿐입니다.

이 구분이 5.2의 "일곱 개"가 여전히 맞는 이유이기도 합니다 — 그 일곱은 표시·운영
예외이지 권한 분기가 아닙니다.

| # | 공통 규칙 | 어느 관할권에서 왔는가 |
|---|---|---|
| C1 | marketing 권한은 **수신자 국가 rule**이 정하고, 그 위에 **호주 발신자 authority**가 함께 걸립니다. 둘 다 통과해야 보냅니다. 출발 값은 5.1.1 | 제품 소식 재설계 초안 4.2·4.3, 승인 A(2026-09-16) |
| C2 | 수신거부는 **로그인 없이, 1클릭 이내**, 추가 정보 요구 없음 | 호주(로그인 요구 금지), 미국(1페이지 원칙) |
| C3 | 수신거부 반영은 **즉시(동기)**. SLA는 24시간, 상한은 **5 영업일** | 호주 5영업일이 최단 |
| C4 | 모든 marketing 메일에 **법인명 + 물리적 우편 주소 + 수신거부 링크 + 수신 이유** | 미국(주소), 호주(법인명/ABN), CASL |
| C5 | `List-Unsubscribe` + `List-Unsubscribe-Post: List-Unsubscribe=One-Click` (RFC 8058) 헤더를 **marketing에만** 부착 | Gmail/Yahoo 대량 발신자 요건 + C2 |
| C6 | 동의는 **시각, 출처, 정책 버전, 관할권, 증거**를 함께 기록 | CASL/호주 입증책임, GDPR 제7조(1) |
| C7 | 동의 **확인 고지 주기 2년** 전역 적용 (고지 의무이지 만료가 아님) | 한국 제50조제8항 + 시행령 제62조의3 |
| C8 | 묵시적 동의를 **국가 rule이 허용하는 곳에서만** 씁니다 — 호주의 추론 동의(초안 §4.4 관계 lifecycle, 승인 C의 조건 아래). EEA·영국 soft opt-in은 **G(외부 자문, 초안 §13 R1)가 닫힐 때까지 쓰지 않습니다** | 아래 5.6, 5.1.1 |
| C9 | 발송 수단은 **transactional / marketing 도메인·스트림 분리** (효과 범위는 5.3 참조 — 완전 분리가 아님) | 전 관할권 + deliverability |
| C10 | transactional에는 unsubscribe 링크도 `List-Unsubscribe` 헤더도 **넣지 않음** | 오분류 방지 |
| C11 | 모든 메일에 **plain-text 대체본** 제공 | 접근성 + deliverability |
| C12 | 미성년자 기준을 **이메일 시스템이 정하지 않음.** 가입·개인정보 처리 정책의 판정 결과를 소비만 함 | 5.4 |
| C13 | 발신자 정보는 발송 후 **최소 30일간** 유효 | 호주 |
| C14 | 수신거부 수단은 발송 후 **최소 30일간** 동작 | 미국 |

### 5.1.1 수신자 authority 출발 값

승인 A(2026-09-16)가 C1의 전역 opt-in을 국가 rule로 바꿨습니다. 아래는 **수신자
authority**이고, 모든 행 위에 **호주 발신자 authority**(명시적 또는 추론 동의)가
함께 걸립니다 — 둘 다 통과해야 보냅니다.

**이 표가 정본입니다.** 값의 출처는 제품 소식 재설계 초안 §4.3이되, 고정된 것은
**2026-09-16에 승인된 그 시점의 값**(초안 §11 A·C·F)입니다. 초안은 **문서 전체가
승인되지 않은 상태**이므로, 그 문서가 나중에 §4.3을 고쳐도 **이 계약은 따라
바뀌지 않습니다** — 바꾸려면 이 ADR의 새 개정과 그에 대한 승인이 필요합니다.
이 개정의 첫 초안은 "값이 갈리면 초안이 이긴다"고 적었고 그것은 틀렸습니다 —
승인되지 않은 문서의 편집이 승인된 권한 계약을 조용히 바꾸는 길을 열어 두는
것이었습니다.

**표만 고정하는 것으로는 부족합니다.** 이 계약은 초안의 몇 절을 **규범적으로**
참조하고, 그 절들은 아직 이 문서로 옮겨지지 않았습니다 — 호주 관계 lifecycle
(§4.4), authority별 판정 기록(§4.2), 기존 계정의 근거 없음(§5.5), `risk_accepted`
기록 규칙(§5.6), 발송 판정 계약(§7.6). 그래서 **snapshot을 명시합니다.**

> 이 ADR이 참조하는 초안은 blob `6965d519322620c17ea93f2cf680d994a260211f`
> (`docs/policy/email-product-news-redesign-draft.md`, commit
> `39d33135b345f75ec2fffc881b9cdee4f4a6fec4`)입니다. **이 snapshot 이후의 초안
> 편집은 이 ADR의 권한 계약을 바꾸지 않습니다.** 반영하려면 이 문서의 새 개정과
> 그에 대한 승인이 필요합니다.

승인 시점(2026-09-16, commit `7af2a2a8e288053bcec49eb68c11ee6755cf818d`)과 이
snapshot 사이에 **§4.3·§4.4·§5.1·§5.5·§5.6·§11은 바이트 단위로 같습니다**
(section별 SHA-256 대조). §7.6은 한 줄이 달라졌고, 그것은 suppression 입력을
"주소 전역 + purpose"에서 "활성 원인: 전역 + classification + purpose"로 적은
주석입니다 — 2026-09-21에 배포한 원인 모델(deploy C)을 따라 적은 것이지 판정
규칙의 변경이 아닙니다. §12(구현 순서)는 그 뒤로 여러 번 바뀌었습니다
(승인 시점 3,532바이트 → 지금 5,153바이트). **그것은 일정이지 계약 조건이
아니며, 이 문서는 §12에서 어떤 권한도 gate도 유도하지 않습니다** — 15.2와 0절이
§12를 가리키는 것은 "무엇을 먼저 만드는가"를 한 곳에서 관리하기 위해서이고,
그 포인터는 **일부러 초안의 현재 상태를 따릅니다.** 순서가 바뀌었다고 보내도
되는 대상이 바뀌지는 않습니다. 권한·gate를 말하는 절(§4.2·§4.3·§4.4·§5.1·
§5.5·§5.6·§7.6)만 위 snapshot에 고정됩니다.

| 국가 | 수신자 authority 출발 값 | 해제 조건 |
|---|---|---|
| **US** | `opt_out` | 수신자 측은 이것으로 충분. 발송 가능 여부는 호주 authority가 정합니다 |
| **AU** | 초안 §4.4의 관계가 서면 `inferred_consent`. **승인 C의 조건: 초안 §4.4의 관계 모델이 구현되고 E(방침·약관 개정)가 시행된 뒤에 발효합니다** | 초안 §4.4의 여섯 항목 |
| **SG** | `express_consent` | PDPA가 direct marketing에 opt-in을 요구. SCA의 `<ADV>`·수신거부 이메일 요건은 별도 표시 의무 |
| **KR** | `express_consent` | 가입 화면 동의 + DOI. 법정 의무는 초안 7.7의 의무별 상태 |
| **EEA(AT·IE 제외)·GB** | `express_consent` | **G(외부 자문, 초안 §13 R1)** 가 회원국별로 확인하면 soft opt-in |
| **AT** | `express_consent` | ECG-Liste 대조 없이는 해제 없음. **이번 범위에서 soft opt-in 대상이 아닙니다** |
| **IE** | `express_consent` | 12개월 창·형사범. **이번 범위에서 soft opt-in 대상이 아닙니다** |
| **CH·CA** | `express_consent` | CH는 FDPIC, CA는 CASL. 해제 없음 |
| **ZZ**(국가 미상) | **발송 안 함** | — |

**신규 가입자의 호주 추론 동의**는 E(방침 개정)가 시행된 뒤, 초안 5.1의 고지를 본
계정 가운데 **그 고지가 동의 없이도 제품 소식이 갈 수 있음을 밝힌** 계정에만 성립합니다
(2026-09-29 결정 B로 좁힘). 승인된 가입 고지(동의 문안 3.B·11.B)는 "켜시면 보내
드립니다"이고 그 약속을 유지하므로, 오늘 이 조건을 충족하는 가입은 없습니다. 그런
고지 문안과 그 범위를 적은 `/privacy` 문장은 별도 승인과 별도 개정입니다
(docs/policy/email-policy-amendment-draft.md §1). 그 전에 가입한 계정은 초안 5.5·5.6이 다룹니다.

**`risk_accepted`는 이 표의 값이 아닙니다.** 국가 rule은 그대로 두고, 그 위에서
내린 결정으로 초안 5.6에 따라 기록됩니다 — 승인 F(기존 78계정 전원 발송)가
그것입니다. 기록이지 근거가 아니며, **동의 기록을 지어내지 않습니다.**

**그리고 "전원"이 무조건이라는 뜻이 아닙니다.** override가 넘는 것은 **authority의
근거 부족**(동의·관계 없음) **하나뿐**이고, 아래는 넘지 못합니다(초안 5.6).

- **철회·거부(`objected`)**, purpose 또는 주소에 걸린 **전역 suppression**
- **국가 미확정(`ZZ`)** — 표시 의무를 정할 수 없으므로 보내지 않습니다
- **의무 상태가 정해지지 않은 rule** — 초안 7.8의 `implemented`·`deferred`·
  `waived` 중 하나가 없으면 그 국가 rule은 막힙니다
- **kill switch · send flag · readiness**
- **cohort 밖** — 범위는 승인 시점의 `userId` + 정규화 주소 digest 쌍이고,
  **현재 주소의 digest가 목록과 다르면 제외**합니다. 검사는 enqueue와 send
  **양쪽**에서 하며, enqueue 뒤에 주소를 바꾸면 옛 주소로 고정된 delivery도
  나가지 않습니다. 계정 삭제·주소 없음·불일치는 전부 차단입니다
- **승인 이후 가입한 계정**은 어떤 경로로도 들어가지 않습니다
- **유효하고 철회되지 않은 승인**일 때만 적용됩니다. 승인을 거두면
  `EmailSendApprovalRevocation` 사건을 **추가**하고 이후 판정은 override 없이
  합니다 — 승인 행 자체는 고치지 않습니다

**override는 authority 판정을 바꾸지 않습니다.** authority는 거부 그대로 남고,
발송별 판정이 `legalAllowed: false`와 `overrideApplied: { approvalId, type:
"risk_accepted" }`를 **따로** 담습니다(초안 4.2·7.6). 판정을 허용으로 덮어쓰면
"왜 나갔는가"에 답할 수 있는 행이 사라지고, admin 화면에도 그대로 보여야 합니다 —
숨기면 다음 사람이 그것을 동의로 읽습니다.

동의가 들어오면 덮입니다 — 그 주소가 초안 5.4의 안내나 설정에서 동의하면
`legalAllowed: true`가 되고 override는 더 이상 쓰이지 않습니다.

### 5.2 국가별로 남는 진짜 예외 (일곱 개)

C1~C14를 적용하고 나면 **표시·운영의** 국가별 분기는 일곱 개만 남습니다.
**이것이 "정말 필요한 표시·운영 분기"의 전부입니다.**

**권한 분기는 이 표에 없습니다.** 2026-09-16 개정 이후 누구에게 보내도 되는가는
5.1.1의 국가 rule이 정하며, 그것은 이 일곱과 **별개 층**입니다. 한 표에 섞으면
"수신거부 링크를 어떻게 그리는가"와 "보내도 되는가"가 같은 무게로 읽힙니다.

| # | 예외 | 적용 국가 | 구현 위치 |
|---|---|---|---|
| E1 | **제목 접두어** `(광고)` | KR | `JurisdictionProfile.subjectPrefix` |
| E2 | **제목 접두어** `<ADV> ` | SG | 동일 필드 |
| E3 | **footer에 표시할 사업자 정보 집합** (호주: ABN / 기타: 법인명+주소) | AU, 기타 | `JurisdictionProfile.footerBlocks[]`. **한국의 사업자등록번호·통신판매업 신고번호는 2026-09-14에 KR profile에서 제거했습니다** — 시행령 별표 6이 요구하는 것은 명칭·연락처·수신거부 방법이고, 두 번호는 전자상거래법상 통신판매업자의 표시 의무입니다. 발송 주체가 호주 법인이며 한국 통신판매업 신고 대상이 아님을 확인했으므로(2026-09-14) 그 번호가 존재하지 않고, 값을 가질 수 없는 block을 이름 대면 한국 수신자 marketing이 영구히 거부됩니다. renderer는 block을 그대로 들고 있으므로 신고 번호가 생기면 seed 한 줄과 새 policy version으로 되살립니다 |
| E4 | **수신거부 처리 SLA 표기** (5/10 영업일) | AU=5, US/CA/SG=10 | `JurisdictionProfile.unsubscribeSlaBusinessDays` — 표기용. 실제 처리는 항상 즉시 |
| E5 | **야간 발송 억제 창** (21:00~08:00 현지) | ~~KR~~ **해당 국가 없음**(Q4 해소 2026-09-16: 시행령 제61조제2항이 전자우편을 야간 제한 대상 매체에서 제외) | `JurisdictionProfile.quietHours`. 창을 읽고 지연시키는 기계는 lane에 그대로 있고, 창은 정책 버전 데이터입니다 — 어떤 profile이 창을 갖게 되면 seed 한 줄과 새 policy version이며 코드 변경이 아닙니다. **이메일 밖 채널(SMS·푸시)은 별개 판정이고 이 표가 답하지 않습니다** |
| E6 | **묵시적 동의 만료 계산** | CA(2년/6개월) | **미사용.** 근거는 C8이 아니라 **5.1.1이 캐나다를 `express_consent`로 두고 해제 조건을 주지 않는 것**입니다(2026-09-16 개정 이후). profile에 필드만 남기고 비활성 |
| E7 | **동의 확인 고지 주기** | KR=24개월 | `JurisdictionProfile.consentNoticeIntervalMonths`. 만료가 아니라 고지. 5.5 |

**나머지는 전부 공통입니다.** 템플릿 본문, 레이아웃, 버튼, 언어, 브랜딩은 국가로
분기하지 않습니다.

### 5.3 C9(스트림 분리)가 실제로 분리하는 것과 하지 않는 것

**v1은 C9의 효과를 과장했습니다.** 서브도메인과 API 키를 나누는 것은 **논리적
분리**이며, 공유 IP 환경에서 평판이 완전히 갈라진다는 뜻이 아닙니다. 정확히는:

| 층 | 분리되는가 | 근거 |
|---|---|---|
| **도메인 평판** (DKIM `d=`, From 도메인) | **분리됨** | 주요 수신자가 도메인 단위 평판을 실제로 유지합니다. 이것이 C9의 진짜 이득입니다 |
| **DMARC 정책** | 분리 가능 | 서브도메인별 정책(`sp=`) |
| **발송 IP** | **분리되지 않음** | 공유 IP 풀에서는 두 스트림이 같은 IP를 쓸 수 있습니다. 전용 IP를 쓰지 않기로 했으므로(8.4) 이 층은 분리되지 않습니다 |
| **제공자 계정 상태** | **분리되지 않음** | 남용으로 인한 계정 정지, 발송 한도, 계정 수준 억제는 스트림을 가리지 않습니다 |
| **제공자 억제 목록** | **분리되지 않음 (확인됨)** | Resend의 suppression은 **team(계정) 전체**에 적용되며 도메인을 구분하지 않습니다. 같은 계정의 `news.*`에서 생긴 complaint가 `mail.*` 발송을 막습니다. 아래 5.3.1 |

따라서 C9는 위험을 **줄이지만 없애지 않습니다.** 13.3과 20절 R4의 완화책 서술을
이에 맞게 정정했습니다.

#### 5.3.1 확인된 제약: Resend suppression은 계정 범위입니다

**v2에서 Q15로 열어 두었던 질문의 답이 나왔고, 설계를 바꿉니다.**

근거 둘:

1. 공식 문서 — [Resend, Email Suppressions](https://resend.com/docs/dashboard/emails/email-suppressions):
   suppression은 **team 전체**, 즉 그 계정의 **모든 도메인과 서브도메인**에 적용됩니다.
   확인일 2026-08-21, 표현 재확인 2026-09-14(v5) — region 단위 억제는 SES의 성질이고
   Resend 문서가 말하는 경계가 아닙니다.
2. API 표면이 같은 말을 합니다. Resend의 suppression 도구는 `email` 하나만
   받고 domain/stream/audience 인자가 없으며, 동작을 "Suppressed addresses never
   receive emails **from the account**"로 서술합니다. 목록 조회에도 도메인 필터가
   없습니다. (도구 스키마 확인, 2026-08-21. 실제 호출은 하지 않았습니다.)

**따라서 서브도메인과 API 키를 나누는 것으로는 억제가 분리되지 않습니다.**
분리하려면 **계정(team) 또는 region 자체를 나누거나, 제공자를 나눠야** 합니다.

**직접적 귀결 — v2의 13.3 정책은 한 계정 위에서 실행 불가능합니다.**
"marketing complaint 후에도 transactional은 계속 발송"은 우리 gating 계층에서는
표현할 수 있지만, 그 아래 Resend가 같은 주소로 나가는 메일을 도메인과 무관하게
드롭합니다. 우리가 보내기로 결정해도 도달하지 않습니다.

**결정(권고):**

| # | 결정 | 시점 |
|---|---|---|
| 1 | **MVP에서 Resend를 transactional 전용으로 유지** | 지금. MVP가 애초에 marketing을 포함하지 않으므로(15절) 추가 비용 없음 |
| 2 | ~~결정한다~~ **결정됨 (2026-09-14): 별도 Resend 계정.** 같은 계정 안 team 추가는 생성에 유료 플랜이 요구되어 채택하지 않았고, 로그인이 다른 두 번째 계정을 만들었습니다. 결정 시점 transactional 계정의 suppression 등재는 0건이라 옮길 이력이 없었습니다 | 22절 A18, `docs/ops/a18-resend-suppression-boundary.md` |
| 3 | 동일 suppression 범위를 유지하기로 한다면, **이메일에만 의존하지 않는 계정 복구 수단을 필수화** | 결정 2에서 "유지"를 고르면 즉시 |
| 4 | hard bounce 억제는 **계속 공유**합니다 | 주소가 없다는 사실은 스트림과 무관 |

결정 3이 필요한 이유: 사용자가 프로모션 하나를 스팸 신고하면 그 주소는 계정
suppression에 올라가고, **그 순간부터 로그인 코드가 도달하지 않습니다.**
저장소에는 이미 대체 수단이 있습니다 — Google OAuth(`lib/auth.ts:67`), 조건부
Azure AD, 그리고 `login-methods` 경로가 마지막 로그인 수단 제거를 막는 카운터를
이미 들고 있습니다(`app/api/user/login-methods/route.ts:56`). 결정 3을 고르면
**"이메일 외 로그인 수단 1개 이상"을 권장이 아니라 요구로 올리고**, suppression에
올라간 사용자를 탐지해 지원 경로로 안내해야 합니다.

### 5.4 미성년자 기준은 이메일 시스템이 정하지 않습니다

**v1의 C12("만 14세 전역 적용, 가장 높은 기준")는 사실관계가 틀렸습니다.**

- GDPR 제8조: 정보사회서비스를 아동에게 직접 제공하면서 **동의**를 근거로 처리할
  때 기본 연령은 **만 16세**이며, 회원국이 **13세 미만으로는 낮출 수 없는** 범위에서
  조정할 수 있습니다. 즉 **16세가 14세보다 높습니다.**
  출처: [Regulation (EU) 2016/679 제8조](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32016R0679). 확인일 2026-08-21.
- 한국 개인정보보호법: **만 14세 미만** 법정대리인 동의.
- 영국: 13세. 미국 COPPA: 13세 미만.

**설계상의 정정이 더 중요합니다.** 연령 기준은 **가입과 개인정보 처리의 결정**이지
이메일 발송의 결정이 아닙니다. 이메일 시스템이 자기 연령 규칙을 들고 있으면
가입 정책과 두 벌이 되고, 둘이 어긋나면 어느 쪽이 진실인지 알 수 없습니다.

**규칙:** 이메일 시스템은 연령을 판정하지 않습니다. 가입·개인정보 처리 정책이
내린 판정 결과(예: "이 계정은 아동 계정이며 동의 근거가 법정대리인이다")를
**소비만** 합니다. 그 결과가 없으면 marketing opt-in UI를 제공하지 않습니다.
연령 기준값 자체는 **21절 Q9**의 결정 사항입니다.

### 5.5 동의 확인 고지(E7)와 동의 만료는 다른 것입니다

| | 동의 확인 고지 | 자동 opt-out(만료) |
|---|---|---|
| 성격 | **법적 의무**(한국) | **사업 정책** |
| 근거 | 정보통신망법 제50조제8항, 시행령 제62조의3 | 없음 |
| 동작 | 2년마다 동의 사실·동의일·유지/철회 방법을 **알림** | 무응답 시 동의를 **소멸**시킴 |
| 무응답 시 | 동의 유지(Q13에서 확인) | 수신 중단 |
| 구현 | `EmailPreference.nextConfirmationNoticeAt` | `feature.emailConsentLapseAutoOptOut` (기본 OFF) |
| 분류 | **service/legal** — 판촉 문구 금지 | 해당 없음 |

**자동 opt-out을 기본값으로 두지 않는 이유:** 법이 요구하지 않는 것을 법적
의무처럼 구현하면, 나중에 그것을 끄려 할 때 "규제 때문에 켜 둔 것"으로 오해되어
아무도 끄지 못합니다. 목록 위생 목적으로 채택할 수 있으나 그것은 **별도 결정**
입니다(22절 A14).

캐나다의 묵시적 동의 만료는 진짜 만료지만, **5.1.1이 캐나다를
`express_consent`로 두고 해제 조건을 주지 않으므로** 충돌하지 않습니다.
(2026-09-16 개정 전에는 C8이 그 근거였습니다. 개정된 C8이 허용하는 묵시적 동의는
호주의 추론 동의 하나이고, 그것은 시간이 아니라 **관계 종료 사건**으로 끝납니다 —
초안 §4.4.)

### 5.6 EEA·영국에서 soft opt-in을 아직 쓰지 않는 이유

EU/UK의 soft opt-in은 합법적이고 매력적입니다. 그런데 **조건을 정확히 만족시키는
비용이 얻는 것보다 큽니다.**

- "판매 맥락에서 취득"이어야 합니다. 우리는 **무료 가입과 게스트 체험**이 있고,
  이들은 판매가 아닙니다. 즉 사용자마다 취득 맥락을 구분해 저장해야 합니다.
- "자사의 유사한 상품/서비스"의 범위 판정이 매 캠페인마다 필요합니다.
- 회원국별로 해석이 다릅니다(4.3 EU 주의).
- **미국·싱가포르를 제외한 나머지 관할권에는 EU/UK식 soft opt-in 예외가
  없습니다.** 따라서 그것을 쓰면 사용자 집합이 관할권별로 갈라지고, 관할권 판정이
  틀리면 곧바로 위반입니다. (호주는 EU/UK식 soft opt-in이 아니라 **Spam Act의
  추론 동의**이고, 별개 제도입니다 — 5.1.1과 초안 §4.4.)

**이 절의 결론은 2026-09-16에 개정됐습니다.** 위 이유들은 **EEA·영국에 대해서는
그대로 유효하고**, 그래서 그 두 곳은 G(외부 자문, 초안 §13 R1)가 회원국별로 확인하기 전까지
`express_consent`로 닫혀 있습니다 — 위 목록이 그 자문의 질문지입니다.

바뀐 것은 **"전역"** 이라는 범위입니다. 호주는 사정이 다릅니다: ACMA가 계정 관계를
추론 동의의 근거로 인정하고, 그 관계는 **함수로 추론하는 것이 아니라 사건으로
저장**됩니다(초안 4.4). 즉 위에서 걱정한 "취득 맥락을 사용자마다 구분해 저장해야
한다"가 호주에서는 회피 대상이 아니라 **설계 그 자체**입니다. 미국·싱가포르는
원래 이 절의 대상이 아니었습니다.

그래서 C8은 "묵시적 동의 미사용"에서 **"국가 rule이 허용하는 곳에서만 사용"** 이
됐습니다. 관할권을 틀리면 곧바로 위반이라는 위 지적은 사라지지 않았고, 그것이
4.2의 **이중 authority**와 `ZZ`(국가 미상 → 발송 안 함)가 존재하는 이유입니다.

승인 A·C(2026-09-16), 제품 소식 재설계 초안 §11. (**사업적 결정이기도 했습니다** —
22절 A5는 "전역 opt-in의 비용을 감수한다"였고, 전역 opt-in이 사라지면서 그 항목
자체가 없어졌습니다. 취소선으로 남겨 둡니다.)

---

## 6. 관할권 결정 로직과 불확실한 경우의 처리

### 6.1 신호 우선순위

IP는 **가장 약한 신호**입니다. 2026-09-29 소유자 승인(초안 §12 S0,
[제품 소식 재설계](email-product-news-redesign-draft.md) §5.3)부터 **IP로 추정한
국가는 기록하고 판정에 씁니다** — 단, 1~4순위가 있으면 그것이 이기고, 사용자는
설정에서 언제든 정정합니다.

| 순위 | 신호 | 출처 | 신뢰도 | 비고 |
|---|---|---|---|---|
| 1 | **계약 주체 관할권** | 사업자 간 계약(B2B) | 최상 | 현재 B2B 개념 없음. 22절 A1 |
| 2 | **청구 국가** | Stripe Customer `address.country` / 세금 ID | 높음 | 결제 수단 검증을 거침 |
| 3 | **사용자가 직접 신고한 국가** | 이메일 알림 설정 | 높음 | `UserSettings.country`, source=`self_declared` |
| 4 | **동의 기록 시점의 관할권** | `ConsentRecord.jurisdiction` | 높음(과거 시점) | 동의의 유효성 판단에 사용 |
| 5 | 계정 언어 + 시간대 조합 | `UserSettings.language`, `timeZone` | 중간 | `Asia/Seoul` + `ko`는 강한 정황 |
| 6 | IP 추정 국가 | 가입·로그인 시 `cf-ipcountry`, `UserSettings.countrySource = ip_estimated` | **추정** | 1~4순위가 없을 때만 채택. 5순위와 다르면 충돌 |

### 6.2 판정 알고리즘

```
resolveEmailJurisdiction(user)
  -> { countryCode, profileKey, confidence, source, conflicts[] }

1. 1~3순위 신호를 모은다.
2. 존재하는 최고 순위 신호를 채택한다.
3. 2순위와 3순위가 **둘 다 존재하고 서로 다르면** -> 원칙적으로
   confidence = "conflict", 두 값을 conflicts[]에 모두 기록한다. 다만 사용자가
   청구 국가 기록 이후 현재 거주 국가를 다시 확인했다면 그 최신 자기신고를 충돌의
   답으로 채택한다.
4. 1~4순위가 하나도 없고 IP 추정 국가(6순위)가 기록돼 있으면 그것을 채택하고
   confidence = "estimated"로 표시한다. 5순위(언어+시간대)가 **다른** 나라를
   가리키면 두 후보가 모두 통과해야 하며, 판정이 후보 하나씩만 받는 동안에는
   그 경우를 confidence = "conflict"로 보고 보류한다(fail-closed).
5. 그것도 없으면 5순위(언어+시간대)로 후보를 만들되 confidence = "low"로 표시한다.
6. 그래도 없으면 countryCode = "ZZ", confidence = "unknown".
   요청 시점의 IP(`cf-ipcountry`)는 추정을 **기록할 때**만 읽고, 판정은 기록된
   추정을 읽는다. 기록은 더 강한 source를 덮어쓰지 않는다.
7. countryCode -> profileKey 매핑(10.2)으로 profile을 고른다.
```

**v1에서 바뀐 점 — "더 엄격한 쪽을 적용한다"를 폐기했습니다.**

관할권 profile 사이에는 **단일 전순서(total order)가 존재하지 않습니다.** 한국의
`(광고)`와 싱가포르의 `<ADV>`는 어느 쪽이 더 엄격하다고 정렬할 수 없고, 둘 다
붙이면 어느 쪽 요건도 정확히 만족하지 않는 제3의 문자열이 됩니다. footer 블록
집합도 마찬가지로 포함 관계가 아닙니다. 수신거부 SLA(5일 vs 10일)만 비교 가능한데,
비교 가능한 필드 하나로 profile 전체를 정렬할 수는 없습니다.

정렬할 수 없는 것을 정렬하는 코드는 언젠가 임의의 답을 내고, 그 답이 규제 준수의
근거가 됩니다.

### 6.3 불확실할 때의 동작 (fail-closed)

정렬 대신 **두 개의 단순한 규칙**을 씁니다.

**규칙 1 — marketing은 확정되고 검토된 관할권을 요구합니다.**
관할권을 모르거나 신호가 충돌하거나, 국가에 대응하는 검토 완료 profile이 없으면
marketing을 **보내지 않고 보류**합니다.
"대충 엄격하게 보내기"를 하지 않습니다.

**규칙 2 — 그래서 marketing opt-in 시점에 국가를 필수로 수집합니다.**
이것이 규칙 1을 실무적으로 감당 가능하게 만드는 짝입니다. 수신 동의를 받을 때
국가를 함께 묻고 `ConsentRecord.jurisdiction`에 기록합니다.

**다만 "그래서 marketing 수신자는 정의상 항상 확정된 관할권을 가진다"는 2026-09-16
개정 이후 참이 아닙니다.** 동의를 받는 경로가 유일한 경로가 아니게 됐기
때문입니다 — 미국의 `opt_out`, 호주의 추론 동의, 승인 F의 `risk_accepted`로
받는 사람은 동의 화면을 지나지 않았고, 따라서 그 화면이 묻는 국가도 없습니다.

**그 경로들은 IP 추정 국가로 판정합니다**(2026-09-29 개정). 가입과 로그인 때
기록한 추정 국가가 6.2의 4단계로 채택되고, 추정도 없거나 5순위와 어긋나면
fail-closed로 보류합니다(`ZZ`는 발송 안 함). 추정이 틀렸다면 사용자가 설정에서
국가를 고치고, 그 자기 신고가 추정을 이깁니다.

보류는 그래서 예외 상황이 아니라 **그 경로들의 기본 상태**입니다.

| confidence | marketing | service | legal | transactional |
|---|---|---|---|---|
| high (1~3순위, 충돌 없음, profile 있음) | 해당 profile 적용 | 발송 | 발송 | 발송 |
| high이지만 profile 없음(ZZ) | **보류** `skipped:jurisdiction_unconfirmed` | 발송 | 발송 | 발송 |
| **conflict** (2순위 vs 3순위 불일치) | **보류** `skipped:jurisdiction_conflict` + 사용자 확인 요청 | 발송 | 발송 | 발송 |
| estimated (6순위, 5순위와 일치하거나 5순위 없음, profile 있음) | 해당 profile 적용 | 발송 | 발송 | 발송 |
| low (5순위) | **보류** `skipped:jurisdiction_unconfirmed` + 확인 요청 | 발송 | 발송 | 발송 |
| unknown (ZZ) | **보류** + 확인 요청 | 발송 | 발송 | 발송 |

**핵심은 v1과 같습니다: 관할권 불명이 transactional/legal 발송을 막아서는 안
됩니다.** 이들은 `ZZ` profile로 렌더하며, `ZZ`에는 정렬 문제가 없습니다 —
사업자 신원 블록만 들어가고 광고 표시가 없기 때문입니다.

**보류의 해소 경로:**
- preference center 상단에 국가 확인 배너(11.2).
- 다음 로그인 시 1회 확인 프롬프트.
- 확인되면 `EmailDelivery`가 `pending`으로 복귀하지 **않습니다.** 보류된 캠페인은
  지나간 것으로 취급하고, 다음 캠페인부터 정상 발송합니다. 지나간 프로모션을
  뒤늦게 보내는 것은 사용자에게 이상하고, 재개 로직은 중복 발송의 원천입니다.
- 확인 없이 90일이 지나면 운영 보고에 집계합니다(개별 incident는 아님).

### 6.4 관할권이 바뀌었을 때

- 청구 국가가 바뀌면 -> **재동의를 요구하지 않고**, 새 관할권 profile을 다음
  발송부터 적용합니다. 기존 `ConsentRecord`는 그대로 유효하되 `jurisdiction`
  필드는 **동의 당시 값을 보존**합니다(감사 기록이므로 소급 변경 금지).
- 다만 **새 관할권이 기존 근거로는 부족한 경우**는 재동의가 필요합니다.
  **2026-09-16 개정(승인 A) 전에는 이 경우가 발생하지 않았습니다** — C1이 전역
  opt-in이라 어디로 옮겨도 근거가 더 강했기 때문입니다. **개정 이후에는
  발생합니다.** 5.1.1이 국가마다 다른 출발 값을 두므로, `US`(`opt_out`)나
  `AU`(`inferred_consent`)에서 `KR`·`EEA`·`GB`·`CH`·`CA`·`SG`
  (`express_consent`)로 옮기면 **가지고 있던 근거가 새 관할권에서는 부족합니다.**

  그때 하는 것은 셋입니다 — 다음 발송부터 **새 국가 rule로 판정**하고(근거가
  모자라면 그 판정은 거부이며 조용히 통과시키지 않습니다), 동의를 받을 수 있으면
  초안 5.4의 경로로 **요청**하며, 받기 전까지 그 주소에는 **보내지 않습니다.**
  기존 `ConsentRecord`는 그대로 유효하고 `jurisdiction`은 동의 당시 값을
  보존합니다 — 그 기록이 "그때는 충분했다"를 말하는 유일한 것이기 때문입니다.
  판정은 발송 시점 국가로 하고, 기록은 취득 시점 국가로 남습니다.

### 6.5 기존 analytics 판정과의 관계

**통합하지 않습니다.** 이유:

- analytics 동의는 **브라우저 세션**의 문제이고 IP가 실제로 관련 신호입니다.
- 이메일 동의는 **계정과 사람**의 문제이고 IP는 노이즈입니다.
- 두 판정을 하나로 합치면 한쪽 규제 변경이 다른 쪽을 조용히 바꿉니다.

AGENTS.md의 accent token 규칙 2번("역할이 다르면 값이 같아도 분리한다")과 같은
논리입니다. `STRICT_OPT_IN_COUNTRIES` 목록이 오늘 두 곳에서 같아 보여도, 별개
결정입니다.

---

## 7. 제공자 비교표

> 가격은 2026-08-21 기준 공개 정보에서 확인한 **개략치**이며, 실제 견적은 다를 수
> 있습니다. 계약 전 재확인이 필요합니다(22절 A7).

### 7.1 동일 기준 비교

| 기준 | **Resend** (현행) | **Postmark** | **AWS SES** | SendGrid | Mailgun | Customer.io | Braze |
|---|---|---|---|---|---|---|---|
| transactional 지원 | 강함 | **최강**(전문화) | 강함(원시적) | 강함 | 강함 | 보통 | 약함 |
| marketing 지원 | Broadcasts/Topics/Segments/Automations 보유 | Broadcast stream(기본적) | **없음**(직접 구현) | Marketing Campaigns | 보통 | **최강** | **최강** |
| 두 스트림 분리 | 도메인/API 키로 수동 분리 | **제품이 강제**(별도 IP·From 자동) | Configuration set으로 수동 | 수동 | 수동 | 해당 없음 | 해당 없음 |
| 템플릿 | 있음(사용 안 할 예정) | 있음 | 기본적 | 있음 | 있음 | 강함 | 강함 |
| 다국어 | 제공자 기능 아님(우리가 렌더) | 동일 | 동일 | 동일 | 동일 | locale 지원 | locale 지원 |
| suppression | Suppressions API + 대량 처리. **범위는 team(계정) 전체**(5.3.1) | Stream별 suppression + Subscription Change webhook | account/configuration-set/tenant 3계층 | 있음 | 있음 | 있음 | 있음 |
| bounce/complaint | webhook | webhook | SNS/EventBridge | webhook | webhook | 있음 | 있음 |
| webhook 서명 | **Svix 서명** + `svix-id` 중복 제거 | 기본 인증/서명 | SNS 서명 검증 | 서명 | 서명 | 있음 | 있음 |
| idempotency | **Idempotency-Key 24h(이미 사용 중)** | 없음(직접 구현) | 없음(직접 구현) | 없음 | 없음 | 해당 없음 | 해당 없음 |
| **데이터 리전** | **미국 저장.** domain region은 라우팅·발송 위치일 뿐 저장 위치를 바꾸지 않음. Free/Pro/Scale email·log 기본 30일 | 미국 | **리전 선택 가능**(`ap-northeast-2` 서울, `eu-central-1` 등) | 미국/EU | 미국/EU | 미국/EU | 다중 |
| 개인정보 조건 | 계정 가입으로 DPA 체결, EU SCC Module 2·UK Addendum·Swiss 수정조항 편입. EU-US DPF + UK Extension은 2026-09-14 현재 `Active - Re-certification under Review`. EU·UK fallback 부속정보 문의는 DPF 중단·감사·고위험 처리 시 실행. 공개 subprocessor 22개, 변경 14일 통지 | SOC 2 | AWS DPA, 다수 인증 | 인증 다수 | 인증 다수 | 인증 다수 | 인증 다수 |
| deliverability 기능 | 도메인 인증, 전용 IP 옵션 | **평판 관리가 강점**, 엄격한 가입 심사 | 직접 관리 | 있음 | 있음 | 발송은 위탁 | 발송은 위탁 |
| 전용 IP 필요 시점 | 월 수십만 통 이상 | 동일 | 동일 | 동일 | 동일 | - | - |
| 개발 복잡도 | **낮음(이미 통합됨)** | 낮음 | **높음** | 보통 | 보통 | 보통 | 높음 |
| 운영 복잡도 | 낮음 | 낮음 | **높음**(warm-up, 평판, 샌드박스 해제) | 보통 | 보통 | 보통 | 높음 |
| 예상 비용(월 5만 통) | 약 $20 | 약 $15~55 | **약 $5** | 약 $20~ | 약 $15~ | **$100+** | **연 단위 계약** |
| 비용 증가 구간 | 통수 구간제 | 통수 구간제 | 통당 종량 | 구간제 | 구간제 | **MAU/프로필 수 기준** | MAU 기준 |
| vendor lock-in | 낮음(우리가 렌더하면) | 낮음 | 낮음 | 보통 | 보통 | **높음**(여정·세그먼트가 제품 안에) | **매우 높음** |
| 저장소 통합 난이도 | **없음(완료됨)** | 중간(마이그레이션) | 높음 | 중간 | 중간 | 높음(데이터 동기화) | 매우 높음 |
| 장애 대응 | port 뒤에서 교체 | 동일 | 동일 | 동일 | 동일 | 어려움 | 어려움 |
| 규제 요건 충족 | 필요 기능 모두 보유 | 모두 보유 | 모두 보유(수작업) | 보유 | 보유 | 보유 | 보유 |

출처: [Postmark — Message Streams](https://postmarkapp.com/message-streams),
[Postmark — 브로드캐스트 모범사례](https://postmarkapp.com/guides/best-practices-for-broadcast-sending),
[Resend — Managing Webhooks](https://resend.com/docs/webhooks/introduction),
[Resend — GDPR](https://resend.com/security/gdpr), [Resend — DPA](https://resend.com/legal/dpa),
[Resend — SOC 2](https://resend.com/security/soc-2),
[AWS — SES account-level suppression list](https://docs.aws.amazon.com/ses/latest/dg/sending-email-suppression-list.html),
[AWS — Regions and Amazon SES](https://docs.aws.amazon.com/ses/latest/dg/regions.html).
확인일 2026-08-21.

### 7.2 조사 중 발견한 대안

| 제품 | 성격 | 판단 |
|---|---|---|
| **Loops** | SaaS 특화 transactional+marketing 통합 | 소규모에 적합하나 Resend 대비 이점이 크지 않음. 관할권 footer 조립을 우리가 하면 차별점 소멸 |
| **MailerSend** | transactional 중심, EU(리투아니아) 기반 | **EU 데이터 위치가 요구사항이 되면 후보.** 22절 A2 |
| **Knock / Novu** | 알림 **오케스트레이션** 레이어(제공자 위에) | preference center와 다채널 팬아웃을 제품으로 제공. **현재 규모에서는 과잉이며, 우리가 필요한 것은 관할권 로직이지 다채널이 아님.** 2단계 재검토 대상 |
| **Twilio SendGrid** | 범용 | 이점 없음. 계정 정지 리스크 사례가 많음 |
| **Brevo** | EU(프랑스) 기반 통합 | EU 리전이 결정적이면 후보 |

### 7.3 왜 "기능이 많은 제품"이 정답이 아닌가

Braze/Customer.io는 요구사항의 상당 부분(preference center, suppression, 여정,
다국어 템플릿)을 **제품으로** 제공합니다. 그런데:

1. **관할권 규칙은 여전히 우리가 넣어야 합니다.** 어떤 제품도 "이 사용자는 한국
   관할이니 제목에 `(광고)`를 붙여라"를 우리 데이터 없이 알지 못합니다. 결국
   `JurisdictionProfile`을 만들어 제품에 밀어 넣게 되고, **그러면 정책이 두 곳에
   살게 됩니다** — 우리 DB와 벤더 콘솔에. 이것이 이 문서가 가장 피하려는 상태입니다.
2. **immutable audit snapshot 요구와 충돌합니다.** 벤더 콘솔에서 편집된 템플릿은
   우리 감사 기록이 아닙니다. "무엇이 실제로 발송되었는가"를 우리가 증명하지
   못하게 됩니다 — CASL과 호주의 **입증책임이 발신자에게 있다는 규칙**을 생각하면
   이것은 사소한 문제가 아닙니다.
3. **비용 구조가 프로필 수 기준**이라 무료 사용자가 많은 B2C SaaS에서 급격히
   비쌉니다.
4. 현재 팀 규모에서 **운영 인력이 없습니다.**

---

## 8. 최종 추천안과 추천하지 않은 대안의 이유

### 8.1 추천: **단일 transactional provider 중심 + 얇은 자체 abstraction**

정확히는 네 선택지 중 **1번(단일 transactional provider 중심)**이되, 다음을
덧붙입니다.

- **제공자: Resend 유지.** 이미 통합되어 있고, Idempotency-Key라는 우리 큐 설계의
  전제가 이미 동작하며, suppression/webhook/broadcast가 모두 있습니다.
- **차선책: Postmark.** transactional/broadcast 스트림 분리가 **제품 구조로
  강제**된다는 점이 우리 정책과 정확히 일치합니다. Resend에서 문제가 생기면 여기로.
- **데이터 위치가 결정적 제약이 되면: AWS SES** (`ap-northeast-2` 서울 /
  `eu-central-1`). 단 운영 부담을 감수해야 합니다.
- **marketing은 별도 도메인으로 시작하되, 그것만으로는 부족합니다(v3 정정).**
  `mail.tomverse.app`(transactional) vs `news.tomverse.app`(marketing)은 도메인
  평판을 가르지만 **suppression을 가르지 못합니다**(5.3.1). ~~marketing을 켜기
  전에 별도 Resend team/region 또는 별도 provider를 쓸지 결정해야 하며~~ —
  **A18이 2026-09-14에 결정했습니다: 별도 Resend 계정**(22절, 5.3.1 결정 2).
  같은 계정 안의 team 추가는 유료 플랜을 요구해 채택하지 않았고, 로그인이 다른
  두 번째 계정을 만들었습니다. 이는 8절의 "단일 제공자" 권고를 **발송 계정
  수준에서는** 완화한 것입니다. 제품 선택은 여전히 하나이고, 우리 코드에는 API
  키가 하나 더 생겼습니다(`MARKETING_RESEND_API_KEY`).
- 발송량이 월 수십만 통을 넘거나 세그먼트 기반 여정이 실제로 필요해질 때
  전용 marketing platform을 재검토합니다.

### 8.2 provider abstraction을 지금 도입할 것인가: **예, 단 얇게**

`lib/email.ts`가 이미 그 seam입니다. 지금 할 일은 **인터페이스를 만드는 것이 아니라
경계를 지키는 것**입니다.

**지금 도입할 것:**
```
EmailProviderPort {
  send(message: RenderedMessage, opts: { stream, idempotencyKey }): Promise<ProviderResult>
  verifyWebhook(rawBody, headers): Promise<VerifiedEvent | null>
}
```
- 구현체는 `ResendProvider` **하나만** 만듭니다.
- **템플릿, 연락처, 세그먼트, 자동화는 port에 넣지 않습니다.** 그것들은 우리
  DB에만 삽니다. 이것이 lock-in을 실질적으로 없애는 지점입니다.

**지금 도입하지 않을 것:** 다중 provider 라우팅, 자동 failover, provider별 기능
플래그. 구현체가 하나일 때 만드는 추상화는 그 하나의 모양을 그대로 굳힙니다.

### 8.3 첫 번째로 구현할 최소 기능

우선순위 순서 — **이 순서 자체가 권고입니다.**

1. **outbox 통합 + credential synchronous lane.** 2.4의 fire-and-forget 경로를 전부
   `EmailEvent` -> `EmailDelivery` 큐로 옮기되, 로그인 코드는 standard lane이 아니라
   **credential synchronous lane**(9.4a)으로 보냅니다. **규제와 무관하게 지금 가장 큰 사용자 피해가
   여기 있습니다.**
2. **억제 기록 + Resend webhook 수신** (bounce/complaint). 서명 검증과
   `svix-id` 기반 replay 방지 포함. 이 항목이 `SuppressionEntry`라고 적혀 있던
   것은 v1의 한 행짜리 기록을 뜻했습니다. 지금 쓰는 것은 append-only
   `SuppressionCause`이며(7.4 배포 A~D), 아래 본문에서 억제 기록을 가리키는
   이름도 전부 그쪽입니다.
3. **`EmailPreference` + `ConsentRecord`** 스키마와 목적별 opt-in/opt-out.
4. **로그인 없는 unsubscribe token** + 최소 preference center.
5. **`JurisdictionProfile` + footer renderer.** transactional footer부터 적용하고
   marketing footer는 flag 뒤에.
6. **transactional/marketing 도메인 분리 및 DNS(SPF/DKIM/DMARC) 구성.**

### 8.4 지금 구현하지 말아야 할 과도한 기능

| 기능 | 왜 지금 아닌가 |
|---|---|
| open/click 추적 | EU/UK에서 **추적 픽셀은 그 자체가 동의 대상**(ePrivacy 제5조(3))입니다. 규제 표면을 넓히면서 현 단계에 주는 정보는 거의 없습니다 |
| 세그먼테이션, 여정(journey), A/B 테스트 | 보낼 marketing 메일이 아직 없습니다 |
| 다중 provider 자동 failover | 구현체가 하나입니다. 16절 |
| 전용 IP | 월 수십만 통 미만에서는 **오히려 도달률이 나빠집니다**(warm-up 트래픽 부족) |
| RTL 언어 지원 | ar/he locale이 없습니다. 다만 렌더러가 `dir` 속성을 **받을 수 있게만** 설계 |
| 국가별 템플릿 본문 분기 | 5.2에서 확인했듯 국가별 차이는 **본문이 아니라 제목 접두어·footer·발송 시간·SLA·동의/고지 상태**에 한정됩니다(E1~E7 일곱 개) |
| SMS/푸시 다채널 | 알림 오케스트레이션은 별도 문제. `EmailPreference`를 `NotificationPreference`로 일반화만 해두고 채널은 이메일만 |
| 자체 unsubscribe 랜딩의 재구독 유도 UI | 호주 "추가 단계 요구 금지"와 충돌할 수 있습니다 |

### 8.5 transactional과 marketing의 명확한 경계

**단일 판정 규칙 — 이 세 질문에 하나라도 "예"면 marketing입니다.**

1. 사용자가 요청하지 않았는데, 사용자에게 **무언가를 사거나 쓰게 하려는** 내용이
   포함되어 있는가?
2. 이 메일을 **안 보내도 계약 이행과 법적 의무에 아무 영향이 없는가**?
3. 수신자 집합이 **개인의 요청이 아니라 우리의 선택**으로 정해지는가?

**기술적 경계 (코드가 강제):**

| | transactional/legal | marketing |
|---|---|---|
| 발송 도메인 | `mail.tomverse.app` | `news.tomverse.app` |
| Resend **계정** | 별도 — ~~MVP에서는 하나, marketing 활성화 전 결정~~ **A18이 2026-09-14에 별도 계정으로 결정**(5.3.1, 22절). 같은 계정 안의 team 추가는 유료 플랜을 요구해 채택하지 않았습니다 | 별도 |
| Resend API 키 | 별도 | 별도 |
| suppression 조회 (우리 DB) | hard bounce + 출처가 transactional인 complaint 관측 | hard bounce + complaint + **모든 목적별 opt-out** |
| unsubscribe 링크 | **없음** | **필수** |
| `List-Unsubscribe` 헤더 | **없음** | **필수** |
| 관할권 footer | 사업자 정보만 | 사업자 정보 + 광고 표시 + 수신 이유 |
| 제목 접두어 | 없음 | E1/E2 적용 |
| 관리자 승인 | 불요 | **대량 발송은 이중 승인** |
| 발송 속도 제한 | 없음 | 있음 |

**타입 수준에서 갈라야 합니다.** `sendMarketingEmail()`이 `TransactionalTemplate`을
받을 수 없어야 하고, 그 반대도 마찬가지입니다. 런타임 조건문으로 나누면 언젠가
누군가 조건을 뒤집습니다.

### 8.6 국가별 템플릿 분기: 정말 필요한 곳과 공통화할 곳

| 요소 | 판단 |
|---|---|
| 본문 카피, 레이아웃, 버튼, 브랜딩 | **완전 공통.** 언어로만 분기 |
| 제목 접두어 | **국가별** (E1, E2) |
| footer 사업자 정보 블록 | **국가별** (E3) |
| 수신거부 문구와 SLA 표기 | **국가별** (E4) — 문구만, 동작은 공통 |
| 발송 시간대 억제 | **국가별** (E5) |
| 언어 | **사용자별**(`UserSettings.language`), 국가와 독립. 한국 거주 영어 사용자는 `(광고)` + 영어 본문 |
| 시각 표기 | **사용자별**(`UserSettings.timeZone`) |
| 통화 표기 | **시장별**(`lib/billingMarkets.ts` 재사용) |

**언어와 관할권은 다른 축입니다.** 이것을 섞으면 `ko` = 한국이라는 가정이 코드에
들어가고, 미국의 한국어 사용자에게 틀린 footer가 갑니다.

### 8.7 규제 변경 시 배포 없이 갱신 가능한 범위

| 배포 없이 가능 | 배포 필요 |
|---|---|
| 국가를 profile에 추가/제거 | 새로운 **종류**의 요건 등장(예: 새 헤더 의무) |
| 제목 접두어 문자열 변경 | 새 이메일 **유형** 추가 |
| footer 블록 구성/문구 변경 | 동의 **모델**의 구조 변경 |
| 수신거부 SLA 표기 변경 | 새 **채널** 추가 |
| 야간 억제 창 변경 | 관할권 **판정 알고리즘** 변경 |
| 동의 재확인 주기 변경 | 새 preference **카테고리** 추가 |
| 국가별 opt-in/opt-out 체제 전환 | 렌더러 구조 변경 |
| 특정 국가 marketing 전면 중단 | |

**경계선:** profile은 **값**을 바꿉니다. **형태**를 바꾸려면 배포가 필요합니다.
이 경계를 명확히 해 두지 않으면 profile이 점점 튜링 완전해지고, 결국 배포보다
위험한 무엇이 됩니다. `JurisdictionProfile`에 표현식이나 조건 언어를 넣지 않습니다.

### 8.8 추천하지 않은 대안과 그 이유

| 대안 | 기각 사유 |
|---|---|
| **transactional provider + 별도 marketing platform** | 지금 보낼 marketing이 없으므로 MVP에서는 기각. **다만 v3에서 근거가 한쪽으로 기울었습니다**(5.3.1): 계정을 공유하면 marketing complaint가 로그인 코드를 막습니다. 원래의 기각 사유(suppression 동기화 실패 시 거부한 사람에게 메일이 감)는 여전히 유효하지만, 이제 반대 방향의 비용이 생겼습니다. **동기화는 단방향으로 풀립니다** — 우리 억제 기록(`SuppressionCause`)이 유일한 판정 근거이고 양쪽 제공자에 밀어 넣기만 하면 됩니다. ~~Phase 2 착수 시 재평가(A18)~~ — **A18은 2026-09-14에 결정됐습니다: 별도 Resend 계정**(22절). 별도 provider를 쓰는 이 선택지는 그 결정이 답한 문제를 이미 해결하므로, 다시 열려면 다른 이유가 필요합니다 |
| **customer engagement platform 중심** | 7.3의 네 가지 이유. 특히 감사 스냅샷과 정책 이중화 문제 |
| **자체 abstraction을 둔 multi-provider** | 구현체가 하나인 추상화는 추상화가 아닙니다. 그리고 **중복 발송 없는 provider 전환은 abstraction이 아니라 outbox의 idempotency key가 보장**합니다 — 우리는 그것을 먼저 만듭니다 |
| **AWS SES로 즉시 이전** | 비용 절감액(월 $15 수준)이 운영 부담을 정당화하지 못합니다. 데이터 위치가 요구사항이 되면 그때 |
| 기존 `NotificationDelivery`를 그대로 사용자 메일에 확장 | `kind + referenceId` unique가 "이벤트당 1통"에는 맞지만 **"1000명에게 1통씩"에는 맞지 않습니다.** 수신자 축이 없습니다. 9절에서 해결 |

---

## 9. 제안 아키텍처와 이벤트 흐름

### 9.1 계층

```
  도메인 이벤트 (결제 성공, 약관 변경, 캠페인 발송)
        |
        v
  [1] EmailEvent  (outbox. 소스 트랜잭션과 같은 트랜잭션에서 기록)
        |
        v
  [2] Fan-out + Gating          <- 여기서 규제가 강제됨
        |  - 수신자 확정
        |  - 관할권 판정 (6절)
        |  - preference 확인 (분류별)
        |  - suppression 확인 (전역 + 목적별)
        |  - 동의 유효성 확인 (2년 재확인, 만료)
        |  - quiet hours 확인
        v
  [3] EmailDelivery (수신자 1명 x 이벤트 1건 = 행 1개, idempotencyKey 보유)
        |
        v
  [4] Renderer  (언어 x 템플릿버전 x 관할권profile -> RenderedMessage)
        |  결정적(deterministic). 같은 입력 -> 바이트 단위 같은 출력
        v
  [5] EmailProviderPort.send()  -> Resend (stream별 API 키)
        |
        v
  [6] ProviderWebhookEvent  <- bounce / complaint / delivered / unsubscribe
        |
        +--> SuppressionCause 추가 (append-only: 사건마다 한 행)
        +--> EmailDelivery 상태 갱신
```

### 9.2 왜 EmailEvent와 EmailDelivery를 나누는가

기존 `NotificationDelivery`는 이 둘이 합쳐져 있고(`kind + referenceId`), **그래서
수신자가 여럿인 발송을 표현하지 못합니다.**

- `EmailEvent` = **무슨 일이 일어났는가** (약관 v3.2가 게시되었다). 1건.
- `EmailDelivery` = **누구에게 무엇을 보내는가**. 수신자 수만큼.

이렇게 나누면:
- 이벤트는 소스 트랜잭션에서 즉시 커밋되고(유실 없음), fan-out은 비동기로
  천천히 진행할 수 있습니다(약관 변경 = 전체 사용자).
- **fan-out 자체가 재시작 가능**해야 합니다: `EmailEvent`에 커서를 두고
  `(eventId, recipientKey)` unique로 중복 생성을 막습니다. **`userId`가 아닙니다** —
  이유는 10.2.
- gating 결과를 `EmailDelivery`에 **이유와 함께 기록**할 수 있습니다
  (`suppressed_complaint`, `no_consent`, `consent_expired`). 안 보낸 것도 증거입니다.

### 9.3 idempotency key 설계

```
idempotencyKey = hash(eventId, recipientKey, templateVersionId, policyVersionId)
```

- Resend가 24시간 창에서 **같은 key + 같은 payload**만 억제하므로, 렌더러가
  결정적이어야 합니다. `lib/feedbackLifecycleEmails.ts`의 주석이 이미 이 계약을
  정확히 서술하고 있습니다 — **그 규율을 전체로 확대합니다.**
- 템플릿 버전이 key에 들어가므로, 템플릿을 고쳐 재발송하면 **의도적으로 다른
  key**가 되어 실제로 재발송됩니다. 이것이 맞는 동작입니다.
- 24시간을 넘는 재시도는 provider가 막아주지 않으므로 **우리 쪽 `EmailDelivery`
  상태가 최종 방어선**입니다.

### 9.4 재시도 정책 (분류별)

`lib/notificationRetryCore.ts`의 구조를 재사용하되 분류별 곡선을 둡니다.

| 분류 | lane | 최대 시도 | 백오프 | 소진 시 |
|---|---|---|---|---|
| **credential (P0)** | **fast** | 시간 예산제 | 5s, 15s, 30s, 60s, 120s — **credential 만료 전까지만** | 사용자에게 "다시 보내기" 노출 + incident |
| transactional (P0) | standard | 8 | 10s, 30s, 1m, 5m, 15m, 1h, 4h | incident + 앱 내 대체 경로 |
| legal (P0) | standard | 10 | 위 + 12h, 24h | **incident(critical) + 수동 후속 + 대체 채널** |
| service (P1) | standard | 6 | 현행과 동일 | incident |
| marketing (P3) | standard | 2 | 5m | **조용히 포기.** 프로모션 재시도는 가치보다 위험이 큼 |

**"최대 시도"는 최초 발송을 포함한 총 횟수입니다.** 따라서 백오프 개수는 항상
`최대 시도 − 1`입니다 — transactional 7개/8회, service 5개/6회, legal 9개/10회.
marketing 행은 2026-08-21까지 `2`와 `5m, 1h`를 함께 적고 있어 이 규칙만 어겼고,
구현은 백오프를 따라 3회를 시도하고 있었습니다. **상한 쪽을 남겼습니다** — 아래
문단이 논증하는 숫자가 그것이고, 나머지 세 행과 계산 방식이 일치해야 합니다.
`tests/standardEmailRetryCore.test.mjs`가 이 표 전체를 그대로 옮겨 적어 고정하며,
`delays.length === maxAttempts - 1` 불변식도 함께 검사합니다.

**marketing의 관대한 재시도가 중요합니다.** 실패한 프로모션을 끈질기게 재시도하면
일시적 차단이 영구적 평판 손상이 됩니다.

### 9.4a Credential synchronous lane: 수명이 짧은 자격증명 메일

**v1은 로그인 코드를 일반 outbox에 넣었고, 그것은 틀렸습니다.**

저장소 사실:

- `lib/emailLogin.ts:15` — `CODE_TTL_MINUTES = clamp(env || 10, 1, 10)`.
  **상한이 10이므로 환경변수로도 10분을 넘길 수 없습니다.**
- `.railway/scheduled-jobs.ts` `Credit Reconciliation` — `*/15 * * * *`(2026-09-17 전에는 `railway.credit-reconciliation.json:5`). 현재 큐 drain이
  얹혀 있는 유일한 짧은 주기 cron입니다.
- 따라서 `NOTIFICATION_RETRY_DELAYS_MS`의 첫 지연이 60초여도 **실제로는 최대
  15분 뒤에야 재시도**되고, 그때 코드는 이미 죽어 있습니다. 재시도 곡선이
  drain 주기보다 촘촘하면 그 촘촘함은 존재하지 않습니다.

### 9.4a-1 v2의 worker는 성립하지 않습니다

v2는 "worker가 소스 행을 다시 읽고 재발송한다"고 썼습니다. **그 행에 재발송에
필요한 것이 없습니다.**

```
model EmailLoginAttempt {          // prisma/schema.prisma:178
  codeHash       String            // hmacHex("code", `${email}:${code}`)
  linkTokenHash  String @unique    // hmacHex("link", linkToken)
  ...
}
```

- 평문 `code`(6자리)와 `linkToken`(32바이트)은 **어디에도 저장되지 않습니다.**
  `lib/emailLogin.ts:190-193`에서 생성돼 메일 본문에 들어가고 메모리에서 사라집니다.
- 저장된 것은 `NEXTAUTH_SECRET`으로 키를 준 HMAC-SHA256입니다
  (`lib/emailLogin.ts:59`). **일방향이며, 이것은 올바른 설계입니다** —
  단순 SHA-256이었다면 6자리 코드는 10^6 공간이라 DB 덤프만으로 즉시 역산됩니다.
- 따라서 worker는 본문을 재구성할 수 없고, `renderDataSnapshot`(10.3)도
  자격증명 원문을 담지 않기로 이미 정했습니다.

**선택지는 세 개이고, 그중 하나는 배제합니다.**

| | 방식 | 평가 |
|---|---|---|
| **A** | 발송 payload를 봉투 암호화해 TTL 동안 저장, worker가 복호화해 재발송 | 구현 가능. 대가는 **평문 자격증명이 (암호화된 채) DB·WAL·백업에 존재**하게 되는 것 |
| **B** | **자격증명 payload를 저장하지 않음.** 요청 경로 안에서만 재시도하고, 그 밖의 복구는 사용자의 "다시 보내기" | **권고.** 아래 9.4a-3 |
| C | worker가 새 코드를 발급해 재발송 | **배제.** 사용자 요청 없이 자격증명을 발급하게 되고, 시도마다 payload가 달라져 idempotency 계약(9.3)이 깨지며, 서로 다른 코드가 담긴 메일이 둘 도착할 수 있습니다 |

### 9.4a-2 방식 A를 택한다면 (필수 조건)

검토에서 요구한 네 가지를 그대로 계약으로 둡니다. **하나라도 빠지면 A를 쓰지
않습니다.**

1. **정확한 provider payload를 봉투 암호화해 저장.** 렌더 결과 전체
   (`subject`/`html`/`text`)를 데이터 키로 암호화하고, 데이터 키는 KMS 또는
   `NEXTAUTH_SECRET`과 **분리된** 키로 감쌉니다. 재렌더가 아니라 **그대로 재전송**
   해야 idempotency key가 요구하는 바이트 동일성(9.3)이 유지됩니다.
   ```
   EmailDelivery:
     credentialPayloadCipher  Bytes?     // 봉투 암호화된 렌더 결과
     credentialPayloadKeyRef  String?    // 데이터 키 참조
     credentialExpiresAt      DateTime?  // 소스 credential의 만료 시각
     credentialPurgedAt       DateTime?
   ```
2. **발송 성공 또는 만료 즉시 파기.** 성공 시 같은 트랜잭션에서 `NULL`,
   만료 시 정리 작업이 파기하고 `credentialPurgedAt`을 찍습니다.
   **한계를 명시합니다: 라이브 테이블에서만 사라집니다.** WAL, 논리 복제 슬롯,
   스냅샷 백업에는 보존 기간만큼 ciphertext가 남습니다. 키가 DB 밖에 있는 것이
   이 한계에 대한 유일한 방어입니다.
3. **감사·로그·내보내기에서 제외.** `renderDataSnapshot`(10.3)에 넣지 않고,
   `AccountDataExportRequest` 결과에 포함하지 않으며, 구조화 로그·Sentry에
   컬럼명조차 남기지 않습니다. 10.3의 "금지 항목"과 같은 규칙입니다.
4. **claim lease로 동시 발송 방지.** 요청 경로와 worker가 같은 행을 동시에 집을
   수 있으므로, 조건부 UPDATE로 소유권을 잡고 나서만 발송합니다.
   ```sql
   UPDATE "EmailDelivery"
      SET "claimedAt" = now(), "claimedBy" = $worker, "attempts" = "attempts" + 1
    WHERE "id" = $id
      AND "status" = 'pending'
      AND ("claimedAt" IS NULL OR "claimedAt" < now() - interval '30 seconds')
   RETURNING *;
   ```
   0행이면 다른 쪽이 처리 중이므로 건너뜁니다. 제공자의 Idempotency-Key는
   24시간 창의 **2차** 방어선이지 1차가 아닙니다.

### 9.4a-3 권고: 방식 B

**worker에게 자격증명 재발송을 맡기지 않습니다.** 이유는 비용 대비 편익입니다.

worker가 실제로 구해 내는 경우를 세어 보면:

| 실패 유형 | worker가 구하는가 | B에서 무슨 일이 일어나는가 |
|---|---|---|
| provider 일시 5xx/타임아웃 | 예 | **요청 안 재시도**(아래)가 대부분 흡수 |
| provider 수 분 이상 장애 | **아니오** — 10분 TTL 안에 안 끝남 | 사용자가 나중에 재요청. 어차피 코드는 만료 |
| 발송 직전 프로세스 크래시 | 예 | 사용자가 "다시 보내기". **새 코드**가 발급되므로 더 나음 |

즉 worker의 순수 편익은 **"사용자가 버튼을 한 번 안 눌러도 되는 것"**이고,
대가는 평문 자격증명을 저장소 계층 전체에 들이는 것입니다. 저는 그 교환이
맞지 않는다고 봅니다.

**방식 B의 구성:**

```
POST /api/auth/email-login
  1. 한 트랜잭션에서 세 행을 커밋:
       EmailLoginAttempt  (기존 updateMany 무효화 포함)
       EmailEvent         (kind = "auth.login_code")
       EmailDelivery      (lane = "credential_sync", status = "pending")
     -> outbox 계약을 지키고, 시도했다는 사실이 남습니다
  2. 요청 안에서 최대 3회 발송 시도 (0s, 700ms, 2s -- 총 지연 예산 3초 이하)
     재시도 대상은 아래 표에 열거된 것만
  3. 성공 -> status = "sent"
     실패 -> status = "failed", lastErrorKind 기록, incident
  4. 응답: 성공/실패를 사용자에게 **알립니다** (아래)
```

**무엇을 재시도하고 무엇을 즉시 중단하는가.** 재시도 예산이 3초뿐이므로, 기다려도
달라지지 않을 오류에 그 예산을 쓰면 사용자만 3초 더 기다리고 결과는 같습니다.

| 결과 | 동작 | 이유 |
|---|---|---|
| 네트워크 오류, DNS 실패, 연결 끊김 | **재시도** | 전형적 일시 장애 |
| 타임아웃 | **재시도** | 단, 남은 예산 안에서만 |
| `429 Too Many Requests` | **재시도**, `Retry-After`가 남은 예산보다 크면 즉시 중단 | 기다릴 수 있으면 기다리고, 못 기다리면 지금 실패를 알리는 편이 낫습니다 |
| `500`, `502`, `503`, `504` | **재시도** | 제공자 일시 장애 |
| `401`, `403` (API 키 오류) | **즉시 중단** | 설정 오류. 재시도가 고칠 수 없고, **운영 incident로 즉시 올려야** 합니다 |
| `422` 등 payload 오류 | **즉시 중단** | 같은 payload를 다시 보내면 같은 답이 옵니다 |
| suppression으로 인한 거절 | **즉시 중단** | 제공자가 이미 결정했습니다(5.3.1). `skipReason`에 기록 |
| 그 밖의 4xx | **즉시 중단** | 기본값은 중단. 재시도 대상은 위에 열거된 것뿐입니다 |

분류는 **allowlist**입니다 — "재시도할 것"을 열거하고 나머지는 전부 중단합니다.
반대로 하면 새로운 오류 코드가 등장할 때마다 조용히 재시도 대상이 됩니다.
`lib/notificationRetryCore.ts`의 `classifyNotificationError()`가 이미 같은 일을
하고 있으므로 그 자리에 분류를 얹습니다.

**자격증명은 어디에도 남지 않습니다 (방식 B의 정의).** 다음 세 곳에 평문 `code`나
`linkToken`이 나타나면 방식 B가 아니라 이름만 다른 방식 A입니다.

| 위치 | 규칙 |
|---|---|
| `EmailEvent.payload` | 자격증명을 담지 않습니다. `EmailLoginAttempt.id` 참조만 둡니다 |
| `EmailDelivery.renderDataSnapshot` | **이 lane에서는 아예 `NULL`입니다.** 10.3-5의 금지 항목이 곧 이 메일의 본문 전부이므로, 최소화하면 남는 것이 없습니다 |
| 구조화 로그, Sentry, 접근 로그 | 값도 컬럼명도 남기지 않습니다. `verifyUrl` 전체도 금지입니다 — 쿼리스트링에 토큰이 들어 있습니다 |

렌더된 본문은 발송 호출의 인자로만 존재하고 호출이 끝나면 사라집니다. 감사에
남는 것은 `renderedSubject`, `renderedHash`(키 있는 HMAC), 그리고 발송 시각뿐이며,
**이 lane은 재현 가능 창을 갖지 않습니다**(10.3). 자격증명 메일의 본문을 나중에
재구성할 수 있어야 할 이유가 없습니다.

**응답에서 실패를 숨기지 않습니다.** 현행 코드는 발송 실패를 삼키고
`{ ok: true }`를 반환합니다(`lib/emailLogin.ts:208-218`) — 계정 존재 여부를
노출하지 않기 위한 것이고, 그 목표 자체는 옳습니다. 그런데 **provider 장애는
계정과 무관한 사실**입니다. 주소가 등록돼 있든 아니든 똑같이 실패하므로,
"지금 메일을 보낼 수 없습니다. 잠시 후 다시 시도해 주세요"는 열거 공격에
아무것도 주지 않습니다. 지금처럼 성공이라고 답하고 사용자를 빈 받은편지함
앞에 세워 두는 것이 더 나쁩니다.

**"다시 보내기"는 항상 보입니다.** 카운트다운과 함께 노출하고,
`DAILY_REQUEST_LIMIT`(12)과 `consumeApiRateLimit`이 남용을 이미 막습니다.

**lane 구분은 남습니다.** `EmailDelivery.lane`은 유지하되 뒷단의 역할이 바뀝니다.
**그래서 이름도 바꿉니다: `fast lane` -> `credential synchronous lane`.** "fast"는
빠른 재시도 worker가 있다는 인상을 주는데, 확정된 동작은 **요청과 동기적으로
보내고 끝난다**는 것입니다. 이름이 동작을 그대로 말해야 다음 사람이 worker를
찾다가 없다고 버그로 신고하지 않습니다.

- **자격증명 메일:** 재발송하지 않습니다. 만료된 `pending`/`failed` 행을
  `skipped:credential_expired`로 종료시키고, 실패율을 집계해 incident를 올립니다.
  **관측과 정리 담당이지 재발송 담당이 아닙니다.**
- 그 외 이 lane의 대상이 생기면(현재 없음) 그때 재발송을 논의합니다.
- 따라서 **상시 프로세스가 필수는 아닙니다.** 1분 주기 cron으로 충분하며,
  22절 A16(상시 worker 가용성)의 제약이 해소됩니다.

**만료된 credential은 어느 방식에서도 발송하지 않습니다.** 12분 지나 도착한
"당신의 로그인 코드"는 도움이 안 될 뿐 아니라, 사용자가 그것을 입력했다가
실패하면 계정에 문제가 있다고 오해합니다. 방식 A의 worker도, 방식 B의 정리
작업도 발송 직전에 `expiresAt`/`consumedAt`/`invalidatedAt`을 다시 읽습니다.

### 9.4a-4 그 밖의 계약

**이 lane의 대상:** 로그인 코드/매직링크. **그 외에는 쓰지 않습니다** — 이 lane은
지연 예산이 초 단위인 것만 담고, 늘어나면 lane 구분의 의미가 사라집니다.
비밀번호/인증수단 변경 통지는 credential이 아니라 사후 알림이므로 standard입니다.

**`renderedHash`를 자격증명 본문 위에 그대로 계산하지 않습니다.** 6자리 코드가
들어간 본문의 단순 SHA-256은 10^6 시도로 코드를 역산할 수 있습니다. 저장소에
이미 올바른 선례가 있습니다 — `lib/emailLogin.ts:59`의
`createHmac("sha256", secret())`. 이 lane의 `renderedHash`는 (a) 자격증명을
자리표시자로 치환한 본문 위에 계산하거나, (b) 서버 비밀로 키를 준 HMAC이어야
합니다. **(b)를 권고합니다** — 자리표시자 치환은 렌더러가 무엇이 자격증명인지
알아야 하고, 그 지식이 틀리면 조용히 평문 해시가 남습니다.

**기존 무효화 동작을 유지합니다.** `lib/emailLogin.ts:196-204`는 새 요청 시
같은 이메일의 미소비 시도를 `updateMany`로 무효화합니다. 따라서 어느 시점에도
유효한 코드는 하나뿐이고, 오래된 `EmailDelivery`를 뒤늦게 처리하려는 시도는
`invalidatedAt` 확인에서 걸립니다.

**언어 주의:** `sendEmailLoginCodeEmail`은 요청 시점에 계정이 없을 수 있어
`UserSettings.language`가 아니라 `accept-language` 헤더를 씁니다
(`lib/emailLogin.ts:208`). 이 lane은 이 동작을 그대로 유지하며, 언어를 렌더
입력에 명시적으로 실어 결정성을 보존합니다.

### 9.5 dead-letter

`EmailDelivery.status = "abandoned"` 자체가 dead-letter입니다. 별도 테이블을 두지
않습니다 — 행을 옮기면 원래 맥락(시도 횟수, 오류 분류)이 흩어집니다. Admin에서
`abandoned` 필터로 조회하고, **legal 분류의 abandoned는 배지로 노출**합니다
(admin-console-ia 계약: "배지는 장식이 아니라 작업").

### 9.6 웹훅 처리

```
POST /api/webhooks/email/resend
 1. raw body 보존 (서명은 포맷에 민감)
 2. Svix 서명 검증 -> 실패 시 400, 본문 로그 금지
 3. svix-id 로 ProviderWebhookEvent upsert -> 이미 있으면 200 즉시 반환 (replay 방지)
 4. 트랜잭션: 이벤트 저장 + EmailDelivery 갱신 + SuppressionCause 추가
 5. 200
```

`StripeWebhookEventLog`가 이미 같은 패턴을 씁니다. **그 선례를 따릅니다.**
출처: [Resend — Managing Webhooks](https://resend.com/docs/webhooks/introduction)
(`svix-id` 저장 후 중복 스킵을 공식 권고). 확인일 2026-08-21.

### 9.7 Next.js 관련 배치

- 웹훅과 unsubscribe는 **Route Handler**로 두고 `runtime = "nodejs"`.
  서명 검증에 raw body가 필요하므로 Edge/미들웨어에서 처리하지 않습니다.
- fan-out과 drain은 **HTTP 요청 수명에 태우지 않습니다.** Railway cron ->
  `/api/internal/maintenance/*` 방식(현행 `run-notification-deliveries.mjs` 선례)을
  그대로 씁니다.
- **확인 완료 (2026-08-21, `node_modules/next/dist/docs/`).**
  - **Route Handler는 기본적으로 캐시되지 않습니다.** `GET`만 `dynamic =
    'force-static'`으로 캐시를 선택할 수 있고 다른 메서드는 캐시 대상이
    아닙니다. 따라서 웹훅·unsubscribe의 `POST` 핸들러에 `force-dynamic`을
    붙일 필요가 없습니다.
  - **`after()`는 존재하며**(`next/server`) Route Handler에서 쓸 수 있지만,
    **응답이 끝난 뒤** 실행됩니다. credential lane은 응답 **전에** 보내야
    성공/실패를 응답에 담을 수 있으므로(9.4a-3) 발송 자체에는 쓰지 않습니다.
    관측용 쓰기처럼 응답을 막을 이유가 없는 작업에만 씁니다.

### 9.8 발송 직전 주소 잠금 (S1b-3a)

재설계 초안(docs/policy/email-product-news-redesign-draft.md) 7.4의 C29를 구현합니다.

lane은 suppression을 확인한 뒤 template 조회·렌더링·footer 구성·야간 대기를 거쳐
provider를 부릅니다. **그 사이에 커밋된 것은 보이지 않았습니다** — 메일이 만들어지는
동안 수신을 거부했거나, 스팸 신고를 했거나, 삭제를 요청한 사람에게도 발송됐고,
기록에는 "확인했다"가 남았습니다.

**고객 대상 발송은 모두 `sendWithAddressLock()`(`lib/emailSendLock.ts`) 하나를
지납니다.** 그 안에서 잠금 → suppression 재조회 → provider 제출이 한 범위에 있습니다.

- **잠금 순서는 주소 → purpose 행**이며, writer가 잡는 순서의 뒷부분과 같습니다
  (`lib/emailPreferences.ts`). writer가 먼저 잡는 **`User` 행 잠금은 sender가 잡지
  않습니다** — 발송은 계정을 바꾸지 않고, 주소 뒤에 그것을 잡는 것이 유일하게 교착이
  되는 순서입니다. v16은 이 앞에 suppression fence를 공유 모드로 한 번 더 잡아
  판정이 한 권위에서 시작해 다른 권위에서 실행되지 않게 했습니다. **v27이 그
  fence를 없앴습니다** — 권위가 하나뿐이면 건널 경계가 없고, 배타로 잡는 쪽이
  사라진 공유 잠금은 아무도 막지 않습니다.
- **provider 호출은 transaction이 열린 채로 일어납니다.** 제출 전에 푼 잠금은 아무것도
  지키지 못하기 때문이고, 그래서 예산을 명시합니다. 제출이 성공한 뒤 커밋이 실패하면
  발송은 유효하고 행은 재시도되며, provider idempotency key가 두 번째 메일을 막습니다.
- **먼저 커밋한 쪽이 이깁니다.** 철회가 먼저면 재조회가 보고 중단하며, 제출이 먼저면
  철회 응답은 제출이 끝난 뒤에 돌아갑니다.

**시간 예산**

| 항목 | standard lane·알림 큐 | credential lane |
|---|---|---|
| 잠금 대기 — **잠금 전체**(주소, purpose 행) | 2초 | 300ms |
| provider 호출 timeout | 10초, **transaction 잔여 − 250ms**를 넘지 않음 | 남은 요청 예산 − 100ms, 상한 2.5초, 같은 제한 적용 |
| transaction timeout | 15초 | 잠금 대기 + 그 시도의 timeout + 여유 (둘 다 요청 예산 안) |
| 잠금을 못 얻으면 | claim 해제, 기존 backoff로 복귀, **시도 횟수는 올리지 않음** | 그 시도는 재시도 가능한 실패, 예산 안에서 다음 시도 |

- 제출하지 못한 `EmailDelivery`는 `deferReason = 'send_not_submitted'`으로 pending에
  남습니다. `lastErrorKind`에 쓰지 않는 이유는 야간 대기와 같습니다 — 기다린 것을
  오류로 기록하면 이후 발송된 행에 오래된 오류가 남습니다.
- **저장되는 값은 원인이 아니라 결과를 말합니다.** 세 원인(주소 점유·connection
  없음·transaction 잔여 부족) 모두 제출하지 않았다는 같은 결과이고, 어느 것이었는지는
  구조화 로그의 `cause`가 말합니다. 행에 `send_lock`이라고 적으면 예산 때문에 미뤄진
  발송에 대해 누가 주소를 잡고 있었다는 거짓을 남기게 됩니다.
- 알림 큐의 `lock_unavailable`도 시도로 세지 않으므로, 남의 철회 때문에 6회 한도가
  소진되어 포기되는 일이 없습니다.
- 대기를 실패로 세지 않는다는 것은 **잠금 경합만으로는 포기하지 않는다**는 뜻입니다.
  경합은 철회 transaction 하나의 길이(밀리초 단위)이므로 이 선택이 맞지만, 한 주소가
  매 회차 막히는 것은 증상이므로 `email_send_lock_unavailable` 구조화 로그를 남깁니다
  (수신자는 싣지 않습니다).
- **잠금 대기는 잠금마다가 아니라 전체에 걸립니다.** Postgres의 `lock_timeout`은
  **획득 시도마다** 적용되므로 한 번 설정하고 잠금을 여러 개 잡으면 계약이 약속한
  대기의 그 배수가 됩니다(v27 전까지는 fence를 포함해 셋이었고, 지금은 둘입니다). 그래서 절대 deadline 하나를 두고 **잠금 직전마다 남은 시간으로
  다시 설정**하며, 남은 시간이 없으면 잡지 않고 `lock_unavailable`입니다. **마지막
  잠금 뒤에도 한 번 더 검사합니다** — `lock_timeout`은 한 번의 대기만 묶고 그 앞뒤
  statement는 묶지 않으므로, deadline 직후에 승인된 잠금으로 계속 진행하면 안 됩니다.
  시계는 `performance.now()`입니다(벽시계 보정이 예산을 늘리거나 줄이면 안 됩니다).
  잠금을 다 잡은 뒤에는 **그 연결이 원래 갖고 있던 값**(`current_setting`으로 읽어
  둔 값)으로 되돌립니다 — 이후의 일반 read가 발송 예산 때문에 실패하면 주소 경합이
  아닌 것을 주소 경합으로 보고하게 됩니다.
- **connection pool을 못 얻어 transaction이 시작조차 못 한 것도 같은 결과입니다.**
  아무것도 제출되지 않았으므로 판정은 같고, 로그의 `cause`가 `lock`인지 `pool`인지
  구분합니다 — 운영자가 봐야 하는 것은 주소가 바쁜지 이 프로세스가 바쁜지입니다.
  **판정은 오류 문구가 아니라 callback이 시작됐는지로 합니다.** Prisma는 "시작하지
  못했다"와 "실행 중에 만료됐다"를 같은 `P2028`로 보고하는데 둘은 정반대입니다 —
  앞은 아무것도 제출하지 않았고 뒤는 다 제출했을 수 있습니다.
- **credential lane은 모든 대기를 요청 잔여 예산에서 자릅니다.** connection 획득·잠금·
  provider 호출이 전부 같은 3초에서 나오므로, 상한을 합해 만들면(300 + 2,500 + 100 +
  250 = 3,150) 묶으려던 예산보다 긴 천장이 됩니다. `credentialSendWindow()`가 남은
  예산 하나에서 세 값을 유도하고, 예산이 이미 없으면 **connection조차 기다리지
  않습니다** — 예전 모양은 보낼 것이 없다는 사실을 알기까지 300ms를 기다려 connection을
  얻고 300ms를 더 기다려 잠금을 시도할 수 있었습니다.
- **잠금 예산도 transaction deadline을 넘지 못합니다.** connection 대기가 이미 같은
  deadline에서 나갔으므로, 잠금 단계에서 다시 온전한 대기를 허용하면 한 호출이 자기
  예산을 두 번 쓰게 됩니다.
- **provider 예산은 transaction의 남은 수명에서 잘라 냅니다.** 두 시계는 서로를
  모릅니다 — Prisma의 `timeout`은 transaction을 끝내고 advisory 잠금을 함께 풀지만,
  이미 떠 있는 `AbortSignal.timeout`은 계속 돕니다. transaction이 6초 남은 시점에
  10초짜리 호출을 시작하면, **잠금이 풀린 뒤에도 제출이 진행됩니다** — 그 사이 철회가
  그 잠금을 잡고 커밋해 사용자에게 응답까지 마칠 수 있습니다. 그래서 잠금과 재조회가
  끝난 시점에 남은 시간에서 **commit 여유 250ms**를 빼고, lane 상한과 비교해 작은 쪽을
  제출에 줍니다. **남은 것이 없으면 제출하지 않고** `lock_unavailable`(cause
  `budget`)로 돌아갑니다 — 짧은 발송이 아니라 발송 없음입니다.
- **잠금 단계가 끝난 뒤의 `55P03`은 주소 경합이 아닙니다.** 복원된
  `lock_timeout` 아래에서 일반 relation 잠금이 끊긴 것이므로 실패로 다룹니다. 판정은
  잠금 단계인지 여부로 하고, 오류 문구로 하지 않습니다.
- **제출이 성공한 뒤 transaction이 실패하면 그 답을 버리지 않습니다.** 이 transaction은
  아무것도 쓰지 않으므로(원인을 읽고 잠금을 잡을 뿐) rollback이 잃는 것이
  없고, 답을 버리면 이미 나간 메일을 다시 보내게 됩니다. 이 경우
  `email_send_lock_lost_after_submit`을 남깁니다 — 일어났다면 예산이 틀린 것입니다.
- **잠금 때문에 미뤄진 행은 backlog에 셉니다.** 야간 대기와 다릅니다 — 야간 대기는
  예정대로이고, 이것은 늦은 것입니다. 되돌아오는 대기는 그 행이 실패했다면 기다렸을
  곡선의 값이고, 곡선이 끝났으면 1분입니다.
- ~~**cutover는 in-flight 발송만큼 fence를 기다립니다.**~~ **v27에서 해당 없음.**
  발송이 fence를 공유 모드로 provider 호출 동안(최대 10초) 잡았으므로
  `email:suppression-cutover`의 배타 획득이 그만큼 늦어졌고, 그 뒤의 발송은
  `send_not_submitted`으로 미뤄졌다가 cutover가 끝난 뒤 돌아왔습니다. v27이 설정과
  cutover와 fence를 함께 없앴으므로 이 지연도 없습니다. **발송이 기다리는 advisory
  잠금은 이제 주소 하나뿐입니다.**
- **purpose 철회는 그 purpose scope suppression으로 관측합니다.** 철회는 preference
  행과 purpose scope suppression을 한 transaction에서 쓰므로(7.4의 총잠금 순서),
  잠금 안의 suppression 재조회가 그것을 봅니다. 그래서 preference 행을 다시 읽지
  않습니다 — purpose 행 잠금은 순서를 맞추기 위한 것이고, 판정 자료는 suppression
  한 곳입니다.

**helper를 지나는 경로**

| 경로 | 잠금 |
|---|---|
| standard lane (`lib/standardEmailLane.ts`) | 주소 → purpose(템플릿에 purpose가 있고 계정이 있을 때) |
| credential lane (`lib/credentialEmailLane.ts`) | 주소. **시도마다** 잡습니다 — 이 lane은 3초 안에서 재시도하므로, 그 사이 커밋된 privacy request가 다음 시도를 막아야 합니다 |

| 알림 큐의 고객 대상 kind (`lib/notificationDeliveries.ts`) | 주소 |

- **알림 큐의 고객 대상 kind는 목록입니다**(`CUSTOMER_NOTIFICATION_KINDS`) — 이름
  접두사로 유도하지 않습니다. 수신자가 누구인지 정하지 않은 채 추가된 kind가 이름만
  맞아 한쪽 분기를 물려받아서는 안 됩니다.
- **환불 안내가 이 목록에 들어옵니다.** 지금까지 suppression을 보지 않았으므로 hard
  bounce·운영자 중단·privacy request가 provider까지 가서 provider 탓처럼 보였습니다.
  판정은 transactional이므로 complaint로는 막히지 않습니다(13.3).
- **운영자 알림은 지나지 않습니다.** 팀에게 남의 신고를 알리는 메일이므로, 고객 주소의
  suppression이 그것을 침묵시켜서는 안 됩니다.
- 각 lane이 렌더링 전에 하던 suppression 확인은 그대로 둡니다. 막힌 주소에 template
  조회 이상을 쓰지 않기 위한 것이며, **발송 판정은 잠금 안의 재조회**입니다.
- **credential lane은 예산이 끝난 뒤에는 제출하지 않습니다.** 잠금을 기다리는 동안
  예산이 사라졌으면 그 시도는 제출 없이 `budget_exhausted`로 끝냅니다 — 사용자가
  이미 실패를 통보받은 뒤에 로그인 코드를 발송하지 않기 위해서입니다.
- **transactional complaint 경보는 세 경로 모두 잠금 안의 판정으로 올립니다.**
  standard lane뿐 아니라 credential lane과 알림 큐도 같은 `raiseIncident`를 읽습니다.
  초기 확인 뒤에 생긴 complaint를 한 경로만 보고하면 "발송 직전 판정"이라는 말이
  거짓이 됩니다.


**provider에 닿는 파일은 목록 하나입니다(C41).** 모든 고객 대상 발송이 이 helper를
지난다는 것은 습관이 아니라 검사로 강제됩니다 — 다른 곳에서 한 발송은 잠금도,
재조회도, 같은 범위도 건너뛰고 **그 실패는 조용합니다**: 메일은 나가고, 수신자는 철회한
사람이며, 기록에는 확인했다고 남습니다.

- **allowlist** — `lib/email.ts`(두 진입점을 정의), helper, `lib/operationalMonitoring.ts`,
  `lib/providerMonitoring.ts`, `lib/operatorNotificationSend.ts`, 관리자 테스트 메일.
  항목마다 허용 이유를 적습니다(`scripts/check-send-entry-points-core.mjs`).
- **검사가 파일 단위라는 사실이 코드를 정했습니다.** lane은 callback이 아니라 렌더된
  메시지를 넘기고 제출은 helper가 합니다. callback이었다면 모든 lane이 진입점을
  import했을 것이고, 파일 단위 검사는 그것을 raw 발송과 구분하지 못합니다.
- **알림 큐의 운영자 경보는 자기 module입니다.** 큐 파일은 두 종류를 담으므로 allowlist에
  넣을 수 없습니다 — 넣으면 같은 파일의 고객 발송이 잠금을 건너뛰어도 통과합니다.
- allowlist에 있지만 더 이상 발송하지 않는 파일은 **실패가 아니라 경고**로 보고합니다.
  아무도 정리하지 않는 목록은 곧 아무것도 설명하지 못하게 됩니다.

---

## 10. 데이터 모델 초안 (개념 수준)

> Prisma 스키마 초안이 아니라 **개념 모델**입니다. 실제 필드/인덱스는 구현 시
> 확정합니다. 기존 스키마 관례(cuid id, `createdAt`/`updatedAt`, 상태는 String,
> 의미 있는 `@@unique`)를 따릅니다.

### 10.1 필요한 엔터티 판정

| 엔터티 | 필요? | 판단 |
|---|---|---|
| `EmailPreference` | **필요** | 목적별 on/off. 사용자당 목적당 1행 |
| `ConsentRecord` | **필요** | 불변 이력. preference와 **분리**해야 함(아래) |
| `JurisdictionProfile` | **필요** | 국가별 규칙 데이터 |
| `EmailTemplate` | **필요** | 템플릿 식별자와 분류 |
| `TemplateVersion` | **필요** | 불변 버전 |
| `EmailEvent` | **필요** | outbox |
| `EmailDelivery` | **필요** | 수신자별 발송 |
| `SuppressionCause` | **필요** | 억제를 만든 사건. 전역·분류·목적 scope, append-only |
| `SuppressionEntry` | 보존만 | v1의 한 행짜리 억제 기록. **2026-09-21 이후 아무도 쓰지 않습니다**(7.4 배포 C-2). 원인이 생기기 전의 목록을 담은 유일한 기록이라 남겨 둡니다 |
| `ProviderWebhookEvent` | **필요** | replay 방지 + 원본 보존 |
| `EmailPolicyVersion` | **필요** | profile 묶음의 버전. 아래 10.4 |

**열 가지 역할이 모두 필요합니다.** 다만 MVP에서 전부 만들지는 않습니다(15절).
표가 열한 줄인 것은 억제 기록이 이전된 흔적입니다 — 역할은 하나이고, 쓰는 표가
바뀌었으며, 예전 표는 지우지 않았습니다.

### 10.2 핵심 엔터티

**`EmailPreference`** — 현재 상태(가변)
```
id, userId -> User (cascade)
purpose            "security" | "billing" | "service_status" | "product_updates"
                   | "newsletter" | "promotions"
enabled            Boolean
source             "signup" | "preference_center" | "unsubscribe_link"
                   | "admin" | "system_default"
grantedAt                DateTime?  // 현재 enabled 상태가 시작된 시각
confirmedAt              DateTime?  // double opt-in 확인 클릭 시각. NULL이면 발송 gate가 거부
confirmationRequestedAt  DateTime?  // 최신 확인 요청 시각 (만료 계산)
confirmationRequestId    String?    // 최신 확인 요청 id. 토큰이 이 id를 이름 대야 확인됨
lastConfirmationNoticeAt DateTime?  // E7. 마지막 확인 고지 발송 시각
nextConfirmationNoticeAt DateTime?  // E7. 다음 고지 예정. 만료 기한이 아님
updatedAt, createdAt
@@unique([userId, purpose])
@@index([nextConfirmationNoticeAt])
```
- `security`와 `billing`은 **행이 존재하되 `enabled` 변경이 거부**됩니다.
  UI에서도 잠긴 상태로 보이되 숨기지 않습니다(사용자가 왜 받는지 알아야 함).
- **`nextConfirmationNoticeAt`은 만료 기한이 아니라 고지 예정일입니다**(5.5).
  이 날짜가 지나도 `enabled`는 바뀌지 않습니다. 고지를 보내고 다음 주기로
  밀 뿐입니다. 자동 opt-out은 `feature.emailConsentLapseAutoOptOut`이 켜졌을
  때만 동작하는 **별도 사업 정책**이며 기본 OFF입니다.
- 값은 `JurisdictionProfile.consentNoticeIntervalMonths`에서 계산합니다. 해당
  관할권에 고지 의무가 없으면(대부분) `NULL`입니다.

**`ConsentRecord`** — 이력(불변, append-only)
```
id, userId -> User (SetNull: 계정 삭제 후에도 증거 필요할 수 있음. 21절 Q6)
emailAddress       String   // 당시 주소. 변경돼도 보존
purpose            String
action             "granted" | "withdrawn" | "reconfirmed"
                   | "confirmation_notice_sent"   // E7. 고지를 보냈다는 사실
                   | "confirmation_requested"     // double opt-in 요청. 동의가 아님
                   | "lapsed"                     // 자동 opt-out 정책이 켜진 경우만
occurredAt         DateTime
jurisdiction       String   // 당시 판정값. 소급 변경 금지
jurisdictionSource String   // "billing_country" | "self_declared" | ...
policyVersionId -> EmailPolicyVersion
capturedVia        "signup_form" | "preference_center" | "unsubscribe_page" | "import"
evidence           Json     // 동의 문구 원문 해시, UI 스크린 식별자, 요청 메타
ipHash             String?  // 원시 IP 저장 금지. 해시 + salt
userAgentHash      String?
@@index([userId, purpose, occurredAt])
```
- **v1에 있던 `expiresAt`을 제거했습니다.** 한국의 2년 의무는 고지이지 만료가
  아니고(5.5), 애초에 "다음에 무엇을 할 시각"은 불변 이력이 아니라 현재 상태이므로
  `EmailPreference`에 있어야 합니다. 이력 테이블에 미래 시각을 두면 그 행을
  갱신하게 되고, append-only 계약이 깨집니다.
- **`EmailPreference`와 분리하는 이유:** preference는 "지금 어떤가", consent는
  "언제 무엇에 동의했는가"입니다. 캐나다·호주의 **입증책임**은 후자를 요구하고,
  전자는 덮어쓰기 때문에 증거가 되지 못합니다.
- **원시 IP를 저장하지 않습니다.** 동의 증거로는 해시로 충분하고, GDPR 최소수집
  원칙에 맞습니다. (`lib/operationalMonitoringCore.ts`가 이미 `cf-ipcountry`를
  민감 헤더로 다루는 선례가 있습니다.)

**`JurisdictionProfile`**
```
id
profileKey         String   // "KR" | "US" | "CA" | "AU" | "GB" | "SG" | "EU" | "ZZ"
policyVersionId -> EmailPolicyVersion
marketingBasis     "opt_in" | "opt_out"     // 그 나라 제도의 사실. 우리 권한 판정은
                                            // 이 필드가 아니라 5.1.1의 국가 rule과
                                            // 호주 발신자 authority가 함께 정합니다
                                            // (승인 A). S5의 ReleaseNotesCountryRule
subjectPrefix      String?  // "(광고)" | "<ADV> "
footerBlocks       Json     // ["legal_name","postal_address","business_registration",...]
unsubscribeSlaBusinessDays Int
consentNoticeIntervalMonths Int?  // E7. KR=24. 고지 주기이지 만료 기한이 아님
quietHours         Json?    // { start:"21:00", end:"08:00", tz:"local" }
impliedConsentDays Json?    // CASL. 비활성 — 5.1.1이 CA를 express_consent로 두고
                            // 해제 조건을 주지 않습니다. 기록만 남깁니다
notes              String   // 근거 출처와 확인일
@@unique([profileKey, policyVersionId])
```

**`countryCode`가 아니라 `profileKey`입니다 (v2 정정).** v1은 M7에서 "8개 관할권"
이라 쓰고 검증 기준에서 `8 x 7 = 56`을 요구해 개수가 어긋났는데, 원인은 **국가와
profile을 같은 것으로 본 것**입니다. EEA는 30개국이지만 우리에게는 profile 하나이고,
나중에 독일이나 프랑스가 별도 profile을 요구하면(21절 Q1) 국가 하나가 profile
하나로 떨어져 나옵니다.

```
JurisdictionCountryMap
  countryCode  String  // "DE", "FR", "IE", ... 30개 EEA + CH
  profileKey   String  // -> "EU"
  policyVersionId -> EmailPolicyVersion
  @@unique([countryCode, policyVersionId])
```

- **profile 9개**: `KR`, `US`, `CA`, `AU`, `GB`, `SG`, `EU`, `CH`, `ZZ`.
  (v5, 2026-09-14: `CH`가 `EU`에서 분리됐습니다 — 검토 기록 §4.5)
- 국가 -> profile 매핑은 **데이터**이므로, 회원국 하나를 분리하는 것은 배포가
  아니라 새 `EmailPolicyVersion` 발행입니다(8.7의 "값은 바꾸고 형태는 안 바꾼다"에
  부합).
- `minimumAgeYears`는 **제거했습니다** — 연령은 이메일 profile의 결정이 아닙니다(5.4).
- **표현식/조건 언어를 넣지 않습니다**(8.7).

**`EmailPolicyVersion`**
```
id, version        String   // "2026-08-21.1"
status             "draft" | "active" | "superseded"
activatedAt, supersededAt
approvedById, approvedByEmail, approvedAt
changeSummary      String
@@unique([version])
```
- 전체 `JurisdictionProfile` 집합의 스냅샷 버전. **profile을 개별 수정하지 않고
  새 policy version을 만들어 전환**합니다. 그래야 "그날 무슨 규칙이었나"에 답할 수
  있습니다. 릴리스 게이트 registry와 같은 사고방식입니다.

**`EmailTemplate` / `TemplateVersion`**
```
EmailTemplate:
  id, key            String  // "billing_receipt"
  classification     "transactional" | "service" | "legal" | "marketing"
  purpose            String? // marketing/service만. EmailPreference.purpose와 대응
  requiresUnsubscribe Boolean  // classification에서 파생되나 명시 저장(검사 가능)
  @@unique([key])

TemplateVersion:
  id, templateId -> EmailTemplate
  version            Int
  language           String   // 언어별 행
  subject, bodyHtml, bodyText
  contentHash        String   // 불변성 검증
  classification     String   // v15. 이 version이 게시된 분류. trigger로 수정 불가
  purpose            String?  // v15. 같은 규칙
  requiresUnsubscribe Boolean // v15. 같은 규칙
  status             "draft" | "published" | "retired"
  publishedAt, publishedById
  @@unique([templateId, version, language])
```
- **published 이후 수정 불가.** 고치려면 새 버전. `contentHash`가 이를 검증합니다.
- **발송 판정은 version의 metadata를 씁니다(v15).** `EmailTemplate`의 세 필드는 처음
  등록될 때 한 번 쓰이는 이력이고, 어떤 발송도 그 행으로 결정하지 않습니다. registry는
  `contentHash`와 세 metadata를 함께 조회 조건으로 쓰고, drain은 코드 정의와 다르면
  보내지 않습니다.

**`EmailEvent`** (outbox)
```
id
kind               String   // "billing.receipt", "legal.terms_changed"
templateId -> EmailTemplate
referenceType, referenceId  // 소스 행
payload            Json     // 렌더링에 필요한 최소 데이터만
audienceKind       "single_user" | "user_segment" | "all_users"
audienceSpec       Json?
status             "pending" | "expanding" | "expanded" | "failed"
expansionCursor    String?
createdAt
@@index([status, createdAt])
```

**`EmailDelivery`**
```
id
eventId -> EmailEvent
userId -> User?          // null 가능(게스트 support 회신 등)
recipientKey       String // NOT NULL. 아래 설명 참조
lane               String // "credential_sync" | "standard" (9.4a)
emailAddress       String // 발송 시점 주소 (스냅샷)
language           String
jurisdiction       String
policyVersionId -> EmailPolicyVersion
templateVersionId -> TemplateVersion
idempotencyKey     String
status             "pending" | "sent" | "delivered" | "bounced" | "complained"
                   | "suppressed" | "skipped" | "failed" | "abandoned"
                   // failed: 재시도 여지를 남기지 않고 종료된 발송.
                   //   credential lane(9.4a-3)의 유일한 실패 종착지이며,
                   //   standard lane에서는 영구 4xx(9.4a-3의 중단 목록)에 쓴다.
                   // abandoned: 재시도를 소진하고 포기. standard lane 전용.
                   //   credential lane에는 나타나지 않는다 -- 소진할 재시도가 없다.
skipReason         String?  // "no_consent" | "consent_expired" | "suppressed_complaint"
                   //  | "quiet_hours" | "hard_bounce"
attempts, nextAttemptAt, lastAttemptAt, lastErrorKind
providerMessageId  String?
renderedSubject    String   // 감사 스냅샷
renderedHash       String   // 본문 HMAC (10.3-6)
renderedHashKeyVersion String // 어느 키로 계산했는지. 10.3-7
renderDataSnapshot Json?    // 개인화 입력. 최소화 + 암호화 + 보관기간 제한 (10.3)
snapshotPurgedAt   DateTime?
sentAt, deliveredAt
@@unique([eventId, recipientKey])  // fan-out 중복 방지
@@unique([idempotencyKey])
@@index([status, lane, nextAttemptAt])
```

**`recipientKey`가 `userId`를 대신하는 이유 (v2 정정).**
PostgreSQL의 unique 제약은 **`NULL`을 서로 다른 값으로 취급**하므로
`@@unique([eventId, userId])`는 `userId IS NULL`인 수신자에 대해 아무것도 막지
못합니다. 게스트 support 회신이나 계정 없는 주소로 보내는 발송이 정확히 그
경우이고, fan-out을 재시작하면 같은 사람에게 행이 무한히 쌓입니다.

- PostgreSQL 15부터 `UNIQUE NULLS NOT DISTINCT`가 있지만 **Prisma가 노출하지
  않으므로** 인덱스 수준의 우회는 우리에게 선택지가 아닙니다.
- 그래서 non-null 파생 키를 씁니다:
  `recipientKey = userId ? "user:" + userId : "addr:" + normalizedEmail`
- 한 사람이 두 형태로 들어오지 않도록, fan-out은 **주소로 계정을 먼저 조회**한
  뒤 계정이 있으면 반드시 `user:` 형태를 씁니다.
- `emailAddress`와 중복되어 보이지만 별개입니다: `emailAddress`는 발송 시점
  스냅샷(나중에 주소가 바뀌어도 보존), `recipientKey`는 중복 방지 키입니다.

**`SuppressionEntry`** — **v1의 형태이고, 지금 쓰는 것이 아닙니다.**

지금의 억제 기록은 `SuppressionCause`이며, 아래 컬럼을 거의 그대로 가져가면서
셋이 다릅니다: selector(`emailAddress`+`scope`+`purposeKey`)마다 **한 행이 아니라
사건마다 한 행**이고, `scope`에 `classification`이 있으며(삭제 접수가 marketing
전체를 한 행으로 막습니다), 해제는 삭제가 아니라 `releasedAt`입니다. 그래서 아래
블록이 설명하는 **병합 규칙은 더 이상 존재하지 않습니다** — 판정이 활성 원인을
전부 읽으므로 어느 사건이 어느 사건을 덮을지 정할 일이 없습니다(0절 v26 3번).
아래는 그 이전이 무엇을 옮긴 것인지 읽을 수 있도록 남깁니다.

```
id
emailAddress       String   // 정규화(소문자)
scope              "global" | "purpose"
purpose            String?  // scope="purpose"일 때만
reason             "hard_bounce" | "soft_bounce" | "complaint" | "unsubscribe"
                   | "manual" | "privacy_request"
                   // soft_bounce: 14.4의 연속 실패 임계를 넘은 임시 억제.
                   // expiresAt이 있는 유일한 reason이며 성공 시 해제됨.
source             "provider_webhook" | "unsubscribe_link" | "preference_center"
                   | "admin"
// --- 출처 추적 (v2 추가). complaint가 어디서 왔는지 구분하기 위함 ---
sourceStream         String?  // "transactional" | "marketing"
sourceDomain         String?  // 실제 발송 도메인
sourceClassification String?  // 그 메일의 분류
sourceDeliveryId     String?  // EmailDelivery.id
sourceMessageId      String?  // provider message id
occurredAt
expiresAt          DateTime?  // soft bounce 임시 억제용. hard는 null(영구)
evidence           Json?
@@unique([emailAddress, scope, purposeKey])
@@index([emailAddress])
@@index([reason, sourceStream, occurredAt])
```
- **userId가 아니라 emailAddress 기준**입니다. 사용자가 계정을 지웠다 다시 만들어도
  스팸 신고는 그 주소에 남아야 합니다.
- **`purpose`를 nullable로 두지 않습니다 (v2 정정).** `EmailDelivery`와 같은
  `NULL` 결함입니다: `scope = "global"`인 행은 `purpose`가 없으므로 unique가
  걸리지 않고, 같은 주소에 전역 억제가 여러 건 쌓입니다. 대신 non-null
  `purposeKey String`을 두고 전역은 `"*"`를 씁니다. 사람이 읽는 `purpose`는
  별도 nullable 컬럼으로 남겨도 되고, `purposeKey` 하나로 합쳐도 됩니다.
- **출처 컬럼은 조회 편의가 아니라 판정 입력입니다.** marketing에서 발생한
  complaint와 transactional에서 발생한 complaint는 13.3에서 다르게 다뤄집니다.

**`ProviderWebhookEvent`**
```
id
provider           String   // "resend"
providerEventId    String   // svix-id
eventType          String
receivedAt, processedAt
payload            Json     // 원본 보존
processingError    String?
@@unique([provider, providerEventId])
```

#### 10.2.1 기록 세 층과 승인 원장

제품 소식 재설계 초안 §6이 정한 것을 이 문서의 엔터티 목록에 반영합니다.
**S0의 남은 항목 중 "기록 세 층과 승인 원장"이 이것이고, S3 구현의 선행
조건이었습니다.**

**초안 §3의 `release_notes`는 새 purpose가 아니라 `product_updates`입니다.**
초안은 "`release_notes` purpose를 만들라"고 적었지만, 그 purpose는 이미
`product_updates`라는 이름으로 존재합니다 — 같은 메일, 같은 스위치, 7개 언어의
문구, DB CHECK, 그리고 사용자들이 이미 설정해 둔 행. 두 번째 purpose를 만들면
**한 종류의 메일에 스위치가 둘**이 되고, 더 나쁘게는 **기존 선택이 따라오지
않습니다** — 제품 소식을 꺼 둔 사람이 새 이름으로 다시 받게 되며, 그것이 바로
불변식 5가 막으려는 실패입니다. 그래서 초안의 이름은 이미 그 일을 하는 purpose로
해석하고, 그 대응을 `lib/emailPreferenceCore.ts`의 `draftPurposeName`과
`purposeForDraftName()`에 적어 둡니다. 다음 읽는 사람이 이름이 다르다는 이유로
행을 하나 더 만들지 않도록.

**층이 셋인 이유는 같은 사실을 두 장부가 말하지 않게 하기 위해서입니다.**
동의는 `ConsentRecord` 하나가 말하고, 고지·거부·관계 같은 나머지 사실은
`EmailPermissionEvent`가 말하며, 그 둘을 읽어 내린 결론은
`EmailPermissionDecision`이 말합니다. 한 층이 다른 층의 값을 복사하면
어느 쪽이 맞는지 물을 수 없게 됩니다.

**`EmailPermissionEvent`** — 동의가 아닌 사실(불변, append-only)
```
id, userId -> User (SetNull)
emailAddress       String   // 당시 주소
kind               "notice_shown" | "objected" | "relationship_started"
                   | "relationship_ended" | "basis_ended"
scopeKey           String   // purpose·classification, 주소 자체면 "*". NULL 불가
occurredAt         DateTime // 일어난 시각. 쓴 시각이 아님
capturedVia        "signup_form" | "preference_center" | "unsubscribe_page"
                   | "in_product_notice" | "admin" | "system"
                   | "provider_complaint"
sourceEventKey     String   // writer별 안정 key. 재시도가 행을 늘리지 않음
addressNormalizationVersion String  // 위 주소를 만든 정규화 rule
jurisdiction, jurisdictionSource
policyVersionId    String   // NOT NULL
evidence           Json?    // 화면 id, 고지 문안 hash. 원본 요청·본문은 금지
@@unique([kind, sourceEventKey])
```
- **`basis_ended`와 `relationship_ended`는 다른 사건입니다.** 국가 rule이 바뀌어
  근거가 끝나는 것과 그 계정이 관계를 끝내는 것은 같지 않고, "왜 발송을
  멈췄는가"를 나중에 되짚으려면 둘을 구분해야 합니다.
- **update·delete는 DB trigger가 거부합니다.** 응용 계층에만 있는 append-only는
  한 번의 실수로 덮이고, 덮이는 그 행이 발송이 허용됐다는 증거입니다.
- **예외는 딱 하나, 계정이 떨어져 나가는 전이입니다.** FK의 `ON DELETE SET NULL`은
  referencing 행의 **UPDATE로 수행**되므로, 통째로 막으면 장부 행이 하나라도
  있는 계정은 삭제가 실패합니다. `userId`가 값에서 `NULL`로 가고 **다른 컬럼은
  움직이지 않는** 그 전이만 허용하며, 그것이 data domain registry가 적은
  anonymisation입니다. 되붙이는 것은 거부합니다.
- **정규화 rule을 저장합니다.** rule이 바뀌면 어느 행이 일치하는지가 바뀌고,
  자기가 어느 rule을 썼는지 말하지 못하는 장부는 rule이 움직인 뒤 다시 유도할 수
  없습니다.

**`EmailSendApproval`** — 사람의 결정(봉인 후 불변)
```
id
approvalType       "risk_accepted" | "obligation_waiver"
approvedById, approvedByEmail, approvedAt
reason, reviewCondition            // 둘 다 필수
policyVersionId    String   // NOT NULL. 어느 policy version 아래 내려진 결정인지
ruleKey, ruleVersion, country, obligationKey   // obligation_waiver의 범위
purposeKey                                      // risk_accepted의 범위. "*" 가능
sealedAt           DateTime?   // 닫히는 시각. 이후 아무것도 바뀌지 않음
```
- **두 유형은 한 가지의 변종이 아닙니다.** `risk_accepted`는 근거 없이 보내는
  결정(초안 5.6), `obligation_waiver`는 표시·고지 의무를 하지 않기로 하는
  결정(초안 7.8)입니다. 범위 컬럼이 서로 다르고 CHECK가 유형별로 강제하므로,
  한쪽 범위를 실은 다른 유형의 행은 저장되지 않습니다.
- **승인 행과 cohort 전체는 한 transaction에서 쓰고 `sealedAt`으로 닫습니다.**
  봉인 뒤의 update·delete, 그리고 member의 insert·update·delete를 trigger가
  거부합니다. 봉인하는 그 update도 **다른 컬럼을 함께 바꾸지 못합니다** —
  그러지 않으면 "닫는다"가 곧 "고치고 닫는다"가 됩니다.
- **row 수준 BEFORE trigger만으로는 부족합니다.** data-modifying CTE는
  sub-statement와 main query가 **같은 snapshot**을 보므로,
  `WITH s AS (UPDATE ... SET sealedAt ... RETURNING id) INSERT member ... FROM s`
  에서 trigger는 봉인 **전** 값을 읽고 insert를 통과시킵니다. 그래서 statement가
  끝날 때 부모의 최종 상태를 보는 **constraint trigger**를 함께 겁니다. BEFORE
  trigger는 평범한 경우를 정확한 메시지와 잠금으로 막고, constraint trigger는
  snapshot이 가린 것을 막습니다.
- **`sealedAt`은 `approvedAt`·`createdAt`보다 뒤여야 합니다.** 과거 시각으로
  봉인하면 봉인이 승인의 일부처럼 보이고, 한 번 잘못 쓴 행을 올바른 행과 구분할
  수 없게 됩니다.
- **`policyVersionId`는 NOT NULL입니다.** 어느 policy version 아래 내려진
  결정인지 말하지 않는 승인은 이후의 모든 version에 적용되며, 그것은 범위의
  반대입니다.
- **철회는 `EmailSendApprovalRevocation` 행 추가**입니다. 승인 행은 건드리지
  않습니다. 고칠 수 있는 승인은 무엇이 승인됐는지 증명하지 못합니다.

**`EmailSendApprovalMember`** — cohort
```
id, approvalId -> EmailSendApproval (Restrict)
userId
addressDigest      String    // 승인 시점 정규화 주소의 SHA-256
addressNormalizationVersion String
noticeAnchorAt, noticeAnchorSource
@@unique([approvalId, userId])
```
- **"78명"은 설명이고 이 목록이 범위입니다.** 주소는 digest로 담습니다 —
  승인이 무엇을 덮는지 증명하면서 발송 목록의 두 번째 사본이 되지 않게.

**`EmailPermissionDecision`** — 발송별 판정(생성 후 사실상 불변)
```
id
deliveryId?        -> EmailDelivery (SetNull)
userId?            -> User (SetNull)
phase              "enqueue" | "send"
purpose, classification, emailAddress
addressNormalizationVersion String
authorities        Json      // [{ authority, basis, verdict, reason }]
legalAllowed       Boolean
overrideApprovalId?, overrideType?   // 참조. 승인 내용을 복사하지 않음
blockers           Json      // 정렬된 배열. 없으면 [] 이며 NULL이 아님
allowed            Boolean
pinnedDisplayContractHash?, requiredDisplayContractHash?, displayContractSatisfied?
countryCandidates?, ruleVersions?
policyVersionId    String   // NOT NULL
suppressionCheckedAt?, providerSubmittedAt?
sealedAt?          // evidence 집합을 닫는 시각
evaluatedAt
@@unique([deliveryId, phase])
```
- **한 delivery에 판정이 둘입니다**(초안 7.6). enqueue의 판정과 provider 제출
  직전의 판정이고, `policyVersionId` 하나로 두 시점을 말할 수 없습니다.
- **override를 썼어도 `legalAllowed`는 `false`로 남습니다.** CHECK가 이것을
  강제합니다 — `true`로 적으면 "왜 나갔는가"에 답할 행이 사라지고, admin 화면에
  허용으로 보이는 순간 다음 사람이 사업 결정을 동의로 읽습니다.
- **`allowed`는 파생값이고 DB도 같은 식을 계산합니다** —
  `(legalAllowed OR override) AND blockers가 비어 있음`. 두 곳에 있는 것이
  요점입니다: 하나는 caller가 그 행을 만드는 것을 막고, 하나는 그래도 만들어진
  행을 막습니다.
- **override는 `(id, approvalType)` 복합 FK로 결속합니다.** id만 가리키면
  `overrideType: "risk_accepted"`라고 적힌 판정이 실제로는 의무 면제를 가리킬 수
  있고, `overrideType`의 CHECK는 그것을 알아채지 못합니다.
- **insert 뒤에 허용되는 전이는 넷이고 각각 한 번뿐입니다** — 계정이 떨어지는
  것, delivery가 떨어지는 것, evidence가 닫히는 것(`sealedAt`), provider 제출이
  기록되는 것. **그 밖의 변경은 조용히 되돌리지 않고 예외를 냅니다** — 아무 일도
  안 한 쓰기는 성공처럼 보이고, caller는 행이 말하지 않는 것을 말한다고 믿은 채
  계속 갑니다.
- **delivery는 Restrict가 아니라 SetNull입니다.** delivery는 자기 보존 주기에
  따라 지워지고 **판정이 그보다 오래 남습니다.** 메일을 잃는 것이 그것을 허용한
  이유까지 가져가서는 안 됩니다.
- **`sealedAt` 전에는 provider에 넘길 수 없습니다.** CHECK가 강제합니다 —
  evidence가 닫히기 전에 나간 메일은 나중에 근거가 붙을 수 있고, 그것은 고칠 수
  있는 승인과 같은 결함입니다.

**`EmailPermissionDecisionEvidence`** — 판정이 딛고 선 사건
```
id
decisionId       -> EmailPermissionDecision (Cascade)
eventId?         -> EmailPermissionEvent (Restrict)
consentRecordId? -> ConsentRecord (Restrict)
authority        String
@@unique([decisionId, authority, eventId])
@@unique([decisionId, authority, consentRecordId])
```
- 판정 안의 id 배열이 아니라 join 표입니다. 그래야 DB가 **판정이 인용한 행을
  잃지 않고**, "이 판정은 무엇에 근거했나"가 파싱이 아니라 질의가 됩니다.
  한 사건이 두 authority를 받칠 수 있습니다.
- **출처는 둘이고 한 행에 정확히 하나입니다.** 동의는 `ConsentRecord` 하나가
  말하므로 express-consent 판정은 그 장부를 **직접** 인용할 수 있어야 하고, 둘
  다 가리키는 행은 한 사실이 두 장부에 있는 것이라 이 세 층 구조가 막으려는
  바로 그것입니다. 둘 다 비면 근거 없는 주장입니다. CHECK가 양쪽을 막습니다.
- **evidence는 판정과 함께 닫힙니다.** 판정과 그것이 딛고 선 행을 한
  transaction에서 쓰고 `sealedAt`을 찍으면, 이후 evidence는 더해지지 않습니다.
  없으면 판정이 **사후에 근거를 얻을 수** 있습니다. 여기에도 cohort와 같은
  constraint trigger를 걸어 CTE 한 statement가 봉인과 insert를 함께 하는 경우를
  막습니다.

### 10.3 발송 내용의 audit snapshot

**v1의 재현 모델은 성립하지 않았습니다.** 템플릿 버전 + 정책 버전 + 본문 해시만
가지고는 그날의 메일을 재구성할 수 없습니다. 렌더러가 결정적이어도 **입력이
사라지기 때문**입니다 — 사용자 이름이 바뀌고, 플랜이 바뀌고, 금액은 애초에 그
시점의 값입니다. 소스 행을 다시 읽는 방식(`NotificationDeliveries`의 현행 방식)은
"최신 상태로 렌더된 무언가"를 만들 뿐이고, 그것은 발송된 것과 다릅니다.

**재현 가능 창과 검증 전용 창을 나눕니다.**

| | 재현 가능 창 | 검증 전용 창 |
|---|---|---|
| 보유 | `renderDataSnapshot` + `templateVersionId` + `policyVersionId` + `renderedHash` | `renderedHash` + 버전 참조만 |
| 할 수 있는 것 | **본문 재구성** + 해시 대조 | "이 해시의 무언가를 보냈다"는 사실 확인 |
| 기간 | 분류별(아래) | 그 이후 `EmailDelivery` 보관 기간까지 |

**`renderDataSnapshot` 규칙:**

1. **최소화.** 템플릿 버전이 실제로 참조하는 변수만 담습니다. 소스 행 전체를
   덤프하지 않습니다. 어떤 변수를 쓰는지는 `TemplateVersion`에서 정적으로
   추출할 수 있으므로, 스냅샷 스키마를 템플릿 버전이 정의합니다.
2. **암호화.** 애플리케이션 수준 봉투 암호화. 키는 발송 인프라와 분리 보관.
3. **보관 기간:** transactional/service **90일**, marketing **90일**,
   **legal은 완성 본문과 함께 7년**(잠정, 21절 Q6). 기간이 지나면
   `snapshotPurgedAt`을 찍고 값을 `NULL`로 만듭니다. 행은 남습니다.
4. **개인정보로 취급.** 데이터 주체 접근·삭제 요청의 대상이며,
   `AccountDataExportRequest` 처리에 포함됩니다. 삭제 요청 시 스냅샷은 지우되
   `renderedHash`와 발송 사실은 남깁니다(법적 통지 증명).
5. **금지 항목:** 인증 코드, 매직링크 토큰, unsubscribe 토큰의 원문.
   이들은 스냅샷에 들어가면 저장된 자격증명이 됩니다. 재현 시 자리표시자로
   대체하고, 해시 대조는 자리표시자 기준으로 합니다.
6. **`renderedHash`는 키를 준 HMAC입니다.** 자격증명이 담긴 본문의 단순 해시는
   해시 자체가 공격 표면입니다 — 6자리 코드는 10^6 공간이라 DB 덤프만 있으면
   역산됩니다. 저장소의 `lib/emailLogin.ts:59`가 이미
   `createHmac("sha256", secret())`을 쓰고 있으므로 같은 패턴을 따릅니다.
   전 분류에 일괄 적용합니다 — "자격증명이 든 메일에만"으로 두면 분류가
   틀리는 날 조용히 평문 해시가 남습니다. 9.4a-4 참조.
7. **키에는 버전이 있고, 검증 키는 기록보다 오래 살아야 합니다 (v4 추가).**
   HMAC으로 바꾸는 순간 해시는 **키가 있어야만 검증 가능한 값**이 됩니다.
   키를 잃으면 감사 기록 전체가 대조 불가능한 문자열이 되고, 그것은 해시를
   두지 않은 것과 같습니다.

   ```
   EmailDelivery.renderedHashKeyVersion  String   // "v1", "v2", ...
   ```

   | 항목 | 규칙 |
   |---|---|
   | 키 보관 | **`NEXTAUTH_SECRET`과 분리된 전용 키.** 인증 비밀을 회전하는 이유와 감사 키를 회전하는 이유가 다릅니다 |
   | 회전 | 새 버전을 **추가**할 뿐 이전 버전을 폐기하지 않습니다. 신규 발송만 최신 버전으로 계산 |
   | 소급 재계산 | **하지 않습니다.** `renderedHash`는 불변 감사 기록이고, 재계산하면 그 시점의 본문이 아니라 지금의 렌더러가 만든 것을 증명하게 됩니다 |
   | **검증 키 보관 기간** | 해당 분류의 `EmailDelivery` 보관 기간 **이상**. 즉 **legal 7년**(13.2)이 하한이며, 그 기간 안에 쓰인 모든 키 버전을 보관합니다 |
   | 키 분실 | 해당 버전으로 계산된 기록은 **검증 불가**로 표시하고 그렇게 보고합니다. 조용히 재계산해 메우지 않습니다 |
   | 키 저장소 | 애플리케이션 환경변수 하나에 7년치를 쌓지 않습니다. 버전 -> 키 매핑을 비밀 관리 저장소에 두고 앱은 필요한 버전만 조회합니다 |

   **legal 분류가 이 요구의 근거입니다.** 13.2에서 legal 기록을 7년 보관하기로
   했으므로, 7년 뒤에도 "이 통지를 이 내용으로 보냈다"를 증명하려면 그때
   그 키가 살아 있어야 합니다. 이것은 운영 항목이지 코드 항목이 아니며,
   **키 보관 기간을 정하지 않은 채 HMAC으로 전환하면 감사 능력을 조용히
   잃습니다.**

8. **키가 없으면 배포는 ready가 아닙니다 (v5 추가).** 규칙 2의 봉투 암호화는
   `EMAIL_SNAPSHOT_KEYS`(그리고 회전 중에는 `EMAIL_SNAPSHOT_KEY_VERSION`)로
   구성합니다. **키가 없으면 standard lane의 enqueue가 예외를 던지고**,
   그 호출부 넷 — 환영 메일, 구독 시작 메일, 계정 삭제 예약 메일, 복구 메일 —
   은 사용자의 본 작업이 성공하도록 그 예외를 모두 삼킵니다. 사용자에게 옳은
   동작이지만, 결과는 **화면에 아무 표시 없이 메일이 사라지고 로그 한 줄만
   남는 것**입니다. 이 lane에는 feature flag가 없으므로 "flag는 꺼져 있고 키는
   없는" 중간 상태가 존재하지 않습니다.

   그래서 `/api/ready`가 `emailSnapshotKeyring`을 검사하고, 아래 상태에서
   **거부**합니다. 판정은 `snapshotKeyringProblems()`
   (`lib/emailSnapshotCrypto.ts`) 한 곳에 있고 `readSnapshotKeyring()`과 같은
   parser를 씁니다 — 검사와 실제 사용이 서로 다른 규칙을 갖는 것이 이 검사가
   막으려는 실패입니다.

   | 코드 | 상태 | 등급 |
   |---|---|---|
   | `SNAPSHOT_KEYS_MISSING` | 변수 없음 또는 공백 | error |
   | `SNAPSHOT_KEYS_UNPARSEABLE` | 설정돼 있으나 `version:secret` 쌍을 하나도 읽을 수 없음 | error |
   | `SNAPSHOT_ACTIVE_VERSION_UNKNOWN` | `EMAIL_SNAPSHOT_KEY_VERSION`이 keyring에 없는 버전을 가리킴 | error |
   | `SNAPSHOT_ACTIVE_VERSION_UNPINNED` | 키가 둘 이상인데 활성 버전이 고정되지 않음 | warning |

   **환경변수를 먼저 배포하고 코드를 나중에** 배포합니다. 이 검사는 그 순서를
   강제하는 장치이지 순서를 대신해 주는 것이 아닙니다.

   **오류 메시지는 환경변수 값을 되돌려 적지 않습니다.** keyring 오설정은
   대개 값을 엉뚱한 변수에 붙여 넣어 생기고, 여기서 엉뚱한 변수에 담기는 것은
   키 자체입니다. 메시지와 구조화 로그에는 **개수만** 남깁니다.

   값을 만들고 넣고 회전하는 절차는 `docs/ops/email-snapshot-keyring.md`.

**legal 분류는 그 위에 완성 본문도 보관합니다.** 재구성이 아니라 원본이
필요하고, 건수가 적습니다.

### 10.4 User/UserSettings 변경

```
UserSettings:
  + country            String?   // 사용자가 직접 신고. 6.1의 3순위
  + countrySource      String?   // "self_declared" | "billing" | "inferred"
  + countryUpdatedAt   DateTime?
```
- `timeZone`이 이미 `timeZoneInitializedAt`/`timeZoneChangedAt`를 갖고 있으므로
  **같은 관례를 따릅니다.**
- `User.email` 변경 경로는 현재 없어 보입니다(next-auth OAuth + email login).
  이메일 변경 기능이 생기면 13.4를 반드시 구현해야 합니다.

---

## 11. Preference center 및 사용자 UX

### 11.1 배치

`docs/ui-contracts/settings-navigation.md` 계약을 따릅니다.

- Settings의 **`settingsNav.dataAndPersonalization` 그룹에 행 하나** 추가:
  "이메일 알림" -> `/settings/notifications` 상세 페이지.
- 상세 페이지 상단은 `settingsSectionHref()`로 settings에 복귀. `router.back()` 금지.
- 행 하나 = 링크 하나, 명시적 접근 가능 이름(제목 + 동작), 설명/상태는
  `aria-describedby`, 복귀 시 스크롤/포커스 복원.
- **기존 "가져오기"·"메모리" 행과 병합하지 않습니다.** 별개 기능입니다.

### 11.2 화면 구성

```
이메일 알림                                   받는 주소: u***@example.com [변경]

  거주 국가                         [ 국가 선택 v ] [국가 확인]
  > 국가별 광고 표시·발신자 정보·수신거부 규칙에만 사용합니다.

  [!] 국가를 확인해 주세요                                   (필요할 때만)
      결제 국가(KR)와 이전 확인 국가(SG)가 다릅니다.

  유용한 새 기능을 놓치지 마세요                  (제품 업데이트 OFF일 때)
    중요한 새 기능과 활용 팁을 가끔 알려드립니다.
    선택 사항 · 언제든 해제                  [ 제품 업데이트 받기 ]

  보안 및 계정                                          [항상 켜짐]
    로그인 코드, 비밀번호 변경, 보안 경고
    > 이 알림은 계정 보호를 위해 꺼둘 수 없습니다.

  결제                                                  [항상 켜짐]
    영수증, 결제 실패, 구독 변경
    > 계약 이행을 위해 꺼둘 수 없습니다.

  서비스 상태                                           [ ON  ]
    장애, 예정된 점검
    > 보안 사고 통지는 이 설정과 무관하게 발송됩니다.

  제품 업데이트                                         [ OFF ]
    새 기능과 개선 사항

  뉴스레터                                              [ OFF ]
    Tomverse 소식과 활용법

  프로모션                                              [ OFF ]
    할인과 이벤트 안내
    > 동의일: 2026-08-21 | 재확인 예정: 2028-08-21     (동의한 경우에만)

  [ 모든 마케팅 수신 거부 ]                         (하나라도 ON일 때)

  발송 이력 보기 >
```

**설계 판단:**
- 잠긴 항목을 **숨기지 않고 잠긴 상태로 보여줍니다.** 사용자는 자기가 왜 메일을
  받는지 알 권리가 있고, "설정에 없는데 메일이 온다"가 스팸 신고의 주된 이유입니다.
- **재확인 예정일을 노출**합니다(C7). 한국 규정을 UI가 그대로 설명합니다.
- "모든 마케팅 수신 거부"를 별도 버튼으로 둡니다 — 항목별로 5번 누르게 하는 것은
  호주의 "추가 단계 요구 금지" 정신과 어긋납니다.
- **발송 이력**: 사용자가 자기에게 간 메일 목록(제목, 시각, 상태)을 볼 수 있게
  합니다. GDPR 접근권 대응이자 신뢰 장치입니다.
- **국가 확인 배너는 필요할 때만 뜹니다**(6.3). 고신뢰 신호가 충돌하거나 marketing
  opt-in을 하려는데 관할권이 확정되지 않은 경우입니다. 평상시에는 하단에 현재
  국가와 그 출처만 조용히 표시합니다.
- **marketing opt-in 시 국가는 필수 입력입니다**(6.3 규칙 2). 국가를 고르지 않거나
  검토된 profile이 없는 국가를 고르면 서버가 프로모션·뉴스레터·제품 업데이트를
  켜지 않습니다. UI와 API 모두 같은 규칙을 적용하며, 국가 자기신고와 동의 기록을
  같은 transaction에 저장합니다. 이것이 "관할권 불명이면 marketing 보류"를
  사용자가 마주치지 않게 하는 장치입니다.
- 국가는 **자기신고 값**이며 IP로 덮어쓰지 않습니다. 결제 국가와 다르면 6.3의
  충돌 처리로 들어갑니다. 사용자가 그 청구 신호 이후 거주 국가를 다시 확인하면
  최신 자기신고가 충돌의 답이 됩니다.
- opt-in CTA는 하나의 목적(`product_updates`)만 켭니다. 뉴스레터와 프로모션은
  별도 switch로 남아 동의가 묶이지 않으며, 어느 항목도 미리 선택하지 않습니다.

### 11.3 로그인 없는 수신 거부

**호주 규정상 필수입니다**(계정 로그인/생성 요구 금지).

```
GET  /unsubscribe?t=<token>     -> 확인 화면 (즉시 처리 + 되돌리기 제공)
POST /api/unsubscribe            -> One-Click (RFC 8058)
```

- **`GET`만으로 상태를 바꾸지 않습니다** — 메일 클라이언트의 링크 프리페치가
  의도치 않은 수신 거부를 일으킵니다. 대신:
  - `List-Unsubscribe-Post` One-Click 요청(`POST`)은 **즉시 처리**.
  - 사람이 링크를 클릭한 `GET`은 확인 화면을 보여주고 **한 번의 클릭으로 완료**.
    "1페이지 방문 + 1클릭"은 CAN-SPAM과 호주 요건을 모두 만족합니다.
- 확인 화면에서 **목적별 세분 선택**도 제공하되, 기본 동작은 "이 메일이 온 목적을
  끈다"입니다.
- 처리 후 "되돌리기" 링크를 30분간 제공(오클릭 구제). **재구독을 유도하는 마케팅
  문구는 넣지 않습니다.**
- **rate limit은 유효하지 않은 요청에만 출처 기준으로 겁니다(v15).** token을 먼저
  열고(로컬 복호화, DB 없음), 실패한 요청만 출처당 20회/분·200회/일을 씁니다. 유효한
  token은 끄기만 할 수 있으므로 출처로 막지 않고, subject·purpose 단위
  30회/분·300회/일로만 묶습니다. 한 NAT나 메일 사업자 뒤의 수신자들이 서로를 막으면
  안 됩니다.

### 11.4 unsubscribe token 보안

| 요구 | 설계 |
|---|---|
| 위조 불가 | HMAC-SHA256, 서버 전용 secret. JWT 미사용(라이브러리 취약점 표면 축소) |
| 열거 불가 | payload에 `userId` 대신 **불투명 식별자**. 이메일 주소 평문 금지 |
| 범위 제한 | `{ subjectId, purpose, deliveryId, version }`만 서명. **다른 사용자 설정 변경 불가** |
| 만료 | **만료하지 않음.** CAN-SPAM은 최소 30일 동작을 요구하고, 오래된 메일에서 눌러도 동작해야 합니다. 대신 secret 회전 시 이전 버전 검증을 1년간 유지 |
| key 보존 | **v15.** 발송마다 `EmailDelivery.unsubscribeKeyVersion`을 남기고, version마다 아무것도 끄지 않는 canary token을 저장합니다. readiness가 canary를 복호화해 **1년 안에 쓴 version이 빠졌거나 secret이 바뀌거나 canary가 없으면** 거부합니다. 회전은 version 이름을 새로 추가하는 방식만 안전합니다 |
| 재사용 | 멱등. 이미 거부 상태면 같은 결과 |
| 로그 유출 | **token은 URL 쿼리에 남습니다.** 접근 로그·Sentry·Referer에서 마스킹 필수 |
| 권한 상승 불가 | token으로는 **끄기만** 가능. 켜기는 로그인 필요 |

**"끄기만 가능"이 핵심입니다.** token이 유출돼도 최악의 결과가 "메일이 덜 온다"에
머물러야 합니다.

### 11.5 접근성과 plain-text

- 모든 메일에 **plain-text 대체본**. 현재 코드가 이미 `text`를 항상 보냅니다.
- 이미지에 대체 텍스트, 색상만으로 정보 전달 금지, 링크 텍스트는 목적을 서술
  ("여기를 클릭" 금지).
- 본문 최소 14px, 모바일 입력은 16px — 타이포그래피 계약과 정합.
- **RTL**: 지금 구현하지 않되, 렌더러가 `dir`과 논리 속성(`margin-inline-start`)을
  받을 수 있게 설계만 해 둡니다. 이메일 클라이언트의 CSS 지원 한계상 테이블
  레이아웃 방향 전환이 필요하므로, 실제 지원은 별도 작업입니다.

---

## 12. 관리자 발송 및 승인 UX

### 12.1 배치

`docs/ui-contracts/admin-console-ia.md` 계약 준수:
- `lib/adminNavigation.ts` + `components/admin/adminNavigationIcons.ts` + 실제 route
  세그먼트 **세 곳 동시 등록**. catch-all 금지.
- 섹션은 `?tab=`으로. 탭은 `<Link>`, 서버 컴포넌트가 `searchParams`를 읽습니다.
- 배지는 **작업이 있을 때만**: `abandoned` legal 발송 수, 승인 대기 캠페인 수.

제안 위치: `/admin/messaging` (탭: `발송함` / `캠페인` / `템플릿` / `억제 목록` / `관할권 정책`)

### 12.2 발송 플로우 (오분류를 구조로 막기)

```
1. 분류 선택 (가장 먼저, 되돌릴 수 없음)
   ( ) transactional   ( ) service   ( ) legal   ( ) marketing

   -> 선택 즉시 화면 전체가 바뀝니다:
      marketing:  수신자 = (수신자 authority 통과 AND 호주 발신자 authority 통과)
                  OR 유효한 override. 그리고 blockers가 비어 있어야 합니다.
                  override는 authority를 통과시키지 않습니다 — 판정에는
                  legalAllowed: false가 그대로 남습니다(5.1.1, 초안 7.6).
                  unsubscribe 강제. 승인 필수.
      legal:      수신자 = 전원(hard bounce 제외). unsubscribe 없음. 승인 필수.
      service:    수신자 = service_status ON. 승인 필요(단일 승인).

2. 템플릿 버전 선택 (published만)

3. 수신자 미리보기
   전체 12,431명
     - opt-in           1,204
     - suppressed          88   (bounce 12 / complaint 9 / unsubscribe 67)
     - 동의 만료           31   <- C7
     - quiet hours 대기    140  <- E5
   => 실제 발송 대상 1,173명

4. 관할권별 미리보기 (필수 단계)
   [KR/ko] [KR/en] [US/en] [AU/en] [DE/de] [ZZ/en] ...
   -> 각 조합의 실제 렌더 결과. 제목 접두어와 footer가 눈에 보여야 함.

5. 테스트 발송 (자신 + 지정 수신자 최대 5명)

6. dry-run (실제 발송 없이 EmailDelivery를 "skipped:dry_run"으로 생성)

7. 승인 요청 -> AdminActionApproval (payloadHash)

8. 승인자가 4번 미리보기를 다시 보고 승인

9. 발송 (속도 제한 적용, 진행 상황 실시간)
```

**분류를 맨 처음 고르게 하고 되돌릴 수 없게 하는 것**이 이 화면의 핵심입니다.
마지막에 고르게 하면 "이미 다 썼는데 marketing이면 수신자가 1,173명뿐이네"라는
상황에서 legal로 바꾸고 싶어집니다. 3.2의 #9가 말한 바로 그 실패입니다.

### 12.3 승인 규칙

기존 `AdminActionApproval`을 재사용합니다(`payloadHash`, `expiresAt`, `consumedAt`).

| 조건 | 승인 |
|---|---|
| 테스트 발송 (5명 이하, 지정 주소) | 불요 |
| transactional (시스템 트리거) | 불요 |
| service, 1,000명 미만 | 단일 승인 |
| service, 1,000명 이상 | **이중 승인** |
| marketing (전량) | **이중 승인** |
| legal (전량) | **이중 승인** |
| 관할권 정책(`EmailPolicyVersion`) 활성화 | **이중 승인** |
| 억제 목록에서 주소 제거 | **이중 승인 + 사유 필수** |

- `payloadHash`가 승인 후 **내용 변경을 막습니다** — 이미 있는 메커니즘입니다.
- **1인 조직 예외:** `shared-packages.md`의 `soleApproverAllowed` 선례를 따릅니다.
  담당자가 한 명이면 이중 승인이 충족 불가능하고, 그러면 모든 발송이 영구 차단
  됩니다. registry에 명시적으로 기록된 허용으로 다루고, 두 번째 담당자가 생기면
  플래그 한 줄로 되돌립니다.
- **구현(2026-09-15):** 위 표의 이중 승인 전부 — 캠페인 승인, 관할권 정책 활성화,
  억제 목록 제거 — 는 권한 있는 관리자가 한 명뿐일 때 그 관리자가 혼자
  실행하고 감사 로그가 두 번째 검토자를 대신합니다. 캠페인 승인만 읽은 카피의
  digest에 결속됩니다. 두 번째 관리자가 설정되면 다음 요청부터 이중 승인으로
  돌아갑니다: docs/policy/admin-sole-approver.md.

### 12.4 억제 목록 관리

- 조회, 사유, 출처, 시각 표시.
- **제거는 이중 승인 + 사유 필수.** complaint 제거는 "사용자가 직접 재구독을
  요청함"이라는 증거 없이는 금지 — 스팸 신고자에게 다시 보내는 것이 계정 차단으로
  가는 가장 빠른 길입니다.
- CSV 내보내기는 있고, **CSV 가져오기는 없습니다**(대량 오염 방지).

### 12.5 관할권 정책 편집

- `EmailPolicyVersion`을 **draft로 만들고** profile들을 편집한 뒤, 미리보기로
  각 국가 footer를 확인하고, **이중 승인 후 활성화**합니다.
- 활성화는 원자적: 새 버전이 활성화되면 이전 버전은 `superseded`. 진행 중인
  `EmailDelivery`는 **자기가 붙잡은 `policyVersionId`를 계속 사용**합니다
  (렌더 결정성 유지 -> idempotency key 유효).
- 편집 화면에 **각 필드의 근거 출처와 확인일**(`notes`)을 함께 표시합니다.
  이 문서 4.3의 내용이 그대로 들어갑니다.

### 12.6 rate limit

- 관리자 발송 API: `consumeApiRateLimit()` 재사용.
- 캠페인 발송 자체: 초당 통수 상한(제공자 한도 이하), 그리고 **quiet hours 준수**로
  자동 지연.
- 테스트 발송: 관리자당 분당 5회 / 일 30회 (현행 `admin-test-email` 선례와 동일).

---

## 13. 보안, 개인정보, 감사 설계

### 13.1 개인정보 최소 수집

| 데이터 | 처리 |
|---|---|
| 이메일 주소 | 저장 필요. `EmailDelivery`에 발송 시점 스냅샷 |
| IP (동의 증거) | **원시 저장 금지.** salt+hash. `ConsentRecord.ipHash` |
| User-Agent | 해시 |
| 렌더된 본문 | **저장 안 함**(legal 제외). `renderedHash`만 |
| open/click | **수집 안 함**(8.4) |
| 제공자 웹훅 원본 | `ProviderWebhookEvent.payload`에 보존하되 **보관 기간 제한** |

### 13.2 보관과 삭제

| 데이터 | 보관 | 근거 |
|---|---|---|
| `ConsentRecord` | **동의 철회 후 최소 3년** (잠정) | 입증책임(CASL/호주). **정확한 기간은 21절 Q6** |
| `SuppressionCause` (complaint/unsubscribe) | **영구** | 삭제하면 다시 보내게 됨. GDPR 제17조(3)(b) 법적 의무 이행 근거. 해제된 원인도 지우지 않습니다 — 해제는 `releasedAt`이고, "언제 풀렸나"에 답할 수 있는 것이 그 행뿐입니다 |
| `EmailDelivery` | 13개월 | 분쟁 대응 + deliverability 분석 |
| `EmailDelivery` (legal 분류, 본문 포함) | **7년** (잠정) | 법정 통지 증명. 21절 Q6 |
| `ProviderWebhookEvent` | 90일 | replay 방지에 필요한 기간 + 여유 |
| `EmailEvent` | 13개월 | |

- 기존 `AdminRetentionRun` 배치에 규칙을 추가합니다.
- **계정 삭제와의 상호작용:** 사용자 계정을 지워도 `SuppressionCause`는
  **주소 기준으로 남습니다.** 이것은 GDPR 삭제권의 예외(법적 의무 준수)에
  해당한다고 보지만, **21절 Q6에서 확인이 필요합니다.** 개인정보처리방침에
  명시해야 합니다.

### 13.3 suppression과 transactional의 충돌

**가장 어려운 설계 지점입니다.**

**v1은 complaint를 하나로 뭉뚱그렸습니다.** 어느 스트림에서 신고가 들어왔는지에
따라 의미가 전혀 다릅니다. 그래서 `SuppressionCause`에 `sourceStream`,
`sourceDomain`, `sourceClassification`, `sourceMessageId`를 기록하고(10.2)
아래 표는 그것을 읽습니다.

| 억제 사유 | transactional | legal | service | marketing |
|---|---|---|---|---|
| hard bounce | **차단**(주소가 없음) | **차단** + 대체 채널 | 차단 | 차단 |
| complaint — **marketing 스트림 발** | **발송** | 발송 | 차단 | 차단 |
| complaint — **transactional 스트림 발** | **발송하되 incident** | 발송 | 차단 | 차단 |
| complaint — **출처 불명** | **발송하되 incident** | 발송 | 차단 | 차단 |
| unsubscribe | 발송 | 발송 | 목적별로 판단 | 차단 |
| soft bounce (일시) | 재시도 | 재시도 | 재시도 | 차단 |

**marketing 스트림 complaint에도 transactional을 보내는 이유:** 사용자가 프로모션을
스팸 신고했다고 로그인 코드를 막으면 계정에서 잠깁니다. 법적으로도 transactional은
동의 대상이 아닙니다.

**transactional 스트림 complaint는 다른 사실입니다.** 사용자가 로그인 코드나
영수증을 스팸으로 신고했다면 그것은 (a) 계정 탈취 시도의 징후이거나, (b) 우리가
사용자가 기대하지 않은 메일을 transactional로 분류해 보내고 있다는 뜻입니다.
둘 다 **사람이 봐야 하는 사건**이므로 발송은 계속하되 incident를 올립니다.
발송 자체를 막지 않는 이유는 (a)의 경우 피해자가 보안 알림을 받아야 하기
때문입니다.

**출처 불명**은 마이그레이션 이전 데이터이거나 제공자가 원본 메시지를 특정하지
못한 경우입니다. transactional 스트림 발과 같이 보수적으로 다룹니다.

**위 표는 우리 gating 계층의 정책이며, 제공자가 그것을 뒤집을 수 있습니다
(v3 정정).**

5.3.1에서 확인했듯 Resend의 suppression은 **team(계정) 전체**에 적용됩니다.
따라서 "marketing 스트림 complaint 후에도 transactional은 발송"이라는 위 표의
2행은 **marketing과 transactional이 같은 Resend 계정에 있는 동안 실행되지
않습니다.** 우리는 보내기로 결정하고, Resend가 드롭합니다.

**그래서 정책이 성립하려면 셋 중 하나가 필요합니다.**

| 선택 | 위 표가 성립하는가 | 대가 |
|---|---|---|
| **MVP: marketing을 아예 보내지 않음** | 성립(공허하게) — marketing complaint 자체가 발생하지 않음 | 없음. **MVP의 현재 상태** |
| marketing을 **별도 계정/region 또는 별도 provider**로 분리 | **성립** | 계정·도메인 운영 이중화, warm-up 별도 |
| 한 계정 유지 | **성립하지 않음** | 위 표 2행을 "차단"으로 바꾸고, **이메일 외 계정 복구 수단을 필수화**해야 함 |

**한 계정을 유지하기로 한다면 위 표는 이렇게 바뀝니다:**

- complaint(출처 불문) -> transactional도 **사실상 차단됨**(우리가 아니라 Resend가).
- 우리 gating은 여전히 "발송"으로 판정하되, **발송 후 도달하지 않는다는 것을
  탐지**해야 합니다: 수락 후 delivered 이벤트가 오지 않거나 제공자가 suppressed
  계열 이벤트를 주면 incident.
- 해당 사용자는 **이메일로 로그인할 수 없는 상태**이므로, OAuth 또는 지원 경로로
  안내해야 합니다. 이것은 도달률 문제가 아니라 **계정 접근 문제**입니다.
- Resend suppression에서 주소를 빼는 것은 12.4의 이중 승인 대상이며, complaint
  제거는 "사용자가 직접 재구독/재수신을 요청했다"는 증거가 있을 때만 합니다.

**나머지 층의 분리 효과 (v2에서 정리한 것, 유효):**

1. **도메인 평판은 실제로 분리됩니다.** marketing 도메인의 complaint가 transactional
   도메인의 평판 신호로 직접 합산되지 않습니다.
2. **IP 평판은 분리되지 않습니다.** 전용 IP를 쓰지 않으므로 두 스트림이 같은 공유
   IP 풀을 쓸 수 있습니다.
3. **제공자 계정 수준의 억제와 제재는 분리되지 않습니다** — 이제 추정이 아니라
   확인된 사실입니다(5.3.1).
4. **우리 `SuppressionCause`가 gating 판정의 유일한 근거**이고, 제공자 억제는
   우리가 통제하지 못하는 **상위 필터**입니다. 2차 방어선이라는 v2의 표현은
   부정확했습니다 — 제공자 억제는 우리 뒤가 아니라 **우리 앞**에 있습니다.
5. 같은 주소에서 transactional complaint가 반복되면 **critical incident**.

### 13.4 이메일 주소 변경 시 처리

현재 저장소에 이메일 변경 경로가 보이지 않습니다. **생기면 반드시 다음을
구현해야 합니다.**

1. 새 주소 **검증 완료 전까지** 어떤 것도 옮기지 않습니다.
2. **동의는 자동으로 이전되지 않습니다.** 관할권에 따라 동의는 특정 주소에
   결부되며, 특히 주소가 다른 사람에게 넘어간 경우(회사 이메일 등) 새 사람에게
   동의 없이 마케팅을 보내게 됩니다.
   -> **권고: marketing 동의는 주소 변경 시 초기화하고 재동의를 요청합니다.**
   transactional/legal은 새 주소로 계속됩니다.
3. **suppression은 이전하지 않습니다**(주소 기준이므로). 옛 주소의 억제는 옛
   주소에 남습니다.
4. 이전 주소로 **변경 사실을 통지**합니다(계정 탈취 탐지).
5. `ConsentRecord`에 `emailAddress` 스냅샷이 있으므로 이력은 보존됩니다.

### 13.5 웹훅 보안

- Svix 서명 검증 필수, raw body 사용.
- `svix-id` 기반 replay 방지(`ProviderWebhookEvent` unique).
- 타임스탬프 허용 창(예: 5분) 확인.
- 검증 실패 시 **본문을 로그에 남기지 않습니다.**
- 엔드포인트에 rate limit.
- **`StripeWebhookEventLog` 선례를 그대로 따릅니다.**

### 13.6 SSRF / 주입 방지

- 템플릿에 들어가는 모든 사용자 데이터는 HTML 이스케이프. 기존 코드가 이미
  `escapeHtml`을 쓰고 있으나 **모듈마다 재정의**되어 있습니다 -> 하나로 통합.
- 템플릿에 임의 URL을 넣을 수 있게 하지 않습니다(관리자 입력 포함). 링크는
  허용 목록 기반.
- unsubscribe token은 URL 로그에서 마스킹.
- 관리자 발송 미리보기가 **실제 사용자 데이터를 렌더**하므로, 미리보기 접근에도
  권한 검사와 감사 로그가 필요합니다.

### 13.7 감사

모든 다음 행위를 `AdminAuditLog`에:
- 캠페인 생성/승인/발송/취소
- 템플릿 버전 게시/폐기
- 억제 항목 추가/제거(제거는 사유 포함)
- `EmailPolicyVersion` 생성/활성화
- 테스트 발송
- 사용자 preference의 **관리자에 의한** 변경

#### 13.7.1 지금 무엇이 기록되고, 무엇이 기록할 행위가 없는가

이 목록은 **관리자 행위**의 목록입니다. `AdminAuditLog`의 모든 행에는 행위자가
있으므로, 관리자가 하지 않는 일은 이 표에 넣을 수 없습니다. 여섯 항목의 현재
상태를 적어 둡니다 — "M14 완료"가 "여섯 개 모두 기록 중"으로 읽히지 않도록.

| 항목 | 상태 | action |
|---|---|---|
| `EmailPolicyVersion` 생성/활성화 | 기록됨 | `email_policy.draft_created`, `email_policy.activated` |
| 테스트 발송 | 기록됨 | `app/api/admin/test-email` |
| 억제 항목 추가/제거 | 기록됨 (2026-08-21) | `email_suppression.added`, `email_suppression.removed` |
| 캠페인 생성/승인/발송/취소 | **행위 없음** | 캠페인 기능이 없습니다(15.2, `feature.emailCampaignsEnabled`) |
| 템플릿 버전 게시/폐기 | **관리자 행위 아님** | 발송 경로가 content hash로 자동 게시합니다(`lib/emailTemplateRegistry.ts`). 행위자가 없으므로 `AdminAuditLog`가 아니라 행 자체(`TemplateVersion.publishedAt`)가 기록입니다 |
| 사용자 preference의 관리자 변경 | **경로 없음** | 관리자가 남의 preference를 바꾸는 API가 없습니다. 생기면 그때 기록합니다 |

**억제 제거의 사유는 세 층입니다**(`app/api/admin/email-suppressions`). 추가는
mail을 멈추고 제거는 mail을 다시 시작시키므로 비대칭이 요점입니다.

- `privacy_request`는 **거절**합니다. 법적 권리 행사의 기록이고, 그것을 해제할
  자격이 있는 절차는 그것을 만든 privacy 절차이지 운영 화면의 버튼이 아닙니다.
- `hard_bounce`·`complaint`는 **2인 승인**이 필요합니다(1인 조직에서는 감사된
  단독 실행, 12.3). 13.3이 영구로 부르는
  항목이고, complaint는 수신자가 발송 도메인을 평가하는 지표이며(14.5) 도메인
  평판은 이 시스템에서 가장 늦게 회복되는 부분입니다.
- 나머지는 **내용 있는 사유**와 감사 기록입니다. `suppressionRemovalProblem()`이
  길이와 상투어를 함께 거절합니다 — 필수 항목에 "test"라고 답하면 그 필수 항목은
  무력화된 것입니다.

---

## 14. Deliverability 운영 계획

### 14.1 도메인과 DNS

| 용도 | 도메인 | 비고 |
|---|---|---|
| transactional | `mail.tomverse.app` | 현행 `hello@tomverse.app`에서 이전 |
| marketing | `news.tomverse.app` | 신규 |
| 운영자 내부 알림 | transactional 재사용 | 외부 발송 아님 |

**도메인은 둘이고 발신자는 여섯입니다.** 이 표는 어느 도메인이 평판을 지느냐를
정하고, 수신자가 보는 발신자는 §14.1a의 `SenderRole`이 정합니다. 두 축은
직교하며 어느 것도 다른 하나를 대체하지 않습니다.

각 도메인에:
- **SPF**: 제공자 include만. **10 DNS lookup 한도**에 유의.
- **DKIM**: 제공자 발급 키. 2048비트 권장.
- **DMARC**: `p=none`으로 시작 -> 리포트 수집 -> `p=quarantine` -> `p=reject`.
  **루트 도메인(`tomverse.app`)에도 DMARC를 두고 서브도메인 정책(`sp=`)을 명시.**
- **Return-Path(bounce 도메인)**: 제공자 관리 도메인이 아니라 **우리 서브도메인으로
  커스텀 설정**해 정렬(alignment)을 맞춥니다.
- **BIMI**: 지금 하지 않습니다(VMC 비용 대비 이점 낮음).

등록 절차와 현재 DNS 상태는 `docs/ops/email-sending-domains.md`에 있습니다.
현황 확인은 `npm run report:email-domains`와 Admin Console의 Email policy →
Sending domains입니다. **DMARC는 제공자가 발급하지도 보고하지도 않으므로** 그
어느 쪽도 확인해 주지 않습니다 — zone에서 직접 봅니다.

### 14.1a 발신자 역할 (SenderRole)

**stream과 역할은 다른 축입니다.** stream은 전송·평판·규제 경로이고(§5.3),
역할은 **수신자가 보는 발신자 정체성**입니다. 로그인 코드와 영수증은 같은
도메인·같은 DKIM 키·같은 suppression 목록 위를 지나지만 **같은 사람처럼 보여서는
안 됩니다** — `billing@`을 한 달에 한 번 보는 폴더로 거르는 사람에게도 로그인
코드는 받은편지함에 도착해야 합니다.

정의는 `lib/emailSendingIdentityCore.ts`의 `SENDER_ROLE_SPECS` 한 곳입니다.

| 역할 | stream | From | Reply-To |
|---|---|---|---|
| `general` | transactional | `TRANSACTIONAL_EMAIL_FROM` 값 **그대로** | 있음 |
| `security` | transactional | `Tomverse Security <security@{도메인}>` | 있음 |
| `billing` | transactional | `Tomverse Billing <billing@{도메인}>` | 있음 |
| `support` | transactional | `Tomverse Support <support@{도메인}>` | 있음 |
| `operations` | transactional | `Tomverse Operations <alerts@{도메인}>` | 없음 |
| `marketing` | marketing | `MARKETING_EMAIL_FROM` 값 **그대로** | 없음 |

절대 조건:

- **`{도메인}`은 새 환경변수가 아니라 `TRANSACTIONAL_EMAIL_FROM`에서 파싱한
  인증 도메인입니다.** 역할마다 변수를 두면 cutover가 여섯 중 다섯만 옮길 수
  있게 됩니다 — 2026-08-21에 넷 중 셋이 남았던 것과 같은 실패입니다
  (docs/ops/email-sending-domains.md §1.2).
- **`general`과 `marketing`은 설정값을 그대로 씁니다.** 이 둘은 이미 DNS와
  사용자 필터에 존재하는 주소이고, 부품에서 재조립하면 운영자가 고른 display
  name이 사라지거나 mailbox가 조용히 정규화됩니다.
- **잘못된 stream/role 조합은 fallback하지 않고 거절합니다**
  (`SENDER_ROLE_NOT_ON_STREAM`). 역할은 정확히 하나의 stream에 속하며,
  transactional에 실린 `marketing` 역할은 §5.3이 막으려는 바로 그 상태입니다.
- **모든 실제 발송 API가 `senderRole`을 필수로 받습니다.** 기본값이 없으므로
  나중에 추가되는 발송 경로는 역할을 정하지 않으면 컴파일되지 않습니다.
  `EmailTemplateDefinition.senderRole`이 템플릿마다 역할을 선언하고, queue·
  retry는 저장된 template key(또는 notification `kind`)에서 역할을 다시 읽으므로
  **재시도는 최초 발송과 같은 역할로 나갑니다.**
- **From과 수신 mailbox는 다릅니다.** 역할 주소가 메일을 받는다는 근거는
  저장소 어디에도 없으므로 Reply-To는 `EMAIL_BUSINESS_CONTACT_EMAIL`
  (docs/ops/email-business-identity.md가 "수신자가 이 메일에 관해 연락할 수 있는
  주소"로 정의)로만 향합니다. 값이 없으면 **헤더를 붙이지 않습니다** — 아무도
  읽지 않는 Reply-To는 없는 것보다 나쁩니다. `no-reply@`는 도입하지 않습니다.
- **역할을 우회하는 주소 하드코딩을 정적으로 막습니다.** `hardCodedSenders`는
  From 헤더 모양을, `sendingSubdomainAddresses`는 **발송 서브도메인 위의 모든
  주소**를 잡습니다 — 후자가 역할 우회의 실제 모양입니다(`const ALERTS =
  "alerts@..."`는 `from` 줄에 없어도 동작합니다). 공개 연락처인
  `support@tomverse.app`은 registrable domain에 있으므로 대상이 아닙니다.
  `sendCallsMissingSenderRole`은 역할을 적지 않은 발송 호출을 잡습니다. 셋 다
  `npm run check:sending-identity`가 PR Fast Gate에서 실행합니다.
- **`/api/ready`가 여섯 역할을 모두 확인합니다** — 주소 생성, 인증 도메인 일치,
  local-part 일치, 잘못된 조합의 거절. GitHub Actions는 `/api/ready`를 볼 수
  없으므로 `npm run check:sending-identity -- --env`가 runner의 변수로 같은
  resolver를 돌립니다.
- **구조화 로그에 `stream`과 `senderRole`을 함께 남깁니다.** 도메인 하나에 발신자가
  여섯이면 주소만으로는 "그게 맞는 발신자였나"에 답하지 못합니다.

### 14.1b 템플릿·경로별 역할

| 경로 | 역할 |
|---|---|
| `auth_login_code` | `security` |
| 로그인 방법 추가·제거 안내 | `security` |
| `account_deletion_scheduled` | `security` |
| `account_restored` | `security` |
| `account_welcome` | `general` |
| Admin test email | `general` |
| `billing_welcome` | `billing` |
| 환불 접수·승인·거절 | `billing` |
| `founding_tester_pass_started` · `_reminder` · `_ended` | `billing` |
| `admin_plan_changed` | `billing` |
| `goodwill_credits_granted` | `billing` |
| `plan_change_upgraded` · `plan_change_downgrade_scheduled` | `billing` |
| 피드백 접수·검토·처리 결과(제출자) | `support` |
| 고객지원 접수 알림(운영자) | `operations` |
| `ops_model_lifecycle_daily` | `operations` |
| operational monitoring 알림 | `operations` |
| provider monitoring 알림 | `operations` |
| GitHub Actions 보안 감사 보고서 | `operations` |
| `model_launch` 및 마케팅 캠페인 | `marketing` |

Admin test email이 `general`인 것은 의도입니다: 그 버튼이 확인하는 대상이
`TRANSACTIONAL_EMAIL_FROM`이 설정한 identity이고, 나머지 다섯은 그것에서
도메인을 유도합니다. `operations`로 보낸 시험은 유도된 주소가 동작한다는 것만
증명하고 유도의 출처에 대해서는 아무것도 말하지 않습니다.

### 14.2 대량 발신자 요건

Gmail/Yahoo/Microsoft의 대량 발신자 요건(일 5,000통 이상 기준)은 이미 업계 표준
기준선입니다. 우리가 그 규모가 아니어도 **처음부터 충족하도록** 만듭니다:
- SPF + DKIM + DMARC 정렬
- marketing에 **One-Click unsubscribe**(RFC 8058)
- **스팸 신고율 0.3% 미만 유지**(0.1% 목표)
- 유효한 정방향/역방향 DNS, TLS 전송

### 14.3 전용 IP

- **지금 도입하지 않습니다.** 월 발송량이 적을 때 전용 IP는 warm-up 트래픽이
  부족해 공유 IP보다 나쁩니다.
- 검토 시점: **marketing 단독으로 월 10만 통을 안정적으로 넘길 때.**

### 14.4 목록 위생

- hard bounce -> 즉시 영구 억제.
- soft bounce -> 연속 N회(예: 5회) 후 억제, 카운터는 성공 시 리셋.
- complaint -> 즉시 영구 억제 + 해당 목적 opt-out.
- **비활동 정리:** 12개월간 열지도(추적 안 하므로 대신 로그인 안 함) 않은
  marketing 수신자는 발송 대상에서 제외. C7의 2년 재확인이 이것을 자연스럽게
  수행합니다.

### 14.5 모니터링

| 지표 | 임계 | 조치 |
|---|---|---|
| bounce rate | > 2% | 경고 |
| bounce rate | > 5% | marketing 발송 자동 중단 |
| complaint rate | > 0.1% | 경고 |
| complaint rate | > 0.3% | **marketing 발송 자동 중단** |
| transactional 발송 실패율 | > 1% | incident |
| `abandoned` legal 발송 | >= 1 | **critical incident** |
| 큐 깊이 | 기존 `NOTIFICATION_QUEUE_DEPTH_ALERT` 준용 | incident |

`reportOperationalIncident()`를 그대로 씁니다. **자동 중단(kill switch)은
marketing에만 적용**하고 transactional은 절대 자동 중단하지 않습니다.

### 14.6 warm-up

marketing 도메인 신설 시 4~6주 warm-up:
- 1주차 일 50통(가장 최근 동의자부터), 이후 매주 배증.
- **가장 참여도 높은 수신자부터** 보내는 것이 핵심입니다.
- warm-up 중 complaint rate가 0.1%를 넘으면 즉시 중단하고 재검토.

---

## 15. MVP 범위

### 15.1 MVP에 포함 (Phase 1)

**목표: 지금 보내고 있는 메일을 안전하고 신뢰할 수 있게 만든다. 마케팅은 아직 없다.**

| # | 항목 | 완료 조건 |
|---|---|---|
| M1 | `EmailEvent` + `EmailDelivery` outbox 도입 (**standard lane**) | 2.4의 직접 발송 경로가 큐를 경유. **프로세스가 죽어도 결국 도착함**(eventual delivery)을 통합 테스트로 증명. **이 보장은 standard lane에 한정되며 credential lane에는 적용되지 않습니다 — M1a 참조** |
| **M1a** | **credential synchronous lane** (9.4a, **방식 B 확정**) | `EmailLoginAttempt` + `EmailEvent` + `EmailDelivery` **세 행이 한 트랜잭션**에서 커밋. 요청 안에서 최대 3회(총 3초 이하, allowlist 분류) 발송 시도. **만료된 코드는 어떤 경로로도 발송되지 않음.** 발송 실패를 응답에서 숨기지 않음. 로그인 화면에 "다시 보내기" 상시 노출. 평문 자격증명이 payload·snapshot·로그 어디에도 없음. **보장하는 것은 "발송 기록의 보존"이지 "자동 재발송"이 아님** |
| **M1b** | **Resend 계정 범위 제약 반영** (5.3.1) | Resend는 transactional 전용. marketing 도메인·API 키를 **만들지 않음**. 계정 suppression에 오른 주소를 탐지해 운영 보고에 올리고, 이메일 외 로그인 수단이 없는 사용자를 식별할 수 있음 |
| M2 | `EmailTemplate` + `TemplateVersion`, 이메일 카피 통합 | 3개 모듈의 중복 `EmailLanguage`/`normalizeLanguage`/`escapeHtml` 제거. 언어 추가가 한 곳에서 끝남 |
| M3 | Resend 웹훅 수신 + `ProviderWebhookEvent` | Svix 서명 검증, `svix-id` replay 방지, 중복 전달이 상태를 두 번 바꾸지 않음 |
| M4 | 억제 기록 + hard bounce/complaint 자동 억제 (당시 `SuppressionEntry`, 지금 `SuppressionCause` — 7.4) | 13.3 표대로 분류별 동작. bounce된 주소로 재발송하지 않음 |
| M5 | `EmailPreference` (6개 목적) + 잠금 규칙 | security/billing은 API로도 끌 수 없음 |
| M6 | `ConsentRecord` append-only | 모든 preference 변경이 이력을 남김. 원시 IP 미저장 |
| M7 | `JurisdictionProfile` + `JurisdictionCountryMap` + `EmailPolicyVersion` + footer renderer | **profile 9개**(`KR`/`US`/`CA`/`AU`/`GB`/`SG`/`EU`/`CH`/`ZZ`, `ZZ` 포함) + 국가->profile 매핑(EEA 30개국 -> `EU`, CH는 자체 profile). 6.3의 보류 동작. v5(2026-09-14)에서 8개에서 늘었습니다 |
| M8 | 관할권 판정 (`resolveEmailJurisdiction`) | IP 단독 판정 없음. conflict 기록. `UserSettings.country` 추가 |
| M9 | unsubscribe token + `/unsubscribe` + One-Click | 로그인 불필요. `GET`이 상태를 바꾸지 않음. 끄기만 가능 |
| M10 | preference center (`/settings/notifications`) | settings-navigation 계약 준수. desktop/mobile 동일 |
| M11 | transactional 도메인 분리 + SPF/DKIM/DMARC | `mail.tomverse.app`에서 발송, DMARC `p=none` 리포트 수집 시작 |
| M12 | `EmailProviderPort` (Resend 구현 1개) | 템플릿/연락처/세그먼트가 port에 없음 |
| M13 | 분류별 재시도 정책 | 9.4 표대로. legal abandoned가 critical incident |
| M14 | 감사 로그 + 발송 이력 조회 | 13.7의 모든 항목 |

### 15.2 MVP에 만들되 **비활성**으로 두는 것

`AppSetting`의 flag 뒤에 fail-closed로 둡니다. **2026-09-16 개정(승인 A) 전에는
"법률 검토 완료 후"가 활성화 조건이었습니다.** 지금은 항목마다 다르고, 아래 표가
그것입니다 — marketing 발송의 선행 조건은 **발송 도메인 평판·싱가포르 수신거부
주소**(초안 §13 R2·R3)이며, **EEA·영국에는 두 개가
더** 걸립니다: **G**(soft opt-in을 근거로 쓰는 것)와 **21절 Q1의 잔여**(DE·FR·
AT·CH 밖 국가의 국가별 의무 확인). 뒤의 것은 근거와 무관하므로
`express_consent` 발송도 막습니다.

| 항목 | flag | 활성화 조건 |
|---|---|---|
| marketing 분류 발송 | `feature.emailMarketingEnabled` | **2026-09-16 개정(승인 A) 이후 Q1은 전역 차단이 아닙니다** — G가 막는 것은 **EEA·영국에서 soft opt-in을 근거로 쓰는 것**입니다(초안 §11 G). 그 밖의 국가는 5.1.1의 국가 rule이 정하고, 활성화 전에 닫아야 하는 것은 **싱가포르 수신거부 이메일 주소**(초안 §13 R3)와 **발송 도메인 평판**(초안 §13 R2)입니다. 구현 순서는 초안 §12를 **참고로** 따릅니다 — 일정이지 활성화 조건이 아니고, 5.1.1의 snapshot 고정 대상도 아닙니다. **다만 21절 Q1이 남긴 "그 넷 밖 국가의 첫 캠페인 전 국가별 확인"은 별개 질문이고 없어지지 않았습니다** — 그것은 근거에 대한 것이 아니라 **공통 baseline으로 아직 입증하지 못한 국가별 의무** 전반에 대한 것이라 `express_consent`로 보내는 EEA 발송에도 그대로 걸립니다. EU 지침은 국가법 전환을 요구하고, ePrivacy 제13조도 동의와 **별개로** 발신자 신원과 유효한 거부 주소를 요구합니다. 실제로 읽은 것은 DE·FR·AT·CH 넷뿐입니다. 즉 EEA는 **근거(G)와 국가별 의무 확인(Q1 잔여)** 두 가지가 **각각** 열려야 합니다. Q8·Q12는 2026-09-14, Q2는 2026-09-15 해소(그 뒤 승인 A가 개정) |
| marketing 도메인(`news.`) | 동일 | 위 + warm-up 계획 승인 |
| `(광고)` / `<ADV>` 접두어 적용 | 정책 활성화로 제어 | **한국 `(광고)`는 면제로 결정됐습니다**(초안 7.7 — 승인 D의 의무별 결정). 싱가포르 `<ADV>`는 **싱가포르 수신거부 주소(초안 §13 R3)와 함께** 확인합니다. ~~Q4~~는 야간 발송 창에 대한 질문이었고 2026-09-16에 해소됐습니다 — 접두어와 무관합니다 |
| 관리자 대량 발송 UI | `feature.emailCampaignsEnabled` | 승인 프로세스 확정 |
| **marketing 동의 확인 단계(double opt-in)** | `feature.emailConsentConfirmationEnabled` | 설계 승인됨 (2026-09-15, `mposition`). **구현됨 (v11)** — [설계](email-double-opt-in.md) §13. `EMAIL_CONSENT_KEYS` 배포 후, marketing 활성화 **전**에 켭니다 |
| **가입 화면의 동의 장치** | `feature.emailSignupConsentEnabled` | 소유자 승인 2026-09-29(S4). [제품 소식 재설계](email-product-news-redesign-draft.md) §5.1·§5.2 — 켜면 새 계정마다 `notice_shown`·`objected`가 영구 기록되므로, 동의 문안과 확인 단계가 켜진 **뒤**에 켭니다 |
| 동의 2년 재확인 배치 | `feature.emailConsentReconfirmEnabled` | marketing 활성화 이후 의미 있음 |
| **릴리스 노트 제품 발송** | `feature.emailReleaseNotesEnabled` | marketing 활성화와 **별개 결정**입니다 — 앞은 이 배포가 marketing을 보낼 수 있는가이고, 이것은 릴리스 노트 제품이 보낼 수 있는가입니다. 활성화 순서의 마지막 단계이며, 문서 확정 · policy version 활성화 · readiness 확인이 모두 끝난 뒤에 켭니다([설계](email-product-news-redesign-draft.md) §12). enqueue와 send **양쪽**에서 읽습니다 — 켜져 있을 때 쌓인 행이 끈 뒤에 나가면 안 되기 때문입니다 |
| quiet hours 억제 | 정책으로 제어 — **발송 경로에 연결됨 (2026-09-15)**. `JurisdictionProfile.quietHours`를 standard lane이 marketing 발송 직전에 읽고, 창 안이면 **창이 끝나는 시각까지 지연**합니다(skip 아님, attempt 소모 없음, §12.6). 고정된 profile과 현재 해석된 profile 둘 다 봅니다. 판정은 `lib/emailQuietHoursCore.ts`. 발송 직전에 한 번 더 확인하며 창 시작 5분 전부터 창 안으로 봅니다. 종료 시각은 zone의 **종료 시점 offset**으로 환산하므로 서머타임 전환이 창 안에 있어도 맞습니다. 읽을 수 없는 창은 seed 검증과 **policy 활성화**가 막고, 런타임에서 만나면 1시간씩 미루며 incident를 올립니다. 지연 사유는 `EmailDelivery.deferReason`(오류 기록과 분리)에 남고, 아직 기다리는 동안만 큐 적체 지표에서 빠집니다 | ~~Q4~~ **해소 (2026-09-16)** — 시행령 제61조제2항이 전자우편을 야간 제한 대상에서 제외하므로 KR profile의 `quietHours`는 비어 있습니다. 기계는 그대로 두고, 어떤 profile이 창을 갖게 되면 seed 한 줄과 새 policy version입니다 |

**"만들되 끈다"는 이유:** 규제 확인은 몇 주가 걸리는데 그동안 구조를 못 만들면
나중에 급하게 만들게 되고, 급하게 만든 동의 시스템이 정확히 이 문서가 막으려는
것입니다. 반대로 flag만 켜면 되는 상태로 대기시키면 법률 검토 결과를 그대로
데이터에 반영할 수 있습니다.

### 15.3 MVP에서 제외

- 8.4의 전체 목록(open/click, 세그먼트, 여정, A/B, 전용 IP, RTL, 다채널,
  다중 provider failover)
- 실제 marketing 캠페인 발송
- 이메일 주소 변경 기능(현재 없음. 생길 때 13.4 적용)
- 일본/중국 관할권 profile(22절 A3, A4 결정 후)

---

## 16. 2단계 및 장기 로드맵

### Phase 2 (약 1~2개월)

**"법률 검토 완료 후"가 이 단계의 조건이었습니다. 2026-09-16 개정(승인 A) 이후
그렇지 않습니다** — 조건은 항목마다 다르고 15.2의 표가 그것입니다.

| 항목 | 내용 |
|---|---|
| marketing 발송 활성화 | ~~5.3.1의 결정 2를 먼저 확정~~ — **A18이 2026-09-14에 해소됐습니다**(별도 Resend 계정, 22절). 남은 전역 선행 조건은 **싱가포르 수신거부 이메일 주소**(초안 §13 R3)·**발송 도메인 평판**(초안 §13 R2)이고, 그 다음 flag 해제와 `news.` 도메인 warm-up(14.6)입니다. **EEA·영국은 그 위에 두 개가 더** 있습니다 — soft opt-in을 근거로 쓰는 것은 **G**, DE·FR·AT·CH 밖 국가로 보내는 것은 **21절 Q1의 잔여**(공통 baseline으로 아직 입증하지 못한 국가별 의무)가 각각 막고, 뒤의 것은 근거와 무관해 `express_consent` 발송에도 걸립니다 |
| 관리자 캠페인 UI | 12.2의 전체 플로우 + 이중 승인 |
| 동의 2년 **확인 고지** 배치 | `nextConfirmationNoticeAt` 도래 시 고지 발송 -> `ConsentRecord("confirmation_notice_sent")` + 다음 주기로 이동. **동의는 유지됩니다.** 자동 opt-out은 `feature.emailConsentLapseAutoOptOut`이 켜진 경우에만(기본 OFF, 22절 A14) |
| DMARC 강화 | `p=none` -> `p=quarantine` -> `p=reject` |
| 가입 플로우 동의 수집 | 회원가입 시 목적별 opt-in 체크박스(사전 선택 금지). `analyticsConsentPolicy`의 UI 선례 참고 |
| 사용자 발송 이력 화면 | 11.2의 "발송 이력 보기" |
| 릴리스 게이트 등록 | `docs/release-gates/`에 EMAIL-01 이하 게이트 추가 |

### Phase 3 (6~12개월, 규모가 요구하면)

| 항목 | 착수 조건 |
|---|---|
| 전용 IP | marketing 월 10만 통 안정적 초과 |
| 세그먼테이션/여정 | 실제 marketing 프로그램이 존재하고, 수동 운영이 병목일 때 |
| open/click 추적 | **추적 자체에 대한 별도 동의**를 preference center에 추가한 뒤에만 |
| 별도 marketing platform | 위 두 개가 모두 필요해졌을 때. 그때도 suppression은 우리 DB가 source of truth |
| 다채널(SMS/푸시/인앱) | `EmailPreference` -> `NotificationPreference` 일반화. Knock/Novu 재검토 |
| 두 번째 provider | 아래 16.1 |
| RTL / ar·he locale | 해당 시장 진입 결정 시 |
| 일본/중국 관할권 | 시장 진입 결정 시. **중국은 별도 규제 조사 필수** |

### 16.1 장애 시 중복 발송 없이 provider를 전환할 수 있는가

**예. 단, abstraction 때문이 아니라 outbox 때문입니다.**

- `EmailDelivery.status`가 우리 쪽 진실이고, `providerMessageId`가 붙기 전까지는
  "보냈는지 모름" 상태입니다.
- provider A가 죽어서 B로 넘길 때 **A가 이미 수락한 메일을 B가 다시 보낼 수
  있습니다.** provider의 idempotency key는 provider 간에 공유되지 않습니다.
- 완화:
  1. transactional만 전환(marketing은 그냥 기다립니다 — 프로모션이 두 번 가는 것이
     더 나쁩니다).
  2. `sentAt`이 기록된 건은 전환 대상에서 제외하고, 미확정 건만 넘깁니다.
  3. **중복 가능성을 명시적으로 수용**합니다. 로그인 코드가 두 통 오는 것이
     한 통도 안 오는 것보다 낫습니다.
- **자동 failover는 만들지 않습니다.** 운영자가 flag를 뒤집는 수동 전환입니다.
  자동 전환은 provider의 일시적 5xx에 반응해 절반의 메일을 두 번 보냅니다.

---

## 17. Migration 및 rollout 계획

### 17.1 기존 데이터

- **기존 사용자에게 marketing 동의가 없습니다.** 이것은 문제가 아니라 정상입니다.
  마케팅을 보낸 적이 없으므로 마이그레이션할 동의도 없습니다.
- 모든 기존 사용자에 대해:
  - `EmailPreference`: `security`/`billing`/`service_status` = ON(system_default),
    `product_updates`/`newsletter`/`promotions` = **OFF**.
  - `ConsentRecord`: 생성하지 않습니다. **동의한 적이 없으므로 동의 기록을 만들면
    거짓입니다.** 이것을 지키는 것이 중요합니다.
  - 나중에 생긴 `scheduled_tasks`(2026-11-28)는 backfill하지 않습니다. 동의가 필요
    없는 purpose라 행이 없으면 기본값(ON)으로 판정되고, 설정을 읽을 때
    `ensureDefaultPreferences`가 행을 만듭니다. 동의가 필요한 purpose를 나중에
    더한다면 이 방식은 쓸 수 없습니다(`tests/emailConsentGate.test.mjs`).
- `UserSettings.country`: NULL로 시작. Stripe 청구 국가가 있는 계정은 배치로
  `countrySource = "billing"`으로 채웁니다. **IP로 채우지 않습니다.**
- 기존 `NotificationDelivery`: **그대로 둡니다.** 신규 발송만 새 큐를 씁니다.
  두 큐가 한동안 공존하고, 기존 큐가 비면 제거합니다.

### 17.2 발송 경로 이전 순서

위험이 낮은 것부터. 각 단계마다 실제 발송을 관찰하고 다음으로 갑니다.

1. 관리자 테스트 메일 (영향 없음)
2. 운영자 알림 (provider 리포트, incident) — 내부 수신자
3. 지원/피드백 lifecycle (이미 큐에 있음 — 새 큐로 이전)
4. 환불 관련 (이미 큐에 있음)
5. 계정 환영 메일
6. 결제 관련 (Stripe webhook)
7. 계정 삭제/복구 통지
8. **로그인 코드 — 마지막이며, standard lane이 아니라 credential synchronous
   lane으로.** 실패가 가장 치명적이므로 다른 모든 경로가 안정된 뒤에 옮기고, 옮길
   때는 9.4a의 전용 경로를 씁니다. 이 단계 전에 요청 내 재시도와 실패 응답, "다시
   보내기" UI가 이미 동작하고 있어야 합니다 — 이 경로에는 뒤에서 받아 줄 worker가
   없으므로, 옮기는 순간이 곧 사용자에게 노출되는 순간입니다.

### 17.3 도메인 전환

1. `mail.tomverse.app` DNS 구성, Resend에서 검증.
2. DMARC `p=none`으로 리포트만 수집(2주).
3. transactional 발송을 신규 도메인으로 전환. **From 주소가 바뀌므로 사용자가
   기존 필터를 잃습니다** -> 전환 전 안내 메일 1회(기존 도메인에서).
4. 리포트 정상 확인 후 `p=quarantine` (Phase 2).
5. `news.tomverse.app`은 marketing 활성화 시점에 별도 구성 + warm-up.

### 17.4 rollout 안전장치

- 모든 신규 경로는 `AppSetting` flag 뒤에서 시작.
- **shadow 모드:** outbox에 `EmailDelivery`를 생성하되 실제 발송은 기존 경로가
  담당. 두 결과를 비교해 gating 로직이 예상대로 동작하는지 확인한 뒤 전환.
  (`trace-feedback-automation.md`의 Phase 2 shadow mode 선례와 같은 방식)
- 롤백: flag 하나로 이전 경로 복귀. 스키마 변경은 additive만(컬럼 삭제 없음).

---

## 18. 테스트 전략과 acceptance criteria

### 18.1 계층별

| 계층 | 대상 | 도구 |
|---|---|---|
| 순수 함수 단위 | 관할권 판정, gating, 재시도, 렌더러 결정성, token | `npm run test:unit` (node:test) |
| DB 통합 | outbox 원자성, fan-out 재시작, unique 제약, suppression | `npm run test:db:integration` |
| 서버 계약 | 웹훅 서명/replay, unsubscribe 엔드포인트 | `npm run test:server-contract` |
| E2E | preference center(desktop+mobile), unsubscribe 플로우, 관리자 발송 | Playwright |
| 정적 검사 | 분류/템플릿 정합성 (신규 `check:email-classification`) | PR Fast Gate |

### 18.2 반드시 있어야 하는 테스트

**분류 불변식 (정적 검사로 강제)**
- `classification = "marketing"` 인 모든 템플릿은 `requiresUnsubscribe = true`.
- `classification = "transactional" | "legal"` 인 템플릿은 렌더 결과에
  unsubscribe 링크와 `List-Unsubscribe` 헤더가 **없어야** 함.
- 모든 marketing 템플릿은 `purpose`를 가지며 그 값이 `EmailPreference.purpose`에
  존재.
- **모든 지원 언어에 대해 published `TemplateVersion`이 존재.** 없으면 빌드 실패
  (현재 `normalizeLanguage`가 조용히 `en`으로 떨어지는 문제의 근본 해결).

**gating (단위)** — 판정은 5.1.1의 국가 rule과 호주 발신자 authority가 함께
합니다. basis별로 갈립니다.

- marketing + `express_consent` 국가(KR·EEA·GB·CH·CA·SG) + opt-in 없음 ->
  `skipped:no_consent`
- marketing + `opt_out` 국가(US) + 거부 없음 -> 수신자 authority 통과.
  **발송 여부는 호주 발신자 authority가 정합니다**
- marketing + `inferred_consent`(AU) + 관계 활성 -> 통과. 관계 종료 사건이
  기록돼 있으면 -> `skipped:no_consent`
- marketing + 국가 미확정(`ZZ`) -> 발송 안 함
- marketing + 근거 없음 + 유효한 `risk_accepted` 승인의 cohort -> 발송하되
  판정에는 `legalAllowed: false`와 `overrideApplied`가 남습니다(5.1.1)

**위 목록만으로는 부족합니다.** 각 basis를 따로 통과시키는 구현은 물론이고,
**override를 먼저 반환하거나 호주 발신자 authority를 아예 빼먹은 구현도** 그
목록을 전부 통과합니다. 그래서 **합성과 우선순위를 따로 고정합니다.**

- **US `opt_out` 통과 + 호주 발신자 authority 없음 -> 차단.** 같은 수신자에게
  호주 authority가 생기면 -> 통과. 이 한 쌍이 "수신자 authority만 보는 구현"을
  잡습니다
- **`express_consent` 국가에서 동의가 있을 때도 양쪽을 모두 확인** — 동의 하나가
  두 authority를 다 충족한다면 **그 사실이 기록에 남아야** 하고, 확인 없이
  통과시키는 것과 구분됩니다(초안 §4.2)
- **US + `objected` -> 차단.** `opt_out` 국가에서 거부는 거부입니다
- **`risk_accepted` 양성 사례는 좁게** — 고신뢰 국가, 의무 상태가 정해진 rule,
  blocker 없음일 때만 통과합니다
- **같은 override에 blocker를 하나씩 따로 결합하면 전부 차단**입니다. 묶어서 한
  번만 시험하면 그중 하나만 구현한 코드가 통과하고, 조기 반환 구현은 목록의
  앞쪽만 만족시켜도 통과합니다. 초안 7.6의 `blockers` 전체입니다.

  | 결합한 blocker | 기대 |
  |---|---|
  | `objected`(철회·거부) | 차단 |
  | suppression — 전역 · classification · purpose **각각** | 차단 |
  | 국가 미확정 `ZZ` | 차단 |
  | `jurisdiction_conflict`(후보 충돌) | 차단 |
  | 의무 상태 **미결** | 차단 |
  | 의무 상태 **실패** | 차단 |
  | kill switch | 차단 |
  | send flag — `marketing` · `releaseNotes` · `collection` **각각** | 차단 |
  | readiness 미충족 | 차단 |
  | `display_unsatisfiable` — 후보의 표시 의무를 합성할 수 없음 | 차단 |
  | 표시 계약 변경(`display_contract_changed`) | skip + 현재 version으로 재enqueue |
  | 승인 유형이 `risk_accepted`가 아님 | override 미적용 → 차단 |
  | 승인 scope 밖 — policy version · rule · country · obligation key **각각** | override 미적용 → 차단 |
  | 승인 철회(`EmailSendApprovalRevocation`) | override 미적용 → 차단 |
  | cohort 불일치 — `userId` · delivery에 고정된 주소 · send 시점 현재 주소 **각각** | 차단 |
  | enqueue 이후 주소 변경 | 차단 |
  | 계정 삭제 | 차단 |
  | 주소 없음 | 차단 |

  `allowed`는 `(legalAllowed || overrideApplied) && blockers가 비어 있음`이고,
  **`blockers`는 override가 넘지 못합니다**(초안 7.6, 5.6의 표). 위 표의 모든
  행이 그 한 문장을 각각 한 번씩 시험합니다.
- marketing + `nextConfirmationNoticeAt` 경과 -> **발송됨**(동의는 유지). 별도로
  확인 고지가 큐에 들어감
- marketing + `feature.emailConsentLapseAutoOptOut` ON + 고지 후 무응답 ->
  `skipped:consent_lapsed` (**flag가 OFF면 발송됨**)
- marketing + complaint suppression -> `skipped:suppressed_complaint`
- **transactional + complaint suppression -> 발송됨** (13.3)
- **legal + marketing opt-out -> 발송됨**
- legal + hard bounce -> `skipped:hard_bounce` + critical incident
- 관할권 unknown + marketing -> **`skipped:jurisdiction_unconfirmed`** (6.3)
- 관할권 고신뢰 신호 충돌 + marketing -> **`skipped:jurisdiction_conflict`**
- 관할권 unknown/충돌 + transactional / legal / service -> **발송됨**, `ZZ` profile
- marketing opt-in을 국가 없이 시도 -> **거부** (6.3 규칙 2)

**credential synchronous lane (9.4a)**
- `EmailLoginAttempt` / `EmailEvent` / `EmailDelivery` 세 행이 **한 트랜잭션**에서
  커밋되고, 어느 하나가 실패하면 전부 롤백됨
- 발송 시점에 `EmailLoginAttempt.expiresAt`이 지났으면 -> `skipped:credential_expired`,
  **발송하지 않음**
- `consumedAt` 또는 `invalidatedAt`이 찍혀 있으면 -> 발송하지 않음
- 요청 안 재시도 3회가 총 3초 예산을 넘지 않음
- 발송이 끝내 실패하면 응답이 **실패를 알림**. 등록된 주소와 미등록 주소의
  응답이 **구별되지 않음**(열거 방지가 유지되는지 검증)
- credential lane 정리 작업이 standard lane 행을 집지 않고, 그 반대도 성립
- **방식 A를 택한 경우에만:** claim lease가 요청 경로와 worker의 동시 발송을
  막음(0행 UPDATE -> 건너뜀); 발송 성공 시 같은 트랜잭션에서 ciphertext가
  `NULL`이 됨; 만료 시 파기되고 `credentialPurgedAt`이 찍힘;
  `AccountDataExportRequest` 결과와 구조화 로그에 자격증명 컬럼이 나타나지 않음

**자격증명 해시 (9.4a-4, 10.3)**
- `renderedHash`가 키를 준 HMAC이며, 서버 비밀 없이는 동일 값을 재현할 수 없음
- 6자리 코드가 담긴 본문에 대해 10^6 전수 대입으로 `renderedHash`를 맞출 수 없음
  (키 없이 계산한 SHA-256과 값이 다름을 확인)

**렌더러 결정성**
- 같은 (템플릿버전, payload, 관할권, 언어) -> **바이트 단위 동일** 출력.
  clock/random 의존 금지. `lib/feedbackLifecycleEmails.ts`의 기존 규율과 동일.
- KR profile -> 제목이 `(광고)`로 시작
- SG profile -> 제목이 `<ADV> `로 시작
- AU profile -> footer에 ABN 블록
- **KR 관할권 + `en` 언어 -> `(광고)` + 영어 본문** (8.6의 축 분리 검증)

**멱등성**
- 같은 `EmailEvent`를 두 번 fan-out -> `EmailDelivery` 행 수 불변
- 같은 `EmailDelivery` 재시도 -> 같은 `idempotencyKey`, 같은 payload
- 같은 `svix-id` 웹훅 두 번 -> 상태가 한 번만 변함

**unsubscribe**
- `GET /unsubscribe?t=...` -> **상태 변경 없음**, 확인 화면
- `POST` One-Click -> 즉시 반영
- 유효하지 않은/변조된 token -> 거부, 정보 노출 없음
- 다른 사용자의 token으로 내 설정 변경 불가
- token으로 preference **켜기** 불가
- 처리 후 5초 내 다음 발송이 차단됨

**E2E (Playwright, desktop + mobile 프로젝트)**
- settings에서 preference center 진입, 토글, settings로 복귀(스크롤/포커스 복원)
- 직접 URL 진입 후에도 "설정으로 돌아가기" 동작
- security/billing 토글이 잠긴 상태로 **보임**
- 관리자: 분류 선택 -> 수신자 미리보기 -> 관할권 미리보기 -> 테스트 -> 승인 -> 발송

### 18.3 Acceptance criteria (MVP)

- [ ] 2.4의 직접 발송 경로가 **0개** 남음 (정적 검사로 확인)
- [ ] **standard lane:** 프로세스를 발송 직전에 죽여도 메일이 결국 도착 (통합 테스트)
- [ ] **standard lane:** 프로세스를 발송 직후 죽여도 **두 번 도착하지 않음**
- [ ] **credential lane:** 프로세스를 발송 직전에 죽이면 `EmailDelivery`가 `pending`
      또는 `failed`로 **남아 있고**(발송 기록 보존), 메일은 자동으로 재발송되지
      **않으며**, 사용자가 "다시 보내기"로 새 코드를 받을 수 있음.
      **이 lane에 eventual delivery 보장은 없습니다 — 그것이 방식 B의 정의입니다**
- [ ] hard bounce 처리 후 같은 주소로 재발송 시도가 발생하지 않음
- [ ] marketing flag가 꺼진 상태에서 marketing 발송 시도가 **실패**함(조용한 통과 아님)
- [ ] **profile 9개 x 언어 7개 = 63 스냅샷**에서 footer가 정상 렌더 (M7과 개수 일치)
- [ ] unsubscribe가 로그인 없이 1클릭으로 동작하고 5초 내 반영
- [ ] 모든 관리자 발송 행위가 `AdminAuditLog`에 기록됨
- [ ] `EmailPolicyVersion`을 새로 활성화해도 진행 중인 발송의 렌더가 바뀌지 않음
- [ ] 320px 폭, 200% 텍스트 확대, 한국어 IME에서 preference center 정상 (모바일 계약)
- [ ] `npm run check:accent-tokens` 통과 (신규 UI가 역할 token 사용)
- [ ] `npm run check:encoding` 통과
- [ ] **로그인 코드 발송이 실패하면 사용자가 그 사실을 알고 즉시 재시도할 수 있으며,
      만료된 코드는 어떤 경로로도 도착하지 않음** (9.4a)
- [ ] **평문 로그인 코드/매직링크 토큰이 DB·로그·내보내기 어디에도 남지 않음**
      (방식 B) 또는 **봉투 암호화되어 발송 성공/만료 즉시 파기됨**(방식 A, 9.4a-2)
- [ ] marketing 도메인·API 키가 MVP 산출물에 존재하지 않음 (M1b, 5.3.1)
- [ ] `userId`가 `NULL`인 수신자에 대해 fan-out을 두 번 돌려도 `EmailDelivery`가
      한 건만 생김 (`recipientKey`)
- [ ] **같은 사건**을 두 번 기록해도 `SuppressionCause`가 한 건만 생김
      (`sourceEventKey` — 재전달된 webhook, 재시도된 관리자 요청)
- [ ] **서로 다른 두 사건**은 같은 selector에서도 두 건이 생기고, 나중 것이 앞선
      것을 덮지 않음. 한 행짜리 기록이었을 때는 이것이 반대였고, 그 병합이
      영구 억제를 조용히 낮추던 자리입니다(0절 v26 3번)
- [ ] 고신뢰 관할권 신호가 충돌하면 marketing이 `skipped:jurisdiction_conflict`로
      **보류**되고 transactional/legal은 정상 발송됨
- [ ] `nextConfirmationNoticeAt`이 지나도 `EmailPreference.enabled`가 바뀌지 않음
      (고지는 발송되되 동의는 유지)
- [ ] `renderDataSnapshot`으로 90일 이내 발송 본문을 재구성해 `renderedHash`와
      일치시킬 수 있고, 스냅샷에 인증 코드/토큰 원문이 없음

---

## 19. 예상 비용과 운영 부담

### 19.1 직접 비용 (가정: 월 5만 통, 22절 A6)

| 항목 | 월 비용 |
|---|---|
| Resend (transactional + marketing) | 약 $20 |
| 도메인/DNS | 기존 |
| 전용 IP | $0 (도입 안 함) |
| 추가 인프라 | $0 (기존 Postgres/Railway cron 재사용) |
| **합계** | **약 $20/월** |

발송량이 10배(월 50만 통)가 되면 약 $90~180/월 수준. **비용은 이 결정의
제약 요인이 아닙니다.**

비교: Customer.io는 프로필 수 기준으로 월 $100부터 시작하고 무료 사용자가 많으면
빠르게 증가합니다. Braze는 연 단위 계약입니다.

### 19.2 구현 공수 (개략)

| Phase | 항목 | 규모 |
|---|---|---|
| 1 | M1~M4 (outbox, 웹훅, suppression) | 중 |
| 1 | M5~M8 (preference, consent, 관할권) | 중 |
| 1 | M9~M10 (unsubscribe, preference center) | 중 |
| 1 | M11~M14 (도메인, port, 재시도, 감사) | 소~중 |
| 2 | 캠페인 UI + 승인 | 중 |
| 2 | 재확인 배치, DMARC 강화, 가입 동의 | 소 |

**정확한 인일 추정은 하지 않습니다.** 저장소의 기존 인프라 재사용도(2.8)가 높아
불확실성이 크고, 근거 없는 숫자는 계획을 왜곡합니다.

### 19.3 지속 운영 부담

| 작업 | 주기 |
|---|---|
| DMARC 리포트 확인 | 주 1회 (Phase 1) -> 월 1회 |
| bounce/complaint rate 확인 | 자동 알림 + 월 1회 검토 |
| `abandoned` 발송 처리 | 알림 발생 시 |
| 관할권 정책 검토 | **분기 1회** + 규제 변경 인지 시 |
| 억제 목록 검토 | 분기 1회 |
| warm-up 관리 | marketing 도메인 신설 시 4~6주 집중 |

**가장 지속적인 부담은 규제 추적입니다.** 4.3에서 보듯 영국 PECR이 2026년 2월에
개정되었습니다. 이 영역은 정지해 있지 않습니다.

---

## 20. 위험 목록과 완화책

| # | 위험 | 영향 | 완화 |
|---|---|---|---|
| R1 | **legal/service 메일에 프로모션을 섞어 marketing이 됨** | 법적 통지가 opt-out 사용자에게 도달하지 못함. 이중 위반 | 8.5 타입 분리, 12.2 분류 선점, 18.2 정적 검사 |
| R2 | **관할권 오판으로 잘못된 규칙 적용** | 과태료. 한국 3천만원 이하 등 | 6.3 marketing 보류(정렬 시도 폐기), opt-in 시 국가 필수 수집, **5.1.1의 국가 rule + 호주 발신자 authority의 이중 판정**(둘 다 통과해야 발송), 국가 미확정(`ZZ`)은 발송 안 함. ~~C1 전역 opt-in, C8 soft opt-in 미사용~~ — 2026-09-16 개정 전의 완화책이었고, **전역 opt-in이 사라지면서 관할권 오판의 비용이 다시 생겼습니다.** 그것을 받는 것이 이중 authority입니다 |
| R3 | complaint suppression이 로그인 코드를 막음 | 사용자가 계정에서 잠김 | 13.3 출처별 억제(`sourceStream`), 우리 억제 목록이 판정 근거 |
| R4 | marketing complaint가 transactional 도달률을 깎음 | 로그인 코드 미도달 | C9 **도메인** 평판만 분리. **IP·제공자 계정·suppression은 분리 안 됨**(5.3.1). 14.5 marketing 자동 중단, R23/R25로 이어짐 |
| R5 | **한국 2년 확인 고지 누락** | 3천만원 이하 과태료 | C7/E7 전역 적용, 배치 자동화, `EmailPreference.nextConfirmationNoticeAt` 인덱스 |
| R6 | 캐나다 묵시적 동의 만료 후 발송 | CASL 위반 | **캐나다는 5.1.1에서 `express_consent`이고 해제 조건이 없습니다.** 개정된 C8이 허용하는 묵시적 동의는 **호주의 추론 동의 하나**이며, 그것은 초안 §4.4의 관계 lifecycle이 종료 사건을 기록해 **그 순간부터 발송 불가**로 만듭니다 — 만료를 시간으로 계산하지 않습니다 |
| R7 | 호주 5영업일 초과 | Spam Act 위반 | C3 즉시 처리(SLA 24시간) |
| R8 | unsubscribe token 유출 | 타인 설정 변경 | 11.4 끄기 전용, 범위 제한, URL 로그 마스킹 |
| R9 | **provider 데이터 리전(미국)이 EU 요구와 충돌** | GDPR 이전 문제 | DPF + SCC 의존. **22절 A2에서 결정.** 필요 시 SES/MailerSend |
| R10 | 중복 발송 (재시도 or provider 전환) | 사용자 불신, 스팸 신고 | 9.3 idempotency key, 16.1 수동 전환 |
| R11 | **메일 유실 (현재 상태)** | 로그인 불가, 영수증 미도달 | **M1이 최우선인 이유** |
| R12 | 관리자가 실수로 전체 발송 | 평판 즉시 손상, 되돌릴 수 없음 | 12.3 이중 승인, 12.2 dry-run, 속도 제한 |
| R13 | 템플릿 언어 누락으로 조용히 영어 발송 | 사용자 경험 저하, 한국 광고 표시 누락 가능 | 18.2 정적 검사(빌드 실패) |
| R14 | 억제 목록에서 잘못된 제거 | 스팸 신고자에게 재발송 -> 계정 차단 | 12.4 이중 승인 + 사유 |
| R15 | **CNY 결제를 받으면서 중국 규제 미대응** | PIPL 위반 가능 | 22절 A4. 조사 전 중국 marketing 금지 |
| R16 | 규제 변경을 놓침 | 조용한 위반 | 19.3 분기 검토, `JurisdictionProfile.notes`에 확인일 기록 |
| R17 | policy version 전환 중 렌더 불일치 | idempotency key 무효화, 중복 발송 | 12.5 발송이 잡은 버전 유지 |
| R18 | Next 16.3.0 API 가정 오류 | 구현 재작업 | 2.1 — 착수 전 `node_modules/next/dist/docs/` 확인 필수 |
| **R19** | **로그인 코드가 TTL 안에 도착하지 못함** | 로그인 불가. v1 설계로는 재시도가 15분 뒤라 항상 늦음 | **9.4a credential synchronous lane.** 요청 내 재시도 + 실패를 알리는 응답 + 만료 코드 미발송 + "다시 보내기" |
| **R20** | **만료된 로그인 코드가 뒤늦게 도착** | 사용자가 입력해 실패 -> 계정 문제로 오해 | 9.4a — 발송 직전 소스 행 재확인, `skipped:credential_expired` |
| **R21** | **nullable unique로 중복 발송** | 게스트 수신자에게 같은 메일 반복 | 10.2 `recipientKey`, `purposeKey` non-null |
| **R22** | **감사 시 발송 본문을 재구성하지 못함** | 입증책임(CASL/호주) 대응 불가 | 10.3 `renderDataSnapshot`, 재현 창/검증 창 분리 |
| **R23** | **제공자 계정 수준 억제가 transactional을 차단** — 추정이 아니라 **확인된 동작** | marketing을 켠 뒤, 프로모션을 스팸 신고한 사용자가 **이메일로 로그인 불가** | 5.3.1 — **A18이 2026-09-14에 별도 Resend 계정으로 결정**했으므로 이 위험의 경로가 끊깁니다(22절). "한 계정 유지 시 이메일 외 복구 수단 필수화"는 그 선택지를 유지했을 때의 조건이었고, 적용되지 않습니다. 남은 것은 계정 분리가 실제로 배포됐는지 확인하는 일입니다 |
| **R25** | **이메일이 유일한 로그인 수단인 사용자가 suppression에 오름** | 계정 접근 상실. 도달률 문제가 아니라 접근 문제 | 5.3.1 결정 3. OAuth 연결 유도, `login-methods` 카운터 활용, 지원 경로. **marketing 활성화 전에는 발생 불가**(complaint 원천이 없음) |
| **R26** | **자격증명 payload를 저장했다가 백업·WAL로 유출** | 로그인 코드/매직링크 노출 | **방식 B 권고(미저장).** 방식 A를 택하면 9.4a-2의 네 조건 전부 + 키를 DB 밖에 보관. 라이브 테이블 밖은 파기되지 않음을 명시 |
| **R27** | 자격증명이 담긴 본문의 단순 해시가 역산됨 | 6자리 코드 노출(10^6 공간) | 9.4a-4, 10.3 — `renderedHash`를 전 분류 HMAC으로 |
| **R24** | 자동 opt-out을 법적 의무로 오해해 켜 둠 | 동의한 사용자를 근거 없이 잃음 | 5.5 — 별도 flag, 기본 OFF, 22절 A14 |

---

## 21. 법률 담당자에게 반드시 확인할 질문

| # | 질문 | 왜 중요한가 | 막히는 것 |
|---|---|---|---|
| **Q1 (부분 해소 2026-09-14 · 2026-09-16 이후 근거 부분은 EEA·영국 한정)** | **2026-09-16 개정(승인 A)이 답한 것은 이 질문의 근거 부분입니다** — EEA·영국에서 soft opt-in을 근거로 쓰는 것은 G가 막고(초안 §11 G), 다른 국가는 5.1.1의 국가 rule이 정합니다. **근거가 아닌 부분은 그대로 남습니다**: 이 행의 "남은 것" 칸이 말하는 국가별 확인은 **공통 baseline으로 아직 입증하지 못한 국가별 의무**에 대한 것이고, 근거와 무관하므로 `express_consent`로 보내는 EEA 발송에도 걸립니다. **내부 검토 완료.** 회원국별 차이는 대부분 C1·C8이 이미 포기한 영역(프랑스의 B2B 완화, 독일 §7(3) 예외)에 있어 EEA 30개국은 **단일 strict profile로 운영 가능**합니다. 스위스는 EEA가 아니고 법령·감독·이전 근거가 달라 **분리**합니다(profile 8→9). 독일은 B2B/B2C를 가르지 않으며 입증책임이 발신자에게 있어 DOI를 **정책으로** 채택합니다(법령상 의무가 아님). DDG §6·L.34-5의 '발신자·상업적 성격 은폐 금지'는 전역 적용. 오스트리아 ECG-Liste는 soft opt-in 경로 조건이라 C8상 해당 없음으로 보되 첫 AT 발송 전 확인. **이 기록은 30개국 현지법 의견서가 아니며**, 실제로 읽은 것은 DE·FR·AT·CH 넷입니다 | [EEA·스위스 검토 기록](email-eea-marketing-review-2026-09-14.md) | 남은 것: 그 넷 밖 국가의 첫 캠페인 전 국가별 확인, 제27조 대리인(Q18) |
| ~~Q2~~ | **해소 (2026-09-15 승인, 승인자 `mposition`, 효력일 2026-09-15). 선택지 A — C1 + C8 현행 유지.** 근거는 운영 실측입니다: 계정 78개, 세 marketing purpose 모두 `enabled` **0**, `provable` 0, `unprovable` 0, `sendable` 0(2026-09-15 03:15Z, `GET /api/admin/marketing-reach`). **영향란이 전제한 "크게 줄어들 대상"이 존재하지 않았습니다** — C1·C8이 치르는 것은 지금 잃는 사람이 아니라 앞으로 모으는 속도이고, 대안(soft opt-in, 미국·싱가포르 opt-out)도 소급되지 않아 같은 0에서 시작합니다 | [Q2 도달 범위 결정 기록](../ops/q2-marketing-reach-decision.md) §2.1 | 해소. **코드 변경 없음** — 이미 구현된 상태를 승인한 것입니다. 부수 확인: `unprovable` 0이므로 DOI 도입 시 재동의가 필요한 인구가 없습니다 |
| Q3 | 약관/개인정보처리방침/가격 변경 시 **사전 통지 기간**이 관할권별로 얼마인가? | 5번 유형의 발송 시점을 정함 | 정책 변경 프로세스 |
| ~~Q4~~ | **해소 (2026-09-16). 예 — 전자우편은 예외 매체입니다.** 제50조제3항 단서의 "대통령령으로 정하는 매체"를 **시행령 제61조제2항이 전자우편으로 정합니다.** 근거는 방송미디어통신위원회·KISA 「불법스팸 방지를 위한 정보통신망법 안내서」(KISA-GD-2025-0037, 2025.12)이며, 전자우편은 수신 확인의 즉시성이 낮아 이용자 통제가 쉽다는 이유를 적고 있습니다. **따라서 E5는 어느 profile에도 적용되지 않고, KR profile의 `quietHours`를 비웠습니다**(seed 버전 `2026-09-16.jurisdictions.2`). 지연 기계는 lane에 남습니다 — 창은 정책 버전 데이터이고, 필요해지면 seed 한 줄입니다 | 4.3 한국 항목, 5.2 E5 | 해소. **남는 것 둘:** ① 시행령 원문 관보 대조(안내서 재수록과 2차 출처 일치로만 확인) ② **이메일 밖 채널** — 같은 내용을 SMS·푸시·알림톡으로 보내면 그쪽은 여전히 야간 별도 동의 대상이며 이 결론이 덮지 않습니다 |
| Q5 | 일본 특정전자메일법의 **동의 증명 기록 보존 기간**이 우리 사례에 정확히 어떻게 적용되는가? | 13.2 보관 정책 | 일본 진출 시 |
| Q6 | `ConsentRecord`와 `SuppressionCause`를 **계정 삭제 후에도 보관**하는 것이 GDPR 제17조(3)와 개인정보보호법 제21조상 정당한가? 보관 기간은? | 13.2. 삭제하면 재발송 위험, 보관하면 삭제권 논점 | 계정 삭제 프로세스, 개인정보처리방침 |
| Q7 | 영수증에 관할권별 **세무 정보 표시 의무**가 있는가? (한국 부가세, EU VAT) | 3.2의 #3. 이 문서 범위 밖 | 영수증 템플릿 |
| ~~Q8~~ | **해소 (2026-09-14).** 발송 주체는 **호주 법인 하나**이고, 한국 수신자도 같은 신원을 받습니다. `EMAIL_BUSINESS_*` 값이 ABN 포함 설정됐습니다. **한국의 사업자등록번호·통신판매업 신고번호는 존재하지 않습니다** — 통신판매업 신고 대상이 아님을 확인했고, KR profile에서 두 블록을 제거했습니다(5.2 E3) | — | 해소 |
| Q9 | 아동 사용자가 실제로 존재할 수 있는가? 연령 확인을 하는가? **어느 기준값을 쓸 것인가** — GDPR 제8조는 기본 16세(회원국이 13세까지 하향 가능), 한국 14세, 영국·미국 13세 | 5.4. **이메일이 아니라 가입·개인정보 처리 정책의 결정** | 가입 플로우, marketing opt-in UI 제공 여부 |
| Q10 | 미국 **주별 개인정보법**(CCPA 등) 중 이메일 마케팅에 실제로 영향을 주는 요건이 있는가? GPC 신호를 존중해야 하는가? | 4.3 미국. 2026년 현황 미확인 | 미국 marketing |
| **Q11 (부분 해소 2026-09-14)** | Resend 공개 문서상 **모든 계정은 가입으로 DPA가 체결**되고 EU SCC Module 2·UK Addendum·Swiss 수정조항이 편입된다. EU–U.S. DPF와 UK Extension의 활성 상태도 직접 확인했다. 계정 Documents에서 받은 PDF는 공식 공개 사전서명본과 SHA-256까지 동일해 별도 Customer 명칭·효력일·Annex가 없었다. EU SCC Annex I.C 관할 감독기관과 UK Addendum Part 1 필수정보도 명시적으로 완성되어 있지 않지만, 현재 활성 DPF가 적용되는 이전의 선행조건은 아니다. Swiss 수정조항은 FDPIC를 지정한다. **Resend 문의는 현재 보류**하고 DPF 중단·기업 감사·감독기관 요구·고위험 처리 시에만 실행한다. 남은 현재 조치는 계정 명의자와 확인 가능한 최초 계정·결제일의 내부 기록, TIA 대표 승인, subprocessor·미국 저장·보관기간의 개인정보처리방침 반영이다. 정확한 Terms 수락일을 찾지 못해도 현재 발송을 차단하지 않는다. 두 발송 domain의 open/click tracking 비활성은 화면으로 확인했다. | [Resend DPA·SCC 검토 기록](../../.github/audits/resend-dpa-scc-review-2026-09-14.md) | 현재의 비민감 transactional 발송은 계속 가능. Resend 문의는 fallback 재검토 조건 발생 전까지 보류. Swiss는 수정 SCC에 의존 |
| ~~Q12~~ | **해소 (2026-09-14 승인, 승인자 `mposition`, 효력일 2026-09-14).** `/privacy`에 **"보내 드리는 이메일"** section이 생겼습니다(`components/legal/PrivacyPolicy.tsx`, `locales/*.ts` 7개 언어). 담은 것 — 발송하는 메일의 종류와 끌 수 있는 것/없는 것, 로그인 없는 one-click 수신거부, 보관하는 항목(`EmailPreference`·`ConsentRecord`·`EmailDelivery`), IP·UA를 값이 아니라 salted hash로만 보관한다는 사실, 발송 대행자 Resend와 두 도메인의 추적 비활성, 그리고 **계정 삭제 후에도 남는 suppression**. `retention` section에도 그 예외를 한 구절 넣었습니다 — 이전에는 "계정 데이터 삭제 시 제거"만 적혀 반대를 암시했습니다 | [이메일 처리 고지 초안](../ops/q12-privacy-email-disclosure-draft.md) | **남은 것**: 보관 기간 숫자(Q6 미결), 수신 국가·subprocessor 목록의 제28조의8제2항 8개 항목(Q11 잔여), 관할권별 marketing 법적 근거(Q1 §7). 셋 다 일부러 비워 두었고 근거는 초안 §5 |
| ~~Q13~~ | **해결(v3).** 시행령상 의무는 수신동의 사실·동의일·유지/철회 방법의 **고지**이며, 무응답 자동 만료 규정은 확인되지 않음. 자동 opt-out 기본 OFF(5.5)가 맞음 | — | 해소 |
| **Q14** | 확인 고지에 담을 문구가 시행령이 요구하는 사항(전송자 명칭, 수신동의 날짜와 사실, 유지/철회 의사표시 방법)을 충족하는가? 고지 자체가 광고로 읽히지 않는가? | 고지에 판촉이 섞이면 광고성 정보가 되어 `(광고)` 표시 대상 | 확인 고지 템플릿 |
| ~~Q15~~ | **해결(v3), 표현 정정(v5).** suppression은 **team(계정) 전체**에 적용되며 도메인을 구분하지 않음. region 단위 억제는 SES의 성질이지 Resend 문서가 말하는 경계가 아님. 질문이 아니라 **확인된 제약**이 되었고 5.3.1로 옮겼습니다 | — | 해소. 대신 **A18**(계정 분리 결정)이 생김 |
| ~~Q17~~ | **해소(v4).** 방식 B가 승인되어 평문 자격증명을 저장하지 않습니다 | — | 해소 |
| **Q16** | 발송 본문의 개인화 입력(`renderDataSnapshot`)을 90일 보관하는 것이 최소수집 원칙에 부합하는가? legal 분류 7년 보관은? | 10.3, 13.2 | 감사 재현 설계 |
| **Q18 (검토·사업 결정 완료, 지정 실행 대기 2026-09-14)** | 호주 1인 사업자인 Tomverse에 GDPR 제27조 EU 대리인이 필요한가? **필요성이 매우 높다.** EU 언어·SEO, EUR 시장·결제와 EU 전용 동의 흐름은 제3조 제2항의 의도적 EU 서비스 제공 신호이고, 계정·대화·결제 처리는 통상적인 SaaS 핵심 업무라 `occasional` 예외를 쓰기 어렵다. 직원 수·무료 플랜·소수 이용자는 별도 면제가 아니다. Railway production의 privacy-safe aggregate에서는 저장된 EEA 계정·분석·EUR 거래 신호가 모두 0이었지만, nullable country·opt-in 분석·유한 보관·별도 infrastructure log 때문에 부재 증명은 아니다. **Tomverse 대표는 EU를 출시 지역에 유지하고 EU 대리인을 최대한 빠른 시일 내 지정하기로 2026-09-14 승인했다.** 지정 완료 전 기간은 면제로 간주하지 않고 알려진 일시적 compliance gap으로 기록한다. | [EU 대리인 검토 기록](../../.github/audits/gdpr-article-27-eu-representative-review-2026-09-14.md) | provider·요금제 선택, 서면 위임, privacy notice 반영. 제품 전체 의무이며 marketing에 한정되지 않음 |

---

## 22. 아직 확인되지 않은 가정

> **굵게 표시한 항목은 "결정 필요"입니다** — 법적 결과, 동의 범위, 또는 비용을
> 크게 바꿉니다.

| # | 가정 | 근거 | 틀리면 |
|---|---|---|---|
| **A1** | **서비스 유형은 B2C SaaS이다** | 스키마에 조직/팀/seat 개념이 전혀 없음. `User.plan`이 개인 단위. Stripe Checkout이 개인 구독 | **B2B라면 EU 일부 국가에서 B2B 이메일 규칙이 다르고, 계약 주체 관할권(6.1의 1순위)이 실제로 최상위 신호가 됨. 데이터 모델에 조직 축이 필요** |
| **A2** | **EU 데이터 리전이 요구사항이 아니다** | 현재 Resend(미국 저장, DPF+SCC)를 이미 쓰고 있음 | **요구사항이라면 제공자 추천이 SES(`eu-central-1`) 또는 MailerSend로 바뀜. 8절 전체 재작성** |
| **A3** | **일본은 현재 서비스 대상이 아니다** | `ja` locale 없음, JPY 통화 없음 (2.5, 2.7) | 대상이면 locale 추가 + 특정전자메일법 profile + 동의 기록 보존 규칙(Q5) |
| **A4** | **중국은 현재 marketing 대상이 아니다** | 조사하지 않음. 그러나 **CNY 통화와 zh locale이 이미 존재** | **CNY 결제 사용자가 중국 거주자라면 PIPL/광고법 대응 없이 마케팅을 보내게 됨. 별도 규제 조사 필수** |
| ~~**A5**~~ | ~~**전역 opt-in의 사업적 비용을 감수한다**~~ — **2026-09-16 개정(승인 A)으로 전제가 사라졌습니다.** 권한은 국가 rule이 정하므로 "전역 opt-in의 비용"이라는 항목 자체가 없어졌습니다. 개정 전 기록으로 남깁니다 | 5.3의 법적 논거 | 당시 근거였던 "크게 줄어듦"은 2026-09-15 실측에서 **줄어들 대상이 0**으로 확인됐습니다(Q2) |
| A6 | 월 발송량 5만 통 미만, 사용자 수 수만 명 규모 | 미제공. 저장소 규모와 단일 Postgres 구성에서 추정 | 10배 이상이면 전용 IP와 발송 인프라 재검토 |
| A7 | 제공자 가격이 2026-08-21 공개 정보와 일치 | 7.1 주석 | 계약 시 재확인 |
| A8 | 지원 언어는 현행 7개(en/ko/zh/fr/de/es/pt) | `locales/` 조사 | 언어 추가 시 M2가 그것을 쉽게 만듦 |
| A9 | 우선 국가는 KR, US, EU, AU (+GB, CA, SG) | `BILLING_CURRENCIES`에서 유도 (2.7) | 명시적 확인 필요 |
| A10 | 이메일 주소 변경 기능이 현재 없다 | 코드에서 경로를 찾지 못함 | 있다면 13.4를 즉시 적용해야 함 |
| A11 | Railway cron으로 fan-out/drain을 충분히 처리할 수 있다 | 기존 4개 cron이 이 방식으로 동작 | 대량 fan-out(전체 사용자)이 시간 예산을 넘으면 커서 기반 재개가 필수(9.2에 반영됨) |
| A12 | 기존 `NotificationDelivery` 큐를 그대로 두고 병행 운영 가능 | 별개 테이블 | 중복 발송 없음 — kind가 다름 |
| ~~A13~~ | **확인 완료(2026-08-21).** Route Handler는 기본 비캐시(`GET`만 opt-in), `after()`는 응답 이후 실행이라 credential lane 발송에는 부적합. 9.7에 기록 | `node_modules/next/dist/docs/` | 해소 |
| **A14** | **동의 무응답 시 자동 opt-out을 하지 않는다**(기본값) | 5.5 — 법적 의무가 아님 | **켜기로 하면 별도 사업 결정이며, 동의한 사용자 일부를 근거 없이 잃습니다. 목록 위생 이득과 저울질 필요** |
| ~~A15~~ | **폐기(v3).** 가정이 아니라 확인된 사실이며 반대 방향으로 판명. 5.3.1 참조 | — | — |
| ~~A18~~ | **결정됨 (2026-09-14).** marketing은 **별도 Resend 계정**을 쓰고 transactional과 suppression 목록을 공유하지 않습니다 | 5.3.1. 결정 시점 등재 0건이라 이전 비용이 없었고, port가 이미 `MARKETING_RESEND_API_KEY`를 별도로 요구합니다 | 가정이 아니라 결정입니다. **§5.3.1 결정 3(비이메일 복구 수단 의무화)은 따라오지 않습니다.** 결정 4(hard bounce 공유)는 계속 유효하며, 이제 `SuppressionCause`가 유일한 공유 지점입니다 |
| ~~A19~~ | **결정됨(v4).** 방식 B 승인. 자격증명은 저장하지 않습니다 | 검토 승인 2026-08-21 | 가정이 아니라 결정입니다 |
| ~~A16~~ | **완화(v3).** 방식 B에서는 worker가 재발송하지 않고 정리·관측만 하므로 **상시 프로세스가 필요 없습니다.** 1분 주기 cron으로 충분 | 9.4a-3 | 방식 A를 택하면 다시 제약이 됩니다 |
| **A17 (갱신 2026-09-14)** | ~~8개로 충분~~ **9개가 필요합니다.** Q1 검토에서 스위스를 `EU`에서 분리하기로 했습니다 | EEA가 아니고 UWG art. 3(1)(o)·revFADP·감독기관·이전 근거가 모두 별개(검토 기록 §4.5) | **구현 완료 (2026-09-14)**: `CH` profile 신설 + resolver·country map 분리 + `EU`·`CH` footer에 `abn` 추가. 값이 같아도 근거가 다르면 행을 나눕니다. `privacy_link` block만 보류(검토 기록 §9-3) |

---

## 23. 출처 목록

### 규제 (관할권 / 확인일 2026-08-21)

**EU/EEA**
- [Regulation (EU) 2016/679 (GDPR) — 제3조·제27조, EUR-Lex](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32016R0679)
- [EDPB Guidelines 3/2018 — GDPR의 영토적 적용범위, 최종본](https://www.edpb.europa.eu/sites/default/files/files/file1/edpb_guidelines_3_2018_territorial_scope_after_public_consultation_en_1.pdf)
- [Directive 2002/58/EC (ePrivacy Directive), 제13조 — EUR-Lex](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32002L0058)
- [EDPB Opinion 5/2019 — ePrivacy Directive와 GDPR의 상호작용](https://www.edpb.europa.eu/sites/default/files/files/file1/201905_edpb_opinion_eprivacydir_gdpr_interplay_en_0.pdf)
- [EDPB Guidelines 1/2024 — legitimate interest](https://www.edpb.europa.eu/system/files/2024-10/edpb_guidelines_202401_legitimateinterest_en.pdf)
- [Regulation (EU) 2016/679 (GDPR) — 제8조 아동의 동의 연령](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32016R0679) (기본 16세, 회원국이 13세 미만으로는 하향 불가)

**영국**
- [ICO — Guidance on direct marketing using electronic mail](https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guidance-on-direct-marketing-using-electronic-mail/)
- [ICO — Electronic mail marketing (Guide to PECR)](https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guide-to-pecr/electronic-and-telephone-marketing/electronic-mail-marketing/)
- [ICO — Data (Use and Access) Act 2025: privacy and electronic communications](https://ico.org.uk/about-the-ico/what-we-do/legislation-we-cover/data-use-and-access-act-2025/the-data-use-and-access-act-2025-duaa-summary-of-the-changes/privacy-and-electronic-communications/) (reg. 22(3A) 신설, 2026-02-05 시행)
- [ICO 보도 (2026-04) — 자선단체 soft opt-in](https://ico.org.uk/about-the-ico/media-centre/news-and-blogs/2026/04/charities-given-new-flexibility-to-contact-supporters-under-data-law-change/)

**미국**
- [FTC — CAN-SPAM Act: A Compliance Guide for Business](https://www.ftc.gov/business-guidance/resources/can-spam-act-compliance-guide-business)
- [FTC — Candid answers to CAN-SPAM questions](https://www.ftc.gov/business-guidance/blog/2015/08/candid-answers-can-spam-questions)
- [FTC — CAN-SPAM Act (법령 페이지)](https://www.ftc.gov/legal-library/browse/statutes/controlling-assault-non-solicited-pornography-marketing-act-2003-can-spam-act)
- [15 U.S.C. 7707 — Effect on other laws (선점)](https://uscode.house.gov/view.xhtml?req=granuleid%3AUSC-prelim-title15-section7707)
- [Cornell LII — CAN-SPAM Act preemption](https://law.cornell.edu/wex/inbox/can-spam_act_preemption)

**캐나다**
- [CRTC — Guidance on Implied Consent (CASL)](https://crtc.gc.ca/eng/com500/guide.htm)
- [CRTC — Frequently Asked Questions about CASL](https://crtc.gc.ca/eng/com500/faq500.htm)
- [CRTC — Express consent versus implied consent (인포그래픽)](https://crtc.gc.ca/pubs/casl_infograph3_eng.pdf)
- [ISED — Getting consent to send email](https://ised-isde.canada.ca/site/canada-anti-spam-legislation/en/getting-consent-send-email)

**호주**
- [ACMA — Avoid sending spam](https://www.acma.gov.au/avoid-sending-spam)
- [ACMA — Email and SMS unsubscribe rules (Fact sheet, 2024-05)](https://www.acma.gov.au/sites/default/files/2024-05/Fact%20sheet%20-%20email%20and%20SMS%20unsubscribe%20rules.pdf)
- [ACMA — Telemarketing and e-marketing: common issues and mistakes](https://www.acma.gov.au/telemarketing-and-e-marketing-common-issues-and-mistakes)
- [Spam Act 2003 — Federal Register of Legislation](https://www.legislation.gov.au/C2004A01214/latest)

**한국**
- [국가법령정보센터 — 정보통신망 이용촉진 및 정보보호 등에 관한 법률](https://www.law.go.kr/%EB%B2%95%EB%A0%B9/%EC%A0%95%EB%B3%B4%ED%86%B5%EC%8B%A0%EB%A7%9D%EC%9D%B4%EC%9A%A9%EC%B4%89%EC%A7%84%EB%B0%8F%EC%A0%95%EB%B3%B4%EB%B3%B4%ED%98%B8%EB%93%B1%EC%97%90%EA%B4%80%ED%95%9C%EB%B2%95%EB%A5%A0)
- [국가법령정보센터 — 정보통신망법 제50조](https://www.law.go.kr/LSW/lsLawLinkInfo.do?chrClsCd=010202&lsJoLnkSeq=1000688185&lsId=000030)
- [정보통신망법 시행령 [별표 6] 영리목적의 광고성 정보의 명시사항 및 명시방법](https://www.law.go.kr/flDownload.do?flSeq=41072496)
- [국가법령정보센터 — 정보통신망법 시행령](https://www.law.go.kr/LSW/lsInfoP.do?lsiSeq=260797)
- [국가법령정보센터 — 시행령 제62조의3(수신동의 여부의 확인)](https://www.law.go.kr/LSW/lsSideInfoP.do?docCls=jo&joBrNo=03&joNo=0062&lsiSeq=284861&urlMode=lsScJoRltInfoR) — 의무는 **고지**(수신동의 사실, 동의일, 유지/철회 방법)이며 무응답 자동 만료 규정 없음. 확인일 2026-08-21(검토 확인). 이 환경에서 `law.go.kr` egress가 차단되어 원문 대조는 구현자가 수행
- [방송통신위원회 — 법령정보](https://kcc.go.kr/user.do?boardId=1098&dc=K02030400&mode=view&page=A02030400)
- 방송통신위원회/KISA 「스팸 방지를 위한 정보통신망법 안내서」(2020)

**일본**
- [소비자청 — 특정전자메일의 송신의 적정화 등에 관한 법률](https://www.caa.go.jp/policies/policy/consumer_transaction/specifed_email/)
- [총무성 — 특정전자메일의 송신 등에 관한 가이드라인](https://www.soumu.go.jp/main_content/000060967.pdf)
- [총무성 — 팸플릿 (opt-in 방식, 동의를 증명하는 기록의 보존)](https://www.soumu.go.jp/main_sosiki/joho_tsusin/d_syohi/pdf/m_mail_pamphlet.pdf)
- [e-Gov — 특정전자메일법 시행규칙](https://laws.e-gov.go.jp/law/414M60000008066/)
- [e-Gov — 특정전자메일법](https://laws.e-gov.go.jp/law/414AC0100000026)
- [총무성 — 국민을 위한 사이버시큐리티 사이트: 특정전자메일법](https://www.soumu.go.jp/main_sosiki/cybersecurity/kokumin/basic/legal/08/)

**싱가포르**
- [Spam Control Act 2007 — Singapore Statutes Online](https://sso.agc.gov.sg/Act/SCA2007)
- [PDPC — Advisory Guidelines on Requiring Consent for Marketing Purposes (2015-05-08)](https://www.pdpc.gov.sg/-/media/Files/PDPC/PDF-Files/Advisory-Guidelines/advisoryguidelinesonrequiringconsentformarketing8may2015.pdf)
- [IMDA — Best Practices for Organisations (Unsolicited Communications)](https://www.imda.gov.sg/infocomm-regulation-and-guides/unsolicited-communications/best-practices-for-organisations)

### 제공자 공식 문서 (확인일 2026-08-21)

- [Resend — Email Suppressions](https://resend.com/docs/dashboard/emails/email-suppressions) — **suppression은 team(계정) 전체의 전 도메인에 적용.** 확인일 2026-08-21, 표현 재확인 2026-09-14(검토자 제시 + API 표면 + 공개 문서 문구 교차 확인)
- [Resend — Managing Webhooks](https://resend.com/docs/webhooks/introduction)
- [Resend — Managing Webhooks via API (changelog)](https://resend.com/changelog/managing-webhooks-via-api)
- [Resend — Security](https://resend.com/docs/security)
- [Resend — GDPR](https://resend.com/security/gdpr)
- [Resend — Data Processing Addendum](https://resend.com/legal/dpa)
- [Resend — Subprocessors](https://resend.com/legal/subprocessors)
- [Resend — SOC 2](https://resend.com/security/soc-2)
- [Resend — Data Privacy Framework Certification (changelog)](https://resend.com/changelog/data-privacy-framework-certification)
- [Postmark — Message Streams](https://postmarkapp.com/message-streams)
- [Postmark — How to create and send through Message Streams](https://postmarkapp.com/support/article/how-to-create-and-send-through-message-streams)
- [Postmark — Best practices for bulk broadcast sending](https://postmarkapp.com/guides/best-practices-for-broadcast-sending)
- [AWS — Using the Amazon SES account-level suppression list](https://docs.aws.amazon.com/ses/latest/dg/sending-email-suppression-list.html)
- [AWS — Configuration set-level suppression](https://docs.aws.amazon.com/ses/latest/dg/sending-email-suppression-list-config-level.html)

**2026-09-14 재확인:** Resend DPA·GDPR·region·Documents·message storage·subprocessor
문서와 미국 상무부 DPF 명부를 다시 확인했다. DPA와 subprocessor 목록의 업데이트일은
2026-08-27이다. DPF는 EU·UK Non-HR data에 대해 `Active - Re-certification under
Review`이고 Swiss–U.S. DPF 표시는 없다. 상세 판정과 TIA 초안은
[Resend DPA·SCC 검토 기록](../../.github/audits/resend-dpa-scc-review-2026-09-14.md)에
보존한다. 공개 PDF에서 명시적으로 보이지 않는 SCC Annex I.C 관할 감독기관과 UK
Addendum Part 1 정보는 현재 활성 DPF 이전의 선행조건으로 두지 않는다. Resend 문의는
DPF 중단·기업 감사·감독기관 요구·고위험 처리 시에만 실행해 서면 답변 또는 보완문서를
확보한다. 계정 Documents PDF는 공개 사전서명본과 바이너리가 같았다(SHA-256
`F028A0D8C49850DCA8CA2959ECD6E853095C55017BF72395567B787DD44C42EF`). 두 발송
domain은 tracking subdomain 미구성으로 open/click tracking이 비활성이며, SMTP TLS는
`Opportunistic`이다.
- [AWS — Creating configuration sets in SES](https://docs.aws.amazon.com/ses/latest/dg/creating-configuration-sets.html)
- [AWS — Regions and Amazon SES](https://docs.aws.amazon.com/ses/latest/dg/regions.html)
- [AWS — Managing lists and subscriptions in Amazon SES](https://docs.aws.amazon.com/ses/latest/dg/lists-and-subscriptions.html)

### 저장소 내부 근거

- `lib/email.ts`, `lib/notificationDeliveries.ts`, `lib/notificationRetryCore.ts`,
  `lib/notificationDeliveryJob.ts`
- `lib/accountEmails.ts`, `lib/billingEmails.ts`, `lib/emailLoginEmails.ts`,
  `lib/feedbackLifecycleEmails.ts`, `lib/supportNotificationEmail.ts`,
  `lib/emailTypography.ts`, `lib/emailValidation.ts`
- `lib/analyticsConsentPolicy.ts`, `lib/billingMarkets.ts`, `lib/billingCurrency.ts`
- `prisma/schema.prisma` (`User`, `UserSettings`, `NotificationDelivery`,
  `AdminActionApproval`, `AdminAuditLog`, `AppSetting`, `PrivacyRequest`,
  `StripeWebhookEventLog`, `ScheduledJobRun`, `AdminRetentionRun`)
- `app/(site)/(application)/layout.tsx`, `app/api/analytics/consent-policy/route.ts`
- `.github/audits/notification-delivery-queue-2026-08-01.md`
- `AGENTS.md`, `docs/ui-contracts/settings-navigation.md`,
  `docs/ui-contracts/admin-console-ia.md`, `docs/ui-contracts/typography.md`,
  `docs/policy/shared-packages.md`, `docs/policy/trace-feedback-automation.md`

---

## 승인 결과 및 착수 조건

**2026-08-21 승인.** 이 문서는 이 시점부터 **ADR**이며, 아래 결정은 변경하려면
새 개정과 재승인이 필요합니다.

**v1(2026-08-21)에서 조건부 승인된 것 — 당시의 기록이며, 그중 하나는 이후
개정됐습니다:**
1. 8절의 제공자 결정 (Resend 유지 + 얇은 port)
2. outbox / consent / suppression / jurisdiction 계층 분리
3. ~~5.1의 C1(전역 opt-in), C8(soft opt-in 미사용)~~ — **2026-09-16 승인 A·C가
   개정했습니다**(v29, D4). 지금의 C1은 **수신자 국가 rule + 호주 발신자
   authority의 이중 판정**이고 C8은 **국가 rule이 허용하는 곳에서만 묵시적 동의**
   입니다(5.1.1). 이 줄을 지우지 않는 이유는 22절의 다른 승인 기록과 같습니다 —
   한 번 그렇게 정했다는 사실이 없어지면 왜 개정했는지에 답할 수 없습니다
4. 15절의 MVP 범위와 "만들되 끄는" 항목 목록

### 확정된 결정

| # | 결정 | 근거 |
|---|---|---|
| D1 | 제공자는 **Resend 유지**, `lib/email.ts` 자리에 얇은 `EmailProviderPort`. 구현체는 하나 | 8.1, 8.2 |
| D2 | **outbox 도입** — 2.4의 fire-and-forget 경로를 전부 큐로 | 9.1, 15 M1 |
| D3 | credential은 **방식 B / credential synchronous lane**. 자격증명 미저장, 자동 재발송 없음 | 9.4a-3 |
| D4 | ~~**전역 opt-in(C1)**, **soft opt-in 미사용(C8)**~~ → **국가 rule + 호주 발신자 authority의 이중 판정** | 5.1, 5.1.1, 5.6 — **2026-09-15 승인(`mposition`) 뒤 2026-09-16에 개정됐습니다**(승인 A·C, 제품 소식 재설계 초안 §11). 21절 Q2는 개정 이전 상태에 대한 해소입니다 |
| D5 | 관할권은 **요청마다 관측한 IP로 판정하지 않음**. marketing은 판정된 관할권(`high`, 또는 2026-09-29 개정 뒤의 기록된 IP 추정 `estimated`)을 요구하고, 미확정이면 보류 | 6.2, 6.3 — 2026-09-29에 개정됐습니다(S0). `lib/emailJurisdictionSeed.ts`의 ZZ profile 설명 문장("high가 아니면 거절")은 seed 내용이라 그대로 두었고, ZZ에서는 profile이 없어 여전히 marketing이 나가지 않습니다 |
| D6 | 국가별 규칙은 **`JurisdictionProfile` + `EmailPolicyVersion`** 데이터. profile 8개 + 국가 매핑 (**v5에서 9개** — 데이터 변경이라는 D6의 취지 그대로입니다) | 10.2 |
| D7 | **MVP는 Resend transactional 전용.** marketing 도메인·API 키를 만들지 않음 | 5.3.1, 15 M1b |
| D8 | `renderedHash`는 **키 있는 HMAC + 키 버전**, 검증 키 보관 하한은 legal 7년 | 10.3-6, 10.3-7 |
| D9 | **EU를 출시 지역에 유지하고 GDPR 제27조 EU 대리인을 최대한 빠른 시일 내 지정.** 지정 전 기간은 면제가 아니라 알려진 일시적 compliance gap | 21절 Q18, EU 대리인 검토 기록 |

### 착수 전 남은 것

1. ~~**`node_modules` 설치 후 Next 16.3.0 문서 확인**(2.1, A13)~~ — **해소
   (2026-08-21).** Route Handler는 기본 비캐시이고 `after()`는 응답 이후 실행이라
   credential lane에 부적합하다는 것을 읽었습니다. 결과는 9.7에, 해소 기록은 22절
   A13에 있습니다.
2. **21절 법률 질문 후속.** Q8은 해소됐습니다 — 사업자 정보 실제 값이
   2026-09-14 production에 배포됐고 `/api/ready`의 `emailBusinessIdentity`가
   `true`입니다(`docs/ops/email-sending-domains.md` §1.3). Q11은 Customer 법적 명칭과 확인 가능한 최초 계정·결제일의 내부 기록,
   TIA 대표 승인, `/privacy` 반영이 남았습니다. SCC/UK Addendum에 대한 Resend 문의는
   DPF 중단·기업 감사·감독기관 요구·고위험 처리 전까지 보류하며, 정확한 Terms
   수락일을 찾지 못하는 것만으로 현재 transactional 발송을 차단하지 않습니다.
   Q18은 production aggregate 확인까지 완료했고 저장된 EEA 신호는 모두 0이었습니다.
   대표는 2026-09-14 **EU 출시 유지 + EU 대리인을 최대한 빠른 시일 내 지정**을
   승인했습니다. 사업 경로 결정은 끝났고 provider·요금제 선택, 서면 위임과
   `/privacy` 반영이 남았습니다. 이 결정은 EU marketing의 Q1을 자동 해소하지
   않습니다. **Q8·Q12·A18은 각자 따로 해소됐습니다** — Q8은 2026-09-14(사업자
   정보 배포), Q12는 2026-09-14(`/privacy`의 이메일 처리 고지), A18은
   2026-09-14(별도 Resend 계정). 셋 다 이 D9 결정이 해소한 것이 아니라 같은 무렵
   별개로 닫힌 것이고, 그래서 여기에 묶여 있었습니다.
3. **브랜치 정책 확인.** 이 문서의 작업은 `claude/to-develop/...` 브랜치에서
   진행합니다 — `to-develop` 경로 조각이 있는 브랜치만 develop 자동 PR 대상입니다
   (AGENTS.md). v1을 쓸 당시의 브랜치는 그 조각이 없었고, 그 이름은 더 이상
   존재하지 않아 지웠습니다.

### marketing 활성화 전에 결정할 것 (MVP 착수를 막지 않음)

- ~~**A18**~~ — **결정됨 (2026-09-14): 별도 계정.** 위 22절 참조.
- **A14**(자동 opt-out 채택), **A2**(EU 리전), **A3**(일본), **A4**(중국),
  **A1**(B2C/B2B) — **다섯이 남았습니다**. ~~**A5**~~(opt-in 비용)는 2026-09-16
  개정으로 전제가 사라져 결정할 것이 없고, ~~**A17**~~(profile 개수)은 v5에서
  9개로 확정됐습니다.

### 참고 — v2에서 승인된 항목
5. **9.4a credential synchronous lane** — 세 행 한 트랜잭션, 만료 코드 미발송,
   "다시 보내기" UI, 실패를 숨기지 않는 응답
6. **5.5의 고지/만료 분리** — 자동 opt-out을 기본 OFF로 두는 것
7. **6.3의 marketing 보류 정책** — 관할권이 확정되지 않으면 보내지 않고, 대신
   opt-in 시점에 국가를 필수 수집. 정렬("더 엄격한 쪽")은 폐기
8. **10.2의 profile/country 분리** — profile 8개 + 매핑 테이블
9. **10.3의 `renderDataSnapshot`** — 90일(legal 7년) 보관, 암호화, 최소화

**22절의 결정 필요 항목 (v1 5건 + v2 4건):**
A15는 확인된 사실로 판명되어 폐기, A16과 A19는 방식 B 확정으로 해소되었습니다.
남은 항목은 위 "marketing 활성화 전에 결정할 것"에 정리되어 있습니다.

**병렬로 시작할 수 있는 것:** 21절의 법률 질문 후속(Q8·Q13·Q15·Q17은 해결).
Q11의 공개 계약·계정
PDF·tracking 설정 검토는 완료됐고, Customer 내부 기록과 `/privacy` 반영을 이어서
진행합니다. 이 후속조치는 Resend 회신을 요구하지 않으며 현재 transactional 발송과
MVP 착수를 차단하지 않습니다. SCC/UK Addendum에 대한 Resend 서면 문의는 정해진
fallback 재검토 조건이 발생할 때만 실행합니다.

**MVP 착수는 위 A/B 결정만 있으면 가능합니다.** 5.3.1의 계정 분리 결정(A18)은
marketing 활성화의 선행 조건이었고 **2026-09-14에 내려졌습니다**(별도 Resend
계정). 애초에 MVP의 선행 조건은 아니었습니다 — MVP가 marketing을 포함하지 않기
때문입니다. 다만 M1b가 "marketing 도메인·API 키를 만들지 않는다"를
산출물 기준으로 못박습니다.

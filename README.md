# 바이브코딩 과학 수업 도구

시험 후 과학 시간 4차시 동안 학생들이 제미나이로 과학 개념 게임이나 학급 앱을 만들고, 반 안에서 함께 플레이하고 좋아요를 누르는 수업을 위한 도구입니다. (16개 반 × 약 30명, 1인 1작품, 크롬북 기준)

| 구성 | 위치 | 설명 |
|---|---|---|
| 학생용 앱 (메인 화면) | `site/index.html` | 로그인, 서약 서명, 기획서, 제작 일지, 게임 제출, 좋아요 |
| 갤러리 | `site/gallery/` | 반별 작품 목록과 플레이 화면. 앱의 4차시 탭 안에도 들어가 있고, 단독 주소(`…/gallery/`)로도 열림 |
| 제출 서버 | `apps-script/Code.gs` | 구글 시트에 붙는 앱스크립트. 로그인, 글·게임 제출, 좋아요, 선생님 관리자 화면. 설정은 `docs/APPS-SCRIPT-TEST.md` |
| 수합·공개 스크립트 | `tools/` | 제출 파일 점검(`ingest.py`), 공개(`publish.py`), 좋아요 순위(`tally.py`) |
| (옛) 폼 구성안 | `docs/FORMS.md` | 예전 구글 폼 방식. 지금은 쓰지 않음(되돌릴 때만 참고) |
| 명세 | `SPEC.md` | 요구사항과 결정 사항 |

## 전체 흐름

```
학생: 앱에서 로그인(처음이면 등록) → 서약 → 기획·제작 기록 [제출하기]
      Canvas 코드를 앱에 붙여넣어 [선생님께 제출하기]  (구글 시트·드라이브에 저장됨)
교사: 관리자 화면에서 [이 반 내려받기] → zip 을 ingest.py 로 점검 → review.csv 에서 승인(Y)
      → publish.py 로 공개 → git push → GitHub Pages 갤러리에 반영
      (Claude 에게 "이 반 점검하고 올려 줘"라고 시켜도 됨. 공개 직전에는 꼭 확인함)
학생: 앱 4차시 탭의 우리 반 갤러리에서 작품 플레이 → 마음에 드는 작품마다 ♡ 좋아요(자기 작품은 막힘)
교사: 갤러리 공개 뒤 관리자 화면에 작품 번호 명단(mapping.csv) 올리기 → 학생이 좋아요를 누를 수 있음(자기 작품은 막힘)
      → 관리자 화면 [좋아요 순위 보기] 또는 python tools/tally.py likes.csv
```

공개되는 파일 이름과 갤러리 화면에는 **학번·이름이 나오지 않습니다.** 대응표(`private/mapping.csv`)는 선생님 컴퓨터에만 있고 저장소에 올라가지 않습니다(`.gitignore`로 제외).

## 관리자 화면에서 바로 공개하기 (`apps-script/Publish.gs`)

내려받기·`ingest.py`·`publish.py`·`git push` 대신, 관리자 화면의 **갤러리 공개**에서 [점검하기] → [실행해 보기] → [선택한 작품 공개]를 누릅니다. 작품 번호 명단도 자동으로 저장됩니다.

처음 한 번: ① 이 저장소만 대상으로 Contents 읽기/쓰기 토큰을 만들어 스크립트 속성 `GITHUB_TOKEN`에 저장 ② 앱스크립트에 `Code.gs` 교체, `Publish.gs` 추가 ③ 편집기에서 `checkGitHub` 실행 ④ 배포 관리에서 새 버전으로 배포. 금칙어는 시트 `Banned` 탭에 한 줄에 하나씩 적습니다.

주의: `publish.py`와 섞어 쓰지 마세요. 시트 `Published` 탭은 지우지 마세요. 첫 화면 그림은 배포할 때 GitHub Actions가 만듭니다(아래). 1MB 초과 예외 승인은 없습니다.

### 첫 화면 그림 (배포 때 자동)

`main`에 올라갈 때마다 GitHub Actions(`.github/workflows/pages.yml`)가 공개된 게임을 열어 첫 화면 그림을 찍고, 배포되는 `site/data/class*.json`에 `img`를 넣습니다. 그림은 저장소에 커밋되지 않고 배포되는 사이트에만 들어갑니다.

- 학생 코드는 배포 권한이 없는 별도 job(`thumbs`)에서, 인터넷이 막힌 사용자로 실행합니다. 차단이 확인되지 않으면 그림을 만들지 않습니다.
- 배포 job은 받은 그림을 점검(공개 목록에 있는 작품인지, 진짜 JPEG인지, 300KB 이하인지)한 뒤에만 넣습니다.
- 그림 만들기가 실패해도 배포는 되고, 그 작품은 제목 카드로 보입니다. 바뀌지 않은 게임은 다시 찍지 않습니다(캐시).

## 왜 별도 조직에 두는가

브라우저는 `176-oss.github.io` 아래의 모든 페이지를 저장소와 상관없이 같은 사이트로 봅니다. 같은 사이트의 페이지끼리는 브라우저 저장소(로그인 토큰, API 키, 앱 데이터)를 함께 볼 수 있습니다. 그래서 학생 작품은 교사용 앱(`176-oss.github.io`의 출결, 생기부)과 다른 사이트인 `176-oss-gallery` 조직에 둡니다. 게임 파일 주소를 주소창에 직접 열면 갤러리의 sandbox 밖에서 실행되므로, 주소를 분리하는 것이 유일한 확실한 방어입니다.

> **주의:** 이 저장소를 `176-oss` 계정 아래로 되돌리지 마세요. 학생 작품, 외부에서 받은 HTML, 시험용 페이지를 `176-oss.github.io` 아래에 올리지 마세요.

## 처음 한 번만 하는 준비

1. **Python 확인:** 터미널에서 `python --version`(윈도우는 `py --version`)을 입력해 3.9 이상인지 확인합니다.
2. **첫 화면 그림 도구 설치(권장):** `pip install playwright` 후 `playwright install chromium`. 갤러리에 게임 첫 화면을 그림으로 보여 주는 데 씁니다. 설치하지 않으면 그림 대신 색 카드에 게임 이름이 나옵니다.
3. **저장소 받기:** `git clone https://github.com/176-oss-gallery/vibe-coding-class` 후 그 폴더로 이동합니다.
4. **학생 명단(선택):** `private/roster.csv`를 만들고 첫 줄에 `학번,이름`, 아래에 학생을 한 줄씩 적습니다. 미제출 명단과 다른 학생 이름 점검에 쓰입니다. (`private/`는 올라가지 않습니다.)
5. **금칙어(선택):** `tools/banned_words.example.txt`를 `private/banned_words.txt`로 복사해 한 줄에 하나씩 학교 기준에 맞게 채웁니다.
6. **GitHub Pages 켜기:** 저장소의 Settings → Pages → Source를 **GitHub Actions**로 선택합니다. 이후 `main`에 `site/` 변경이 올라가면 자동 배포됩니다. 주소는 `https://176-oss-gallery.github.io/vibe-coding-class/` 입니다.
7. **제출 서버 연결:** 구글 시트와 앱스크립트를 만들어 배포하고(`docs/APPS-SCRIPT-TEST.md` 1~2장), 웹앱 주소를 `site/index.html` 맨 위 `CONFIG.WEB_APP_URL`에 넣습니다(현재 시험용 주소가 들어 있습니다). 비워 두면 제출 기능이 안내만 보여 줍니다. 학생 접속 주소는 `…/vibe-coding-class/` 입니다(앱이 메인 화면).
8. **관리자 화면 설정:** 스크립트 속성 `ADMIN_KEY`, `ADMIN_PASSWORD`를 넣습니다(`docs/APPS-SCRIPT-TEST.md` 2-1).

## 차시별 교사 할 일

| 시점 | 할 일 |
|---|---|
| 수업 전 | 시트의 시험 기록(Accounts·Submissions·Notes·Votes·Roster의 시험 줄, 드라이브 시험 파일)을 지우고, Config `submit_per_minute`가 `5`인지 봅니다. |
| 1차시 후 | 관리자 화면 [글 내려받기 (CSV)]로 기획서와 서약을 확인합니다. 서약 미확인 명단은 이 CSV를 아래 `--form1`에 씁니다. |
| 3차시 후 | 관리자 화면에서 반별 zip을 내려받아 `ingest.py`를 실행합니다. |
| 4차시 전 | `review.csv`를 확인·승인하고 `publish.py`로 공개한 뒤 push합니다. |
| 4차시 | 갤러리 주소를 안내하고, 앱 4차시 탭에서 좋아요를 받습니다. 끝나면 시트 Config `vote_open`을 `FALSE`로 닫고 `tally.py`로 집계합니다. |

## 명령어

```bash
# 1) 제출 파일 점검 (폴더 또는 .zip)
python tools/ingest.py 내려받은.zip --roster private/roster.csv --form1 notes_all.csv

# 2) private/review.csv 를 엑셀·구글 시트로 열어 확인하고 승인 칸에 Y 입력
#    (직접 플레이해 본 작품만 승인하세요. 상태가 '실패'인 작품은 승인해도 공개되지 않습니다.)

# 3) 공개 (승인에서 빠진 작품은 공개 목록에서 제거됩니다)
python tools/publish.py
python tools/publish.py --dry-run          # 실제로 쓰지 않고 결과만 보기
python tools/publish.py --approve-pass     # 점검 '통과' 작품을 한꺼번에 승인 (직접 확인한 뒤에만)
python tools/publish.py --remove 20315     # 한 작품 비공개로 전환
python tools/publish.py --no-thumbs        # 첫 화면 그림 없이 빠르게 공개 (그림은 작품당 약 1초)

# 4) 올리기
git add site && git commit -m "작품 공개" && git push

# 5) 좋아요 순위 (관리자 화면의 [좋아요 내려받기 (CSV)] 파일)
python tools/tally.py likes.csv
```

`review.csv` 칸 설명: **상태**(통과/경고/실패), **사유**(점검 내용), **제목**·**설명**(학생이 앱에서 적은 갤러리용 게임 이름·한 줄 설명, 직접 고칠 수 있음), **승인**(Y), **크기예외**(1~2MB 작품을 허용할 때 Y).
같은 학생이 다시 제출해 파일 내용이 바뀌면 승인이 자동으로 지워져 다시 확인해야 합니다.

## 자동 점검 항목

| 점검 | 결과 |
|---|---|
| 외부 주소, 외부 파일(script·link·@import) | 실패 (아래 허용 목록은 제외) |
| 허용 목록: three.js, Tone.js, tailwind, 구글 글꼴(`fonts.googleapis.com`·`fonts.gstatic.com`, 미리 연결 줄 포함) | 경고 (학교 인터넷에서 열리는지 확인) |
| CSS로만 허용: font-awesome 아이콘(`cdnjs.cloudflare.com/ajax/libs/font-awesome/`), pretendard 글꼴(`cdn.jsdelivr.net/gh/orioncactus/pretendard`). `<script src>`나 `.js` 주소로 부르면 실패 | 경고 |
| fetch·XMLHttpRequest·WebSocket·window.open·document.cookie | 실패 |
| 이메일·전화번호 형태, 작성자의 학번·이름이 코드나 제목에 있음 | 실패 |
| 금칙어 | 실패 |
| 크기 1MB 초과 | 실패 (1~2MB는 크기예외 Y로 허용 가능, 2MB 초과는 불가) |
| HTML 전체가 아님 | 실패 |
| 크기 500KB 이상, 제목 없음, eval, 저장 기능(localStorage), 다른 학생 이름처럼 보이는 글자 | 경고 |

자동 점검은 **보조 장치**입니다. 글이나 그림이 부적절한지는 점검하지 못하므로, 공개 전에 선생님이 직접 플레이해 보세요.

## 공개 게임의 보호 장치

- 갤러리는 게임을 분리된 상자(`sandbox`, `allow-same-origin` 없음) 안에서 실행합니다. 게임은 다른 작품이나 학생 앱의 저장 데이터를 읽을 수 없습니다.
- `publish.py`가 공개 파일 맨 앞에 보안 규칙(CSP)을 넣어 게임이 인터넷으로 요청을 보내지 못하게 합니다. 그래서 게임 안의 점수 저장(localStorage)은 갤러리에서 동작하지 않을 수 있습니다.
- 게임 제목은 항상 글자로만 표시되어, 제목에 코드가 들어 있어도 실행되지 않습니다.

## 용량

작품 1개 상한은 1MB입니다. GitHub Pages 사이트 한도는 1GB이고, `publish.py`가 실행할 때마다 총 용량을 알려 줍니다. 600MB를 넘으면 저장소를 반 묶음별로 나누세요. 같은 작품을 여러 번 바꿔 올리면 git 기록이 쌓이므로, 공개는 3차시가 끝난 뒤 한 번에 하는 것을 권합니다.

## 개발과 테스트

```bash
python tests/test_tools.py                    # 수합·공개·집계 스크립트 (표준 라이브러리만 필요)
node tests/test_apps_script.js                # 제출 서버 로직 (Node 필요)
pip install playwright && playwright install chromium
python tests/test_app.py                      # 학생용 앱
python tests/test_gallery.py                  # 가상 제출 480개 → 갤러리까지 전체 확인
```

## 문제 해결

| 증상 | 확인할 것 |
|---|---|
| 갤러리에 "목록을 불러오지 못했어요" | 파일을 더블클릭해 연 것이 아니라 Pages 주소로 접속했는지 확인하세요. |
| 게임이 갤러리에서 안 움직임 | `review.csv`의 사유에서 `STORAGE`(저장 기능) 경고를 확인하고, 해당 기능을 빼도록 학생에게 안내하세요. |
| `ingest.py`가 학번을 못 읽음 | 학생이 앱의 [내려받기]로 만든 파일인지 확인하세요. 표식이 없으면 파일 이름에서 학번을 추정하고 경고를 표시합니다. |
| 학생이 "제출 서버 주소가 설정되지 않았어요" | `site/index.html`의 `CONFIG.WEB_APP_URL`이 비어 있습니다. |
| 제출이 "서버가 느려요"로 실패 | 구글 서버가 바쁜 것입니다. 잠시 뒤 다시 누르게 하세요(앱이 자동으로 몇 번 다시 시도합니다). |
| 학생이 로그인 못 함 | 관리자 화면에서 그 학생을 [초기화]하면 잠금이 풀리고, 학생이 학번으로 로그인한 뒤 새 비밀번호를 정합니다. |

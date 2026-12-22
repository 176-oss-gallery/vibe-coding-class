/* apps-script/Publish.gs 테스트 (가짜 시트·드라이브·GitHub). 실행: node tests/test_publish.js */
'use strict';
const vm = require('vm'), fs = require('fs'), path = require('path'), assert = require('assert'), crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..');
const G = { console };
vm.createContext(G);
for (const f of ['Code.gs', 'Publish.gs']) vm.runInContext(fs.readFileSync(path.join(ROOT, 'apps-script', f), 'utf8'), G, { filename: f });
const J = (v) => JSON.parse(JSON.stringify(v));

const game = (t, extra) => '<!-- vibe-submit:20315|김하늘 -->\n<!-- vibe-info:' + encodeURIComponent(JSON.stringify({ t, d: '설명' })) +
  ' -->\n<!DOCTYPE html><html><head><title>x</title></head><body>' + (extra || '') + '</body></html>';

function world() {
  const w = { files: { f1: game('전기 게임'), f2: game('나쁜 게임', '<script src="a.js"></script>') }, published: [], gallery: [], commits: [], repo: {}, fail: 0 };
  for (let c = 1; c <= 16; c++) w.repo['site/data/class' + String(c).padStart(2, '0') + '.json'] = JSON.stringify({ class: c, games: [] });
  let pending = null;
  w.deps = {
    readSubmissions: () => [{ id: '20315', version: 1, fileId: 'f1' }, { id: '20316', version: 1, fileId: 'f2' }],
    readLikes: () => w.likes || [], zipFiles: (items) => { w.zipped = items; return { b64: 'UEsFBg==' }; },
    readAccounts: () => [{ id: '20315', name: '김하늘' }, { id: '20316', name: '이바다' }],
    readFile: (id) => w.files[id], readBanned: () => [],
    readPublished: () => J(w.published), writePublished: (r) => { w.published = J(r); }, writeGallery: (r) => { w.gallery = J(r); },
    sha256Hex: (t) => crypto.createHash('sha256').update(t).digest('hex'),
    now: () => new Date('2026-12-09T00:00:00Z'), random: Math.random,
    decodeBase64: (t) => Buffer.from(t, 'base64').toString('utf8'),
    tryPubLock: () => true, releasePubLock: () => {}, log: () => {},
    github: (m, p, body) => {
      if (w.fail) return { code: w.fail, json: {} };
      if (p.includes('/git/ref/')) return { code: 200, json: { object: { sha: 'h' } } };
      if (m === 'get' && p.includes('/git/commits/')) return { code: 200, json: { tree: { sha: 't' } } };
      if (p.includes('/contents/')) {
        const f = p.split('/contents/')[1].split('?')[0];
        return { code: 200, json: { content: Buffer.from(w.repo[f]).toString('base64') } };
      }
      if (p.endsWith('/git/trees')) { pending = body.tree; return { code: 201, json: { sha: 't2' } }; }
      if (p.endsWith('/git/commits')) { w.message = body.message; return { code: 201, json: { sha: 'c2' } }; }
      pending.forEach((e) => { if (e.sha === null) delete w.repo[e.path]; else w.repo[e.path] = e.content; });
      w.commits.push(w.message);
      return { code: 200, json: {} };
    }
  };
  return w;
}
const call = (w, a, x) => J(G.pubHandle(w.deps, a, x));
let n = 0, bad = 0;
const test = (name, fn) => { n++; try { fn(); console.log('PASS  ' + name); } catch (e) { bad++; console.log('FAIL  ' + name + '\n  ' + e.message); } };
const pick = (w) => call(w, 'list', '203').items.map((i) => ({ id: i.id, hash: i.hash }));

test('점검: 통과와 실패를 구분', () => {
  const r = call(world(), 'list', '203').items;
  assert.deepStrictEqual(r.map((i) => i.status), ['통과', '실패']);
});
test('공개: 통과 작품만 올라가고 공개 파일·커밋에 학번·이름이 없음', () => {
  const w = world(), r = call(w, 'publish', pick(w));
  assert.strictEqual(r.published, 1); assert.strictEqual(r.skipped.length, 1);
  const games = Object.keys(w.repo).filter((k) => k.startsWith('site/games/03/'));
  assert.strictEqual(games.length, 1);
  assert.ok(w.repo[games[0]].includes('Content-Security-Policy'));
  const all = JSON.stringify(w.repo) + Object.keys(w.repo).join() + w.commits.join();
  for (const s of ['20315', '김하늘', 'vibe-submit']) assert.ok(!all.includes(s), s);
  assert.strictEqual(JSON.parse(w.repo['site/data/index.json']).classes[2].count, 1);
  assert.deepStrictEqual(w.gallery, [{ id: '20315', cls: 3, n: 1 }]);
});
test('확인한 뒤 다시 제출한 작품은 올리지 않음', () => {
  const w = world(), p = pick(w);
  w.files.f1 = game('바뀐 게임');
  assert.strictEqual(call(w, 'publish', p).published, 0);
  assert.strictEqual(w.commits.length, 0);
});
test('다시 공개해도 같은 번호·코드, 비공개하면 파일 삭제', () => {
  const w = world(); call(w, 'publish', pick(w));
  const code = w.published[0].code;
  w.files.f1 = game('새 버전'); call(w, 'publish', pick(w));
  assert.deepStrictEqual([w.published[0].code, w.published[0].n], [code, 1]);
  assert.ok(call(w, 'remove', '20315').ok);
  assert.ok(!(('site/games/03/' + code + '.html') in w.repo));
  assert.deepStrictEqual(w.gallery, []);
});
test('시트에 없는 작품이 갤러리에 있으면 덮어쓰지 않음', () => {
  const w = world();
  w.repo['site/data/class03.json'] = JSON.stringify({ class: 3, games: [{ n: 1, code: 'zzzzz' }] });
  assert.strictEqual(call(w, 'publish', pick(w)).ok, false);
  assert.strictEqual(w.commits.length, 0);
});
test('토큰 오류는 안내만 하고 공개로 기록하지 않음', () => {
  const w = world(), p = pick(w); w.fail = 401;
  const r = call(w, 'publish', p);
  assert.ok(!r.ok && r.message.includes('토큰'));
  assert.ok(w.published.every((x) => !x.on));
});
test('이름 경고에서 테스트·이동하는 빼고, 점검 사유는 한 번씩만', () => {
  const part = G.pubSplit(game('이동 게임', '<p>오른쪽으로 이동하세요. 테스트 중. 박지민 등장</p><script>fetch(1);fetch(2);new WebSocket("x")</script>'));
  const texts = G.pubCheck(part, '20315', '김하늘', [], ['테스트', '이동하', '박지민']).map((r) => r.text);
  const nameWarn = texts.find((t) => t.startsWith('다른 학생 이름'));
  assert.strictEqual(nameWarn, '다른 학생 이름처럼 보이는 글자: 박지민');
  assert.ok(texts.includes('네트워크·위험 코드: fetch, WebSocket'), texts.join(' / '));
  const urls = G.pubCheck(G.pubSplit(game('t', '<a>https://a.kr/x</a> <b>https://a.kr/x</b>')), '20315', '김하늘', [], []).map((r) => r.text);
  assert.ok(urls.includes('외부 주소: https://a.kr/x'), urls.join(' / '));
});
test('관리자 화면: 실행해 보기에 전체 화면 버튼', () => {
  assert.ok(G.PUB_SECTION.includes('id="pvf"'));
  assert.ok(G.PUB_SCRIPT.includes('requestFullscreen'));
  assert.ok(!/innerHTML/.test(G.PUB_SECTION + G.PUB_SCRIPT), 'innerHTML 사용 금지');
});
test('코드 내려받기: 제출한 그대로, 학번 파일 이름, GitHub 에는 아무것도 안 올림', () => {
  const w = world(), r = call(w, 'source', '20315');
  assert.ok(r.ok); assert.strictEqual(r.name, '20315.html'); assert.strictEqual(r.text, w.files.f1);
  assert.strictEqual(w.commits.length, 0);
  assert.strictEqual(call(w, 'source', 'abc').ok, false);
  assert.strictEqual(call(w, 'source', '20399').ok, false);
  assert.ok(G.PUB_SCRIPT.includes('.adminPubSource(') && typeof G.adminPubSource === 'function');
});
function many() {
  const w = world(), ids = ['20301', '20302', '20303', '20304'];
  ids.forEach((id, i) => { w.files['g' + i] = game('게임 ' + i); });
  w.deps.readSubmissions = () => ids.map((id, i) => ({ id, version: 1, fileId: 'g' + i }));
  w.deps.readAccounts = () => ids.map((id, i) => ({ id, name: '학생' + '가나다라'[i] }));
  return w;
}
test('여러 개 공개하면 번호를 학번 순서와 관계없이 섞음, 다시 공개해도 그대로', () => {
  const w = many(); w.deps.random = () => 0;
  assert.strictEqual(call(w, 'publish', pick(w)).published, 4);
  const ns = w.published.map((r) => [r.id, r.n]);
  assert.deepStrictEqual(ns, [['20301', 2], ['20302', 3], ['20303', 4], ['20304', 1]]);
  call(w, 'publish', pick(w));
  assert.deepStrictEqual(w.published.map((r) => [r.id, r.n]).sort(), ns.slice().sort());
});
test('공개 상태에 받은 좋아요 수', () => {
  const w = many(); w.deps.random = () => 0.99;
  call(w, 'publish', pick(w));
  const n1 = w.published.find((r) => r.id === '20301').n;
  w.likes = [{ at: '2026-12-09T01:00:00Z', id: '20302', n: n1, on: true }, { at: '2026-12-09T01:00:00Z', id: '20303', n: n1, on: true },
    { at: '2026-12-09T01:00:00Z', id: '20304', n: n1, on: true }, { at: '2026-12-09T02:00:00Z', id: '20304', n: n1, on: false }];
  const it = call(w, 'list', '203').items;
  assert.strictEqual(it.find((i) => i.id === '20301').likes, 2);
  assert.strictEqual(it.find((i) => i.id === '20302').likes, 0);
  assert.strictEqual(call(world(), 'list', '203').items[0].likes, null);
});
test('목록에 최신 제출 시각(정렬용)', () => {
  const w = world();
  w.deps.readSubmissions = () => [{ at: '2026-12-09T01:00:00Z', id: '20315', version: 1, fileId: 'f1' },
    { at: new Date('2026-12-09T03:00:00Z'), id: '20315', version: 2, fileId: 'f1' }, { id: '20316', version: 1, fileId: 'f2' }];
  const it = call(w, 'list', '203').items;
  assert.strictEqual(it.find((i) => i.id === '20315').at, '2026-12-09T03:00:00.000Z');
  assert.strictEqual(it.find((i) => i.id === '20316').at, '');
});
test('고른 코드 zip 내려받기: 학번.html, 한 반씩, GitHub 에는 안 올림', () => {
  const w = many(), r = call(w, 'sources', ['20302', '20304']);
  assert.ok(r.ok); assert.strictEqual(r.count, 2); assert.strictEqual(r.name, 'codes_203.zip');
  assert.deepStrictEqual(J(w.zipped).map((z) => z.name), ['20302.html', '20304.html']);
  assert.strictEqual(w.commits.length, 0);
  assert.strictEqual(call(w, 'sources', ['20302', '20402']).ok, false);
  assert.strictEqual(call(w, 'sources', []).ok, false);
  assert.ok(G.PUB_SCRIPT.includes('.adminPubSources(') && typeof G.adminPubSources === 'function');
});
test('허용된 외부 도구(three.js·tailwind·구글 글꼴)는 경고, 그 밖은 실패', () => {
  const chk = (x) => J(G.pubCheck({ body: '<!DOCTYPE html><html><head></head><body>' + x + '</body></html>', title: 't', desc: '' }, '20315', '김하늘', [], []));
  const ok = chk('<script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"></script><link href="https://fonts.googleapis.com/css2?family=Jua" rel="stylesheet">');
  assert.strictEqual(G.pubStatus(ok), '경고', JSON.stringify(ok));
  assert.strictEqual(G.pubStatus(chk('<script src="https://cdnjs.cloudflare.com/ajax/libs/tone/14.8.49/Tone.js"></script>')), '경고');
  assert.ok(G.PUB_CSP.includes('https://cdnjs.cloudflare.com/ajax/libs/tone/'));
  assert.ok(ok.some((r) => r.text.includes('허용된 외부 도구')));
  for (const x of ['<script src="https://cdn.jsdelivr.net/npm/lodash@4/lodash.min.js"></script>', '<script src="https://cdn.tailwindcss.com.evil.kr/a.js"></script>', '<script src="game.js"></script>',
    '<link href="https://fonts.googleapis.com.evil.example/x.css" rel="stylesheet">']) {
    assert.strictEqual(G.pubStatus(chk(x)), '실패', x);
  }
  assert.ok(G.pubHarden('<html><head></head></html>').includes('no-referrer'));
});
test('font-awesome·pretendard 는 CSS 로만 통과, 스크립트는 실패', () => {
  const chk = (x) => G.pubStatus(J(G.pubCheck({ body: '<!DOCTYPE html><html><head>' + x + '</head><body>hi</body></html>', title: 't', desc: '' }, '20315', '김하늘', [], [])));
  for (const x of ['<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css">',
    '<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.min.css">']) {
    assert.notStrictEqual(chk(x), '실패', x);
  }
  for (const x of ['<script src="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/js/all.min.js"></script>',
    '<script src="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css"></script>',
    '<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/someone-else/pretendard@v1/x.css">',
    '<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard-evil@v1/x.css">',
    '<script src="https://www.gstatic.com/x/a.js"></script>']) {
    assert.strictEqual(chk(x), '실패', x);
  }
  const ss = G.PUB_CSP.split('script-src')[1].split(';')[0];
  assert.ok(!ss.includes('font-awesome') && !ss.includes('orioncactus'));
  assert.ok(G.PUB_CSP.split('font-src')[1].split(';')[0].includes('https://cdnjs.cloudflare.com/ajax/libs/font-awesome/'));
  const app = fs.readFileSync(path.join(ROOT, 'site', 'index.html'), 'utf8').match(/const EXT_CSS=\/(.*)\/i;/)[1];
  assert.strictEqual(app, G.PUB_CSS_ALLOW_RE.source);
});
test('구글 글꼴 미리 연결(preconnect, 주소 끝 / 없음)은 실패가 아님', () => {
  const chk = (x) => J(G.pubCheck({ body: '<!DOCTYPE html><html><head>' + x + '</head><body>hi</body></html>', title: 't', desc: '' }, '20315', '김하늘', [], []));
  const r = chk('<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>');
  assert.notStrictEqual(G.pubStatus(r), '실패', JSON.stringify(r));
  assert.strictEqual(G.pubStatus(chk('<link rel="preconnect" href="https://fonts.gstatic.com.evil.example">')), '실패');
  // 학생 앱의 사전 점검 목록과 같아야 함
  const app = fs.readFileSync(path.join(ROOT, 'site', 'index.html'), 'utf8').match(/const EXT_OK=\/(.*)\/i;/)[1];
  assert.strictEqual(app, G.PUB_ALLOW_RE.source);
});
test('외부 주소 통계: 도구별 학생 수, 학번·이름 없음', () => {
  const w = world();
  const page = (x) => '<!DOCTYPE html><html><head></head><body>' + x + '</body></html>';
  w.files = {
    a: page('<script src="https://cdnjs.cloudflare.com/ajax/libs/tone/14.8.49/Tone.js"></script><script src="https://cdnjs.cloudflare.com/ajax/libs/tone/14.8.49/Tone.min.js"></script>'),
    b: page('<script src="https://cdnjs.cloudflare.com/ajax/libs/tone/14.8.49/Tone.js"></script><script src="https://cdn.jsdelivr.net/npm/@tweenjs/tween.js@23/dist/tween.umd.js"></script>'),
    c: page('<script src="//cdnjs.cloudflare.com/ajax/libs/tone/14.8.49/Tone.js"></script><script src="a.js"></script>'),
    d: page('<h1>외부 없음</h1>'),
  };
  w.deps.readSubmissions = () => [{ id: '30101', version: 1, fileId: 'a' }, { id: '30102', version: 1, fileId: 'b' },
    { id: '30201', version: 1, fileId: 'x' }, { id: '30201', version: 2, fileId: 'c' }, { id: '30202', version: 1, fileId: 'd' }];
  const r = J(G.pubHandle(w.deps, 'extstats'));
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepStrictEqual([r.scanned, r.withExt, r.blocked, r.unread], [4, 3, 2, 0]);
  const t = Object.fromEntries(r.tools.map((x) => [x.key, x]));
  assert.deepStrictEqual(t['cdnjs.cloudflare.com/ajax/libs/tone'], { key: 'cdnjs.cloudflare.com/ajax/libs/tone', students: 3, classes: 2, blocked: 1 });
  assert.strictEqual(t['cdn.jsdelivr.net/npm/@tweenjs/tween.js'].blocked, 1);
  assert.strictEqual(t['(따로 있는 파일: js 등)'].students, 1);
  assert.strictEqual(r.tools[0].key, 'cdnjs.cloudflare.com/ajax/libs/tone');
  assert.ok(!/301|302|김하늘|이바다/.test(JSON.stringify(r)), '학번·이름이 나오면 안 됨');
  w.deps.readFile = () => { throw new Error('x'); };
  assert.strictEqual(J(G.pubHandle(w.deps, 'extstats')).unread, 4);
  assert.ok(G.PUB_SECTION.includes('id="pstb"') && G.PUB_SCRIPT.includes('adminPubExtStats(PW)'));
});
test('checkGitHub 쓰기 확인 안내', () => {
  assert.ok(G.pubWriteCheckText(201).includes('읽기·쓰기 모두'));
  assert.ok(G.pubWriteCheckText(403).includes('Read and write'));
  assert.ok(G.pubWriteCheckText(404).includes('176-oss-gallery'));
});
test('보안 규칙이 publish.py 와 같음', () => {
  const code = 'import sys;sys.path.insert(0,"tools");import publish;sys.stdout.write(publish.harden("<html><head></head></html>"))';
  const run = (exe) => require('child_process').spawnSync(exe, ['-c', code], { cwd: ROOT, encoding: 'utf8', env: Object.assign({}, process.env, { PYTHONUTF8: '1' }) });
  // 윈도우의 python3 는 아무것도 출력하지 않는 바로가기일 수 있어 python 으로 다시 시도
  let py = run('python3');
  if (py.status !== 0 || !py.stdout) py = run('python');
  assert.ok(py.status === 0 && py.stdout, 'python 으로 publish.py 를 실행하지 못함: ' + String(py.stderr || py.error || ''));
  assert.strictEqual(G.pubHarden('<html><head></head></html>'), py.stdout);
});
console.log('\n' + n + '개 중 ' + (n - bad) + '개 통과'); process.exit(bad ? 1 : 0);

/**
 * 관리자 화면의 [갤러리 공개]: 제출 작품을 점검 → 실행해 보기 → GitHub 에 올림.
 * 필요: 스크립트 속성 GITHUB_TOKEN (이 저장소만, Contents 읽기/쓰기). 처음 한 번 checkGitHub() 실행.
 * 점검 규칙과 보안 규칙(CSP)은 tools/common.py, tools/publish.py 와 같게 유지한다.
 * 공개되는 파일·커밋에는 학번·이름을 넣지 않는다. 학번 ↔ 코드 대응은 시트 Published 탭에만 둔다.
 */
var PUB_REPO = '176-oss-gallery/vibe-coding-class';
var PUB_BRANCH = 'main';
var PUB_SIZE_WARN = 500 * 1024;
var PUB_SIZE_MAX = 1024 * 1024;
var PUB_BATCH_MAX = 20 * 1024 * 1024; // 한 번에 올리는 총 크기
var PUB_ALPHA = '23456789abcdefghjkmnpqrstuvwxyz';
// '다른 학생 이름처럼 보이는 글자' 경고에서 뺄 낱말 (계정 이름이지만 게임에 흔히 나오는 말)
var PUB_NAME_IGNORE = ['테스트', '이동하'];
// 보안 규칙: tools/publish.py 의 CSP 와 글자 하나까지 같아야 한다(테스트로 확인)
var PUB_CSP = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob: https://cdnjs.cloudflare.com/ajax/libs/three.js/ https://cdnjs.cloudflare.com/ajax/libs/tone/ " +
  "https://cdn.jsdelivr.net/npm/ https://unpkg.com/ https://cdn.tailwindcss.com; " +
  "style-src 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com/ajax/libs/font-awesome/ https://cdn.jsdelivr.net/gh/orioncactus/; " +
  "img-src data: blob:; media-src data: blob:; font-src data: https://fonts.gstatic.com https://cdnjs.cloudflare.com/ajax/libs/font-awesome/ https://cdn.jsdelivr.net/gh/orioncactus/; worker-src blob:; " +
  "connect-src 'none'; form-action 'none'; frame-src 'none'; base-uri 'none'";
// 허용하는 외부 도구(tools/common.py 의 ALLOW_RE 와 같음): three.js(3D), tailwind, 구글 글꼴
var PUB_ALLOW_RE = /^https:\/\/(?:cdnjs\.cloudflare\.com\/ajax\/libs\/three\.js\/|cdn\.jsdelivr\.net\/npm\/three@|unpkg\.com\/three@|cdnjs\.cloudflare\.com\/ajax\/libs\/tone\/|cdn\.jsdelivr\.net\/npm\/tone@|unpkg\.com\/tone@|cdn\.tailwindcss\.com(?:[\/?#]|$)|fonts\.(?:googleapis|gstatic)\.com(?:[\/?#]|$))/i;
// CSS(link href, @import)로만 허용하는 아이콘·글꼴(tools/common.py 의 CSS_ALLOW_RE 와 같음): font-awesome, pretendard. <script src>·.js 주소는 실패
var PUB_CSS_ALLOW_RE = /^https:\/\/(?:cdnjs\.cloudflare\.com\/ajax\/libs\/font-awesome\/|cdn\.jsdelivr\.net\/gh\/orioncactus\/pretendard(?:@[^\/?#\s]+)?\/)(?![^?#\s]*\.m?js(?:[?#]|$))/i;
function pubExtOk(u) { return PUB_ALLOW_RE.test(u) || PUB_CSS_ALLOW_RE.test(u); }
function pubScriptRefsBad(html) {
  var re = /<script(?=[\s\/>])[^>]*?\ssrc\s*=\s*["']?([^"'\s>]*)/gi, m;
  while ((m = re.exec(html))) { if (PUB_CSS_ALLOW_RE.test(m[1]) && !PUB_ALLOW_RE.test(m[1])) return true; }
  return false;
}
var PUB_EXTREF_RE = /<(?:script|link)(?=[\s\/>])[^>]*?\s(?:src|href)\s*=\s*["']?([^"'\s>]*)|@import\s+(?:url\(\s*)?["']?([^"')\s;]*)/gi;

function pubExtRefs(html) {
  var out = [], m;
  PUB_EXTREF_RE.lastIndex = 0;
  while ((m = PUB_EXTREF_RE.exec(html))) {
    var u = m[1] !== undefined ? m[1] : (m[2] || '');
    if (!/^data:/i.test(u)) out.push(u);
    if (!m[0].length) PUB_EXTREF_RE.lastIndex++;
  }
  return out;
}

// ───────── 순수 함수 ─────────

function pubHarden(body) {
  var meta = '<meta http-equiv="Content-Security-Policy" content="' + PUB_CSP + '"><meta name="referrer" content="no-referrer">';
  var pats = [/<head[^>]*>/i, /<html[^>]*>/i];
  for (var i = 0; i < pats.length; i++) {
    var m = pats[i].exec(body);
    if (m) {
      var end = m.index + m[0].length;
      return body.slice(0, end) + meta + body.slice(end);
    }
  }
  return meta + body;
}

function pubClean_(v, n) {
  return String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);
}

// 저장된 제출 파일 → { title, desc, body } (학번·이름 표식과 갤러리 정보 줄을 제거)
function pubSplit(text) {
  var s = String(text).replace(/^\uFEFF?\s*<!--\s*vibe-submit:[^|>]*\|[^>]*?-->\s*/, '');
  var title = '', desc = '';
  var m = /^\s*<!--\s*vibe-info:([^>]*?)\s*-->\s*/.exec(s);
  if (m) {
    try {
      var d = JSON.parse(decodeURIComponent(m[1]));
      title = pubClean_(d && d.t, 20);
      desc = pubClean_(d && d.d, 40);
    } catch (e) { /* 정보 줄이 깨졌으면 <title> 사용 */ }
    s = s.slice(m[0].length);
  }
  if (!title) {
    var t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(s);
    if (t) title = pubClean_(t[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'), 20);
  }
  return { title: title, desc: desc, body: s };
}

// 점검 → [{ level:'fail'|'warn', text }]
// 외부 주소를 도구 단위로 묶는 이름(학번·이름 없이 주소의 앞부분만). 예: cdnjs.cloudflare.com/ajax/libs/tone
function pubToolKey(url) {
  var u = String(url || '').replace(/^\s+/, '');
  var m = /^(?:https?:)?\/\/([^\/?#:'"\s]+)(?::\d+)?([^?#'"\s]*)/i.exec(u);
  if (!m) return '(따로 있는 파일: ' + (/\.css(\?|$)/i.test(u) ? 'css' : 'js 등') + ')';
  var host = m[1].toLowerCase(), seg = m[2].split('/').filter(function (s) { return s; });
  var pkg = function (i) {
    var a = seg[i] || '';
    if (a.charAt(0) === '@' && seg[i + 1]) a += '/' + seg[i + 1].replace(/@.*$/, '');
    else a = a.replace(/@.*$/, '');
    return a;
  };
  if (host === 'cdnjs.cloudflare.com' && seg[0] === 'ajax' && seg[1] === 'libs' && seg[2]) return host + '/ajax/libs/' + seg[2];
  if (host === 'cdn.jsdelivr.net' && seg[0] === 'npm' && seg[1]) return host + '/npm/' + pkg(1);
  if (host === 'cdn.jsdelivr.net' && seg[0] === 'gh' && seg[2]) return host + '/gh/' + seg[1] + '/' + seg[2].replace(/@.*$/, '');
  if (host === 'unpkg.com' && seg[0]) return host + '/' + pkg(0);
  return host;
}

// 한 작품이 쓰는 외부 주소(pubCheck 와 같은 기준). → [{key, allowed}]
function pubExtUses(html) {
  var urls = (html.match(/https?:\/\/(?!www\.w3\.org\/)[^\s"'<>)]+/gi) || [])
    .concat((html.match(/(?:src|href)\s*=\s*["']\/\/[^"']+/gi) || []).map(function (s) { return s.replace(/^[^"']*["']/, ''); }))
    .concat(pubExtRefs(html).filter(function (u) { return u && !/^(?:https?:)?\/\//i.test(u); }));
  var by = {};
  urls.forEach(function (u) {
    var k = pubToolKey(u), ok = pubExtOk(u);
    by[k] = by[k] === undefined ? ok : (by[k] && ok);
  });
  return Object.keys(by).map(function (k) { return { key: k, allowed: by[k] }; });
}

// 모든 반 최신 제출에서 외부 주소를 도구별로 셈. 학번·이름은 돌려주지 않음
function pubExtStats(deps) {
  var tools = {}, scanned = 0, withExt = 0, blocked = 0, unread = 0;
  adminLatest(deps.readSubmissions(), '').forEach(function (it) {
    var html;
    try { html = pubSplit(deps.readFile(it.fileId)).body; } catch (e) { unread++; return; }
    scanned++;
    var uses = pubExtUses(html);
    if (uses.length) withExt++;
    if (uses.some(function (x) { return !x.allowed; })) blocked++;
    uses.forEach(function (x) {
      var t = tools[x.key] || (tools[x.key] = { key: x.key, students: 0, cls: {}, blocked: 0 });
      t.students++;
      t.cls[it.id.slice(0, 3)] = true;
      if (!x.allowed) t.blocked++;
    });
  });
  var list = Object.keys(tools).map(function (k) {
    var t = tools[k];
    return { key: t.key, students: t.students, classes: Object.keys(t.cls).length, blocked: t.blocked };
  }).sort(function (a, b) { return b.students - a.students || (a.key < b.key ? -1 : 1); });
  return { scanned: scanned, withExt: withExt, blocked: blocked, unread: unread, total: list.length, tools: list.slice(0, 200) };
}

function pubCheck(part, sid, name, banned, otherNames) {
  var out = [];
  var add = function (level, text) { out.push({ level: level, text: text }); };
  var html = part.body, shown = part.title + ' ' + part.desc, all = shown + '\n' + html;
  var size = utf8Length(html);
  if (size > PUB_SIZE_MAX) add('fail', '크기 1MB 초과');
  else if (size >= PUB_SIZE_WARN) add('warn', '크기 500KB 이상');
  if (!/<html[\s>]/i.test(html) || !/<\/html>/i.test(html)) add('fail', 'HTML 전체가 아님');
  var allUrls = pubUniq_(html.match(/https?:\/\/(?!www\.w3\.org\/)[^\s"'<>)]+/gi) || []);
  var urls = pubUniq_(allUrls.filter(function (u) { return !pubExtOk(u); })
    .concat(html.match(/(?:src|href)\s*=\s*["']\/\/[^"']+/gi) || []));
  if (urls.length) add('fail', '외부 주소: ' + urls.slice(0, 3).join(', '));
  if (pubExtRefs(html).some(function (u) { return !pubExtOk(u); }) || pubScriptRefsBad(html)) add('fail', '외부 파일(script/link/@import) 사용');
  if (allUrls.some(pubExtOk)) add('warn', '허용된 외부 도구 사용(three.js·Tone.js·tailwind·구글 글꼴·font-awesome·pretendard): 학교 인터넷에서 열리는지 확인');
  var api = html.match(/\b(fetch|XMLHttpRequest|WebSocket|sendBeacon|window\.open|document\.cookie)\b/g);
  if (api) add('fail', '네트워크·위험 코드: ' + pubUniq_(api).slice(0, 3).join(', '));
  if (/\beval\s*\(|new\s+Function\s*\(/.test(html)) add('warn', 'eval/new Function 사용');
  if (/\b(localStorage|sessionStorage|indexedDB)\b/.test(html)) add('warn', '저장 기능 사용: 갤러리에서는 동작하지 않을 수 있음');
  var piiText = all; // 허용된 도구 주소(예: three@0.160.0, pretendard@v1.3.9)는 이메일처럼 보여도 빼고 본다
  allUrls.filter(pubExtOk).forEach(function (u) { piiText = piiText.split(u).join(' '); });
  if (/[\w.+-]{1,64}@[\w-]{1,63}\.[\w.-]{2,63}/.test(piiText) || /01[016789][-\s.]?\d{3,4}[-\s.]?\d{4}/.test(piiText)) add('fail', '이메일 또는 전화번호 형태가 있음');
  if (all.indexOf(sid) >= 0 || (name && name.length >= 2 && all.indexOf(name) >= 0)) add('fail', '작성자의 학번 또는 이름이 들어 있음');
  if (html.indexOf('vibe-submit') >= 0) add('fail', '제출 표식이 남아 있음');
  var low = all.toLowerCase();
  var hits = (banned || []).filter(function (w) { return low.indexOf(w.toLowerCase()) >= 0; });
  if (hits.length) add('fail', '금칙어: ' + hits.slice(0, 3).join(', '));
  var others = pubUniq_((otherNames || []).filter(function (n) {
    return n.length >= 3 && n !== name && PUB_NAME_IGNORE.indexOf(n) < 0 && all.indexOf(n) >= 0;
  }));
  if (others.length) add('warn', '다른 학생 이름처럼 보이는 글자: ' + others.slice(0, 3).join(', '));
  if (!part.title) add('warn', '게임 이름이 없음');
  return out;
}

function pubUniq_(arr) {
  var seen = {}, out = [];
  arr.forEach(function (x) { if (!seen[x]) { seen[x] = true; out.push(x); } });
  return out;
}

function pubStatus(results) {
  if (results.some(function (r) { return r.level === 'fail'; })) return '실패';
  return results.length ? '경고' : '통과';
}

function pubCls2_(c) { return (c < 10 ? '0' : '') + c; }

function pubGamePath_(row) { return 'site/games/' + pubCls2_(row.cls) + '/' + row.code + '.html'; }

function pubClassJson(rows, cls) {
  var games = rows.filter(function (r) { return r.cls === cls && r.on; })
    .sort(function (a, b) { return a.n - b.n; })
    .map(function (r) { return { n: r.n, title: r.title || '제목 없음', desc: r.desc, code: r.code, size: r.size }; });
  return JSON.stringify({ 'class': cls, games: games }, null, 1);
}

function pubIndexJson(rows, day) {
  var classes = [];
  for (var c = 1; c <= 16; c++) {
    classes.push({ c: c, count: rows.filter(function (r) { return r.cls === c && r.on; }).length });
  }
  return JSON.stringify({ updated: day, classes: classes }, null, 1);
}

function pubNewCode_(taken, random) {
  for (var len = 5; ; len++) {
    for (var t = 0; t < 20; t++) {
      var s = '';
      for (var i = 0; i < len; i++) s += PUB_ALPHA.charAt(Math.floor(random() * PUB_ALPHA.length));
      if (!taken[s]) return s;
    }
  }
}

// ───────── 처리 (deps 주입) ─────────
// deps: readSubmissions, readAccounts, readFile(fileId), readBanned, readPublished, writePublished(rows),
//       writeGallery(rows), sha256Hex, now, random, github(method, path, payload) → {code, json},
//       decodeBase64(text), tryPubLock, releasePubLock, log

function pubLoad_(deps, item, accounts, banned) {
  var part = pubSplit(deps.readFile(item.fileId));
  var acc = findAccount_(accounts, item.id);
  var name = acc ? String(acc.name).trim() : '';
  var results = pubCheck(part, item.id, name, banned, accounts.map(function (a) { return String(a.name).trim(); }));
  return { part: part, name: name, results: results, status: pubStatus(results),
    hash: String(deps.sha256Hex(part.title + '\n' + part.desc + '\n' + part.body)).slice(0, 12) };
}

function pubError_(message) {
  var e = new Error(message);
  e.userMessage = message;
  return e;
}

function pubGit_(deps, method, path, payload) {
  var r = deps.github(method, '/repos/' + PUB_REPO + path, payload);
  if (r.code >= 200 && r.code < 300) return r.json;
  if (r.code === 401) throw pubError_('GitHub 토큰이 맞지 않거나 만료됐어요. 스크립트 속성 GITHUB_TOKEN 을 확인해 주세요.');
  if (r.code === 403 || (r.code === 404 && method !== 'get')) throw pubError_('GitHub 토큰에 쓰기 권한이 없어요. Contents 가 Read and write 인지 확인해 주세요.');
  throw pubError_('GitHub 에 올리지 못했어요 (오류 ' + r.code + '). 잠시 후 다시 시도해 주세요.');
}

// changed 반들의 목록 파일과 게임 파일을 커밋 하나로 올림
function pubCommit_(deps, allRows, nextRows, files, removed, classes, message) {
  var head = pubGit_(deps, 'get', '/git/ref/heads/' + PUB_BRANCH).object.sha;
  var baseTree = pubGit_(deps, 'get', '/git/commits/' + head).tree.sha;
  var known = {};
  allRows.forEach(function (r) { known[r.cls + '|' + r.code] = true; });
  classes.forEach(function (c) {
    var cur = pubGit_(deps, 'get', '/contents/site/data/class' + pubCls2_(c) + '.json?ref=' + head);
    var data = JSON.parse(deps.decodeBase64(cur.content));
    if ((data.games || []).some(function (g) { return !known[c + '|' + g.code]; })) {
      throw pubError_(c + '반 갤러리에 시트(Published)에 없는 작품이 있어요. publish.py 로 올렸거나 시트를 지운 경우예요. 덮어쓰지 않고 멈췄어요.');
    }
  });
  var tree = files.map(function (f) { return { path: f.path, mode: '100644', type: 'blob', content: f.content }; });
  removed.forEach(function (p) { tree.push({ path: p, mode: '100644', type: 'blob', sha: null }); });
  classes.forEach(function (c) {
    tree.push({ path: 'site/data/class' + pubCls2_(c) + '.json', mode: '100644', type: 'blob', content: pubClassJson(nextRows, c) });
  });
  var day = new Date(deps.now().getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  tree.push({ path: 'site/data/index.json', mode: '100644', type: 'blob', content: pubIndexJson(nextRows, day) });
  var newTree = pubGit_(deps, 'post', '/git/trees', { base_tree: baseTree, tree: tree }).sha;
  var commit = pubGit_(deps, 'post', '/git/commits', { message: message, tree: newTree, parents: [head] }).sha;
  pubGit_(deps, 'patch', '/git/refs/heads/' + PUB_BRANCH, { sha: commit });
}

function pubSyncGallery_(deps, rows) {
  deps.writeGallery(rows.filter(function (r) { return r.on; }).map(function (r) { return { id: r.id, cls: r.cls, n: r.n }; }));
}

function pubHandle(deps, action, arg) {
  try {
    if (action === 'list') {
      var key = String(arg || '');
      if (!/^[1-3](0[1-9]|1[0-6])$/.test(key)) return fail_('BAD_REQUEST');
      var accounts = deps.readAccounts() || [], banned = deps.readBanned();
      var byId = {}, likeN = {}, subs = deps.readSubmissions(), atOf = {};
      subs.forEach(function (r) { var t = toMs_(r.at); if (isFinite(t)) atOf[String(r.id).trim() + '|' + Number(r.version)] = t; });
      deps.readPublished().forEach(function (r) { byId[r.id] = r; });
      currentLikes_(deps.readLikes()).forEach(function (l) { var k = l.cls + '|' + l.n; likeN[k] = (likeN[k] || 0) + 1; });
      var items = adminLatest(subs, key).map(function (it) {
        var x = pubLoad_(deps, it, accounts, banned);
        var p = byId[it.id];
        return { id: it.id, name: x.name, version: it.version, title: x.part.title, desc: x.part.desc,
          status: x.status, reasons: x.results.map(function (r) { return r.text; }), hash: x.hash,
          published: p && p.on ? (p.hash === x.hash ? 'same' : 'changed') : 'none', n: p ? p.n : null,
          likes: p && p.on ? (likeN[p.cls + '|' + p.n] || 0) : null,
          at: atOf[it.id + '|' + it.version] ? new Date(atOf[it.id + '|' + it.version]).toISOString() : '' };
      });
      return ok_({ items: items });
    }
    if (action === 'extstats') return ok_(pubExtStats(deps));
    if (action === 'preview') {
      var sid = String(arg || '').trim();
      if (!validateStudentId(sid)) return fail_('BAD_REQUEST');
      var one = adminLatest(deps.readSubmissions(), sid.slice(0, 3)).filter(function (it) { return it.id === sid; })[0];
      if (!one) return fail_('BAD_REQUEST', '제출한 작품이 없어요.');
      var y = pubLoad_(deps, one, deps.readAccounts() || [], deps.readBanned());
      return ok_({ html: pubHarden(y.part.body), hash: y.hash, title: y.part.title });
    }
    if (action === 'source') {
      // 교사 컴퓨터로 내려받을 원본(제출한 그대로). 공개되지 않음
      var sid2 = String(arg || '').trim();
      if (!validateStudentId(sid2)) return fail_('BAD_REQUEST');
      var one2 = adminLatest(deps.readSubmissions(), sid2.slice(0, 3)).filter(function (it) { return it.id === sid2; })[0];
      if (!one2) return fail_('BAD_REQUEST', '제출한 작품이 없어요.');
      return ok_({ name: sid2 + '.html', text: String(deps.readFile(one2.fileId)) });
    }
    if (action === 'sources') {
      // 고른 학생들의 원본을 zip 하나로(교사 컴퓨터로만). arg = 학번 목록, 한 반 안에서
      var ids = Array.isArray(arg) ? arg.map(function (v) { return String(v).trim(); }) : [];
      if (!ids.length || ids.length > 60 || !ids.every(validateStudentId)) return fail_('BAD_REQUEST', '내려받을 작품을 골라 주세요.');
      var k3 = ids[0].slice(0, 3);
      if (!ids.every(function (v) { return v.slice(0, 3) === k3; })) return fail_('BAD_REQUEST', '한 반씩 내려받아 주세요.');
      var want = {};
      ids.forEach(function (v) { want[v] = true; });
      var got = adminLatest(deps.readSubmissions(), k3).filter(function (it) { return want[it.id]; });
      if (!got.length) return fail_('BAD_REQUEST', '제출한 작품이 없어요.');
      var z = deps.zipFiles(got.map(function (it) { return { name: it.id + '.html', fileId: it.fileId }; }));
      if (!z || typeof z.b64 !== 'string') return fail_('SERVER_ERROR');
      if (z.b64.length > ADMIN_ZIP_MAX_B64) return fail_('TOO_BIG', '너무 커요. 나눠서 내려받아 주세요.');
      return ok_({ name: 'codes_' + k3 + '.zip', count: got.length, b64: z.b64 });
    }
    if (action === 'publish' || action === 'remove') {
      if (!deps.tryPubLock()) return fail_('BUSY', '다른 공개 작업이 진행 중이에요. 잠시 후 다시 눌러 주세요.');
      try {
        return action === 'publish' ? pubPublish_(deps, arg) : pubRemove_(deps, arg);
      } finally {
        deps.releasePubLock();
      }
    }
    return fail_('BAD_REQUEST');
  } catch (err) {
    if (err && err.userMessage) return fail_('SERVER_ERROR', err.userMessage);
    deps.log('publish error: ' + String(err && err.message).slice(0, 200));
    return fail_('SERVER_ERROR');
  }
}

// picks: [{ id, hash }] — hash 는 선생님이 실행해 본 내용. 그 뒤 학생이 다시 냈으면 건너뜀
function pubPublish_(deps, picks) {
  if (!Array.isArray(picks) || !picks.length || picks.length > 60) return fail_('BAD_REQUEST', '공개할 작품을 골라 주세요.');
  var accounts = deps.readAccounts() || [], banned = deps.readBanned(), subs = deps.readSubmissions();
  var rows = deps.readPublished();
  var taken = {}, maxN = {}, byId = {};
  rows.forEach(function (r) { taken[r.code] = true; byId[r.id] = r; maxN[r.cls] = Math.max(maxN[r.cls] || 0, r.n); });
  var done = [], files = [], skipped = [], classes = {}, total = 0, seen = {};
  picks.forEach(function (p) {
    var sid = String((p && p.id) || '').trim();
    if (!validateStudentId(sid) || seen[sid]) return;
    seen[sid] = true;
    var it = adminLatest(subs, sid.slice(0, 3)).filter(function (x) { return x.id === sid; })[0];
    if (!it) { skipped.push({ id: sid, why: '제출한 작품이 없음' }); return; }
    var x = pubLoad_(deps, it, accounts, banned);
    if (x.hash !== p.hash) { skipped.push({ id: sid, why: '확인한 뒤에 다시 제출했어요. 다시 실행해 보세요.' }); return; }
    if (x.status === '실패') { skipped.push({ id: sid, why: '점검 실패' }); return; }
    var content = pubHarden(x.part.body), size = utf8Length(content);
    if (total + size > PUB_BATCH_MAX) { skipped.push({ id: sid, why: '한 번에 올리기에는 너무 많아요. 나눠서 공개하세요.' }); return; }
    total += size;
    var old = byId[sid];
    var cls = classNo_(sid);
    var row = { id: sid, cls: cls, n: old ? old.n : 0,
      code: old ? old.code : pubNewCode_(taken, deps.random), hash: x.hash,
      title: x.part.title, desc: x.part.desc, size: size, on: true };
    taken[row.code] = true;
    done.push(row);
    classes[cls] = true;
    files.push({ path: pubGamePath_(row), content: content });
  });
  if (!done.length) return ok_({ published: 0, skipped: skipped });
  // 새 작품 번호: 반마다 이어지는 번호를 섞어서 줌(학번 순서와 관계없게)
  Object.keys(classes).forEach(function (c) {
    var fresh0 = done.filter(function (r) { return r.cls === Number(c) && !r.n; });
    var ns = fresh0.map(function (r, i) { return (maxN[c] || 0) + i + 1; });
    for (var i = ns.length - 1; i > 0; i--) {
      var j = Math.floor(deps.random() * (i + 1)), t = ns[i];
      ns[i] = ns[j]; ns[j] = t;
    }
    fresh0.forEach(function (r, i) { r.n = ns[i]; });
  });
  var fresh = {};
  done.forEach(function (r) { fresh[r.id] = r; });
  var next = rows.filter(function (r) { return !fresh[r.id]; }).concat(done);
  // 올리기 전에 번호·코드를 먼저 적어 둔다(올린 뒤 기록에 실패해도 같은 코드를 다시 쓰도록)
  var reserved = rows.concat(done.filter(function (r) { return !byId[r.id]; }).map(function (r) {
    var c = {};
    for (var k in r) c[k] = r[k];
    c.on = false;
    return c;
  }));
  deps.writePublished(reserved);
  pubCommit_(deps, reserved, next, files, [], Object.keys(classes).map(Number), '작품 공개 ' + done.length + '개');
  deps.writePublished(next);
  pubSyncGallery_(deps, next);
  return ok_({ published: done.length, skipped: skipped });
}

function pubRemove_(deps, arg) {
  var sid = String(arg || '').trim();
  var rows = deps.readPublished();
  var row = rows.filter(function (r) { return r.id === sid && r.on; })[0];
  if (!row) return fail_('BAD_REQUEST', '공개된 작품이 아니에요.');
  var next = rows.map(function (r) {
    if (r !== row) return r;
    var c = {};
    for (var k in r) c[k] = r[k];
    c.on = false;
    return c;
  });
  pubCommit_(deps, rows, next, [], [pubGamePath_(row)], [row.cls], '작품 비공개 1개');
  deps.writePublished(next);
  pubSyncGallery_(deps, next);
  return ok_({ studentId: sid });
}

// ───────── 실제 deps · 관리자 화면에서 부르는 함수 ─────────

function pubRealDeps_() {
  var d = makeRealDeps();
  var lock = null;
  d.readFile = function (fileId) { return DriveApp.getFileById(fileId).getBlob().getDataAsString('UTF-8'); };
  d.readBanned = function () {
    return dataRows_('Banned').map(function (r) { return String(r[0]).trim(); }).filter(function (w) { return w; });
  };
  d.readPublished = function () {
    return dataRows_('Published').filter(function (r) { return String(r[0]).trim(); }).map(function (r) {
      return { id: String(r[0]).trim(), cls: Number(r[1]), n: Number(r[2]), code: String(r[3]).trim(), hash: String(r[4]).trim(),
        title: String(r[5]).replace(/^'/, ''), desc: String(r[6]).replace(/^'/, ''), size: Number(r[7]), on: String(r[8]).trim() === 'Y' };
    });
  };
  d.writePublished = function (rows) {
    var sh = ensureSheet_('Published');
    if (sh.getMaxRows() < rows.length + 1) sh.insertRowsAfter(sh.getMaxRows(), rows.length + 1 - sh.getMaxRows());
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 9).clearContent();
    if (!rows.length) return;
    sh.getRange(2, 1, rows.length, 9).setNumberFormat('@').setValues(rows.map(function (r) {
      return [r.id, r.cls, r.n, r.code, r.hash, textCell_(r.title), textCell_(r.desc), r.size, r.on ? 'Y' : ''];
    }));
    SpreadsheetApp.flush();
  };
  d.random = Math.random;
  d.decodeBase64 = function (text) {
    return Utilities.newBlob(Utilities.base64Decode(String(text).replace(/\s/g, ''))).getDataAsString('UTF-8');
  };
  d.github = function (method, path, payload) {
    var token = PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN');
    if (!token) throw pubError_('스크립트 속성 GITHUB_TOKEN 이 없어요.');
    var opt = { method: method, muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + token.trim(), Accept: 'application/vnd.github+json' } };
    if (payload) { opt.contentType = 'application/json'; opt.payload = JSON.stringify(payload); }
    var res = UrlFetchApp.fetch('https://api.github.com' + path, opt);
    var json = null;
    try { json = JSON.parse(res.getContentText()); } catch (e) { /* 본문 없음 */ }
    return { code: res.getResponseCode(), json: json };
  };
  // 제출용 잠금(ScriptLock)과 따로 씀: 공개하는 동안에도 학생 제출은 막히지 않게
  d.tryPubLock = function () { lock = LockService.getDocumentLock(); return lock.tryLock(5000); };
  d.releasePubLock = function () { if (lock) lock.releaseLock(); };
  return d;
}

function adminPubList(classKey, pw) { adminCheck_(pw); return pubHandle(pubRealDeps_(), 'list', classKey); }
function adminPubPreview(studentId, pw) { adminCheck_(pw); return pubHandle(pubRealDeps_(), 'preview', studentId); }
function adminPubSource(studentId, pw) { adminCheck_(pw); return pubHandle(pubRealDeps_(), 'source', studentId); }
function adminPubSources(ids, pw) { adminCheck_(pw); return pubHandle(pubRealDeps_(), 'sources', ids); }
function adminPubPublish(picks, pw) { adminCheck_(pw); return pubHandle(pubRealDeps_(), 'publish', picks); }
function adminPubExtStats(pw) { adminCheck_(pw); return pubHandle(pubRealDeps_(), 'extstats'); }
function adminPubRemove(studentId, pw) { adminCheck_(pw); return pubHandle(pubRealDeps_(), 'remove', studentId); }

// 편집기에서 한 번 실행: 권한 승인 + 토큰 연결 확인 + 필요한 탭 만들기
function checkGitHub() {
  ensureSheet_('Published');
  ensureSheet_('Banned');
  var gh = pubRealDeps_().github;
  var r = gh('get', '/repos/' + PUB_REPO + '/git/ref/heads/' + PUB_BRANCH);
  if (r.code !== 200) { console.log('GitHub 연결 실패: ' + r.code + ' (토큰이 맞는지 확인)'); return; }
  // 쓰기 권한 확인: 어디에도 연결되지 않는 작은 조각(blob)만 만든다. 저장소 파일·기록은 바뀌지 않는다.
  var w = gh('post', '/repos/' + PUB_REPO + '/git/blobs', { content: 'write check', encoding: 'utf-8' });
  console.log(pubWriteCheckText(w.code));
}

function pubWriteCheckText(code) {
  if (code === 201) return 'GitHub 연결 성공: 읽기·쓰기 모두 됩니다.';
  if (code === 401) return '토큰이 맞지 않거나 만료됐어요 (401).';
  return '읽기는 되지만 쓰기가 안 돼요 (' + code + '). 토큰의 Resource owner 가 176-oss-gallery 인지, ' +
    'Repository access 에 vibe-coding-class 가 있는지, Contents 가 Read and write 인지, 조직 승인이 대기 중이 아닌지 확인해 주세요.';
}

// ───────── 관리자 화면 조각 ─────────

var PUB_SECTION = [
'<div class="bar"><div class="seg" id="pqv" role="group" aria-label="빠른 보기"></div><button id="pft" aria-expanded="false" aria-controls="padv">필터 ▾</button><span id="ptags"></span><span style="margin-left:auto"></span><label for="psort">정렬</label><select id="psort"><option value="cls">반·학번 순</option><option value="likes">좋아요 많은 순</option><option value="recent">최근 제출 순</option></select></div>',
'<div class="padv" id="padv" hidden><div class="frow"><span>점검 결과</span><div class="chips" id="pfs" role="group" aria-label="점검 결과"></div></div><div class="frow"><span>공개 상태</span><div class="chips" id="pfp" role="group" aria-label="공개 상태"></div></div></div>',
'<div class="bar"><button class="p" id="pload">다시 점검하기</button><button class="p" id="ppub" disabled>선택한 작품 공개</button><button id="pdl" disabled>선택한 코드 내려받기 (zip)</button><span id="pcnt" class="sub" style="margin:0 0 0 auto"></span></div>',
'<p class="sub" style="margin-top:-4px">반은 맨 위에서 고릅니다(여러 개 가능, [전체]는 모든 반). 모든 반을 고르면 한 반씩 차례로 점검해서 표에 더합니다. 공개 칸은 점검이 실패가 아닌 작품이면 바로 고를 수 있습니다([실행해 보기]는 필요할 때만). 점검한 뒤에 학생이 다시 냈으면 공개할 때 건너뜁니다. 내려받은 코드는 이 컴퓨터에만 저장됩니다(공개되지 않음). 새로 공개하는 작품 번호는 학번과 관계없이 섞어서 정합니다. 공개한 파일은 인터넷 누구나 볼 수 있고, 비공개로 바꿔도 GitHub 기록에는 남습니다. 반영까지 몇 분 걸립니다.</p>',
'<div id="pmsg" role="status" aria-live="polite" class="sub"></div>',
'<div class="wrap" id="pwrap" hidden><table><thead><tr><th><label><input type="checkbox" id="ppall" aria-label="보이는 작품 모두 공개로 고르기"> 공개</label></th><th><label><input type="checkbox" id="pall" aria-label="보이는 작품 모두 내려받기로 고르기"> 받기</label></th><th>학번</th><th>이름</th><th>게임 이름 · 설명</th><th>점검</th><th>공개 상태</th><th>좋아요</th><th></th></tr></thead><tbody id="ptb"></tbody></table></div>',
'<details class="pst"><summary>외부 주소 통계 (모든 반)</summary><p class="sub">지금까지 낸 모든 반의 최신 작품에서 외부 주소를 도구별로 셉니다. 학번·이름은 나오지 않습니다. 작품이 많으면 몇 분 걸릴 수 있어요.</p><div class="bar"><button id="pstb">통계 내기</button></div><div id="pstm" role="status" aria-live="polite" class="sub"></div><div class="wrap" id="pstw" hidden><table><thead><tr><th>외부 주소(도구)</th><th>쓴 학생</th><th>반 수</th><th>갤러리</th></tr></thead><tbody id="psttb"></tbody></table></div></details>',
'<div class="ov" id="pov" role="dialog" aria-modal="true" aria-labelledby="pvt"><div class="pm"><div class="hd"><div><h2 id="pvt">실행해 보기</h2></div><button id="pvf">전체 화면</button><button id="pvx">닫기</button></div><div id="pvb"></div></div></div>',
'<style>#pov .pm.big{width:100vw;max-width:none;height:100vh;max-height:none;border-radius:0;padding:10px 14px}#pov .hd button{margin-left:6px}#ptb td button+button{margin-left:6px}.pst{margin-top:18px}.pst>summary{cursor:pointer;font-weight:600;padding:8px 2px;color:var(--pri)}',
'.seg{display:flex}.seg button{border-radius:0;margin-left:-1px}.seg button:first-child{border-radius:7px 0 0 7px;margin-left:0}.seg button:last-child{border-radius:0 7px 7px 0}.seg button[aria-pressed=true]{background:var(--pri);color:#fff;border-color:var(--pri)}',
'.padv{background:var(--card);border:1px solid var(--bd);border-radius:10px;padding:10px 12px;margin:-4px 0 12px}.frow{display:flex;gap:10px;align-items:center;margin:4px 0}.frow>span{min-width:72px;color:var(--mut);font-size:14px}',
'.ptag{font-size:13px;padding:3px 9px;border-radius:99px;margin-right:4px;min-height:0}</style>'
].join('\n');

var PUB_SCRIPT = [
'var SEEN={},PITEMS={},PERR={},PINF={},PGEN=0,PICK={},DLK={},PSORT="cls";',
'var PSV={"통과":"통과","경고":"경고","실패":"실패"},PPV={none:"공개 안 됨",same:"공개됨",changed:"바뀜(새 제출 있음)"};',
'var PQ=[["공개 대기",{s:["통과","경고"],p:["none"]}],["다시 공개 필요",{p:["changed"]}],["고칠 것",{s:["경고","실패"]}],["전체",{}]];',
'var PF={s:{},p:{}};function setQ(q){PF={s:{},p:{}};(q.s||[]).forEach(function(v){PF.s[v]=1});(q.p||[]).forEach(function(v){PF.p[v]=1});pubDraw()}',
'function pmsg(t){$("pmsg").textContent=t}',
'function call(ok){return google.script.run.withSuccessHandler(ok).withFailureHandler(function(e){pmsg("실패: "+(e&&e.message||"오류"));sync()})}',
'function pubKeys(){var s=selKeys();return s.length?s:ALLK.slice()}',
'function pubAll(){var out=[];pubKeys().forEach(function(k){(PITEMS[k]||[]).forEach(function(it){out.push(it)})});return out}',
'function pubPass(it){var s=Object.keys(PF.s),p=Object.keys(PF.p);return (!s.length||PF.s[it.status])&&(!p.length||PF.p[it.published])}',
'function pubSort(a){var by=function(x,y){return x.id<y.id?-1:x.id>y.id?1:0};if(PSORT==="likes")return a.sort(function(x,y){var lx=x.likes===null||x.likes===undefined?-1:x.likes,ly=y.likes===null||y.likes===undefined?-1:y.likes;return ly-lx||by(x,y)});if(PSORT==="recent")return a.sort(function(x,y){return (x.at<y.at?1:x.at>y.at?-1:0)||by(x,y)});return a.sort(by)}',
'onTabB=function(){if(!ALLK.length){$("pwrap").hidden=true;pmsg("반 목록을 불러오는 중이에요…");return}pubLoad(pubKeys().filter(function(k){return !PITEMS[k]&&!PINF[k]}))};',
'function pubLoad(keys){var gen=++PGEN,todo=keys.slice(),total=todo.length,done=0;pubDraw();if(!total){pubDone();return}$("pload").disabled=true;',
' (function next(){if(gen!==PGEN)return;if(!todo.length){$("pload").disabled=false;pubDone();return}var k=todo.shift();PINF[k]=1;',
'  pmsg("점검하는 중… "+clsName(k)+" ("+(done+1)+"/"+total+"반). 한 반에 1분 가까이 걸릴 수 있어요. 먼저 끝난 반은 바로 볼 수 있어요.");',
'  var fin=function(){delete PINF[k];done++;pubDraw();if(gen===PGEN)next()};',
'  google.script.run.withSuccessHandler(function(r){if(r&&r.ok){PITEMS[k]=r.items;delete PERR[k]}else PERR[k]=r&&r.message||"오류";fin()}).withFailureHandler(function(e){PERR[k]=e&&e.message||"오류";fin()}).adminPubList(k,PW)})()}',
'function pubDone(){var ks=pubKeys(),ok=ks.filter(function(k){return PITEMS[k]}),bad=ks.filter(function(k){return PERR[k]&&!PITEMS[k]});pmsg(ok.length+"개 반, 작품 "+pubAll().length+"개를 점검했어요."+(bad.length?" 못 불러온 반: "+bad.map(clsName).join(", ")+" ([다시 점검하기]를 눌러 주세요)":""))}',
'function chipRow(id,vals,labels,key){var box=$(id);box.textContent="";vals.forEach(function(v){var b=document.createElement("button");b.type="button";b.textContent=labels[v];b.setAttribute("aria-pressed",PF[key][v]?"true":"false");b.onclick=function(){if(PF[key][v])delete PF[key][v];else PF[key][v]=1;pubDraw()};box.appendChild(b)})}',
'function sameSet(a,b){return Object.keys(a).sort().join()===(b||[]).slice().sort().join()}',
'function pubDraw(){var qv=$("pqv");qv.textContent="";PQ.forEach(function(q){var b=document.createElement("button");b.type="button";b.textContent=q[0];b.setAttribute("aria-pressed",sameSet(PF.s,q[1].s)&&sameSet(PF.p,q[1].p)?"true":"false");b.onclick=function(){setQ(q[1])};qv.appendChild(b)});',
' chipRow("pfs",["통과","경고","실패"],PSV,"s");chipRow("pfp",["none","same","changed"],PPV,"p");',
' var tg=$("ptags");tg.textContent="";[["s",PSV],["p",PPV]].forEach(function(x){Object.keys(PF[x[0]]).forEach(function(v){var b=document.createElement("button");b.type="button";b.className="ptag";b.textContent=x[1][v]+" ×";b.setAttribute("aria-label",x[1][v]+" 필터 끄기");b.onclick=function(){delete PF[x[0]][v];pubDraw()};tg.appendChild(b)})});',
' var all=pubAll(),rows=pubSort(all.filter(pubPass));pubRender(rows);$("pwrap").hidden=!all.length;',
' $("pcnt").textContent="보이는 작품 "+rows.length+"개 / 불러온 작품 "+all.length+"개"+(all.length&&!rows.length?" · 빠른 보기에서 [전체]를 누르면 다 보여요":"");sync()}',
'function pubRender(items){var tb=$("ptb");tb.textContent="";$("pall").checked=items.length>0&&items.every(function(it){return DLK[it.id]});var okI=items.filter(function(it){return it.status!=="실패"});$("ppall").checked=okI.length>0&&okI.every(function(it){return PICK[it.id]===it.hash});items.forEach(function(it){var tr=document.createElement("tr");',
' var c0=document.createElement("td");var cb=document.createElement("input");cb.type="checkbox";cb.value=it.id;cb.setAttribute("data-hash",it.hash);cb.disabled=it.status==="실패";cb.checked=!cb.disabled&&PICK[it.id]===it.hash;cb.setAttribute("aria-label",it.id+" 공개 선택");cb.onchange=function(){if(cb.checked)PICK[it.id]=it.hash;else delete PICK[it.id];sync()};c0.appendChild(cb);tr.appendChild(c0);',
' var cd=document.createElement("td");var db=document.createElement("input");db.type="checkbox";db.className="pdk";db.value=it.id;db.checked=!!DLK[it.id];db.setAttribute("aria-label",it.id+" 내려받기");db.onchange=function(){if(db.checked)DLK[it.id]=1;else delete DLK[it.id];sync()};cd.appendChild(db);tr.appendChild(cd);',
' tr.appendChild(td(it.id));tr.appendChild(td(it.name));var t=td((it.title||"(이름 없음)")+(it.desc?" · "+it.desc:""));t.style.whiteSpace="normal";tr.appendChild(t);',
' var r=td(it.status+(it.reasons.length?": "+it.reasons.join(" / "):""));r.style.whiteSpace="normal";tr.appendChild(r);',
' tr.appendChild(td(it.published==="same"?"공개됨 ("+it.n+"번)":it.published==="changed"?"공개됨 ("+it.n+"번), 새 제출 있음":"—"));tr.appendChild(td(it.likes===null||it.likes===undefined?"—":"♡ "+it.likes,"n"));',
' var c1=document.createElement("td");var v=document.createElement("button");v.textContent="실행해 보기";v.onclick=function(){pubPlay(it,cb,v)};c1.appendChild(v);var dn=document.createElement("button");dn.textContent="코드 내려받기";dn.onclick=function(){pubSave(it,dn)};c1.appendChild(dn);',
' if(it.published!=="none"){var x=document.createElement("button");x.textContent="비공개";x.onclick=function(){if(!confirm(it.id+" 작품을 갤러리에서 내릴까요?"))return;x.disabled=true;pmsg("내리는 중…");call(function(res){if(res&&res.ok){pubLoad([it.id.slice(0,3)])}else{x.disabled=false;pmsg(res&&res.message||"오류")}}).adminPubRemove(it.id,PW)};c1.appendChild(x)}',
' tr.appendChild(c1);tb.appendChild(tr)})}',
'function pickList(){var byId={};pubAll().forEach(function(it){byId[it.id]=it});return Object.keys(PICK).filter(function(id){var it=byId[id];return it&&it.hash===PICK[id]&&it.status!=="실패"}).sort()}',
'function sync(){var n=pickList().length,d=Object.keys(DLK).length;$("ppub").disabled=!n;$("ppub").textContent=n?"선택한 작품 "+n+"개 공개":"선택한 작품 공개";$("pdl").disabled=!d;$("pdl").textContent=d?"선택한 코드 "+d+"개 내려받기 (zip)":"선택한 코드 내려받기 (zip)"}',
'function pubPlay(it,cb,v){v.disabled=true;pmsg("작품을 여는 중…");call(function(r){v.disabled=false;if(!r||!r.ok){pmsg(r&&r.message||"오류");return}pmsg("");',
' var f=document.createElement("iframe");f.setAttribute("sandbox","allow-scripts allow-modals allow-pointer-lock");f.style.cssText="width:100%;height:70vh;border:1px solid var(--bd);background:#fff";f.title="작품 실행";f.srcdoc=r.html;',
' $("pvt").textContent=it.id+" "+it.name+" · "+(r.title||"(이름 없음)");$("pvb").textContent="";$("pvb").appendChild(f);$("pov").classList.add("on");',
' if(r.hash===it.hash){SEEN[it.id]=it.hash;cb.disabled=it.status==="실패"}else pmsg("그 사이 다시 제출했어요. [다시 점검하기]를 눌러 주세요.")}).adminPubPreview(it.id,PW)}',
'function pubSave(it,b){b.disabled=true;pmsg("코드를 가져오는 중…");call(function(r){b.disabled=false;if(!r||!r.ok){pmsg(r&&r.message||"오류");return}var url=URL.createObjectURL(new Blob([r.text],{type:"text/html;charset=utf-8"}));var a=document.createElement("a");a.href=url;a.download=r.name;document.body.appendChild(a);a.click();document.body.removeChild(a);setTimeout(function(){URL.revokeObjectURL(url)},60000);pmsg(r.name+" 을 내려받았어요.")}).adminPubSource(it.id,PW)}',
'function pvm(){return $("pov").querySelector(".pm")}',
'function pvBig(on){var m=pvm();m.classList.toggle("big",on);$("pvf").textContent=on?"작게 보기":"전체 화면";var f=$("pvb").querySelector("iframe");if(f)f.style.height=on?"calc(100vh - 70px)":"70vh";',
' if(on&&m.requestFullscreen){try{var q=m.requestFullscreen();if(q&&q.catch)q.catch(function(){})}catch(e){}}else if(!on&&document.fullscreenElement&&document.exitFullscreen){document.exitFullscreen()}}',
'$("pvf").onclick=function(){pvBig(!pvm().classList.contains("big"))};',
'document.addEventListener("fullscreenchange",function(){if(!document.fullscreenElement&&pvm().classList.contains("big"))pvBig(false)});',
'$("pvx").onclick=function(){if(pvm().classList.contains("big"))pvBig(false);$("pov").classList.remove("on");$("pvb").textContent=""};',
'$("pload").onclick=function(){pubLoad(pubKeys())};',
'$("pft").onclick=function(){var a=$("padv");a.hidden=!a.hidden;$("pft").textContent=a.hidden?"필터 ▾":"필터 ▴";$("pft").setAttribute("aria-expanded",a.hidden?"false":"true")};',
'$("psort").onchange=function(){PSORT=$("psort").value;pubDraw()};',
'$("pstb").onclick=function(){var b=$("pstb");b.disabled=true;$("pstm").textContent="세는 중… (작품이 많으면 몇 분 걸려요)";google.script.run.withSuccessHandler(function(r){b.disabled=false;if(!r||!r.ok){$("pstm").textContent=r&&r.message||"오류";return}',
' $("pstm").textContent="작품 "+r.scanned+"개 중 외부 주소를 쓴 작품 "+r.withExt+"개, 그중 허용 목록 밖 주소가 있는 작품 "+r.blocked+"개"+(r.unread?" · 읽지 못한 파일 "+r.unread+"개":"")+(r.total>r.tools.length?" · 위에서 "+r.tools.length+"개만 표시":"");',
' var tb=$("psttb");tb.textContent="";r.tools.forEach(function(t){var tr=document.createElement("tr");[t.key,t.students+"명",t.classes+"개 반",!t.blocked?"허용":t.blocked===t.students?"막힘":"일부 막힘 ("+t.blocked+"명)"].forEach(function(v,i){var td=document.createElement("td");td.textContent=v;if(i===3)td.className=t.blocked?"no":"ck";if(i===1||i===2)td.className="n";tr.appendChild(td)});tb.appendChild(tr)});$("pstw").hidden=!r.tools.length;',
' }).withFailureHandler(function(e){b.disabled=false;$("pstm").textContent="실패: "+(e&&e.message||"오류")}).adminPubExtStats(PW)};',
'$("ppall").onchange=function(){var on=$("ppall").checked;[].forEach.call(document.querySelectorAll("#ptb input:not(.pdk)"),function(c){if(c.disabled)return;c.checked=on;if(on)PICK[c.value]=c.getAttribute("data-hash");else delete PICK[c.value]});sync()};',
'$("pall").onchange=function(){var on=$("pall").checked;[].forEach.call(document.querySelectorAll("#ptb input.pdk"),function(c){c.checked=on;if(on)DLK[c.value]=1;else delete DLK[c.value]});sync()};',
'function zipOne(ids,done){call(function(r){if(!r||!r.ok){pmsg(r&&r.message||"오류");done(false);return}var bin=atob(r.b64),u=new Uint8Array(bin.length);for(var i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);var url=URL.createObjectURL(new Blob([u],{type:"application/zip"}));var a=document.createElement("a");a.href=url;a.download=r.name;document.body.appendChild(a);a.click();document.body.removeChild(a);setTimeout(function(){URL.revokeObjectURL(url)},60000);done(true,r)}).adminPubSources(ids,PW)}',
'$("pdl").onclick=function(){var by={};Object.keys(DLK).sort().forEach(function(id){var k=id.slice(0,3);(by[k]=by[k]||[]).push(id)});var ks=Object.keys(by).sort();if(!ks.length)return;$("pdl").disabled=true;var got=0,names=[];',
' (function next(){if(!ks.length){sync();pmsg(got+"개를 "+names.join(", ")+" 로 내려받았어요.");return}var k=ks.shift();pmsg("zip을 만드는 중… "+clsName(k));zipOne(by[k],function(ok,r){if(!ok){sync();return}got+=r.count;names.push(r.name);next()})})()};',
'$("ppub").onclick=function(){var ids=pickList();if(!ids.length)return;if(ids.length>60){pmsg("한 번에 60개까지 공개할 수 있어요. 나눠서 골라 주세요.");return}if(!confirm(ids.length+"개를 인터넷에 공개할까요?"))return;var picks=ids.map(function(id){return{id:id,hash:PICK[id]}});$("ppub").disabled=true;pmsg("GitHub에 올리는 중…");',
' call(function(r){if(!r||!r.ok){pmsg(r&&r.message||"오류");sync();return}var s="공개 "+r.published+"개";if(r.skipped.length)s+=" · 건너뜀: "+r.skipped.map(function(k){return k.id+"("+k.why+")"}).join(", ");alert(s);ids.forEach(function(id){delete PICK[id]});var ks={};ids.forEach(function(id){ks[id.slice(0,3)]=1});pubLoad(Object.keys(ks).sort())}).adminPubPublish(picks,PW)};',
'setQ(PQ[0][1]);',
'$("pload").disabled=true;'
].join('\n');

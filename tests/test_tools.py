"""교사용 스크립트 테스트. 실행: python tests/test_tools.py  (표준 라이브러리만 사용)"""
import json
import os
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

TMP = Path(tempfile.mkdtemp(prefix='vibe_tools_'))
os.environ['VIBE_ROOT'] = str(TMP / 'root')
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'tools'))
import common as C  # noqa: E402
import ingest  # noqa: E402
import publish  # noqa: E402
import tally  # noqa: E402

QUIET = lambda *a, **k: None  # noqa: E731


def page(title='원소 퀴즈', body='<h1>퀴즈</h1>', extra=''):
    return f'<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>{title}</title></head><body>{body}{extra}</body></html>'


def info_line(t, d):
    from urllib.parse import quote
    return '<!-- vibe-info:' + quote(json.dumps({'t': t, 'd': d}, ensure_ascii=False)) + ' -->\n'


def submit(folder, sid, name, html, marker=True, info=('과학 게임', '재미있는 과학 게임이에요')):
    folder.mkdir(parents=True, exist_ok=True)
    text = (f'<!-- vibe-submit:{sid}|{name} -->\n' if marker else '') + (info_line(*info) if (marker and info) else '') + html
    p = folder / f'{sid}_{name}.html'
    p.write_text(text, encoding='utf-8')
    return p


def reset():
    for d in (C.PRIVATE, C.SITE, TMP / 'in'):
        shutil.rmtree(d, ignore_errors=True)


def approve(rows_filter=None, **extra):
    rows = C.read_csv(C.REVIEW)
    for r in rows:
        if rows_filter is None or rows_filter(r):
            r['승인'] = 'Y'
            r.update(extra)
    C.write_csv(C.REVIEW, C.REVIEW_FIELDS, rows)


def review():
    return {r['학번']: r for r in C.read_csv(C.REVIEW)}


class Checks(unittest.TestCase):
    def test_marker(self):
        sid, name, body = C.split_marker('<!-- vibe-submit:20315|김하늘 -->\n<!DOCTYPE html><html></html>')
        self.assertEqual((sid, name), ('20315', '김하늘'))
        self.assertTrue(body.startswith('<!DOCTYPE'))
        self.assertEqual(C.split_marker('<html></html>')[0], None)

    def test_parse_id(self):
        self.assertEqual(C.parse_id('20315'), (2, 3, 15))
        for bad in ('999', '20015', '21715', '20300', '2031a', ''):
            self.assertIsNone(C.parse_id(bad), bad)

    def codes(self, html, name='김하늘', banned=()):
        return {c for _, c, _ in C.check_html(html, '20315', name, banned)}

    def test_rules(self):
        self.assertEqual(self.codes(page()), set())
        self.assertIn('EXT_URL', self.codes(page(extra='<a href="https://x.com">x</a>')))
        self.assertNotIn('EXT_URL', self.codes(page(extra='<svg xmlns="http://www.w3.org/2000/svg"></svg>')))
        self.assertIn('EXT_FILE', self.codes(page(extra='<script src="a.js"></script>')))

    def test_allowed_external_tools(self):
        ok = ['<script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"></script>',
              '<script src="https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.min.js"></script>',
              '<script src="https://unpkg.com/three@0.150.1/build/three.module.js" type="module"></script>',
              '<script src="https://cdnjs.cloudflare.com/ajax/libs/tone/14.8.49/Tone.js"></script>',
              '<script src="https://unpkg.com/tone@14.7.77/build/Tone.js"></script>',
              '<script src="https://cdn.tailwindcss.com"></script>',
              '<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR&display=swap" rel="stylesheet">',
              '<style>@import url("https://fonts.googleapis.com/css2?family=Jua");</style>',
              '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>']
        for x in ok:
            c = self.codes(page(extra=x))
            self.assertNotIn('EXT_URL', c, x); self.assertNotIn('EXT_FILE', c, x); self.assertIn('EXT_OK', c, x)
        bad = ['<script src="https://cdn.jsdelivr.net/npm/lodash@4/lodash.min.js"></script>',
               '<script src="https://unpkg.com/react@18"></script>',
               '<script src="https://cdnjs.cloudflare.com/ajax/libs/toneX/1/a.js"></script>',
               '<script src="http://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"></script>',
               '<script src="https://cdnjs.cloudflare.com/ajax/libs/jquery/3.7.1/jquery.min.js"></script>',
               '<script src="https://cdn.tailwindcss.com.evil.kr/a.js"></script>',
               '<link href="https://fonts.googleapis.com.evil.example/x.css" rel="stylesheet">',
               '<link rel="preconnect" href="https://fonts.gstatic.com.evil.example">',
               '<script src="//cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"></script>',
               '<script src="game.js"></script>']
        for x in bad:
            c = self.codes(page(extra=x))
            self.assertTrue('EXT_URL' in c or 'EXT_FILE' in c, x)
        # 허용 도구를 써도 인터넷 연결 코드는 그대로 실패
        self.assertIn('API', self.codes(page(extra=ok[0] + '<script>fetch("https://cdn.tailwindcss.com")</script>')))

    def test_css_only_tools(self):
        # font-awesome 아이콘·pretendard 글꼴은 CSS(link, @import)로만 통과, 스크립트로 부르면 실패
        ok = ['<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css">',
              '<style>@import url("https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css");</style>',
              '<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.min.css">',
              '<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard/dist/web/static/pretendard.css">']
        for x in ok:
            c = self.codes(page(extra=x))
            self.assertNotIn('EXT_URL', c, x); self.assertNotIn('EXT_FILE', c, x); self.assertIn('EXT_OK', c, x)
            self.assertNotIn('PII', c, x)
        self.assertIn('PII', self.codes(page(extra=ok[2] + ' kid@school.kr')))
        bad = ['<script src="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/js/all.min.js"></script>',
               '<script src="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css"></script>',
               '<script>var s=document.createElement("script");s.src="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/js/all.min.js"</script>',
               '<script src="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/x.js"></script>',
               '<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/someone-else/pretendard@v1/x.css">',
               '<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard-evil@v1/x.css">',
               '<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome-evil/1/x.css">',
               '<script src="https://www.gstatic.com/x/a.js"></script>',
               '<link rel="stylesheet" href="https://www.gstatic.com/x/a.css">',
               '<script>var c={"gemini.google.com","proxieddomains"}</script><link href="https://gemini.google.com","proxieddomains">']
        for x in bad:
            c = self.codes(page(extra=x))
            self.assertTrue('EXT_URL' in c or 'EXT_FILE' in c, x)
        import publish
        script_src = publish.CSP.split('script-src')[1].split(';')[0]
        self.assertNotIn('font-awesome', script_src); self.assertNotIn('orioncactus', script_src)
        for part in ('style-src', 'font-src'):
            sec = publish.CSP.split(part)[1].split(';')[0]
            self.assertIn('https://cdnjs.cloudflare.com/ajax/libs/font-awesome/', sec)
            self.assertIn('https://cdn.jsdelivr.net/gh/orioncactus/', sec)

    def test_csp_allows_only_listed_tools(self):
        import publish
        csp = publish.CSP
        self.assertIn("connect-src 'none'", csp)
        for host in ('https://cdnjs.cloudflare.com/ajax/libs/three.js/', 'https://cdnjs.cloudflare.com/ajax/libs/tone/', 'https://cdn.tailwindcss.com', 'https://fonts.gstatic.com'):
            self.assertIn(host, csp)
        self.assertNotIn('https://cdnjs.cloudflare.com ', csp)
        self.assertIn('no-referrer', publish.harden('<html><head></head></html>'))
        self.assertIn('API', self.codes(page(extra='<script>fetch("/x")</script>')))
        self.assertIn('NAME_IN_CODE', self.codes(page(extra='김하늘')))
        self.assertIn('NAME_IN_CODE', self.codes(page(extra='20315')))
        self.assertIn('PII', self.codes(page(extra='010-1234-5678')))
        self.assertIn('PII', self.codes(page(extra='a@b.com')))
        self.assertIn('STORAGE', self.codes(page(extra='<script>localStorage.x=1</script>')))
        self.assertIn('BANNED', self.codes(page(extra='금칙어예시'), banned=['금칙어예시']))
        self.assertIn('INCOMPLETE', self.codes('<p>조각</p>'))
        self.assertIn('TITLE', self.codes(page(title='')))


_REAL_THUMBS = publish.thumbs.make
publish.thumbs.make = lambda *a, **k: 0   # 대부분의 테스트에서는 첫 화면 그림을 만들지 않는다


class Pipeline(unittest.TestCase):
    def setUp(self):
        reset()
        self.inp = TMP / 'in'

    def test_small_flow(self):
        submit(self.inp, '20301', '가나다', page('좋은 게임'))
        submit(self.inp, '20302', '나다라', page('외부', extra='<script src="https://cdn.x/a.js"></script>'))
        submit(self.inp, '20303', '다라마', page('표식 없음'), marker=False)
        submit(self.inp, '20304', '라마바', page('큼', body='가' * 600000))        # 1.7MB → 크기 예외 대상
        submit(self.inp, '20305', '마바사', page('초과', body='가' * 900000))       # 2.7MB → 예외도 불가
        submit(self.inp, '20306', '바사아', page('제목에 이름', extra='') .replace('제목에 이름', '바사아의 게임'))
        ingest.run(self.inp, out=QUIET)
        r = review()
        self.assertEqual(r['20301']['상태'], '통과')
        self.assertEqual(r['20302']['상태'], '실패')
        self.assertIn('EXT_FILE', r['20302']['실패코드'])
        self.assertEqual(r['20303']['상태'], '경고')           # 표식이 없어도 파일 이름에서 추정
        self.assertEqual(r['20304']['실패코드'], 'SIZE')
        self.assertIn('SIZE_HARD', r['20305']['실패코드'])
        self.assertEqual(r['20306']['상태'], '실패')           # 제목에 이름
        # 승인하지 않으면 공개되지 않는다
        res = publish.run(out=QUIET)
        self.assertEqual(res['published'], 0)
        # 전부 승인해도 실패 작품은 막힌다 (크기 예외 표시가 없으면 20304도 막힘)
        approve()
        res = publish.run(out=QUIET)
        self.assertEqual(sorted(s for s, _ in res['skipped']), ['20302', '20304', '20305', '20306'])
        self.assertEqual(res['published'], 2)
        # 크기 예외: 1~2MB 는 교사가 허용하면 공개, 2MB 초과는 불가
        approve(lambda x: x['학번'] in ('20304', '20305'), 크기예외='Y')
        res = publish.run(out=QUIET)
        self.assertEqual(sorted(s for s, _ in res['skipped']), ['20302', '20305', '20306'])
        self.assertEqual(res['published'], 3)

    def test_game_info_and_thumbnail(self):
        submit(self.inp, '20301', '가나다', page('코드 제목', body='<h1 style="color:red">시작 화면</h1>'), info=('원소 짝꿍', '원소 카드를 짝지어요'))
        submit(self.inp, '20302', '나다라', page('둘째'), info=('나다라의 게임', '설명'))     # 이름에 학생 이름
        submit(self.inp, '20303', '다라마', page('옛 방식 제목'), info=None)                  # 정보 없음 → <title>
        ingest.run(self.inp, out=QUIET)
        r = review()
        self.assertEqual((r['20301']['제목'], r['20301']['설명'], r['20301']['상태']), ('원소 짝꿍', '원소 카드를 짝지어요', '통과'))
        self.assertIn('NAME_IN_CODE', r['20302']['실패코드'])
        self.assertEqual((r['20303']['제목'], r['20303']['상태']), ('옛 방식 제목', '경고'))
        approve()
        publish.thumbs.make = _REAL_THUMBS
        try:
            res = publish.run(out=QUIET)
        finally:
            publish.thumbs.make = lambda *a, **k: 0
        self.assertEqual(res['published'], 2)
        d = json.loads((C.SITE / 'data' / 'class03.json').read_text(encoding='utf-8'))
        g = {x['title']: x for x in d['games']}
        self.assertEqual(g['원소 짝꿍']['desc'], '원소 카드를 짝지어요')
        try:
            import playwright  # noqa: F401
        except ImportError:
            return
        img = C.SITE / g['원소 짝꿍']['img']
        self.assertTrue(img.exists() and img.stat().st_size > 1000, img)
        self.assertEqual(img.read_bytes()[:2], b'\xff\xd8')   # JPEG
        # 비공개로 바꾸면 그림도 지워진다
        publish.run(remove=['20301'], out=QUIET)
        self.assertFalse(img.exists())

    def test_resubmit_resets_approval_and_remove_keeps_number(self):
        submit(self.inp, '20301', '가나다', page('첫 버전'))
        submit(self.inp, '20302', '나다라', page('둘째'))
        ingest.run(self.inp, out=QUIET)
        approve()
        publish.run(out=QUIET)
        m = {x['학번']: x for x in C.read_csv(C.MAPPING)}
        self.assertEqual((m['20301']['번호'], m['20302']['번호']), ('1', '2'))
        # 비공개 전환 → 파일 제거, 번호는 유지
        publish.run(remove=['20301'], out=QUIET)
        data = json.loads((C.SITE / 'data' / 'class03.json').read_text(encoding='utf-8'))
        self.assertEqual([g['n'] for g in data['games']], [2])
        self.assertEqual(len(list((C.SITE / 'games' / '03').glob('*.html'))), 1)
        approve(lambda x: x['학번'] == '20301')
        publish.run(out=QUIET)
        m = {x['학번']: x for x in C.read_csv(C.MAPPING)}
        self.assertEqual(m['20301']['번호'], '1')
        # 내용이 바뀐 재제출은 승인이 초기화된다
        submit(self.inp, '20301', '가나다', page('수정 버전', body='<h1>바뀜</h1>'))
        ingest.run(self.inp, out=QUIET)
        self.assertEqual(review()['20301']['승인'], '')
        self.assertEqual(review()['20302']['승인'], 'Y')   # 그대로인 작품은 유지

    def test_480_students(self):
        names, sids = {}, []
        for c in range(1, 17):
            for n in range(1, 31):
                sid = f'2{c:02d}{n:02d}'
                name = '김이박최정강조윤장임'[(c * n) % 10] + '하늘서준지우민재도윤예은'[(c + n) % 12] + '진아현'[n % 3]
                names[sid] = name
                sids.append(sid)
                submit(self.inp, sid, name, page(f'게임 {c}-{n}', body=f'<p>{c}반 작품입니다 점수 {n * 7}</p>'))
        ingest.run(self.inp, out=QUIET)
        rows = C.read_csv(C.REVIEW)
        self.assertEqual(len(rows), 480)
        self.assertTrue(all(r['상태'] == '통과' for r in rows), [r['사유'] for r in rows if r['상태'] != '통과'][:3])
        res = publish.run(approve_pass=True, out=QUIET)
        self.assertEqual(res['published'], 480)
        for c in range(1, 17):
            d = json.loads((C.SITE / 'data' / f'class{c:02d}.json').read_text(encoding='utf-8'))
            self.assertEqual([g['n'] for g in d['games']], list(range(1, 31)))
        idx = json.loads((C.SITE / 'data' / 'index.json').read_text(encoding='utf-8'))
        self.assertTrue(all(x['count'] == 30 for x in idx['classes']))
        # 신원 비노출: 공개 폴더 어디에도 학번·이름이 없고, 파일 이름은 코드뿐이다
        files = [p for p in C.SITE.rglob('*') if p.is_file()]
        self.assertEqual(len(list((C.SITE / 'games').rglob('*.html'))), 480)
        for p in files:
            text = p.read_text(encoding='utf-8')
            self.assertNotIn('vibe-submit', text, p)
            self.assertNotIn('vibe-info', text, p)
            for sid in sids:
                self.assertNotIn(sid, p.name)
                self.assertNotIn(sid, text, (p, sid))
            for nm in set(names.values()):
                self.assertNotIn(nm, text, (p, nm))
        codes = [p.stem for p in (C.SITE / 'games').rglob('*.html')]
        self.assertEqual(len(set(codes)), 480)
        self.assertTrue(all(len(c) >= 5 and set(c) <= set(C.ALPHA) for c in codes))
        # 같은 비밀 값이면 다시 실행해도 코드·번호가 그대로다
        before = sorted(codes)
        publish.run(out=QUIET)
        self.assertEqual(sorted(p.stem for p in (C.SITE / 'games').rglob('*.html')), before)
        # private 는 저장소에서 제외된다
        gi = (Path(__file__).resolve().parent.parent / '.gitignore').read_text(encoding='utf-8')
        self.assertIn('private/', gi)

    def test_roster_and_zip(self):
        import zipfile
        submit(self.inp, '20301', '가나다', page())
        z = TMP / 'sub.zip'
        with zipfile.ZipFile(z, 'w') as zf:
            for f in self.inp.glob('*.html'):
                zf.write(f, f.name)
        (C.PRIVATE).mkdir(parents=True, exist_ok=True)
        (C.PRIVATE / 'roster.csv').write_text('학번,이름\n20301,가나다\n20302,나다라\n', encoding='utf-8')
        lines = []
        ingest.run(z, out=lines.append)
        text = '\n'.join(lines)
        self.assertIn('게임 미제출 1명', text)
        self.assertIn('나다라', text)


    def test_tally_likes(self):
        C.PRIVATE.mkdir(parents=True, exist_ok=True)
        C.write_csv(C.MAPPING, C.MAPPING_FIELDS, [
            {'학번': '31001', '이름': 'a', '반': 10, '번호': 1, '코드': 'c1', '해시': '', '공개': 'Y'}])
        likes = TMP / 'likes.csv'
        NL = chr(10)
        likes.write_text(NL.join(['학번,반,번호', '31001,10,1', '31001,10,3', '31002,10,3', '31002,10,2', '31003,10,3',
                                  '21105,11,9', 'bad,10,1']) + NL, encoding='utf-8-sig')
        lines = []
        r = tally.tally(likes, out=lines.append)
        self.assertEqual(r[10], [(3, 3), (2, 1)], '받은 좋아요 순, 31001 의 자기 작품 좋아요는 빠짐')
        self.assertEqual(r[11], [(9, 1)])
        text = NL.join(lines)
        self.assertIn('10반 (누른 학생 3명): 3번(3개), 2번(1개)', text)
        self.assertIn('자기 작품에 누른 좋아요 1건', text)
        self.assertNotIn('31001', text, '학번은 출력하지 않음')


JPG = b'\xff\xd8\xff\xe0' + b'\x00' * 200 + b'\xff\xd9'


def ci_site(base, games):
    """games: {반: [(번호, 코드, html)]} → 배포용 site 폴더"""
    site = base / 'site'
    for c in range(1, 17):
        lst = []
        for n, code, html in games.get(c, []):
            (site / 'games' / f'{c:02d}').mkdir(parents=True, exist_ok=True)
            (site / 'games' / f'{c:02d}' / f'{code}.html').write_text(publish.harden(html), encoding='utf-8')
            lst.append({'n': n, 'title': f'게임{n}', 'desc': '', 'code': code, 'size': 1})
        (site / 'data').mkdir(parents=True, exist_ok=True)
        (site / 'data' / f'class{c:02d}.json').write_text(json.dumps({'class': c, 'games': lst}), encoding='utf-8')
    return site


class CiThumbs(unittest.TestCase):
    def setUp(self):
        import ci_thumbs
        self.ci = ci_thumbs
        self.base = Path(tempfile.mkdtemp(prefix='vibe_ci_'))

    def tearDown(self):
        shutil.rmtree(self.base, ignore_errors=True)

    def imgs(self, site, c):
        data = json.loads((site / 'data' / f'class{c:02d}.json').read_text(encoding='utf-8'))
        return {g['code']: g.get('img') for g in data['games']}

    def test_attach_only_checked_jpegs(self):
        site = ci_site(self.base, {1: [(1, 'aaaaa', page()), (2, 'bbbbb', page()), (3, 'ccccc', page())], 2: [(1, 'ddddd', page())]})
        inn = self.base / 'in' / 'thumbs'
        (inn / '01').mkdir(parents=True)
        (inn / '02').mkdir(parents=True)
        (inn / '01' / 'aaaaa.jpg').write_bytes(JPG)                                  # 정상
        (inn / '01' / 'bbbbb.jpg').write_bytes(b'<script>alert(1)</script>' * 10)    # JPEG 아님
        (inn / '02' / 'ddddd.jpg').write_bytes(JPG[:-2] + b'\x00' * MAXPAD)          # 너무 큼
        (inn / '01' / 'zzzzz.jpg').write_bytes(JPG)                                  # 목록에 없는 작품
        (inn / '01' / 'x.html').write_text('<h1>x</h1>')
        self.assertEqual(self.ci.attach(site, self.base / 'in'), 0)
        self.assertEqual(self.imgs(site, 1), {'aaaaa': 'thumbs/01/aaaaa.jpg', 'bbbbb': None, 'ccccc': None})
        self.assertEqual(self.imgs(site, 2), {'ddddd': None})
        self.assertTrue((site / 'thumbs' / '01' / 'aaaaa.jpg').exists())
        self.assertFalse((site / 'thumbs' / '01' / 'zzzzz.jpg').exists(), '목록에 없는 그림은 복사하지 않음')
        self.assertFalse((site / 'thumbs' / '01' / 'bbbbb.jpg').exists())
        self.assertFalse((site / 'thumbs' / '01' / 'x.html').exists())

    def test_attach_without_artifact_gives_title_cards(self):
        site = ci_site(self.base, {3: [(1, 'aaaaa', page())]})
        data = json.loads((site / 'data' / 'class03.json').read_text(encoding='utf-8'))
        data['games'][0]['img'] = 'thumbs/03/aaaaa.jpg'                             # 그림 파일은 없음
        (site / 'data' / 'class03.json').write_text(json.dumps(data), encoding='utf-8')
        self.assertEqual(self.ci.attach(site, self.base / 'none'), 0)
        self.assertEqual(self.imgs(site, 3), {'aaaaa': None}, '그림이 없으면 img 를 빼서 제목 카드로')
        index = site / 'data' / 'class03.json'
        self.assertIn('"title"', index.read_text(encoding='utf-8'))

    @unittest.skipUnless(__import__('importlib').util.find_spec('playwright'), 'playwright 없음')
    def test_shoot_makes_jpegs_offline_and_reuses_cache(self):
        hit = []
        import http.server
        import threading

        class H(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                hit.append(self.path)
                self.send_response(200)
                self.end_headers()

            def log_message(self, *a):
                pass
        srv = http.server.HTTPServer(('127.0.0.1', 0), H)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        url = f'http://127.0.0.1:{srv.server_port}/leak'
        sneaky = page(extra=f'<img src="{url}"><script>new Image().src="{url}2";</script>')
        site = ci_site(self.base, {1: [(1, 'aaaaa', page(body='<h1 style="font-size:90px">A</h1>')), (2, 'bbbbb', sneaky)]})
        out, cache = self.base / 'out', self.base / 'cache'
        try:
            self.assertEqual(self.ci.shoot(site, out, cache), 0)
        finally:
            srv.shutdown()
        self.assertEqual(hit, [], '게임이 인터넷(밖) 요청을 보내면 안 됨')
        for code in ('aaaaa', 'bbbbb'):
            self.assertTrue(self.ci.is_jpeg(out / 'thumbs' / '01' / f'{code}.jpg'), code)
        self.assertEqual(len(list(cache.glob('*.jpg'))), 2)
        # 다시 돌리면 캐시를 써서 찍지 않음, 내려간 작품의 캐시는 지움
        import thumbs
        site2 = ci_site(self.base / 'b', {1: [(1, 'aaaaa', page(body='<h1 style="font-size:90px">A</h1>'))]})
        orig, thumbs.shoot = thumbs.shoot, lambda *a, **k: self.fail('다시 찍으면 안 됨')
        try:
            self.assertEqual(self.ci.shoot(site2, self.base / 'out2', cache), 0)
        finally:
            thumbs.shoot = orig
        self.assertTrue((self.base / 'out2' / 'thumbs' / '01' / 'aaaaa.jpg').exists())
        self.assertEqual(len(list(cache.glob('*.jpg'))), 1)
        # 찍은 그림은 attach 점검을 통과함
        self.ci.attach(site, out)
        self.assertEqual(self.imgs(site, 1), {'aaaaa': 'thumbs/01/aaaaa.jpg', 'bbbbb': 'thumbs/01/bbbbb.jpg'})


MAXPAD = 300 * 1024


if __name__ == '__main__':
    try:
        unittest.main(verbosity=1)
    finally:
        shutil.rmtree(TMP, ignore_errors=True)

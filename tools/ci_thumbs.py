"""GitHub Actions 배포 때 쓰는 첫 화면 그림 도구 (.github/workflows/pages.yml 이 부른다).

두 단계로 나뉜다. 학생 코드를 실행하는 단계와 배포하는 단계가 서로 다른 job 에서 돈다.

  shoot  <site> <out> [--cache <dir>]
      학생 게임을 열어 첫 화면을 찍는다(playwright 필요). 배포 권한이 없는 job 에서,
      인터넷이 막힌 사용자로 실행한다. 결과: <out>/thumbs/<반>/<코드>.jpg
      --cache 폴더에는 게임 파일 내용(SHA-256)별로 그림을 남겨, 바뀌지 않은 게임은 다시 찍지 않는다.

  attach <site> <in>
      배포 job 에서 실행한다(표준 라이브러리만, 학생 코드를 실행하지 않음).
      <in> 은 shoot job 이 만든 결과라 믿지 않는다: 공개 목록에 있는 작품의 이름과 맞고,
      진짜 JPEG 이고, 크기가 작은 그림만 site/thumbs/ 로 복사하고 site/data/class*.json 에 img 를 넣는다.
      그림이 없거나 이상하면 그 작품은 img 없이 두어 갤러리가 제목 카드로 보여 준다.

그림 파일은 저장소에 커밋하지 않는다. 배포되는 사이트에만 들어간다.
"""
import argparse
import hashlib
import json
import re
import shutil
import sys
from pathlib import Path

CODE_RE = re.compile(r'^[a-z0-9]{5,10}$')
MAX_JPG = 300 * 1024   # 400x300 JPEG 는 보통 20~60KB


def games_of(site):
    """site/data/class01~16.json 의 공개 작품 → [(반, 게임 dict, json 경로, 그 json 전체)]"""
    out = []
    for c in range(1, 17):
        p = Path(site) / 'data' / f'class{c:02d}.json'
        if not p.is_file():
            continue
        try:
            data = json.loads(p.read_text(encoding='utf-8'))
        except ValueError:
            print(f'  {p.name} 를 읽지 못해 건너뜀')
            continue
        for g in data.get('games') or []:
            if isinstance(g, dict) and CODE_RE.match(str(g.get('code', ''))):
                out.append((c, g, p, data))
    return out


def rel_thumb(c, code):
    return f'thumbs/{c:02d}/{code}.jpg'


def shoot(site, out_dir, cache=None):
    import thumbs
    site, out_dir = Path(site), Path(out_dir)
    cache = Path(cache) if cache else out_dir / '.cache'
    cache.mkdir(parents=True, exist_ok=True)
    todo, jobs = [], []
    for c, g, _, _ in games_of(site):
        game = site / 'games' / f'{c:02d}' / f'{g["code"]}.html'
        if not game.is_file():
            continue
        cached = cache / (hashlib.sha256(game.read_bytes()).hexdigest() + '.jpg')
        jobs.append((cached, out_dir / rel_thumb(c, g['code'])))
        if not cached.exists() and all(cached != t for _, t in todo):
            todo.append((game, cached))
    print(f'작품 {len(jobs)}개, 새로 찍을 그림 {len(todo)}개')
    if todo and thumbs.shoot(todo) is None:
        return 1
    used = set()
    for cached, dest in jobs:
        if cached.exists():
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(cached, dest)
            used.add(cached.name)
    for p in cache.glob('*.jpg'):          # 더 이상 공개되지 않는 게임의 그림은 지움
        if p.name not in used:
            p.unlink()
    print(f'그림 {len(used)}개 준비')
    return 0


def is_jpeg(p):
    if p.is_symlink() or not p.is_file():
        return False
    size = p.stat().st_size
    if size < 100 or size > MAX_JPG:
        return False
    b = p.read_bytes()
    return b[:3] == b'\xff\xd8\xff' and b.rstrip(b'\x00')[-2:] == b'\xff\xd9'


def attach(site, in_dir):
    site, in_dir = Path(site), Path(in_dir)
    items = games_of(site)
    changed, added, bad = {}, 0, 0
    for c, g, jp, data in items:
        rel = rel_thumb(c, g['code'])
        src = in_dir / rel
        if is_jpeg(src):
            dest = site / rel
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(src, dest)
            g['img'] = rel
            added += 1
        else:
            if src.exists() or src.is_symlink():
                bad += 1
            if not (g.get('img') == rel and is_jpeg(site / rel)):   # publish.py 가 넣어 둔 그림은 그대로 둠
                g.pop('img', None)
        changed[jp] = data
    for jp, data in changed.items():
        jp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding='utf-8')
    msg = f'첫 화면 그림 {added}개를 넣었어요 (작품 {len(items)}개)'
    if bad:
        msg += f', 이상한 그림 {bad}개는 쓰지 않음'
    print(msg)
    return 0


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='cmd', required=True)
    a = sub.add_parser('shoot')
    a.add_argument('site')
    a.add_argument('out')
    a.add_argument('--cache')
    b = sub.add_parser('attach')
    b.add_argument('site')
    b.add_argument('indir')
    args = ap.parse_args(argv)
    if args.cmd == 'shoot':
        return shoot(args.site, args.out, args.cache)
    return attach(args.site, args.indir)


if __name__ == '__main__':
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    sys.exit(main())

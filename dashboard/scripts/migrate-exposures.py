#!/usr/bin/env python3
# 一次性迁移: 2026年度新媒体数据跟踪表.xlsx -> seed-data.json
# 数据: 曝光(exposures) + 曝光渠道字典(exposure_channels)
# 标库: 纯标准库, 与 dashboard/migrate.py 保持一致 (zipfile + xml.etree)
from __future__ import annotations
import sys, json, zipfile, xml.etree.ElementTree as ET
from datetime import datetime
from pathlib import Path

NS = {'n': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
HERE = Path(__file__).resolve().parent
DEFAULT_SRC = Path.home() / 'Downloads' / '2026年度新媒体数据跟踪表.xlsx'
SEED = HERE / 'seed-data.json'

MONTH_MAP = {
    '1月': '01', '2月': '02', '3月': '03', '4月': '04',
    '5月': '05', '6月': '06', '7月': '07', '8月': '08',
    '9月': '09', '10月': '10', '11月': '11', '12月': '12',
}

CHANNELS = [
    ('CH-CN-WX',  '公众号',   '国内', '图文', 1),
    ('CH-CN-BH',  '百家号',   '国内', '图文', 2),
    ('CH-CN-TT',  '今日头条', '国内', '图文', 3),
    ('CH-CN-WEB', '官网',     '国内', '图文', 4),
    ('CH-CN-SPH', '视频号',   '国内', '视频', 5),
    ('CH-CN-DY',  '抖音',     '国内', '视频', 6),
    ('CH-CN-XHS', '小红书',   '国内', '视频', 7),
    ('CH-EN-FB',  'FB',       '国外', '图文', 8),
    ('CH-EN-X',   'X',        '国外', '图文', 9),
    ('CH-EN-LE',  'Lemon8',   '国外', '图文', 10),
    ('CH-EN-TT',  'Tiktok',   '国外', '视频', 11),
    ('CH-EN-YT',  'Youtube',  '国外', '视频', 12),
    ('CH-EN-QR',  'Quora',    '国外', '图文', 13),
]
NAME2ID = {n: cid for cid, n, _, _, _ in CHANNELS}
ID2META = {cid: {'name': n, 'region': r, 'type': t, 'order': o} for cid, n, r, t, o in CHANNELS}


def celltxt(c):
    t = c.get('t', 'n')
    v = c.find('n:v', NS)
    is_ = c.find('n:is', NS)
    if t == 'inlineStr' and is_ is not None:
        return ''.join(is_.itertext()).strip()
    return (v.text or '').strip() if v is not None else ''


def load_rows(src):
    with zipfile.ZipFile(src) as z:
        sheet_path = next(
            (n for n in z.namelist() if n.startswith('xl/worksheets/sheet') and n.endswith('.xml')),
            None,
        )
        if not sheet_path:
            raise SystemExit('no worksheet found in xlsx')
        root = ET.fromstring(z.read(sheet_path))
    rows = []
    for row in root.iter('{http://schemas.openxmlformats.org/spreadsheetml/2006/main}row'):
        cells = [celltxt(c) for c in row]
        if any(c for c in cells):
            rows.append(cells)
    return rows


def parse_date(stat_time):
    import re
    s = stat_time.strip()
    # 去掉各种星期/周几后缀: 星期五 / 星期五 / 周五 / 周五
    s = re.sub(r'\s*[周星]?[期]?[一二三四五六日天]\s*', '', s).strip()
    s = re.sub(r'\s+', ' ', s)
    for f in ('%Y年%m月%d日', '%Y-%m-%d', '%Y/%m/%d', '%Y年%m月%d', '%Y.%m.%d'):
        try:
            return datetime.strptime(s, f).date()
        except ValueError:
            continue
    # 备份: 用 re 拆解 2026年2月11日 / 2026年1月9日
    m = re.search(r'(\d{4})[年\-\./](\d{1,2})[月\-\./](\d{1,2})', s)
    if m:
        try:
            return datetime(int(m.group(1)), int(m.group(2)), int(m.group(3))).date()
        except ValueError:
            pass
    return None


def to_num(s):
    s = (s or '').strip()
    if not s or s in ('-', '—', 'N/A', 'n/a'):
        return None
    try:
        return float(s) if '.' in s else int(s)
    except ValueError:
        try:
            return float(s)
        except ValueError:
            return None


def main():
    src = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_SRC
    if not src.exists():
        raise SystemExit(f'source xlsx not found: {src}')
    rows = load_rows(src)
    if not rows:
        raise SystemExit('empty xlsx')

    data_rows = [r for r in rows[1:] if r and r[0] in MONTH_MAP]
    exposures = []
    unmatched = []
    seen_ids = set()

    for raw in data_rows:
        cells = list(raw) + [''] * (15 - len(raw))
        (month_label, stat_time, week_label, region, channel_name,
         posts_s, reads_s, _wow_s, images_s, interact_s,
         follower_s, visitors_s, type_s, growth_channel, title) = cells[:15]
        month = f'2026-{MONTH_MAP[month_label]}'
        d = parse_date(stat_time)
        if not d:
            unmatched.append({'reason': 'date-parse', 'row': raw})
            continue
        cid = NAME2ID.get(channel_name)
        if not cid:
            unmatched.append({'reason': 'channel-unknown', 'name': channel_name, 'row': raw})
            continue
        meta = ID2META[cid]
        type_v = type_s.strip() or meta['type']
        region_v = region.strip() or meta['region']

        eid_base = f'EXP-{d.isoformat()}-{cid}'
        eid = eid_base
        suffix = 2
        while eid in seen_ids:
            eid = f'{eid_base}-{suffix}'
            suffix += 1
        seen_ids.add(eid)

        exposures.append({
            'id': eid,
            'date': d.isoformat(),
            'month': month,
            'week_label': week_label or '',
            'channel_id': cid,
            'region': region_v,
            'type': type_v,
            'posts': to_num(posts_s),
            'reads': to_num(reads_s),
            'images': to_num(images_s),
            'interactions': to_num(interact_s),
            'follower_gain': to_num(follower_s),
            'visitors': to_num(visitors_s),
            'wow_pct': None,
            'growth_channel': growth_channel.strip() or None,
            'title': title.strip() or None,
            'owner': None,
            'note': None,
        })

    seed = json.loads(SEED.read_text(encoding='utf-8'))
    seed['meta']['exposure_month_range'] = ['2026-01', '2026-06']
    seed['meta']['exposure_week_anchor'] = 'friday'
    seed['meta']['exposure_source'] = '2026年度新媒体数据跟踪表.xlsx'
    seed['meta']['exposure_generated_at'] = datetime.now().isoformat(timespec='seconds')
    seed['exposure_channels'] = [
        {'id': cid, 'name': n, 'region': r, 'type': t, 'order': o, 'active': True}
        for cid, n, r, t, o in CHANNELS
    ]
    seed['exposures'] = exposures
    SEED.write_text(json.dumps(seed, ensure_ascii=False, indent=2), encoding='utf-8')

    reads = sum((e['reads'] or 0) for e in exposures)
    posts = sum((e['posts'] or 0) for e in exposures)
    interact = sum((e['interactions'] or 0) for e in exposures)
    followers = sum((e['follower_gain'] or 0) for e in exposures)
    channels_covered = len({e['channel_id'] for e in exposures})
    print(f'曝光记录: {len(exposures)} 条')
    print(f'渠道覆盖: {channels_covered} / {len(CHANNELS)}')
    print(f'总曝光(reads): {reads:,}')
    print(f'总发布(posts): {posts:,}')
    print(f'总互动: {interact:,}')
    print(f'总粉丝增长: {followers:,}')
    if unmatched:
        print(f'未匹配: {len(unmatched)} 条')
        for u in unmatched[:5]:
            print('  ', u)
    print(f'已写出: {SEED}')


if __name__ == '__main__':
    main()

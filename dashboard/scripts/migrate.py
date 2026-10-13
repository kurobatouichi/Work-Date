#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""市场部经营数据 一次性迁移脚本
读取老 Excel(市场部经营分析表格.xlsx),清洗后生成 seed-data.json。
纯标准库:zipfile + xml.etree。不联网、不装包。

用法:
    python3 migrate.py                # 读默认 Downloads 下的源表
    python3 migrate.py /path/to.xlsx  # 指定源表
    python3 migrate.py src.xlsx out.json
"""
import sys, os, json, zipfile, re, datetime
import xml.etree.ElementTree as ET

M = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
R = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'

DEFAULT_SRC = "/Users/tata/Downloads/市场部经营分析表格.xlsx"
DEFAULT_OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "seed-data.json")

EPOCH = datetime.date(1899, 12, 30)  # Excel 1900 系统基准


# ---------- 基础解析 ----------
def col_letters(ref):
    return re.match(r'[A-Z]+', ref).group()

def col_idx(letters):
    n = 0
    for c in letters:
        n = n * 26 + (ord(c) - 64)
    return n

def load_shared_strings(z):
    out = []
    if 'xl/sharedStrings.xml' not in z.namelist():
        return out
    root = ET.fromstring(z.read('xl/sharedStrings.xml'))
    for si in root.findall(M + 'si'):
        out.append(''.join(t.text or '' for t in si.iter(M + 't')))
    return out

def sheet_map(z):
    """sheet 名 -> worksheets/sheetN.xml"""
    wb = ET.fromstring(z.read('xl/workbook.xml'))
    rels = ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))
    rid2target = {r.get('Id'): r.get('Target') for r in rels}
    out = {}
    for s in wb.find(M + 'sheets'):
        rid = s.get(R + 'id')
        out[s.get('name')] = 'xl/' + rid2target[rid].lstrip('/')
    return out

def read_grid(z, shared, path):
    """返回 {row_int: {col_int: value_str}}"""
    root = ET.fromstring(z.read(path))
    sd = root.find(M + 'sheetData')
    grid = {}
    for row in sd.findall(M + 'row'):
        r = int(row.get('r'))
        cells = {}
        for c in row.findall(M + 'c'):
            ref = c.get('r'); t = c.get('t')
            v = c.find(M + 'v'); isn = c.find(M + 'is')
            if t == 's' and v is not None:
                val = shared[int(v.text)]
            elif t == 'inlineStr' and isn is not None:
                val = ''.join(x.text or '' for x in isn.iter(M + 't'))
            elif v is not None:
                val = v.text
            else:
                continue
            cells[col_idx(col_letters(ref))] = val
        if cells:
            grid[r] = cells
    return grid


# ---------- 清洗助手 ----------
DIRTY = {'#DIV/0!', '#REF!', '#N/A', '#VALUE!', '-', ''}

def num(val):
    """转数值;脏值/空 -> None。"""
    if val is None:
        return None
    s = str(val).strip()
    if s in DIRTY:
        return None
    try:
        f = float(s)
        return f
    except ValueError:
        return None

def text(val):
    if val is None:
        return None
    s = str(val).replace('\r', ' ').replace('\n', ' ').strip()
    s = re.sub(r'\s+', ' ', s)
    return s or None

def serial_to_iso(val):
    """Excel 日期序列号 -> 'YYYY-MM-DD';非法 -> None。"""
    n = num(val)
    if n is None:
        return None
    try:
        d = EPOCH + datetime.timedelta(days=int(round(n)))
        if d.year < 1990 or d.year > 2100:
            return None
        return d.isoformat()
    except (ValueError, OverflowError):
        return None

def serial_to_month(val):
    iso = serial_to_iso(val)
    return iso[:7] if iso else None

def split_multi(val):
    t = text(val)
    if not t:
        return []
    return [p.strip() for p in re.split(r'[,，、/]', t) if p.strip()]


# ---------- 渠道体系 ----------
# 一级 -> 二级(初始,来自原表核对)
TIER_TREE = [
    ("线上渠道", ["官网渠道", "GEO优化", "短视频渠道", "媒体渠道"]),
    ("广告投放", ["百晓网广告"]),
    ("合作平台", ["会员平台"]),
    ("线下渠道", ["线下办展", "线下峰会", "线下参展"]),
    ("收集整理", ["市场资源", "线上线索"]),
]

# sheet3/sheet4 里出现的二级文本 -> 规范二级名(归一)
TIER2_ALIAS = {
    "官网渠道": "官网渠道",
    "GEO优化": "GEO优化",
    "短视频渠道": "短视频渠道",
    "媒体渠道": "媒体渠道",
    "百晓网广告": "百晓网广告",
    "广告流量": "百晓网广告",
    "会员平台": "会员平台",
    "平台组织": "会员平台",
    "线下办展": "线下办展",
    "线下峰会": "线下峰会",
    "线下参展": "线下参展",
    "市场资源": "市场资源",
    "线上线索": "线上线索",
    "自媒体渠道": "线上线索",
    "外部推荐": "线上线索",
}

# 二级 -> 活动编码前缀(类别缩写)
TIER2_CODE = {
    "官网渠道": "WEB", "GEO优化": "GEO", "短视频渠道": "VID", "媒体渠道": "MED",
    "百晓网广告": "ADV", "会员平台": "PLT",
    "线下办展": "EXH", "线下峰会": "SUM", "线下参展": "FAIR",
    "市场资源": "RES", "线上线索": "LEAD",
}

# 明确标签优先映射。用于处理“标签名”和活动简称不完全一致,
# 但业务含义明确的历史数据。
TAG_ALIAS = {
    "2026GEO优化": "GEO询盘",
    "2026年官网": "官网询盘",
    "20260318福州展": "福州跨交会",
}


def build_channels():
    tier1 = []
    tier2 = []
    name2id = {}     # 二级规范名 -> tier2 id
    t1name2id = {}
    for i, (t1, subs) in enumerate(TIER_TREE, 1):
        t1id = f"T1-{i:02d}"
        tier1.append({"id": t1id, "name": t1, "order": i, "active": True})
        t1name2id[t1] = t1id
        for j, s in enumerate(subs, 1):
            t2id = f"T2-{i:02d}-{j:02d}"
            tier2.append({"id": t2id, "tier1_id": t1id, "name": s,
                          "order": j, "active": True,
                          "code_prefix": TIER2_CODE.get(s, "GEN")})
            name2id[s] = t2id
    return {"tier1": tier1, "tier2": tier2}, name2id


def resolve_tier2(raw_name, name2id):
    """原始二级文本 -> tier2 id(找不到返回 None)。"""
    t = text(raw_name)
    if not t:
        return None
    canon = TIER2_ALIAS.get(t)
    if canon and canon in name2id:
        return name2id[canon]
    if t in name2id:
        return name2id[t]
    return None


# ---------- 活动(sheet3)----------
def parse_activities(grid, name2id, channels):
    """返回 activities 列表 + (旧二级名,简称,年份)->code 的辅助。
    sheet3 列:A序号 B类别(二级) C时间 D简称 E目标 F实际线索 G商机 I签约
    K合作 N展会付出 O差旅 P人力 T年份。第49行起 T='合计' 为重复区,丢弃。
    """
    activities = []
    seq_per_prefix = {}
    id2tier1 = {t2["id"]: t2["tier1_id"] for t2 in channels["tier2"]}
    for r in sorted(grid):
        if r == 1:
            continue
        c = grid[r]
        year_raw = text(c.get(20))
        if year_raw == '合计':       # 重复汇总区
            continue
        name = text(c.get(4))
        cat = text(c.get(2))
        if not name and not cat:     # 空行
            continue
        tier2_id = resolve_tier2(cat, name2id)
        # 年份:优先 T 列,否则从日期推
        year = None
        if year_raw and year_raw.isdigit():
            year = int(year_raw)
        if year is None:
            iso = serial_to_iso(c.get(3))
            if iso:
                year = int(iso[:4])
        prefix = TIER2_CODE.get(TIER2_ALIAS.get(cat, ''), 'GEN')
        yr = year if year else 0
        key = (yr, prefix)
        seq_per_prefix[key] = seq_per_prefix.get(key, 0) + 1
        code = f"{yr}-{prefix}-{seq_per_prefix[key]:02d}"
        act = {
            "code": code,
            "seq": text(c.get(1)),
            "tier2_id": tier2_id,
            "tier2_raw": cat,            # 留痕
            "date": serial_to_iso(c.get(3)),
            "name": name,
            "year": year,
            "target": num(c.get(5)),
            "leads_actual": num(c.get(6)),
            "opportunities": num(c.get(7)),
            "signed": num(c.get(9)),
            "partners": num(c.get(11)),
            "cost_exhibition": num(c.get(14)),
            "cost_travel": num(c.get(15)),
            "cost_labor": num(c.get(16)),
            "gmv": num(c.get(18)),
        }
        activities.append(act)
    return activities


# ---------- 客户 + 营业额(sheet4)----------
MONTH_COLS = {  # 列号 -> month
    9: "2025-01", 10: "2025-02", 11: "2025-03", 12: "2025-04",
    13: "2025-05", 14: "2025-06", 15: "2025-07", 16: "2025-08",
    17: "2025-09", 18: "2025-10", 19: "2025-11", 20: "2025-12",
    21: "2026-01", 22: "2026-02", 23: "2026-03", 24: "2026-04",
    25: "2026-05", 26: "2026-06", 27: "2026-12",  # AA=年末调整桶
}

def parse_customers(grid, name2id):
    customers = []
    revenues = []
    for r in sorted(grid):
        if r == 1:
            continue
        c = grid[r]
        name = text(c.get(2))
        if not name:
            continue
        seq = text(c.get(1))
        cust_id = seq if seq else f"row{r}"
        sign_year = num(c.get(4))
        customers.append({
            "id": cust_id,
            "seq": seq,
            "name": name,
            "short": text(c.get(3)),
            "sign_year": int(sign_year) if sign_year else None,
            "sign_date": serial_to_iso(c.get(5)),
            "product": split_multi(c.get(6)),
            "channel_category": text(c.get(7)),
            "channel_tags": split_multi(c.get(8)),
            "activity_codes": [],   # 迁移后由 tag 映射回填,见 link_customers
            "tier2_id": resolve_tier2(c.get(7), name2id),
        })
        for col, month in MONTH_COLS.items():
            amt = num(c.get(col))
            if amt is not None and amt != 0:
                revenues.append({"customer": cust_id, "month": month,
                                 "amount": amt})
    return customers, revenues


# ---------- 客户挂活动(tag -> code)----------
def link_customers(customers, activities):
    """用渠道标签把客户挂到活动 code。返回 tag_to_code_map / unmatched_tags。"""
    # 活动检索索引:简称 -> [code], 二级名 -> [code]
    by_name = {}
    for a in activities:
        if a["name"]:
            by_name.setdefault(a["name"], []).append(a["code"])
    tag_to_code = {}
    unmatched = set()
    for cust in customers:
        codes = []
        for tag in cust["channel_tags"]:
            if tag in ("市场活动关联",):   # 泛指,不单独成活动
                continue
            # 去掉日期/年份前缀(20250925物博会 -> 物博会, 2025短视频 -> 短视频)
            stripped = re.sub(r'^(?:\d{8}|\d{6}|20\d{2})', '', tag).strip()
            alias = TAG_ALIAS.get(tag)
            tag_year = None
            m_year = re.match(r'^(20\d{2})', tag)
            if m_year:
                tag_year = int(m_year.group(1))
            matched = None
            for cand in (alias, tag, stripped):
                if not cand:
                    continue
                if cand in by_name:
                    matches = by_name[cand]
                    if tag_year:
                        matched = next((code for code in matches if next((a for a in activities if a["code"] == code), {}).get("year") == tag_year), None)
                    else:
                        matched = matches[0]
                    if matched:
                        break
            if not matched:  # 模糊:活动简称包含于标签
                candidates = []
                for a in activities:
                    nm = a["name"]
                    if nm and (nm in tag or stripped and stripped in nm):
                        score = 0
                        if tag_year and a.get("year") == tag_year:
                            score -= 10
                        score += abs(len(nm) - len(stripped or tag))
                        candidates.append((score, a["code"]))
                if candidates:
                    matched = sorted(candidates)[0][1]
            if matched:
                tag_to_code[tag] = matched
                if matched not in codes:
                    codes.append(matched)
            else:
                unmatched.add(tag)
        cust["activity_codes"] = codes
    return tag_to_code, sorted(unmatched)


# ---------- 主流程 ----------
def main():
    src = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_SRC
    out = sys.argv[2] if len(sys.argv) > 2 else DEFAULT_OUT
    if not os.path.exists(src):
        print(f"[错误] 找不到源表: {src}", file=sys.stderr)
        sys.exit(1)

    z = zipfile.ZipFile(src)
    shared = load_shared_strings(z)
    smap = sheet_map(z)

    channels, name2id = build_channels()

    g3 = read_grid(z, shared, smap["sheet-2025+2026"])
    activities = parse_activities(g3, name2id, channels)

    g4 = read_grid(z, shared, smap["市场部引入客户整理"])
    customers, revenues = parse_customers(g4, name2id)

    tag_to_code, unmatched = link_customers(customers, activities)

    data = {
        "meta": {
            "month_range": ["2025-01", "2026-06"],
            "trailing_month": "2026-12",
            "activity_code_rule": "{年份}-{类别缩写}-{两位序},如 2025-EXH-01",
            "cpl_formula": "CPL = 总投入 / 总线索量 (元/条)",
            "attribution": "历史活动收入优先使用 sheet-2025+2026 的产出GMV;新增活动无GMV时按关联客户营业额自动汇总;ROI/CPL 按 Σ 重算",
            "tag_to_code_map": tag_to_code,
            "unmatched_tags": unmatched,
            "generated_at": datetime.datetime.now().isoformat(timespec="seconds"),
            "source_file": os.path.basename(src),
            "source_sheets": ["sheet-2025+2026", "市场部引入客户整理"],
        },
        "channels": channels,
        "activities": activities,
        "customers": customers,
        "revenues": revenues,
    }

    with open(out, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)

    # ---- 诊断 ----
    total_rev = round(sum(r["amount"] for r in revenues), 2)
    print(f"[OK] 写出 {out}")
    print(f"  活动 {len(activities)} 条 / 客户 {len(customers)} 个 / 营业额明细 {len(revenues)} 条")
    print(f"  营业额总计 = {total_rev}")
    print(f"  已映射标签 {len(tag_to_code)} 个 / 未匹配标签 {len(unmatched)} 个: {unmatched}")
    # 单客户对账
    checks = {"堡施": 2504767.39, "嘉时派": 7022108.19,
              "智禾迈联": 5251829.41, "中进国际": 719579.08}
    by_cust = {}
    for r in revenues:
        by_cust[r["customer"]] = by_cust.get(r["customer"], 0) + r["amount"]
    name2id_cust = {c["short"]: c["id"] for c in customers if c["short"]}
    name2id_cust.update({c["name"]: c["id"] for c in customers})
    for short, expect in checks.items():
        cid = None
        for c in customers:
            if c["short"] and short in c["short"]:
                cid = c["id"]; break
            if short in (c["name"] or ""):
                cid = c["id"]; break
        got = round(by_cust.get(cid, 0), 2) if cid else None
        flag = "OK" if got is not None and abs(got - expect) < 1 else "DIFF"
        print(f"  [{flag}] {short}: 实得 {got} / 期望 {expect}")


if __name__ == "__main__":
    main()

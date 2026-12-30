"""OSM 역 노드 -> lines.json 역 좌표 매칭.

1순위: railway=station/halt 등 역 노드. 2순위: 신호장·yard·폐역·공사중 역·'X역' 승강장.
사용법: python3 build_station_coords.py osm.json tier2.json lines.json stationCoords.json
osm.json / tier2.json 은 extract_osm_rail.py 결과(Overpass 'out tags center' 호환 형식).

동명이역 및 같은 도시 내 물리적 분리 역(예: 부산1호선 부전 vs 코레일 부전, 2호선 신촌 vs 경의선 신촌)을
정확히 구분하기 위해, 1.5km 일괄 평균 대신 운영사·역종(지하철/일반철도/경전철)별로 120m 단위로만 묶고
각 노선의 운영사/성격/고속선 여부/정확한 역명 일치도를 함께 고려해 최적 후보를 선택한다.
"""
import itertools, json, math, re, sys
from collections import defaultdict

osm_path, tier2_path, lines_path, out_path = sys.argv[1:5]
lines = json.load(open(lines_path))

HIGH_SPEED = {"gyeongbu-gosok-full", "honam-gosok-full", "suseo-pyeongtaek-gosok-full"}
MAX_GAP = 25.0

# OSM에 역 노드가 아예 없거나(세천역) 관광궤도 정거장 이름이 태그되지 않은 소수 지점의 검증 좌표
MANUAL_COORDS = {
    ("gyeongbu-full", "세천"): (36.33667, 127.49111),           # 위키백과·국토지리정보원(대전 동구 세천로 59)
    ("gokseong-traintown-full", "곡성(기차마을)"): (35.28135, 127.30388),  # OSM '섬진강 기차마을 관광철도' 시점(구 곡성역)
    ("wangsong-railbike-full", "시작점"): (37.30982, 126.95059),  # OSM '의왕레일바이크' 동측 승차장
    ("wangsong-railbike-full", "반환점"): (37.30432, 126.94212),  # OSM '의왕레일바이크' 서측 반환 지점
}


def line_affinity(line):
    lid = line["id"]
    if lid in ("busan1", "busan2", "busan3", "busan4"):
        return (["부산교통공사"], {"subway", "light_rail"}, False)
    if lid == "yangsan":
        return (["우진메트로양산"], {"light_rail", "subway"}, False)
    if lid == "bgl":
        return (["부산·김해경전철", "부산김해경전철"], {"light_rail"}, False)
    if lid in ("daegu1", "daegu2", "daegu3"):
        return (["대구교통공사"], {"subway", "monorail"}, False)
    if lid == "daejeon1":
        return (["대전교통공사"], {"subway"}, False)
    if lid == "gwangju1":
        return (["광주교통공사"], {"subway"}, False)
    if lid in ("ic1", "ic2"):
        return (["인천교통공사"], {"subway", "light_rail"}, False)
    if lid.startswith(("seoul1", "seoul2", "seoul3", "seoul4", "seoul5", "seoul6", "seoul7", "seoul8")) or lid in ("hanam-full", "jinjeop-full"):
        return (["서울교통공사", "구리도시공사", "남양주도시공사", "인천교통공사"], {"subway"}, False)
    if lid == "seoul9-full":
        return (["메트로9호선", "서울교통공사"], {"subway"}, False)
    if lid == "arex":
        return (["공항철도"], {"train", "subway"}, False)
    if lid == "gimpo":
        return (["김포골드라인"], {"light_rail"}, False)
    if lid == "ui":
        return (["우이신설"], {"light_rail"}, False)
    if lid == "sr":
        return (["로템SRS", "남서울경전철", "신림"], {"light_rail"}, False)
    if lid == "yi":
        return (["용인", "네오트랜스"], {"light_rail"}, False)
    if lid == "ui2":
        return (["의정부"], {"light_rail"}, False)
    if lid == "sbd":
        return (["네오트랜스", "신분당"], {"subway"}, False)
    if lid == "gtxa-tunnel-full":
        return (["지티엑스에이", "GTX"], {"train"}, False)
    if lid in ("haeundae-blueline-full", "haeundae-skycapsule-full"):
        return (["해운대블루라인"], set(), False)
    if lid == "seohae-full":
        return (["서해철도", "한국철도공사"], {"train", "subway"}, False)
    if lid == "wolmi-seatrain-full":
        return (["인천교통공사"], {"monorail"}, False)
    if lid in HIGH_SPEED:
        return (["한국철도공사", "코레일", "에스알", "SR"], {"train"}, True)
    return (["한국철도공사", "코레일", "에스알"], {"train"}, False)


def norm(s):
    s = s.strip().replace(" ", "").replace("·", "")
    return re.sub(r"(역|정거장|신호장)$", "", s)


def keys_for(name):
    ks = [norm(name), norm(re.sub(r"\(.*?\)", "", name))]
    return list(dict.fromkeys(ks))


def build_index(path):
    idx = defaultdict(list)
    for e in json.load(open(path))["elements"]:
        t = e.get("tags", {})
        lat = e.get("lat") if "lat" in e else (e.get("center") or {}).get("lat")
        lng = e.get("lon") if "lon" in e else (e.get("center") or {}).get("lon")
        if lat is None or lng is None:
            continue
        meta = {
            "op": t.get("operator") or "",
            "st": t.get("station") or "",
            "rwy": t.get("railway") or "",
            "con": t.get("construction:railway") or "",
            "dis": t.get("disused:railway") or "",
            "hs": t.get("highspeed") == "yes" or "KTX" in (t.get("network") or "") or "SRT" in (t.get("network") or ""),
            "name": norm(t.get("name:ko") or t.get("name") or ""),
        }
        names = set()
        for k in ("name", "name:ko", "official_name", "alt_name", "old_name", "railway:ref"):
            for part in (t.get(k) or "").split(";"):
                if part:
                    names.add(part)
        for n in names:
            for key in {norm(n), norm(re.sub(r"\(.*?\)", "", n))}:
                idx[key].append((lat, lng, meta))
    return idx


idx1, idx2 = build_index(osm_path), build_index(tier2_path)


def dist(a, b):
    p1, p2 = math.radians(a[0]), math.radians(b[0])
    dl = math.radians(b[1] - a[1])
    h = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * 6371.0 * math.asin(math.sqrt(min(1.0, h)))


def cluster(items, eps=0.12):
    """같은 운영사·역종 후보끼리만 좁은 반경(120m)으로 묶어 서로 다른 역사가 평균되지 않게 한다."""
    groups = []
    for it in items:
        lat, lng, meta = it
        sig = (meta["op"], meta["st"], meta["rwy"], meta["hs"])
        for g in groups:
            if g[0][3] == sig and dist((g[0][0], g[0][1]), (lat, lng)) < eps:
                g.append((lat, lng, meta, sig))
                break
        else:
            groups.append([(lat, lng, meta, sig)])
    out = []
    for g in groups:
        lat = sum(x[0] for x in g) / len(g)
        lng = sum(x[1] for x in g) / len(g)
        out.append((lat, lng, g[0][2]))
    return out


def affinity_score(meta, ops, st_types, is_hs, target_base):
    """높을수록 해당 노선의 역일 가능성이 큼."""
    score = 0
    op = meta["op"]
    st = meta["st"]
    rwy = meta["rwy"]
    if op and any(k in op for k in ops):
        score += 10
    elif op and ops:
        score -= 4
    if st and st_types:
        st_parts = set(st.split(";"))
        if st_parts & st_types:
            score += 4
        else:
            score -= 2
    if is_hs:
        score += 8 if meta["hs"] else -2
    else:
        score -= 8 if meta["hs"] else 0
    if meta["name"] and meta["name"] == target_base:
        score += 6
    if rwy in ("station", "halt"):
        score += 3
    elif rwy in ("service_station", "yard", "signal_box", "disused_station"):
        score += 2
    elif meta["con"] == "station":
        score += 2
    return score


def candidates(idx, name):
    for k in keys_for(name):
        if idx.get(k):
            return cluster(idx[k])
    return []


def all_close(cands, max_km=2.0):
    if not cands:
        return False
    p0 = (cands[0][0], cands[0][1])
    return all(dist(p0, (c[0], c[1])) <= max_km for c in cands[1:])


def pick_best(cands, refs, ops, st_types, is_hs, target_base, max_dist):
    """이웃 역 거리(refs)와 운영사·역종·고속선·역명 일치도(affinity)를 함께 고려해 최적 후보를 고른다."""
    near_cands = []
    for c in cands:
        d = min(dist((c[0], c[1]), r) for r in refs)
        if d <= max_dist:
            near_cands.append((d, c))
    if not near_cands:
        return None
    min_d = min(d for d, _ in near_cands)
    local = [(d, c) for d, c in near_cands if d <= min_d + 2.0]
    local.sort(key=lambda x: (-affinity_score(x[1][2], ops, st_types, is_hs, target_base), x[0]))
    return local[0][1]


def neighbor_refs(chosen, i, span=5):
    for d in range(1, span + 1):
        refs = [chosen[j] for j in (i - d, i + d) if 0 <= j < len(chosen) and chosen[j] is not None]
        if refs:
            return refs, d
    return [], None


registry_lines = [
    l for l in lines
    if (l.get("kind") == "physical" and l.get("passengerAccessible") is not False)
    or (l.get("kind") == "urban" and not l.get("physicalLineId") and not l.get("physicalSegments"))
]

# 2패스: 1패스에서 다른 노선 좌표를 먼저 채우고, 2패스에서 아직 못 찾은 노선(양산선·가야선 등)을
# 인접·환승 노선 좌표를 시드로 삼아 마저 채운다.
result = {}
for pass_no in range(2):
    missing, far, tier2_used, dropped = [], [], [], []
    for l in registry_lines:
        lid = l["id"]
        sts = l.get("stations", [])
        if pass_no == 1 and len(result.get(lid, {})) == len(sts):
            continue
        gap = 80.0 if lid in HIGH_SPEED else MAX_GAP
        ops, st_types, is_hs = line_affinity(l)
        c1 = [candidates(idx1, s) for s in sts]
        chosen = [None] * len(sts)

        for i, s in enumerate(sts):
            base = norm(re.sub(r"\(.*?\)", "", s))
            if (lid, s) in MANUAL_COORDS:
                chosen[i] = MANUAL_COORDS[(lid, s)]
            elif len(c1[i]) == 1:
                chosen[i] = (c1[i][0][0], c1[i][0][1])
            elif c1[i] and all_close(c1[i], 2.0):
                # 같은 위치(2km 이내)에 여러 운영사 노드만 있는 환승역은 운영사 일치도가 가장 높은 노드를 시드로 채택
                best = max(c1[i], key=lambda c: affinity_score(c[2], ops, st_types, is_hs, base))
                chosen[i] = (best[0], best[1])

        # 이웃 역 대부분과 동떨어진 1순위 단일 후보는 버린다(다른 지역 동명이역)
        while True:
            pts = [(i, p) for i, p in enumerate(chosen) if p is not None]
            droppable = [(i, p) for i, p in pts if (lid, sts[i]) not in MANUAL_COORDS]
            if len(pts) < 2 or not droppable:
                break
            support = {i: sum(1 for j, q in pts if j != i and dist(p, q) <= gap * 3) for i, p in droppable}
            worst = min(support, key=lambda i: support[i])
            if support[worst] > 0:
                break
            if all(v == 0 for v in support.values()) and len(droppable) == len(pts):
                break
            dropped.append((lid, sts[worst]))
            chosen[worst] = None
            c1[worst] = [c for c in c1[worst] if any(dist((c[0], c[1]), q) <= gap * 3 for j, q in pts if j != worst)]

        # 1순위 단일 매칭이 다른 운영사이고, 같은 위치(3km 이내)의 2순위(yard/service_station/construction 등)에
        # 정확히 우리 운영사 후보가 있으면 바로 그 2순위 후보로 교체한다.
        for i, s in enumerate(sts):
            if chosen[i] is not None and (lid, s) not in MANUAL_COORDS and len(c1[i]) == 1:
                base = norm(re.sub(r"\(.*?\)", "", s))
                sc1 = affinity_score(c1[i][0][2], ops, st_types, is_hs, base)
                if sc1 < 10:
                    c2 = [
                        x for x in candidates(idx2, s)
                        if affinity_score(x[2], ops, st_types, is_hs, base) >= 15 and dist((x[0], x[1]), chosen[i]) <= 3.0
                    ]
                    if c2:
                        c2.sort(key=lambda x: (-affinity_score(x[2], ops, st_types, is_hs, base), dist((x[0], x[1]), chosen[i])))
                        chosen[i] = (c2[0][0], c2[0][1])
                        tier2_used.append((lid, s, "op-match-t2"))

        # 시드가 전혀 없으면, 이미 좌표가 확정된 다른 노선의 공유역에서 시드를 가져온다
        if all(p is None for p in chosen):
            for i, s in enumerate(sts):
                holders = [o[s] for olid, o in result.items() if olid != lid and s in o]
                if holders:
                    chosen[i] = tuple(holders[0])
                    tier2_used.append((lid, s, "seed-other-line"))

        for _ in range(10):
            for i in range(len(sts)):
                if chosen[i] is not None:
                    continue
                refs, d = neighbor_refs(chosen, i)
                if not refs:
                    continue
                base = norm(re.sub(r"\(.*?\)", "", sts[i]))
                c2 = candidates(idx2, sts[i])
                limit = gap * d
                best1 = pick_best(c1[i], refs, ops, st_types, is_hs, base, limit) if c1[i] else None
                best2 = pick_best(c2, refs, ops, st_types, is_hs, base, limit) if c2 else None
                if best1 and best2:
                    s1 = affinity_score(best1[2], ops, st_types, is_hs, base)
                    s2 = affinity_score(best2[2], ops, st_types, is_hs, base)
                    if s1 < 10 and s2 >= 15 and dist((best1[0], best1[1]), (best2[0], best2[1])) <= 3.0:
                        chosen[i] = (best2[0], best2[1])
                        tier2_used.append((lid, sts[i], "op-match-t2"))
                    else:
                        chosen[i] = (best1[0], best1[1])
                elif best1:
                    chosen[i] = (best1[0], best1[1])
                elif best2:
                    chosen[i] = (best2[0], best2[1])
                    tier2_used.append((lid, sts[i]))

        # 시드로 다른 노선 좌표를 빌렸던 역(예: 양산선 노포/양산중앙)도 자기 운영사(우진메트로양산) 좌표가 있으면 정밀 교체
        for i, s in enumerate(sts):
            if chosen[i] is None or (lid, s) in MANUAL_COORDS:
                continue
            base = norm(re.sub(r"\(.*?\)", "", s))
            pool = (c1[i] or []) + candidates(idx2, s)
            near_own = [c for c in pool if dist((c[0], c[1]), chosen[i]) <= 1.0 and affinity_score(c[2], ops, st_types, is_hs, base) >= 15]
            if near_own:
                near_own.sort(key=lambda c: (-affinity_score(c[2], ops, st_types, is_hs, base), dist((c[0], c[1]), chosen[i])))
                chosen[i] = (near_own[0][0], near_own[0][1])

        if 2 <= len(sts) <= 3 and any(p is None for p in chosen):
            pools = []
            for i, s in enumerate(sts):
                if chosen[i] is not None:
                    pools.append([chosen[i]])
                else:
                    pts = [(c[0], c[1]) for c in cluster((c1[i] or []) + candidates(idx2, s), eps=0.2)]
                    pools.append(pts)
            if all(pools):
                best_combo = min(
                    itertools.product(*pools),
                    key=lambda combo: sum(dist(combo[k], combo[k + 1]) for k in range(len(combo) - 1)),
                )
                if all(dist(best_combo[k], best_combo[k + 1]) <= gap for k in range(len(best_combo) - 1)):
                    chosen = list(best_combo)

        m = {}
        for i, s in enumerate(sts):
            if chosen[i] is None:
                refs, d = neighbor_refs(chosen, i)
                holders = [o[s] for olid, o in result.items() if olid != lid and s in o]
                if not refs and len(holders) == 1:
                    chosen[i] = tuple(holders[0])
                    tier2_used.append((lid, s, "other-line"))
                for olid, other in result.items():
                    if olid == lid or chosen[i] is not None:
                        break
                    p = other.get(s)
                    if p and refs and min(dist(p, r) for r in refs) <= gap * (d or 1):
                        chosen[i] = tuple(p)
                        tier2_used.append((lid, s, "other-line"))
                        break
            if chosen[i] is None:
                missing.append((lid, l["name"], s))
            else:
                m[s] = [round(chosen[i][0], 5), round(chosen[i][1], 5)]
        for i in range(len(sts) - 1):
            a, b = m.get(sts[i]), m.get(sts[i + 1])
            if a and b and dist(a, b) > (60 if lid in HIGH_SPEED else 20):
                far.append((lid, sts[i], sts[i + 1], round(dist(a, b), 1)))
        result[lid] = m

# 같은 역인데 노선마다 다른 OSM 노드가 잡힌 경우, 기준 노선의 좌표로 맞춘다.
SAME_AS = {
    ("gyeongbuk-full", "김천"): ("gyeongbu-full", "김천"),
    ("osong-seon-full", "서창신호장"): ("gyeongbu-full", "서창"),
}
for (lid, st), (src_lid, src_st) in SAME_AS.items():
    if st in result.get(lid, {}) and src_st in result.get(src_lid, {}):
        result[lid][st] = result[src_lid][src_st]

json.dump(result, open(out_path, "w"), ensure_ascii=False, separators=(",", ":"))
total = sum(len(l["stations"]) for l in registry_lines)
print("matched", sum(len(v) for v in result.values()), "/", total)
print("DROPPED (wrong-region single match)", dropped)
print("TIER2", len(tier2_used), tier2_used[:20])
print("MISSING", len(missing))
for x in missing:
    print("  ", x)
print("FAR", len(far))
for x in far:
    print("  ", x)

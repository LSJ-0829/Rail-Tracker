"""역과 역 사이를 실제 선로 모양으로 잇는 지도용 데이터를 만든다.

사용법:
  python3 build_track_shapes.py rail.json lines.json stationCoords.json trackShapes.json
  (rail.json은 extract_osm_rail.py 출력)

노선 전체를 OSM 선로망 위에서 끊김 없이 연속으로 따라가도록 경로를 찾는다(노선 단위 Viterbi + A*):
- 구간 양 끝에 선로 밖 역 중심 좌표(stationCoords)를 억지로 덧붙이지 않고, 모든 정점을 실제 OSM 선로
  노드 위에만 배치해 환승역 등에서 선로를 벗어나 뾰족하게 튀는(V-스파이크) 현상을 없앤다.
- 같은 운행계통으로 묶인 물리 노선들(예: 1호선 경원·서울1·경부·경인·장항선, 3호선 일산·서울3호선,
  4호선 진접·서울4·과천·안산선, 5호선 본선·하남·마천, 수인분당선, 경의중앙선, 경춘선, 서해선 등)의
  경계역은 선행 노선의 실제 선로 노드를 후속 노선에 고정(pin)해 전파하고, 불가피하게 떨어져 있으면
  실제 선로 브리지로 이어 0m 오차로 매끈하게 연결한다.
- 경로는 약 15m 오차로 단순화한 뒤 Google polyline(정밀도 5)으로 줄여 저장한다.
출력: { 노선 id: [구간 0 polyline 문자열 | null, ...] }
"""
import heapq, json, math, re, sys
from collections import defaultdict, deque

rail_path, lines_path, coords_path, out_path = sys.argv[1:5]
rail = json.load(open(rail_path))
lines = json.load(open(lines_path))
coords = json.load(open(coords_path))

nodes = {int(k): tuple(v) for k, v in rail["nodes"].items()}

HIGH_SPEED = {"gyeongbu-gosok-full", "honam-gosok-full", "suseo-pyeongtaek-gosok-full", "pyeongtaek-gosok-link-full"}
PRESERVED_LINES = {
    "haeundae-blueline-full",
    "haeundae-skycapsule-full",
    "jeongseon-railbike-full",
    "gokseong-traintown-full",
    "samcheok-choochoo-full",
    "wangsong-railbike-full",
}


def km(a, b):
    p1, p2 = math.radians(a[0]), math.radians(b[0])
    dl = math.radians(b[1] - a[1])
    h = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * 6371.0 * math.asin(math.sqrt(min(1.0, h)))


def turn_angle_deg(p1, p2, p3):
    lat0 = math.radians(p2[0])
    v1 = ((p2[1] - p1[1]) * math.cos(lat0), p2[0] - p1[0])
    v2 = ((p3[1] - p2[1]) * math.cos(lat0), p3[0] - p2[0])
    n1 = math.hypot(*v1)
    n2 = math.hypot(*v2)
    if n1 < 1e-12 or n2 < 1e-12:
        return 0.0
    cos_a = max(-1.0, min(1.0, (v1[0] * v2[0] + v1[1] * v2[1]) / (n1 * n2)))
    return math.degrees(math.acos(cos_a))


# 인접 리스트: node -> [(이웃, 길이km, way 번호)]
adj = defaultdict(list)
way_tags = []
for wi, w in enumerate(rail["ways"]):
    way_tags.append(w["tags"])
    ns = [n for n in w["nodes"] if n in nodes]
    for a, b in zip(ns, ns[1:]):
        if a == b:
            continue
        d = km(nodes[a], nodes[b])
        adj[a].append((b, d, wi))
        adj[b].append((a, d, wi))

way_names = [(t.get("name:ko") or t.get("name") or "") for t in way_tags]
way_lines = [(t.get("line") or "") for t in way_tags]
way_rwy = [(t.get("railway") or "") for t in way_tags]
way_svc = [(t.get("service") or "") for t in way_tags]
way_tun = [t.get("tunnel") == "yes" for t in way_tags]
way_hs = [t.get("highspeed") == "yes" for t in way_tags]
way_line_nums = [set(re.findall(r"(\d+호선)", f"{way_names[i]} {way_lines[i]}")) for i in range(len(way_tags))]

# OSM에서 종착 단선 승강장이 service=siding으로 태그된 역(예: 경의선 서울역 단선 승강장 P313)
TERMINAL_SIDING_OK = {
    ("gyeongui-full", "서울역"),
}

# 노선별 추가 선호 선로명(본선/직결선/별칭)
LINE_EXTRA_TOKENS = {
    "gyeongbu-full": ["경부선", "경부본선", "경부제2선"],
    "honam-full": ["호남선", "대전선"],
    "yeongdong-full": ["영동선", "영동본선"],
    "taebaek-full": ["태백선", "태백삼각선"],
    "wangsong-railbike-full": ["의왕레일바이크"],
    "gokseong-traintown-full": ["섬진강", "기차마을"],
    "haeundae-blueline-full": ["블루라인", "해변열차", "스카이캡슐"],
    "haeundae-skycapsule-full": ["블루라인", "해변열차", "스카이캡슐"],
    "yangsan": ["양산", "양산선", "양산도시철도"],
    "gtxa-tunnel-full": ["수도권광역급행철도에이선", "GTX"],
    "pyeongtaek-gosok-link-full": ["수서평택고속선", "경부고속선"],
    "geoncheon-link-full": ["건천연결선", "경부고속선", "동해선"],
    "daejeon-north-link-full": ["경부고속선", "호남선", "경부선", "경부본선"],
    "gangneung-triangle-full": ["강릉삼각선", "경강선", "영동선"],
}

# 공용 선로·연결선을 합법적으로 통과하는 노선별 허용 선로명(타 노선 페널티 면제)
LINE_ALLOW_WAYS = {
    "gyeongbu-full": ["서울지하철 1호선"],
    "seohae-full": ["경의선"],
    "gwangmyeong-link-full": ["경부선", "경부고속선", "시흥연결선", "광명주박기지선"],
    "pyeongtaek-gosok-link-full": ["수서평택고속선", "경부고속선"],
    "geoncheon-link-full": ["건천연결선", "경부고속선", "동해선"],
    "daejeon-north-link-full": ["경부고속선", "경부선", "경부본선", "호남선", "대전선"],
    "gangneung-triangle-full": ["강릉삼각선", "경강선", "강릉선", "영동선"],
    "byeongjeom-base-full": ["경부선"],
    "cheonan-jikgyeol-full": ["경부선", "장항선"],
    "pyeongtaek-seon-full": ["경부선"],
    "jungbunaeryuk-full": ["경강선"],
    "gyeonggang-gangneung-full": ["경강선", "강릉선", "중앙선", "영동선"],
    "chungbuk-full": ["중앙선", "경부선"],
    "jeongseon-full": ["태백선"],
    "gwangju-seon-full": ["경전선", "호남선"],
    "gaya-seon-full": ["부전선", "경부선"],
    "daegu-seon-full": ["경부선", "중앙선"],
    "jungang-full": ["경원선", "동해선", "대구선", "경주삼각선"],
    "bundang-full": ["수인분당선", "경원선"],
    "gyeongchun-full": ["중앙선", "망우선"],
    "manguseon-full": ["중앙선", "경원선"],
    "seoul4-full": ["과천선", "진접선"],
    "gwacheon-full": ["4호선", "서울지하철 4호선", "안산선"],
    "ansan-full": ["4호선", "과천선", "수인선"],
    "suin-south-full": ["수인분당선", "분당선", "안산선"],
    "suin-full": ["수인분당선", "안산선"],
    "ilsan-full": ["3호선", "서울 지하철 3호선", "서울지하철 3호선"],
    "seoul3-full": ["일산선"],
    "hanam-full": ["5호선", "서울지하철 5호선"],
    "seoul5-macheon-full": ["5호선", "서울지하철 5호선"],
    "seoul2-seongsu-full": ["2호선", "서울지하철 2호선"],
    "seoul2-sinjeong-full": ["2호선", "서울지하철 2호선"],
    "jinjeop-full": ["4호선", "서울지하철 4호선"],
    "samcheok-choochoo-full": ["영동선"],
    "yongsan-full": ["경의선", "경원선"],
    "gyeongin-full": ["경부선", "경부제2선"],
    "janghang-full": ["경부선", "익산삼각선"],
    "suseo-pyeongtaek-gosok-full": ["수도권광역급행철도에이선", "수서평택고속선"],
}

node_ways = defaultdict(list)
for n, edges in adj.items():
    seen = set()
    for _, _, wi in edges:
        if wi not in seen:
            seen.add(wi)
            node_ways[n].append(wi)

# 근처 노드 찾기용 격자(약 1km)
GRID = 0.01
grid = defaultdict(list)
for n in adj:
    lat, lng = nodes[n]
    grid[(int(lat / GRID), int(lng / GRID))].append(n)


def near(p, radius_km):
    r = int(radius_km / 1.0) + 1
    gi, gj = int(p[0] / GRID), int(p[1] / GRID)
    out = []
    for di in range(-r, r + 1):
        for dj in range(-r, r + 1):
            for n in grid.get((gi + di, gj + dj), ()):
                d = km(p, nodes[n])
                if d <= radius_km:
                    out.append((d, n))
    return out


def line_profile(line):
    """노선별 선호 선로 종류·이름 토큰·호선 번호를 반환한다."""
    lid = line["id"]
    name = re.sub(r"\s*\(.*?\)", "", line["name"])
    toks = [t for t in name.split() if t.endswith(("선", "호선", "라인"))]
    if not toks:
        toks = [name]
    nums = set(re.findall(r"(\d+호선)", name))

    if lid == "daegu3" or lid == "wolmi-seatrain-full":
        rwy_pref = {"monorail"}
    elif lid in ("bgl", "busan4", "yangsan", "ui", "sr", "yi", "ui2", "gimpo", "ic2"):
        rwy_pref = {"light_rail", "subway"}
    elif lid == "wangsong-railbike-full":
        rwy_pref = {"narrow_gauge", "miniature"}
    elif lid in ("busan1", "busan2", "busan3", "daegu1", "daegu2", "daejeon1", "gwangju1", "ic1", "sbd", "hanam-full", "jinjeop-full") or lid.startswith(("seoul1", "seoul2", "seoul3", "seoul4", "seoul5", "seoul6", "seoul7", "seoul8", "seoul9")):
        rwy_pref = {"subway"}
    elif lid in ("haeundae-blueline-full", "haeundae-skycapsule-full", "jeongseon-railbike-full", "gokseong-traintown-full", "samcheok-choochoo-full"):
        rwy_pref = {"rail", "preserved", "disused", "narrow_gauge", "tram", "light_rail"}
    else:
        rwy_pref = {"rail"}

    for extra in LINE_EXTRA_TOKENS.get(lid, ()):
        if extra not in toks:
            toks.append(extra)
    allow_ways = list(LINE_ALLOW_WAYS.get(lid, ()))

    return {
        "lid": lid,
        "tokens": toks,
        "allow_ways": allow_ways,
        "nums": nums,
        "rwy_pref": rwy_pref,
        "highspeed": lid in HIGH_SPEED,
        "preserved_ok": lid in PRESERVED_LINES,
    }


MIN_FACTOR = 0.4


def make_way_factors(prof, cm=None):
    """노선 하나에 대한 way별 비용 배율을 미리 계산한다."""
    lid = prof["lid"]
    toks = prof["tokens"]
    allow_ways = prof["allow_ways"]
    nums = prof["nums"]
    rwy_pref = prof["rwy_pref"]
    hs = prof["highspeed"]
    pres_ok = prof["preserved_ok"]
    # 종착 단선 승강장(service=siding) 예외 허용 좌표 목록
    siding_ok_pts = []
    if cm:
        for (ok_lid, ok_st) in TERMINAL_SIDING_OK:
            if ok_lid == lid and ok_st in cm:
                siding_ok_pts.append(cm[ok_st])

    factors = [1.0] * len(way_tags)
    for wi in range(len(way_tags)):
        r = way_rwy[wi]
        s = way_svc[wi]
        nm = way_names[wi]
        ln = way_lines[wi]
        combined = f"{nm} {ln}"
        matched_tok = bool(combined.strip()) and any(t in combined for t in toks)
        matched_allow = bool(combined.strip()) and any(t in combined for t in allow_ways)

        f = 1.0
        if r in ("disused", "abandoned", "preserved"):
            if not pres_ok:
                f *= 4.0
        elif r not in rwy_pref and not matched_allow:
            f *= 2.8

        if s in ("yard", "siding", "spur"):
            near_ok = False
            if s == "siding" and siding_ok_pts:
                w_nodes = rail["ways"][wi]["nodes"]
                for p_ok in siding_ok_pts:
                    if any(n in nodes and km(nodes[n], p_ok) <= 0.25 for n in (w_nodes[0], w_nodes[-1])):
                        near_ok = True
                        break
            if not near_ok:
                f *= 5.0
            else:
                f *= 0.45
        elif s:
            f *= 2.5

        if matched_tok:
            f *= 0.45
        elif matched_allow:
            f *= 0.8
        elif nums and way_line_nums[wi] and not (nums & way_line_nums[wi]):
            f *= 3.8
        elif nm and not pres_ok:
            # 다른 노선 이름이 명시된 선로(예: 경부선 라우팅 중 경원선·용산선·경의선)는 강하게 기피한다
            f *= 2.4

        if hs:
            f *= 0.45 if way_hs[wi] else 1.8
        elif way_hs[wi] and not matched_tok and not matched_allow:
            f *= 2.2
        factors[wi] = max(f, MIN_FACTOR)
    return factors


def select_station_candidates(pt, prof, factors, max_k=12, pinned_node=None, allow_siding=False):
    """역 좌표 주변에서 본선·노선 일치도가 높은 다양한 선로 노드를 최대 max_k개 고른다."""
    for radius in (0.45, 1.0, 1.8):
        raw = near(pt, radius)
        if raw:
            break
    if not raw:
        return [(0.0, pinned_node, 0.4)] if pinned_node is not None else []

    best_per_way = {}
    for d, n in raw:
        for wi in node_ways[n]:
            prev = best_per_way.get(wi)
            if prev is None or d < prev[0]:
                best_per_way[wi] = (d, n)

    scored = []
    for wi, (d, n) in best_per_way.items():
        f = factors[wi]
        is_main = way_svc[wi] == "" or (allow_siding and way_svc[wi] == "siding" and d <= 0.15)
        r_ok = way_rwy[wi] in prof["rwy_pref"]
        key = (
            0 if (is_main and r_ok) else (1 if is_main else (2 if r_ok else 3)),
            round(f, 2),
            d,
        )
        # 지상선과 지하터널(예: 가좌 경의선 지상 vs 용산선 지하)이 모두 후보에 들도록 tunnel 여부를 그룹에 포함한다
        group_sig = (way_rwy[wi], way_names[wi], way_svc[wi], way_tun[wi])
        scored.append((key, d, n, group_sig, wi, f))

    scored.sort(key=lambda x: x[0])

    chosen = []
    seen_nodes = set()
    if pinned_node is not None:
        chosen.append((0.0, pinned_node, 0.2))
        seen_nodes.add(pinned_node)

    group_counts = defaultdict(int)
    for _, d, n, gsig, wi, f in scored:
        if n in seen_nodes:
            continue
        if group_counts[gsig] >= 3:
            continue
        chosen.append((d, n, f))
        seen_nodes.add(n)
        group_counts[gsig] += 1
        if len(chosen) >= max_k:
            break

    if len(chosen) < max_k:
        for _, d, n, gsig, wi, f in scored:
            if n in seen_nodes:
                continue
            chosen.append((d, n, f))
            seen_nodes.add(n)
            if len(chosen) >= max_k:
                break
    return chosen


def clean_z_folds(pts):
    """단순화 후 남은 150m 이하의 미세 Z자 분기기 꺾임(>145° 연속 2회)을 직선으로 정리한다."""
    pts = list(pts)
    changed = True
    while changed and len(pts) >= 4:
        changed = False
        for k in range(1, len(pts) - 2):
            a1 = turn_angle_deg(pts[k - 1], pts[k], pts[k + 1])
            a2 = turn_angle_deg(pts[k], pts[k + 1], pts[k + 2])
            if a1 > 145 and a2 > 145 and km(pts[k], pts[k + 1]) < 0.15:
                del pts[k : k + 2]
                changed = True
                break
    return pts


def shortest_paths_one_to_many(src, dst_set, dst_center, factors, limit_km):
    """단일 출발 노드 src에서 dst_set의 모든 목표 노드까지의 선로 최단 경로를 구한다(A* 휴리스틱 적용).
    철도 본선 분기기에서 120° 이상 급반전(스위치백 U턴)하는 비정상 경로에는 큰 페널티(+4.0)를 주되,
    역 구내 짧은 crossover(service=crossover)는 통과를 허용한다.
    """
    dist = {src: 0.0}
    prev = {src: None}
    prev_svc = {src: ""}
    pq = [(km(nodes[src], dst_center) * MIN_FACTOR, 0.0, src)]
    found = {}
    remaining = set(dst_set)
    max_g = limit_km * 2.5 + 8.0

    while pq and remaining:
        _, g, n = heapq.heappop(pq)
        if g > dist.get(n, 1e18):
            continue
        if n in remaining:
            found[n] = g
            remaining.remove(n)
            if not remaining:
                break
        if g > max_g:
            continue
        p = prev[n]
        psvc = prev_svc[n]
        for m, d, wi in adj[n]:
            if m == p:
                continue
            rev_pen = 0.0
            if (
                p is not None
                and way_svc[wi] != "crossover"
                and psvc != "crossover"
                and turn_angle_deg(nodes[p], nodes[n], nodes[m]) > 120
            ):
                rev_pen = 4.0
            ng = g + d * factors[wi] + rev_pen
            if ng < dist.get(m, 1e18) and ng <= max_g:
                dist[m] = ng
                prev[m] = n
                prev_svc[m] = way_svc[wi]
                heapq.heappush(pq, (ng + km(nodes[m], dst_center) * MIN_FACTOR, ng, m))

    paths = {}
    for dst, cost in found.items():
        path = []
        cur = dst
        while cur is not None:
            path.append(cur)
            cur = prev[cur]
        path.reverse()
        length = sum(km(nodes[a], nodes[b]) for a, b in zip(path, path[1:]))
        if length <= limit_km:
            sp = clean_z_folds(simplify([nodes[k] for k in path]))
            if any(turn_angle_deg(sp[k - 1], sp[k], sp[k + 1]) > 120 for k in range(1, len(sp) - 1)):
                cost += 6.0
            paths[dst] = (cost, path)
    return paths


def shortest_bridge(src, dst, limit_km=1.8):
    """두 선로 노드 사이의 짧은 실제 선로 연결 브리지를 찾는다(측선·연결선 포함, 일반 가중치)."""
    if src == dst:
        return [src]
    dist = {src: 0.0}
    prev = {src: None}
    pq = [(km(nodes[src], nodes[dst]), 0.0, src)]
    max_g = limit_km * 2.5
    while pq:
        _, g, n = heapq.heappop(pq)
        if g > dist.get(n, 1e18):
            continue
        if n == dst:
            path = []
            cur = dst
            while cur is not None:
                path.append(cur)
                cur = prev[cur]
            path.reverse()
            length = sum(km(nodes[a], nodes[b]) for a, b in zip(path, path[1:]))
            return path if length <= limit_km else None
        if g > max_g:
            continue
        for m, d, wi in adj[n]:
            f = 1.0
            if way_rwy[wi] in ("disused", "abandoned", "preserved"):
                f *= 3.0
            if way_svc[wi] in ("yard", "siding", "spur"):
                f *= 2.0
            ng = g + d * f
            if ng < dist.get(m, 1e18) and ng <= max_g:
                dist[m] = ng
                prev[m] = n
                heapq.heappush(pq, (ng + km(nodes[m], nodes[dst]), ng, m))
    return None


def prune_station_backtracks(seg_paths, sts=None, cm=None):
    """연속된 두 구간 경계에서 선로를 따라 되돌아가는 180° 스파이크(겹친 꼬리)를 제거한다.
    단, 역 좌표에서 350m 이상 멀어지지 않도록 상한을 두어 가좌 등 분기역 위치가 멀리 밀리는 일을 막는다.
    """
    for i in range(len(seg_paths) - 1):
        p1 = seg_paths[i]
        p2 = seg_paths[i + 1]
        if not p1 or not p2:
            continue
        st_pt = cm.get(sts[i + 1]) if (sts and cm) else None
        while len(p1) >= 2 and len(p2) >= 2 and p1[-1] == p2[0] and p1[-2] == p2[1]:
            if st_pt is not None and km(nodes[p1[-2]], st_pt) > 0.35 and km(nodes[p1[-2]], st_pt) > km(nodes[p1[-1]], st_pt):
                break
            p1.pop()
            p2.pop(0)
        for _ in range(3):
            if len(p1) >= 2 and len(p2) >= 2 and p1[-1] == p2[0]:
                ang = turn_angle_deg(nodes[p1[-2]], nodes[p1[-1]], nodes[p2[1]])
                d1 = km(nodes[p1[-2]], nodes[p1[-1]])
                d2 = km(nodes[p2[0]], nodes[p2[1]])
                if ang > 145 and max(d1, d2) < 0.25:
                    if d1 <= d2 and len(p1) >= 3:
                        p1.pop()
                        p2[0] = p1[-1]
                    elif len(p2) >= 3:
                        p2.pop(0)
                        p1[-1] = p2[0]
                    else:
                        break
                else:
                    break


def simplify(pts, tol_km=0.015):
    """Douglas–Peucker (위경도를 평면으로 근사)."""
    if len(pts) < 3:
        return pts
    lat0 = math.radians(pts[0][0])
    xy = [(p[1] * 111.32 * math.cos(lat0), p[0] * 110.57) for p in pts]
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        i, j = stack.pop()
        (x1, y1), (x2, y2) = xy[i], xy[j]
        dx, dy = x2 - x1, y2 - y1
        L = math.hypot(dx, dy) or 1e-12
        best, bi = 0.0, None
        for k in range(i + 1, j):
            x, y = xy[k]
            d = abs(dy * (x - x1) - dx * (y - y1)) / L
            if d > best:
                best, bi = d, k
        if bi is not None and best > tol_km:
            keep[bi] = True
            stack.append((i, bi))
            stack.append((bi, j))
    return [p for p, k in zip(pts, keep) if k]


def encode(pts):
    out, plat, plng = [], 0, 0
    for lat, lng in pts:
        ilat, ilng = round(lat * 1e5), round(lng * 1e5)
        for v in (ilat - plat, ilng - plng):
            v = ~(v << 1) if v < 0 else v << 1
            while v >= 0x20:
                out.append(chr((0x20 | (v & 0x1F)) + 63))
                v >>= 5
            out.append(chr(v + 63))
        plat, plng = ilat, ilng
    return "".join(out)


def route_line(line, cm, pinned_by_station=None):
    """노선 전체를 연속된 선로 위 경로로 라우팅한다.
    pinned_by_station: { 역 이름: 우선 연결할 선로 노드 ID } — 같은 운행계통 경계역에서 끊김 방지용.
    """
    sts = line["stations"]
    n_sts = len(sts)
    if n_sts < 2:
        return [], []
    pinned_by_station = pinned_by_station or {}
    prof = line_profile(line)
    factors = make_way_factors(prof, cm)
    is_circular = n_sts > 2 and sts[0] == sts[-1]
    lid = line["id"]

    cands = []
    for s in sts:
        pt = cm.get(s)
        pin = pinned_by_station.get(s)
        if not pt and pin is None:
            cands.append([])
        else:
            allow_siding = (lid, s) in TERMINAL_SIDING_OK
            cands.append(
                select_station_candidates(
                    pt or nodes[pin], prof, factors, max_k=12, pinned_node=pin, allow_siding=allow_siding
                )
            )

    if is_circular:
        cands[-1] = cands[0]

    edge_paths = []
    for i in range(n_sts - 1):
        a_pt, b_pt = cm.get(sts[i]), cm.get(sts[i + 1])
        ep = {}
        if a_pt and b_pt and cands[i] and cands[i + 1]:
            straight = km(a_pt, b_pt)
            limit = max(3.0 * straight, straight + 3.5)
            dst_set = {v for _, v, _ in cands[i + 1]}
            for _, u, _ in cands[i]:
                found = shortest_paths_one_to_many(u, dst_set, b_pt, factors, limit)
                for v, (cost, path) in found.items():
                    ep[(u, v)] = (cost, path)
        edge_paths.append(ep)

    seg_node_paths = [None] * (n_sts - 1)
    fails = []

    dp = [{} for _ in range(n_sts)]
    pin0 = pinned_by_station.get(sts[0])
    for d, u, f in cands[0]:
        # 시작역은 역 중심과 가깝게 붙도록 1.2 가중치(단, 경계 고정 노드가 있으면 강하게 우선)
        pin_bonus = -3.0 if (pin0 is not None and u == pin0) else 0.0
        dp[0][u] = (d * 1.2 + f * 0.05 + pin_bonus, None, None)

    for i in range(n_sts - 1):
        ep = edge_paths[i]
        is_last = (i + 1 == n_sts - 1)
        pin_next = pinned_by_station.get(sts[i + 1])
        if not ep or not dp[i]:
            if cm.get(sts[i]) and cm.get(sts[i + 1]):
                fails.append((line["id"], sts[i], sts[i + 1], "no-path"))
            for d, v, f in cands[i + 1]:
                pin_bonus = -3.0 if (pin_next is not None and v == pin_next) else 0.0
                dp[i + 1][v] = (d * 1.2 + f * 0.05 + pin_bonus, None, None)
            continue

        cand_info = {v: (d, f) for d, v, f in cands[i + 1]}
        for (u, v), (cost, path) in ep.items():
            if u not in dp[i]:
                continue
            prev_total, _, prev_in_node = dp[i][u]
            d_v, f_v = cand_info[v]
            turn_pen = 0.0
            if prev_in_node is not None and len(path) >= 2:
                if path[1] == prev_in_node:
                    turn_pen = 1.5
                else:
                    ang = turn_angle_deg(nodes[prev_in_node], nodes[u], nodes[path[1]])
                    if ang > 125:
                        turn_pen = 1.2
                    elif ang > 95:
                        turn_pen = 0.4
            # 종점은 역 중심에 정확히 붙고(1.2), 중간역은 본선을 벗어나지 않도록 부드러운 타이브레이커(0.12)만 적용
            d_weight = 1.2 if is_last else 0.12
            pin_bonus = -3.0 if (pin_next is not None and v == pin_next) else 0.0
            total = prev_total + cost + turn_pen + d_v * d_weight + f_v * 0.02 + pin_bonus
            in_node = path[-2] if len(path) >= 2 else prev_in_node
            cur = dp[i + 1].get(v)
            if cur is None or total < cur[0]:
                dp[i + 1][v] = (total, u, in_node)

        if not dp[i + 1]:
            if cm.get(sts[i]) and cm.get(sts[i + 1]):
                fails.append((line["id"], sts[i], sts[i + 1], "no-path"))
            for d, v, f in cands[i + 1]:
                pin_bonus = -3.0 if (pin_next is not None and v == pin_next) else 0.0
                dp[i + 1][v] = (d * 1.2 + f * 0.05 + pin_bonus, None, None)

    i = n_sts - 1
    while i > 0:
        if not dp[i]:
            i -= 1
            continue
        end_v = min(dp[i], key=lambda v: dp[i][v][0])
        cur_v = end_v
        j = i
        while j > 0 and cur_v is not None and cur_v in dp[j]:
            _, prev_u, _ = dp[j][cur_v]
            if prev_u is None:
                break
            seg_node_paths[j - 1] = list(edge_paths[j - 1][(prev_u, cur_v)][1])
            cur_v = prev_u
            j -= 1
        i = j - 1 if j == i else j

    if is_circular and seg_node_paths[0] and seg_node_paths[-1]:
        if seg_node_paths[0][0] != seg_node_paths[-1][-1]:
            start_n = seg_node_paths[0][0]
            prev_n = seg_node_paths[-1][0]
            if (prev_n, start_n) in edge_paths[-1]:
                seg_node_paths[-1] = list(edge_paths[-1][(prev_n, start_n)][1])

    prune_station_backtracks(seg_node_paths, sts, cm)
    if is_circular and seg_node_paths[0] and seg_node_paths[-1]:
        p1, p2 = seg_node_paths[-1], seg_node_paths[0]
        while len(p1) >= 2 and len(p2) >= 2 and p1[-1] == p2[0] and p1[-2] == p2[1]:
            p1.pop()
            p2.pop(0)

    return seg_node_paths, fails


def get_station_node(sts, seg_paths, st):
    if st not in sts:
        return None
    idx = sts.index(st)
    if idx < len(seg_paths) and seg_paths[idx]:
        return seg_paths[idx][0]
    if idx > 0 and seg_paths[idx - 1]:
        return seg_paths[idx - 1][-1]
    return None


# 같은 운행계통(urban physicalSegments) 및 동일 계통 지선 분기점 경계 수집
registry = [
    l for l in lines
    if (l.get("kind") == "physical" and l.get("passengerAccessible") is not False)
    or (l.get("kind") == "urban" and not l.get("physicalLineId") and not l.get("physicalSegments"))
]
reg_map = {l["id"]: l for l in registry}

service_junctions = []
seen_junc = set()
for l in lines:
    if l.get("kind") != "urban" or l.get("networkId") in ("tourist", "ktx"):
        continue
    psegs = l.get("physicalSegments") or []
    for a, b in zip(psegs, psegs[1:]):
        if "physicalLineId" not in a or "physicalLineId" not in b:
            continue
        p1, p2, st = a["physicalLineId"], b["physicalLineId"], a["upTo"]
        if p1 in reg_map and p2 in reg_map:
            key = (tuple(sorted((p1, p2))), st)
            if key not in seen_junc:
                seen_junc.add(key)
                service_junctions.append((p1, p2, st))

# 지선 분기점 및 KTX·고속철도 노선 간 연결선 경계역도 포함
EXTRA_JUNCTIONS = [
    ("seoul2-full", "seoul2-seongsu-full", "성수"),
    ("seoul2-full", "seoul2-sinjeong-full", "신도림"),
    ("seoul5-full", "seoul5-macheon-full", "강동"),
    ("seoul5-full", "hanam-full", "강동"),
    ("gyeongbu-full", "gyeongin-full", "구로"),
    ("gyeongbu-full", "byeongjeom-base-full", "병점"),
    ("gyeongbu-full", "gwangmyeong-link-full", "금천구청"),
    ("gyeongbu-gosok-full", "gwangmyeong-link-full", "광명"),
    ("gyeongui-full", "yongsan-full", "가좌"),
    ("gyeongchun-full", "manguseon-full", "망우"),
    ("gw-full", "jungang-full", "청량리"),
    # KTX·SRT 고속철도 연결선 및 직결 경계
    ("suseo-pyeongtaek-gosok-full", "pyeongtaek-gosok-link-full", "평택지제"),
    ("gyeongbu-gosok-full", "pyeongtaek-gosok-link-full", "천안아산"),
    ("gyeongbu-gosok-full", "honam-gosok-full", "오송"),
    ("gyeongbu-gosok-full", "geoncheon-link-full", "동대구역"),
    ("donghae-full", "geoncheon-link-full", "포항"),
    ("gyeongbu-gosok-full", "daejeon-north-link-full", "오송"),
    ("honam-full", "daejeon-north-link-full", "서대전"),
    ("jungang-full", "gyeonggang-gangneung-full", "서원주"),
    ("gyeonggang-gangneung-full", "gangneung-triangle-full", "진부(오대산)"),
    ("yeongdong-full", "gangneung-triangle-full", "정동진"),
    ("gyeonggang-pangyo-full", "jungbunaeryuk-full", "부발"),
    ("honam-gosok-full", "honam-full", "광주송정역"),
    ("honam-gosok-full", "jeolla-full", "익산"),
    ("gyeongbu-full", "gyeongjeon-full", "삼랑진"),
    ("jungang-full", "donghae-full", "경주"),
    ("donghae-full", "yeongdong-full", "동해"),
]
for p1, p2, st in EXTRA_JUNCTIONS:
    if p1 in reg_map and p2 in reg_map:
        key = (tuple(sorted((p1, p2))), st)
        if key not in seen_junc:
            seen_junc.add(key)
            service_junctions.append((p1, p2, st))

# 경계 그래프를 만들어 간선/본선부터 BFS 순서로 라우팅하면서 경계역 선로 노드를 이웃 물리 노선에 전파한다.
junc_adj = defaultdict(list)
for p1, p2, st in service_junctions:
    junc_adj[p1].append((p2, st))
    junc_adj[p2].append((p1, st))

# 핵심 본선을 먼저 라우팅하되, 1호선 계통은 gw-full -> seoul1-full -> gyeongbu-full 순으로 진행해
# 서울역 1호선 지하 승강장에서 실제 1호선 지하→지상 터널을 따라 남영·경부선으로 자연스럽게 이어지도록 한다.
def line_priority(lid):
    if lid in ("gw-full", "seoul2-full", "seoul3-full", "seoul4-full", "seoul5-full", "gyeongui-full", "bundang-full", "jungang-full", "gyeongbu-gosok-full", "suseo-pyeongtaek-gosok-full", "donghae-full", "honam-full", "yeongdong-full"):
        return (0, -len(reg_map[lid]["stations"]))
    if lid == "seoul1-full":
        return (1, -len(reg_map[lid]["stations"]))
    if lid in ("gyeongbu-full", "honam-gosok-full", "gyeonggang-gangneung-full"):
        return (2, -len(reg_map[lid]["stations"]))
    return (3, -len(reg_map[lid]["stations"]))

ordered_ids = []
visited_lids = set()
for seed in sorted(reg_map.keys(), key=line_priority):
    if seed in visited_lids:
        continue
    q = deque([seed])
    visited_lids.add(seed)
    while q:
        cur = q.popleft()
        ordered_ids.append(cur)
        for nxt, _ in sorted(junc_adj[cur], key=lambda x: line_priority(x[0])):
            if nxt not in visited_lids:
                visited_lids.add(nxt)
                q.append(nxt)

raw_paths = {}
all_fails = []
for lid in ordered_ids:
    l = reg_map[lid]
    cm = coords.get(lid, {})
    # 이미 라우팅된 같은 운행계통 이웃 노선의 경계역 노드를 고정(pin) 후보로 넘긴다
    pinned = {}
    for other, st in junc_adj[lid]:
        if other in raw_paths:
            n = get_station_node(reg_map[other]["stations"], raw_paths[other], st)
            if n is not None:
                pinned[st] = n
    seg_node_paths, fails = route_line(l, cm, pinned_by_station=pinned)
    raw_paths[lid] = seg_node_paths
    all_fails.extend(fails)


def max_turn_in_segment(seg):
    best = 0.0
    for k in range(1, len(seg) - 1):
        a = turn_angle_deg(nodes[seg[k - 1]], nodes[seg[k]], nodes[seg[k + 1]])
        if a > best:
            best = a
    return best


def clean_backtracks(seg):
    k = 0
    while len(seg) >= 3 and k < len(seg) - 2:
        if seg[k] == seg[k + 2]:
            del seg[k + 1 : k + 3]
            if k > 0:
                k -= 1
        else:
            k += 1
    return seg


def stitch_smooth(seg, target_n, at_start):
    """선로 끝점을 target_n에 봉합할 때 지나친 끝점(예각/직각 꺾임)을 살짝 잘라내 부드럽게 연결한다."""
    if not seg:
        return seg
    if (at_start and seg[0] == target_n) or (not at_start and seg[-1] == target_n):
        return seg
    if at_start:
        while len(seg) >= 3:
            ang = turn_angle_deg(nodes[target_n], nodes[seg[0]], nodes[seg[1]])
            if ang > 65 and km(nodes[target_n], nodes[seg[0]]) < 0.28:
                seg.pop(0)
            else:
                break
        if seg[0] != target_n:
            seg.insert(0, target_n)
    else:
        while len(seg) >= 3:
            ang = turn_angle_deg(nodes[seg[-2]], nodes[seg[-1]], nodes[target_n])
            if ang > 65 and km(nodes[seg[-1]], nodes[target_n]) < 0.28:
                seg.pop()
            else:
                break
        if seg[-1] != target_n:
            seg.append(target_n)
    return seg


# 후처리: 복선 상·하행선 분기기 부재나 지하↔지상 연결 구간(청량리 등)으로 경계역 노드가 어긋난 경우
# 실제 OSM 선로 브리지(U턴·과도한 우회 없는 경우만 채택) 또는 부드러운 직접 봉합으로 0m 끊김을 보장한다.
order_idx = {lid: i for i, lid in enumerate(ordered_ids)}
sorted_junctions = sorted(
    service_junctions,
    key=lambda x: (min(order_idx[x[0]], order_idx[x[1]]), max(order_idx[x[0]], order_idx[x[1]])),
)
bridged_count = 0
for p1, p2, st in sorted_junctions:
    sts1, segs1 = reg_map[p1]["stations"], raw_paths[p1]
    sts2, segs2 = reg_map[p2]["stations"], raw_paths[p2]
    n1 = get_station_node(sts1, segs1, st)
    n2 = get_station_node(sts2, segs2, st)
    if n1 is None or n2 is None or n1 == n2:
        continue
    i1 = sts1.index(st)
    i2 = sts2.index(st)
    end1 = (i1 == 0 or i1 == len(sts1) - 1)
    end2 = (i2 == 0 or i2 == len(sts2) - 1)
    if end2 and not end1:
        mover, anchor, m_sts, m_segs, m_idx, target_n, src_n = p2, p1, sts2, segs2, i2, n1, n2
    elif end1 and not end2:
        mover, anchor, m_sts, m_segs, m_idx, target_n, src_n = p1, p2, sts1, segs1, i1, n2, n1
    elif order_idx[p1] <= order_idx[p2]:
        mover, anchor, m_sts, m_segs, m_idx, target_n, src_n = p2, p1, sts2, segs2, i2, n1, n2
    else:
        mover, anchor, m_sts, m_segs, m_idx, target_n, src_n = p1, p2, sts1, segs1, i1, n2, n1

    direct_km = km(nodes[src_n], nodes[target_n])
    bridge = shortest_bridge(src_n, target_n, limit_km=min(1.5, max(direct_km * 2.2, direct_km + 0.12)))
    used_bridge = False
    if bridge and len(bridge) >= 2 and (m_idx == 0 or m_idx == len(m_sts) - 1):
        if m_idx == 0 and m_segs[0]:
            cand = clean_backtracks(list(reversed(bridge))[:-1] + list(m_segs[0]))
            if max_turn_in_segment(cand[: len(bridge) + 3]) <= 105:
                m_segs[0] = cand
                bridged_count += 1
                used_bridge = True
        elif m_idx == len(m_sts) - 1 and m_segs[-1]:
            cand = clean_backtracks(list(m_segs[-1]) + bridge[1:])
            if max_turn_in_segment(cand[-(len(bridge) + 3) :]) <= 105:
                m_segs[-1] = cand
                bridged_count += 1
                used_bridge = True

    if not used_bridge and direct_km <= 0.45:
        if m_idx == 0 and m_segs[0]:
            stitch_smooth(m_segs[0], target_n, at_start=True)
            bridged_count += 1
        elif m_idx == len(m_sts) - 1 and m_segs[-1]:
            stitch_smooth(m_segs[-1], target_n, at_start=False)
            bridged_count += 1
        elif 0 < m_idx < len(m_sts) - 1 and m_segs[m_idx - 1] and m_segs[m_idx]:
            stitch_smooth(m_segs[m_idx - 1], target_n, at_start=False)
            stitch_smooth(m_segs[m_idx], target_n, at_start=True)
            bridged_count += 1

result, ok, total_pts = {}, 0, 0
for l in registry:
    lid = l["id"]
    sts = l["stations"]
    cm = coords.get(lid, {})
    raw_segs = raw_paths[lid]
    segs = []
    for idx, np_list in enumerate(raw_segs):
        if np_list and len(np_list) >= 2:
            pts = [nodes[n] for n in np_list]
            sp = clean_z_folds(simplify(pts))
            total_pts += len(sp)
            segs.append(encode(sp))
            ok += 1
            continue

        # 미개통 구간(예: GTX-A 서울역~수서)처럼 선로가 아직 없지만 양 끝 중 한쪽 이상이 실제 선로나
        # 같은 운행계통 경계에 맞닿아 있으면, 그 선로 끝점을 정확히 잇는 직선을 넣어 경계 끊김을 없앤다.
        sa, sb = sts[idx], sts[idx + 1]
        pa = nodes[raw_segs[idx - 1][-1]] if idx > 0 and raw_segs[idx - 1] else None
        pb = nodes[raw_segs[idx + 1][0]] if idx + 1 < len(raw_segs) and raw_segs[idx + 1] else None
        if pa is None:
            for other, jst in junc_adj[lid]:
                if jst == sa:
                    nn = get_station_node(reg_map[other]["stations"], raw_paths[other], sa)
                    if nn is not None:
                        pa = nodes[nn]
                        break
        if pb is None:
            for other, jst in junc_adj[lid]:
                if jst == sb:
                    nn = get_station_node(reg_map[other]["stations"], raw_paths[other], sb)
                    if nn is not None:
                        pb = nodes[nn]
                        break
        if pa is not None or pb is not None:
            pa = pa or cm.get(sa)
            pb = pb or cm.get(sb)
            if pa and pb:
                segs.append(encode([pa, pb]))
                total_pts += 2
                continue
        segs.append(None)
    result[lid] = segs

json.dump(result, open(out_path, "w"), ensure_ascii=False, separators=(",", ":"))
n = sum(len(v) for v in result.values())
print(f"segments routed {ok}/{n}, points {total_pts}, junctions bridged {bridged_count}")
print(f"FAIL {len(all_fails)}")
for f in all_fails:
    print("  ", f)

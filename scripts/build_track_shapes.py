"""역과 역 사이를 실제 선로 모양으로 잇는 지도용 데이터를 만든다.

사용법:
  python3 build_track_shapes.py rail.json lines.json stationCoords.json trackShapes.json
  (rail.json은 extract_osm_rail.py 출력)

노선 전체를 OSM 선로망 위에서 끊김 없이 연속으로 따라가도록 경로를 찾는다(노선 단위 Viterbi + A*):
- 기존처럼 각 구간 양 끝에 역 건물/환승센터 중심 좌표(stationCoords)를 억지로 덧붙이지 않고,
  모든 정점을 실제 OSM 선로 노드 위에만 배치해 환승역 등에서 선로를 벗어나 뾰족하게 튀는 현상을 없앤다.
- 각 역 주변의 서로 다른 선로(노선명·철도종류별 본선 우선) 후보 노드를 여러 개 뽑은 뒤,
  노선 전체를 관통하는 최소 비용 연속 경로를 선택하고 구간 경계에서 되돌아감(180° 스파이크)이
  생기면 겹친 역주행 꼬리를 제거해 매끈하게 본선 위에서 이어준다.
- 경로는 약 15m 오차로 단순화한 뒤 Google polyline(정밀도 5)으로 줄여 저장한다.
출력: { 노선 id: [구간 0 polyline 문자열 | null, ...] }
"""
import heapq, json, math, re, sys
from collections import defaultdict

rail_path, lines_path, coords_path, out_path = sys.argv[1:5]
rail = json.load(open(rail_path))
lines = json.load(open(lines_path))
coords = json.load(open(coords_path))

nodes = {int(k): tuple(v) for k, v in rail["nodes"].items()}

HIGH_SPEED = {"gyeongbu-gosok-full", "honam-gosok-full", "suseo-pyeongtaek-gosok-full"}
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
way_ops = [(t.get("operator") or "") for t in way_tags]
way_rwy = [(t.get("railway") or "") for t in way_tags]
way_svc = [(t.get("service") or "") for t in way_tags]
way_hs = [t.get("highspeed") == "yes" for t in way_tags]
way_line_nums = [set(re.findall(r"(\d+호선)", f"{way_names[i]} {way_lines[i]}")) for i in range(len(way_tags))]

# 각 노드가 속한 way 메타 요약 (후보 노드 선별용)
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
    """노선별 선호 선로 종류·이름 토큰·운영사·호선 번호를 반환한다."""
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

    if lid == "wangsong-railbike-full":
        toks.append("의왕레일바이크")
    elif lid == "gokseong-traintown-full":
        toks.extend(["섬진강", "기차마을"])
    elif lid == "haeundae-blueline-full" or lid == "haeundae-skycapsule-full":
        toks.extend(["블루라인", "해변열차", "스카이캡슐"])
    elif lid == "yangsan":
        toks.extend(["양산", "양산선", "양산도시철도"])

    return {
        "lid": lid,
        "tokens": toks,
        "nums": nums,
        "rwy_pref": rwy_pref,
        "highspeed": lid in HIGH_SPEED,
        "preserved_ok": lid in PRESERVED_LINES,
        "is_subway": rwy_pref == {"subway"},
    }


MIN_FACTOR = 0.4


def make_way_factors(prof):
    """노선 하나에 대한 way별 비용 배율을 미리 계산한다."""
    toks = prof["tokens"]
    nums = prof["nums"]
    rwy_pref = prof["rwy_pref"]
    hs = prof["highspeed"]
    pres_ok = prof["preserved_ok"]
    factors = [1.0] * len(way_tags)
    for wi in range(len(way_tags)):
        r = way_rwy[wi]
        s = way_svc[wi]
        nm = way_names[wi]
        ln = way_lines[wi]
        f = 1.0
        if r in ("disused", "abandoned", "preserved"):
            if not pres_ok:
                f *= 4.0
        elif r not in rwy_pref:
            # 지하철 노선이 일반철도(또는 반대)로 새는 것을 강하게 억제
            f *= 2.8
        if s in ("yard", "siding", "spur"):
            f *= 5.0
        elif s:
            f *= 2.5
        combined = f"{nm} {ln}"
        matched_tok = bool(combined.strip()) and any(t in combined for t in toks)
        if matched_tok:
            f *= 0.45
        elif nums and way_line_nums[wi] and not (nums & way_line_nums[wi]):
            # 예: 5호선 라우팅 중 '1호선'/'3호선' 명시 선로는 강하게 회피
            f *= 3.8
        if hs:
            f *= 0.45 if way_hs[wi] else 1.8
        elif way_hs[wi] and not matched_tok:
            # 일반선이 고속선 전용선로로 빠지지 않게 억제
            f *= 2.2
        factors[wi] = max(f, MIN_FACTOR)
    return factors


def select_station_candidates(pt, prof, factors, max_k=12):
    """역 좌표 주변에서 본선·노선 일치도가 높은 다양한 선로 노드를 최대 max_k개 고른다.
    복선(상·하행선)이 서로 분기기 없이 나란히 달리는 OSM 지하철 구간에서도
    양쪽 선로(서로 다른 way_id)가 모두 후보에 들어가도록 way_id별로 대표 노드를 뽑는다.
    """
    for radius in (0.45, 1.0, 1.8):
        raw = near(pt, radius)
        if raw:
            break
    if not raw:
        return []

    # 각 way_id별로 역에 가장 가까운 노드 1개씩만 남긴다 (복선의 상·하행선은 way_id가 달라 둘 다 보존됨)
    best_per_way = {}
    for d, n in raw:
        for wi in node_ways[n]:
            prev = best_per_way.get(wi)
            if prev is None or d < prev[0]:
                best_per_way[wi] = (d, n)

    scored = []
    for wi, (d, n) in best_per_way.items():
        f = factors[wi]
        is_main = way_svc[wi] == ""
        r_ok = way_rwy[wi] in prof["rwy_pref"]
        key = (
            0 if (is_main and r_ok) else (1 if is_main else (2 if r_ok else 3)),
            round(f, 2),
            d,
        )
        group_sig = (way_rwy[wi], way_names[wi], way_svc[wi])
        scored.append((key, d, n, group_sig, wi, f))

    scored.sort(key=lambda x: x[0])

    # 같은 (철도종류, 노선명, service) 그룹에서 최대 3개 서로 다른 way(복선 상·하행 포함)를 채택하고,
    # 환승역의 다른 노선 그룹도 함께 커버한다.
    chosen = []
    seen_nodes = set()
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


def shortest_paths_one_to_many(src, dst_set, dst_center, factors, limit_km):
    """단일 출발 노드 src에서 dst_set의 모든 목표 노드까지의 선로 최단 경로를 구한다(A* 휴리스틱 적용)."""
    dist = {src: 0.0}
    prev = {src: None}
    pq = [(km(nodes[src], dst_center) * MIN_FACTOR, 0.0, src)]
    found = {}
    remaining = set(dst_set)
    max_g = limit_km * 2.5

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
        for m, d, wi in adj[n]:
            ng = g + d * factors[wi]
            if ng < dist.get(m, 1e18) and ng <= max_g:
                dist[m] = ng
                prev[m] = n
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
            paths[dst] = (cost, path)
    return paths


def prune_station_backtracks(seg_paths):
    """연속된 두 구간 경계에서 선로를 따라 되돌아가는 180° 스파이크(겹친 꼬리)를 제거한다.
    구간 i가 [..., A, B]로 끝나고 구간 i+1이 [B, A, ...]로 시작하면 B를 양쪽에서 잘라내
    두 구간이 본선 위 A에서 매끈하게 이어지게 한다.
    """
    for i in range(len(seg_paths) - 1):
        p1 = seg_paths[i]
        p2 = seg_paths[i + 1]
        if not p1 or not p2:
            continue
        # 1) 정확히 같은 노드를 역주행하는 꼬리 제거
        while len(p1) >= 2 and len(p2) >= 2 and p1[-1] == p2[0] and p1[-2] == p2[1]:
            p1.pop()
            p2.pop(0)
        # 2) 복선/측선 교차로에서 200m 이내로 150° 이상 꺾이며 되돌아가는 짧은 스퍼(1~3노드) 제거
        for _ in range(3):
            if len(p1) >= 2 and len(p2) >= 2 and p1[-1] == p2[0]:
                ang = turn_angle_deg(nodes[p1[-2]], nodes[p1[-1]], nodes[p2[1]])
                d1 = km(nodes[p1[-2]], nodes[p1[-1]])
                d2 = km(nodes[p2[0]], nodes[p2[1]])
                if ang > 145 and max(d1, d2) < 0.25:
                    # 더 짧은 다리를 잘라내고 인접 노드로 연결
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


def route_line(line, cm):
    """노선 전체를 연속된 선로 위 경로로 라우팅한다."""
    sts = line["stations"]
    n_sts = len(sts)
    if n_sts < 2:
        return [], []
    prof = line_profile(line)
    factors = make_way_factors(prof)
    is_circular = n_sts > 2 and sts[0] == sts[-1]

    # 각 역의 선로 후보 노드 수집
    cands = []
    for s in sts:
        pt = cm.get(s)
        if not pt:
            cands.append([])
        else:
            cands.append(select_station_candidates(pt, prof, factors, max_k=12))

    # 순환선은 시작역과 끝역 후보 집합을 동일하게 유지
    if is_circular:
        cands[-1] = cands[0]

    # 인접 역 쌍마다 후보 간 최단 선로 경로 계산
    edge_paths = []  # edge_paths[i][(u, v)] = (cost, [node_ids...])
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

    # Viterbi DP로 노선 전체 연속 최적 경로 선택 (끊긴 구간이 있으면 그 지점에서 체인 분리)
    seg_node_paths = [None] * (n_sts - 1)
    fails = []

    # dp[i][u] = (total_cost, prev_u, prev_node_before_u)
    dp = [{} for _ in range(n_sts)]
    for d, u, f in cands[0]:
        # 시작역은 역 좌표와의 거리 + 선로 가중치로 초기 비용 부여
        dp[0][u] = (d * 0.25 + f * 0.05, None, None)

    for i in range(n_sts - 1):
        ep = edge_paths[i]
        if not ep or not dp[i]:
            # 이 구간은 연결 불가 -> 실패 기록 후 다음 역에서 새 체인 시작
            if cm.get(sts[i]) and cm.get(sts[i + 1]):
                fails.append((line["id"], sts[i], sts[i + 1], "no-path"))
            for d, v, f in cands[i + 1]:
                dp[i + 1][v] = (d * 0.25 + f * 0.05, None, None)
            continue

        cand_info = {v: (d, f) for d, v, f in cands[i + 1]}
        for (u, v), (cost, path) in ep.items():
            if u not in dp[i]:
                continue
            prev_total, _, prev_in_node = dp[i][u]
            d_v, f_v = cand_info[v]
            # 역에서 바로 역주행/급회전하는 전이에 강한 페널티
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
            # 역 중심 좌표는 부드러운 타이브레이커(0.12)로만 써서 본선을 벗어나지 않게 한다
            total = prev_total + cost + turn_pen + d_v * 0.12 + f_v * 0.02
            in_node = path[-2] if len(path) >= 2 else prev_in_node
            cur = dp[i + 1].get(v)
            if cur is None or total < cur[0]:
                dp[i + 1][v] = (total, u, in_node)

        # 혹시 연결된 다음 역 후보가 하나도 없으면 새 체인 시작
        if not dp[i + 1]:
            if cm.get(sts[i]) and cm.get(sts[i + 1]):
                fails.append((line["id"], sts[i], sts[i + 1], "no-path"))
            for d, v, f in cands[i + 1]:
                dp[i + 1][v] = (d * 0.25 + f * 0.05, None, None)

    # 역추적: 끊긴 체인별로 최적 종료 노드에서 거슬러 올라간다
    i = n_sts - 1
    while i > 0:
        if not dp[i]:
            i -= 1
            continue
        # 현재 체인의 끝 노드 선택 (순환선 마지막은 가능한 경우 시작 노드와 일치시키는 게 이상적)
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

    # 순환선(서울 2호선)이 시작 노드와 끝 노드가 어긋났다면 가장 가까운 연결 노드에서 봉합
    if is_circular and seg_node_paths[0] and seg_node_paths[-1]:
        if seg_node_paths[0][0] != seg_node_paths[-1][-1]:
            # 끝 구간을 시작 노드로 다시 맞춰 본다
            start_n = seg_node_paths[0][0]
            prev_n = seg_node_paths[-1][0]
            if (prev_n, start_n) in edge_paths[-1]:
                seg_node_paths[-1] = list(edge_paths[-1][(prev_n, start_n)][1])

    prune_station_backtracks(seg_node_paths)
    if is_circular and seg_node_paths[0] and seg_node_paths[-1]:
        # 순환 경계에서도 되돌아감 제거
        p1, p2 = seg_node_paths[-1], seg_node_paths[0]
        while len(p1) >= 2 and len(p2) >= 2 and p1[-1] == p2[0] and p1[-2] == p2[1]:
            p1.pop()
            p2.pop(0)

    return seg_node_paths, fails


registry = [
    l for l in lines
    if (l.get("kind") == "physical" and l.get("passengerAccessible") is not False)
    or (l.get("kind") == "urban" and not l.get("physicalLineId") and not l.get("physicalSegments"))
]

result, all_fails, ok, total_pts = {}, [], 0, 0
for l in registry:
    cm = coords.get(l["id"], {})
    seg_node_paths, fails = route_line(l, cm)
    all_fails.extend(fails)
    segs = []
    for np_list in seg_node_paths:
        if not np_list or len(np_list) < 2:
            segs.append(None)
            continue
        pts = [nodes[n] for n in np_list]
        sp = simplify(pts)
        total_pts += len(sp)
        segs.append(encode(sp))
        ok += 1
    result[l["id"]] = segs

json.dump(result, open(out_path, "w"), ensure_ascii=False, separators=(",", ":"))
n = sum(len(v) for v in result.values())
print(f"segments routed {ok}/{n}, points {total_pts}")
print(f"FAIL {len(all_fails)}")
for f in all_fails:
    print("  ", f)

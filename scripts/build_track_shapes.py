"""역과 역 사이를 실제 선로 모양으로 잇는 지도용 데이터를 만든다.

사용법:
  python3 build_track_shapes.py rail.json lines.json stationCoords.json trackShapes.json
  (rail.json은 extract_osm_rail.py 출력)

물리 노선의 각 구간(stations[i]↔stations[i+1])마다 OSM 선로망에서 두 역 사이 경로를 찾는다(A*).
- 비용 = 길이 × 가중치. 측선·야드(service=*)·폐선(disused/abandoned/preserved)은 비싸게, 선로 이름이
  노선 이름과 맞으면 싸게, 고속선은 highspeed=yes 선로를 싸게 친다. 그래야 나란한 다른 노선이나
  옛 선형으로 빠지지 않는다.
- 찾은 경로가 직선 거리의 3배(또는 +3km)를 넘거나 역 근처에 선로가 없으면 그 구간은 null(지도에서 직선).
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

def km(a, b):
    p1, p2 = math.radians(a[0]), math.radians(b[0])
    dl = math.radians(b[1] - a[1])
    h = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(min(1, h)))

def way_factor(tags):
    r = tags.get("railway")
    f = 1.0
    if r in ("disused", "abandoned", "preserved"):
        f *= 3.0
    if tags.get("service") in ("yard", "siding", "spur"):
        f *= 4.0
    elif tags.get("service"):
        f *= 2.0
    return f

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
base_factor = [way_factor(t) for t in way_tags]
way_names = [(t.get("name:ko") or t.get("name") or "") for t in way_tags]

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

def line_tokens(line):
    """선로 이름과 맞춰 볼 노선 이름 조각. 예: '서울교통공사 2호선' -> ['2호선'], '경부선' -> ['경부선']"""
    name = re.sub(r"\s*\(.*?\)", "", line["name"])
    toks = [t for t in name.split() if t.endswith(("선", "호선", "라인"))]
    return toks or [name]

HIGH_SPEED = {"gyeongbu-gosok-full", "honam-gosok-full", "suseo-pyeongtaek-gosok-full"}
MIN_FACTOR = 0.5

def route(a_pt, b_pt, tokens, highspeed):
    def factor(wi):
        f = base_factor[wi]
        nm = way_names[wi]
        if nm and any(t in nm for t in tokens):
            f *= 0.5
        if highspeed:
            f *= 0.5 if way_tags[wi].get("highspeed") == "yes" else 1.6
        return max(f, MIN_FACTOR)

    straight = km(a_pt, b_pt)
    for radius in (0.4, 1.2):
        srcs = near(a_pt, radius)
        dsts = near(b_pt, radius)
        if srcs and dsts:
            break
    if not srcs or not dsts:
        return None, "no-track"
    targets = {n: d for d, n in dsts}
    limit = max(3 * straight, straight + 3)
    # 출발: 역에서 선로까지 붙는 거리도 비용에 넣는다
    dist = {}
    prev = {}
    pq = []
    for d, n in srcs:
        g = d * 2
        if g < dist.get(n, 1e18):
            dist[n] = g
            prev[n] = None
            heapq.heappush(pq, (g + km(nodes[n], b_pt) * MIN_FACTOR, g, n))
    best = None
    while pq:
        f, g, n = heapq.heappop(pq)
        if g > dist.get(n, 1e18):
            continue
        if best and f >= best[0]:
            break
        if n in targets:
            total = g + targets[n] * 2
            if not best or total < best[0]:
                best = (total, n)
        if g > limit * 2:
            continue
        for m, d, wi in adj[n]:
            ng = g + d * factor(wi)
            if ng < dist.get(m, 1e18):
                dist[m] = ng
                prev[m] = n
                heapq.heappush(pq, (ng + km(nodes[m], b_pt) * MIN_FACTOR, ng, m))
    if not best:
        return None, "no-path"
    path = []
    n = best[1]
    while n is not None:
        path.append(nodes[n])
        n = prev[n]
    path.reverse()
    length = sum(km(p, q) for p, q in zip(path, path[1:]))
    if length > limit:
        return None, f"detour {length:.1f}/{straight:.1f}km"
    return [tuple(a_pt)] + path + [tuple(b_pt)], None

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
        best, bi = 0, None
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

registry = [l for l in lines if (l.get("kind") == "physical" and l.get("passengerAccessible") is not False)
            or (l.get("kind") == "urban" and not l.get("physicalLineId") and not l.get("physicalSegments"))]

result, fails, ok, total_pts = {}, [], 0, 0
for l in registry:
    sts = l["stations"]
    cm = coords.get(l["id"], {})
    toks = line_tokens(l)
    hs = l["id"] in HIGH_SPEED
    segs = []
    for i in range(len(sts) - 1):
        a, b = cm.get(sts[i]), cm.get(sts[i + 1])
        if not a or not b:
            segs.append(None)
            continue
        path, why = route(a, b, toks, hs)
        if not path:
            fails.append((l["id"], sts[i], sts[i + 1], why))
            segs.append(None)
            continue
        sp = simplify(path)
        total_pts += len(sp)
        segs.append(encode(sp))
        ok += 1
    result[l["id"]] = segs

json.dump(result, open(out_path, "w"), ensure_ascii=False, separators=(",", ":"))
n = sum(len(v) for v in result.values())
print(f"segments routed {ok}/{n}, points {total_pts}")
print(f"FAIL {len(fails)}")
for f in fails:
    print("  ", f)

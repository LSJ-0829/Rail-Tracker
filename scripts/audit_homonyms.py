"""동명이역 전수조사: 이름은 같은데 3km 넘게 떨어진(= 다른 곳의) 역을 찾는다.

사용법: python3 audit_homonyms.py lines.json stationCoords.json
같은 이름 안에서 3km 이내끼리 묶어 묶음이 둘 이상이면 출력한다. 좌표가 없는 노선은 (좌표 없음)으로 따로 보여준다.
찾은 역은 lines.json에서 지역명을 붙여 나누고(예: 송정(부산)), railData.js의 DISPLAY_NAME_OVERRIDES와
migrations.js에 반영한다.
"""
import json, math, sys
from collections import defaultdict
lines = json.load(open(sys.argv[1])); coords = json.load(open(sys.argv[2]))
byid = {l["id"]: l for l in lines}
def dist(a,b):
    p1,p2=math.radians(a[0]),math.radians(b[0]); dl=math.radians(b[1]-a[1])
    h=math.sin((p2-p1)/2)**2+math.cos(p1)*math.cos(p2)*math.sin(dl/2)**2
    return 2*6371*math.asin(math.sqrt(h))
def underlying(l):
    if l["id"] in coords: return [l["id"]]
    if l.get("physicalLineId"): return [l["physicalLineId"]]
    if l.get("physicalSegments"): return list(dict.fromkeys(s["physicalLineId"] for s in l["physicalSegments"]))
    return []
occ = defaultdict(list)
for l in lines:
    for s in dict.fromkeys(l.get("stations", [])):
        c = None
        for pid in underlying(l):
            c = coords.get(pid, {}).get(s)
            if c: break
        occ[s].append((l["id"], l["name"], c))
groups = []
for name, lst in occ.items():
    if len(lst) < 2: continue
    pts = [(i,c) for i,(_,_,c) in enumerate(lst) if c]
    # 3km 이내끼리 묶기
    clusters = []
    for i,c in pts:
        for cl in clusters:
            if any(dist(c, lst[j][2]) < 3 for j in cl): cl.append(i); break
        else: clusters.append([i])
    nocoord = [lst[i][0] for i in range(len(lst)) if not lst[i][2]]
    if len(clusters) > 1 or nocoord:
        groups.append((name, [[ (lst[j][0], lst[j][2]) for j in cl] for cl in clusters], nocoord))
for name, cls, nc in sorted(groups):
    print(f"== {name}")
    for cl in cls: print("   ", [x[0] for x in cl], cl[0][1])
    if nc: print("    (좌표 없음)", nc)

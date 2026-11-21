"""Geofabrik 대한민국 OSM 추출본(.osm.pbf)에서 역 후보와 철도 선로망을 뽑는다.

사용법:
  python3 extract_osm_rail.py south-korea-latest.osm.pbf <out_dir>
출력:
  <out_dir>/osm.json    역 1순위 후보 (build_station_coords.py 입력, Overpass 'out tags center' 형식)
  <out_dir>/tier2.json  역 2순위 후보 (신호장·yard·폐역·공사 중 역·'OO역' 승강장)
  <out_dir>/rail.json   선로망 {"nodes": {id: [lat, lng]}, "ways": [{"nodes": [...], "tags": {...}}]}
필요: pip install osmium
"""
import json, re, sys
import osmium

pbf, out_dir = sys.argv[1:3]

RAIL_TYPES = {"rail", "subway", "light_rail", "monorail", "narrow_gauge", "tram", "funicular",
              "disused", "abandoned", "preserved"}
WAY_TAGS = ("railway", "service", "usage", "highspeed", "name", "name:ko", "tunnel", "bridge")
TIER2_RAILWAY = {"yard", "signal_box", "stop", "tram_stop", "junction", "halt", "station", "service_station"}


def is_tier1(t):
    return (
        re.search(r"station|halt", t.get("railway", ""))
        or (t.get("public_transport") == "station" and t.get("train") == "yes")
        or re.search(r"subway|light_rail|monorail", t.get("station", ""))
    )


def is_tier2(t):
    if "name" not in t:
        return False
    return (
        t.get("railway") in TIER2_RAILWAY
        or re.search(r"station|halt", t.get("disused:railway", ""))
        or re.search(r"station|stop", t.get("construction:railway", ""))
        or "railway:ref" in t
        or (t.get("public_transport") == "platform" and t["name"].endswith("역"))
    )


class Handler(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.tier1, self.tier2, self.ways, self.nodes = [], [], [], {}

    def _station(self, tags, lat, lon):
        t = dict(tags)
        if is_tier1(t):
            self.tier1.append({"lat": lat, "lon": lon, "tags": t})
        if is_tier2(t):
            self.tier2.append({"lat": lat, "lon": lon, "tags": t})

    def node(self, n):
        if len(n.tags) and n.location.valid():
            self._station(n.tags, n.location.lat, n.location.lon)

    def way(self, w):
        tags = w.tags
        try:
            locs = [(nd.ref, nd.location.lat, nd.location.lon) for nd in w.nodes if nd.location.valid()]
        except osmium.InvalidLocationError:
            return
        if not locs:
            return
        if tags.get("railway") in RAIL_TYPES:
            for ref, lat, lon in locs:
                self.nodes[ref] = (round(lat, 6), round(lon, 6))
            self.ways.append({"nodes": [r for r, _, _ in locs], "tags": {k: tags[k] for k in WAY_TAGS if k in tags}})
        if len(tags):
            lat = sum(x[1] for x in locs) / len(locs)
            lon = sum(x[2] for x in locs) / len(locs)
            self._station(tags, lat, lon)


h = Handler()
h.apply_file(pbf, locations=True)
json.dump({"elements": h.tier1}, open(f"{out_dir}/osm.json", "w"), ensure_ascii=False)
json.dump({"elements": h.tier2}, open(f"{out_dir}/tier2.json", "w"), ensure_ascii=False)
json.dump({"nodes": h.nodes, "ways": h.ways}, open(f"{out_dir}/rail.json", "w"), ensure_ascii=False)
print(f"tier1 {len(h.tier1)}, tier2 {len(h.tier2)}, rail ways {len(h.ways)}, rail nodes {len(h.nodes)}")

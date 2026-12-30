import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import stationCoords from "../data/stationCoords.json";
import trackShapes from "../data/trackShapes.json";
import {
  computePhysicalRegistry,
  derivedPhysicalSegments,
  displayLineName,
  getPhysicalLineList,
  getSegmentColors,
  representativeColor,
} from "../utils/railData";
import { Chevron } from "./Lobby";

const UNRIDDEN_COLOR = "#636366";
// 공식 색도 없고 그 구간을 다니는 운행계통도 없는 국철 구간(경부선 대전~부산 등)은 앱 기본색이 거의
// 검정이라 안 탄 회색과 구분이 안 된다. 지도에서만 탄 구간을 이 색으로 칠한다(노선색과 잘 겹치지 않는 자홍색).
const NO_COLOR_RIDDEN = "#e3006d";
const listColor = (line) => {
  const c = representativeColor(line);
  return c === "#262626" ? NO_COLOR_RIDDEN : c;
};
const KOREA_BOUNDS = [
  [33.1, 124.6],
  [38.6, 131.0],
];

function haversineKm(a, b) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b[0] - a[0]);
  const dLng = toRad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/**
 * 물리 노선 하나를 지도용 조각으로 나눈다. 역 좌표는 scripts/build_station_coords.py가
 * OpenStreetMap에서 뽑은 것이고, 좌표가 없는 역(신호장 등 일부)은 건너뛰고 앞뒤 역을 바로 잇는다.
 * 건너뛴 사이의 구간이 전부 탄 구간일 때만 그 연결선을 탄 것으로 칠한다.
 * 반환: [{ ridden, points: [[lat,lng], ...] }] — 같은 상태가 이어지는 구간끼리 한 선으로 묶는다.
 */
// Google polyline(정밀도 5) 해독. scripts/build_track_shapes.py가 만든 선로 모양을 푼다.
function decodePolyline(str) {
  const pts = [];
  let i = 0;
  let lat = 0;
  let lng = 0;
  while (i < str.length) {
    for (const which of [0, 1]) {
      let shift = 0;
      let result = 0;
      let b;
      do {
        b = str.charCodeAt(i++) - 63;
        result |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20);
      const d = result & 1 ? ~(result >> 1) : result >> 1;
      if (which === 0) lat += d;
      else lng += d;
    }
    pts.push([lat / 1e5, lng / 1e5]);
  }
  return pts;
}

function pathKm(points) {
  let sum = 0;
  for (let i = 1; i < points.length; i++) sum += haversineKm(points[i - 1], points[i]);
  return sum;
}

/**
 * 물리 노선 하나를 지도용 조각으로 나눈다. 역과 역 사이는 OSM 선로망을 따라간 실제 선로 모양
 * (trackShapes.json)으로 그리고, 선로 모양을 못 찾은 구간과 좌표가 없는 역(신호장 등 일부)을 건너뛴
 * 구간만 직선으로 잇는다. 건너뛴 사이의 구간이 전부 탄 구간일 때만 그 연결선을 탄 것으로 칠한다.
 * 반환: [{ ridden, color, points, km }] — 상태와 색이 같은 구간이 이어지면 한 선으로 묶는다.
 */
function buildRuns(stations, coords, shapes, ridden, segColors) {
  const known = [];
  stations.forEach((s, i) => {
    if (coords[s]) known.push(i);
  });
  const runs = [];
  for (let k = 0; k < known.length - 1; k++) {
    const a = known[k];
    const b = known[k + 1];
    let isRidden = true;
    for (let i = a; i < b; i++) {
      if (!ridden.has(`${i}-${i + 1}`)) {
        isRidden = false;
        break;
      }
    }
    const shape = b === a + 1 && shapes && shapes[a] ? decodePolyline(shapes[a]) : null;
    const points = shape || [coords[stations[a]], coords[stations[b]]];
    const color = isRidden ? segColors[a] || NO_COLOR_RIDDEN : UNRIDDEN_COLOR;
    const km = pathKm(points);
    const last = runs[runs.length - 1];
    if (last && last.ridden === isRidden && last.color === color && last.endIdx === a) {
      last.points.push(...points.slice(1));
      last.endIdx = b;
      last.km += km;
    } else {
      runs.push({ ridden: isRidden, color, points, endIdx: b, km });
    }
  }
  return runs;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

// 축소했을 때 노선이 두껍게 뭉개져 겹치지 않도록 줌 레벨에 따라 선 굵기와 투명도를 조절한다.
function zoomStyles(zoom) {
  const t = clamp((zoom - 6.5) / 7, 0, 1);
  return {
    unridden: { weight: lerp(0.85, 2.1, t), opacity: lerp(0.55, 0.85, t) },
    halo: { weight: lerp(2.5, 7.4, t), opacity: lerp(0.85, 0.92, t) },
    ridden: { weight: lerp(1.7, 4.6, t), opacity: 1 },
  };
}

export default function RideMap({ trips, onSelectLine }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const styledLayersRef = useRef([]);
  const [showAll, setShowAll] = useState(true);
  // 팝업 버튼이 늘 최신 함수를 부르도록 ref로 들고 있는다(함수가 바뀔 때마다 선을 다시 그리지 않게)
  const selectRef = useRef(onSelectLine);
  selectRef.current = onSelectLine;

  const lineInfo = useMemo(() => {
    const registry = computePhysicalRegistry();
    return getPhysicalLineList().map((line) => {
      const stations = registry.get(line.id) || [];
      const ridden = derivedPhysicalSegments(stations, trips[line.id]);
      const runs = buildRuns(stations, stationCoords[line.id] || {}, trackShapes[line.id], ridden, getSegmentColors(line));
      const total = Math.max(0, stations.length - 1);
      return {
        line,
        runs,
        riddenSegments: ridden.size,
        totalSegments: total,
        riddenKm: runs.filter((r) => r.ridden).reduce((sum, r) => sum + r.km, 0),
      };
    });
  }, [trips]);

  const summary = useMemo(() => {
    const ridden = lineInfo.filter((l) => l.riddenSegments > 0);
    return {
      lines: ridden.length,
      km: Math.round(ridden.reduce((sum, l) => sum + l.riddenKm, 0)),
      ridden: [...ridden].sort((a, b) => b.riddenKm - a.riddenKm),
    };
  }, [lineInfo]);

  // 지도는 한 번만 만든다
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return undefined;
    const map = L.map(containerRef.current, {
      preferCanvas: true,
      zoomSnap: 0.5,
      minZoom: 6,
      maxBounds: [
        [30.5, 121.5],
        [41, 134],
      ],
    });
    map.fitBounds(KOREA_BOUNDS);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18,
      className: "rt-map-tile",
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> 기여자',
    }).addTo(map);
    const applyZoomStyles = () => {
      const styles = zoomStyles(map.getZoom());
      styledLayersRef.current.forEach(({ layer: poly, kind }) => {
        poly.setStyle(styles[kind]);
      });
    };
    map.on("zoomend", applyZoomStyles);
    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);
    return () => {
      map.off("zoomend", applyZoomStyles);
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
      styledLayersRef.current = [];
    };
  }, []);

  // 기록이나 보기 옵션이 바뀌면 선만 다시 그린다
  useEffect(() => {
    const layer = layerRef.current;
    const map = mapRef.current;
    if (!layer || !map) return;
    layer.clearLayers();
    const styled = [];
    const styles = zoomStyles(map.getZoom());
    const renderer = L.canvas({ padding: 0.5, tolerance: 8 });

    const popupFor = (info) => {
      const el = document.createElement("div");
      el.style.minWidth = "140px";
      const title = document.createElement("div");
      title.textContent = displayLineName(info.line);
      title.style.fontWeight = "600";
      title.style.fontSize = "15px";
      const meta = document.createElement("div");
      meta.textContent = `${info.riddenSegments}/${info.totalSegments} 구간`;
      meta.style.color = "#6e6e73";
      meta.style.fontSize = "13px";
      meta.style.margin = "2px 0 8px";
      const btn = document.createElement("button");
      btn.textContent = "노선 보기 ›";
      btn.style.color = "#0066cc";
      btn.style.fontSize = "14px";
      btn.onclick = () => selectRef.current(info.line.id);
      el.append(title, meta, btn);
      return el;
    };

    // 1) 안 탄 구간을 맨 아래에 깐다
    if (showAll) {
      lineInfo.forEach((info) => {
        info.runs
          .filter((r) => !r.ridden)
          .forEach((r) => {
            const poly = L.polyline(r.points, {
              color: UNRIDDEN_COLOR,
              ...styles.unridden,
              lineCap: "round",
              lineJoin: "round",
              renderer,
            })
              .bindPopup(() => popupFor(info))
              .addTo(layer);
            styled.push({ layer: poly, kind: "unridden" });
          });
      });
    }

    // 2) 탄 구간의 흰 테두리를 전부 먼저 깔고, 3) 색 선을 한꺼번에 위에 올린다.
    // 이렇게 나눠야 같은 운행계통으로 이어지는 인접 물리 노선 경계에서 뒤 노선의 흰 테두리가
    // 앞 노선의 색 선을 잘라먹어 끊겨 보이는 현상이 사라진다.
    const riddenRuns = [];
    lineInfo.forEach((info) => {
      info.runs
        .filter((r) => r.ridden)
        .forEach((r) => {
          riddenRuns.push({ info, run: r });
        });
    });

    riddenRuns.forEach(({ run }) => {
      const halo = L.polyline(run.points, {
        color: "#ffffff",
        ...styles.halo,
        lineCap: "round",
        lineJoin: "round",
        renderer,
        interactive: false,
      }).addTo(layer);
      styled.push({ layer: halo, kind: "halo" });
    });

    riddenRuns.forEach(({ info, run }) => {
      const poly = L.polyline(run.points, {
        color: run.color,
        ...styles.ridden,
        lineCap: "round",
        lineJoin: "round",
        renderer,
      })
        .bindPopup(() => popupFor(info))
        .addTo(layer);
      styled.push({ layer: poly, kind: "ridden" });
    });

    styledLayersRef.current = styled;
  }, [lineInfo, showAll]);

  const fitRidden = () => {
    const map = mapRef.current;
    if (!map) return;
    const pts = summary.ridden.flatMap((l) => l.runs.filter((r) => r.ridden).flatMap((r) => r.points));
    if (pts.length) map.fitBounds(pts, { padding: [24, 24], maxZoom: 12 });
    else map.fitBounds(KOREA_BOUNDS);
  };

  return (
    <main className="max-w-[980px] mx-auto px-4 sm:px-6 pt-10 sm:pt-14 pb-16">
      <h1 className="headline text-[34px] sm:text-[48px] leading-tight mb-2">지도</h1>
      <p className="text-[17px] text-sub leading-snug mb-6">
        {summary.lines > 0 ? (
          <>
            {summary.lines}개 노선, 선로 길이로 약 <span className="font-semibold text-ink tabular-nums">{summary.km.toLocaleString()}km</span>를 탔어요.
          </>
        ) : (
          "아직 기록된 구간이 없어요. 노선에서 구간을 기록하면 여기에 색으로 표시돼요."
        )}
      </p>

      <div className="flex items-center gap-2 flex-wrap mb-3">
        <button
          onClick={() => setShowAll((v) => !v)}
          className={`rounded-full px-4 py-1.5 text-[13px] font-medium border transition active:scale-[0.97] ${
            showAll
              ? "bg-ink text-white border-ink"
              : "bg-white text-ink border-black/[0.08] hover:border-black/[0.16] hover:bg-[#fafafc]"
          }`}
          aria-pressed={showAll}
        >
          안 탄 노선도 보기
        </button>
        <button
          onClick={fitRidden}
          className="rounded-full px-4 py-1.5 text-[13px] font-medium bg-white text-ink border border-black/[0.08] transition hover:border-black/[0.16] hover:bg-[#fafafc] active:scale-[0.97]"
        >
          탄 구간에 맞추기
        </button>
      </div>

      <div className="card overflow-hidden">
        <div ref={containerRef} className="h-[62vh] min-h-[360px] w-full" />
      </div>

      <div className="flex gap-x-4 gap-y-2 text-[12px] text-sub flex-wrap items-center px-1 mt-3.5 mb-10">
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-4 h-1 rounded-full bg-[#0052A4]" /> 1호선·도시철도 (각 노선색)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-4 h-1 rounded-full bg-[#204080]" /> KTX
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-4 h-1 rounded-full bg-[#5A2149]" /> 수서발 SRT
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-4 h-1 rounded-full bg-[#C30E2F]" /> ITX
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-4 h-1 rounded-full bg-[#5288F5]" /> 새마을호
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-4 h-1 rounded-full bg-[#E06040]" /> 무궁화호
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-4 h-1 rounded-full" style={{ backgroundColor: UNRIDDEN_COLOR }} /> 안 탄 구간
        </span>
        <span className="w-full text-[#86868b]">
          선을 누르면 노선 이름과 완주 구간이 나와요. 선로 모양은 OpenStreetMap 실제 선로를 따라 그렸어요.
        </span>
      </div>

      {summary.ridden.length > 0 && (
        <section>
          <h2 className="headline text-[28px] mb-4 px-1">탄 노선</h2>
          <div className="grouped">
            {summary.ridden.map((info) => (
              <button
                key={info.line.id}
                onClick={() => onSelectLine(info.line.id)}
                className="w-full text-left px-4 sm:px-5 py-3.5 flex items-center gap-3.5 transition hover:bg-[#fafafc] active:bg-[#f0f0f3]"
              >
                <span className="inline-block w-4 h-1.5 rounded-full shrink-0" style={{ backgroundColor: listColor(info.line) }} />
                <span className="flex-1 min-w-0 text-[17px] text-ink truncate">{displayLineName(info.line)}</span>
                <span className="text-[13px] text-sub tabular-nums shrink-0">
                  약 {Math.round(info.riddenKm).toLocaleString()}km · {info.riddenSegments}/{info.totalSegments}
                </span>
                <Chevron className="text-[#c7c7cc] ml-0.5" />
              </button>
            ))}
          </div>
        </section>
      )}

      <footer className="text-[12px] text-sub leading-relaxed mt-10 px-1">
        역 위치·선로 모양·바탕 지도는 OpenStreetMap(ODbL) 데이터예요. 바탕 지도는 인터넷에 연결돼 있을 때만 보여요.
      </footer>
    </main>
  );
}

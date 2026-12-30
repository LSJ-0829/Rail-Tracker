import networksData from '../data/networks.json';
import linesData from '../data/lines.json';

export const ALL_LINES = linesData;

export const SERVICE_NETWORKS = networksData
  .filter((n) => n.id !== 'physical')
  .map((net) => ({
    ...net,
    lines: ALL_LINES.filter((l) => l.networkId === net.id && l.kind === 'urban'),
  }));

// passengerAccessible: false인 노선(부전선·우암선 등 화물 전용)의 역은 어떤 화면에서도 탈 수
// 없으므로, 전체 역 방문율 분모에서도 빼야 한다. 안 그러면 신선대처럼 다른 노선에는 전혀 안 나오는
// 역이 영원히 "미방문"으로 남아 100% 완주가 불가능해진다.
export const ALL_STATION_NAMES = Array.from(
  new Set(linesData.filter((l) => l.passengerAccessible !== false).flatMap((l) => l.stations || []))
).sort();

const PASSENGER_PHYSICAL_LINE_IDS = new Set([
  'gyeongbu-gosok-full', 'honam-gosok-full', 'suseo-pyeongtaek-gosok-full',
  'pyeongtaek-gosok-link-full', 'geoncheon-link-full', 'daejeon-north-link-full', 'gangneung-triangle-full',
  'gyeonggang-gangneung-full',
  'gyeongbu-full', 'honam-full', 'jeolla-full', 'gyeongjeon-full', 'jungang-full',
  'donghae-full', 'janghang-full', 'chungbuk-full', 'yeongdong-full', 'taebaek-full',
  'jeongseon-full', 'gyeongbuk-full', 'jungbunaeryuk-full', 'gwangju-seon-full',
  'seohae-south-full'
]);

// 데이터베이스(lines.json)에서는 광역전철 운행계통과 물리 노선(국철)을 구별하려고
// '코레일 동해선'처럼 구분 이름을 두되, 화면에는 사용자에게 익숙한 '동해선'으로 표시한다.
const DISPLAY_LINE_NAME_OVERRIDES = {
  '코레일 동해선': '동해선',
};

export function displayLineName(lineOrName) {
  const name = typeof lineOrName === 'string' ? lineOrName : lineOrName?.name || '';
  return DISPLAY_LINE_NAME_OVERRIDES[name] || name;
}

// 역 이름 -> [{ lineId, lineName, stationIdx }] 목록. 위치(stationIdx)를 함께 저장해두는 이유는
// 여객 표시(hasPassenger)도 지역이 서로 다른 동명이역을 걸러내려면 그 역이 물리 노선 상 정확히
// 어디에 있는지를 알아야 지역(getStationRegions)을 계산할 수 있기 때문.
const PASSENGER_STATION_ENTRIES = {};
ALL_LINES.forEach((l) => {
  if (PASSENGER_PHYSICAL_LINE_IDS.has(l.id)) {
    // passengerStops: 도시철도와 선로를 공유하는 구간(1호선 경부·장항선, 경의중앙선, 부산 동해선
    // 광역전철 등)에서는 물리 노선의 전체 역 목록(stations)에 통근형 전용 역까지 다 들어있어서,
    // 그 목록을 그대로 쓰면 무궁화호 등이 서지 않는 역까지 "여객열차 정차"로 잘못 표시된다.
    // 그래서 이런 노선은 실제 여객열차가 정차하는 역만 골라낸 passengerStops를 대신 쓴다
    // (다른 순수 시외/고속 노선은 겹치는 도시철도가 없어 stations 전체가 곧 정차역이라 그대로 사용).
    // stationIdx는 반드시 stations(전체 목록) 기준 위치를 저장해야 한다 — getStationRegions가
    // regionBoundaries를 stations 배열 인덱스로 비교하므로, passengerStops(부분집합)에서의
    // 위치를 넣으면 지역 판정이 틀어진다.
    const fullStations = l.stations || [];
    (l.passengerStops || fullStations).forEach((st) => {
      if (!PASSENGER_STATION_ENTRIES[st]) {
        PASSENGER_STATION_ENTRIES[st] = [];
      }
      PASSENGER_STATION_ENTRIES[st].push({ lineId: l.id, lineName: displayLineName(l.name), stationIdx: fullStations.indexOf(st) });
    });
  }
});

// 이름만 같을 뿐 실제로는 다른 곳에 있는 역(동명이역)은 데이터 안에서 "판교(서천)"처럼 구분
// 표기해서 방문 기록·구간 기록이 서로 섞이지 않게 한다(위 주석 참고). 다만 사용자에게는 굳이
// 그 구분 표기를 보여줄 필요가 없으므로, 화면에 역 이름을 표시하는 모든 곳(역 마커 라벨,
// 구간 선택 드롭다운, 기록 목록 등)에서는 이 함수를 거쳐 원래 역명만 보여준다.
// 주의: "진부(오대산)"처럼 괄호가 실제 공식 역명의 일부인 경우도 있어서, 괄호를 무조건 잘라내는
// 정규식 대신 이 세션에서 실제로 구분 표기를 추가한 역만 명시적으로 나열한다.
const DISPLAY_NAME_OVERRIDES = {
  '판교(서천)': '판교',
  '상동(밀양)': '상동',
  '양원(봉화)': '양원',
  '가좌(인천)': '가좌',
  '양평(영등포)': '양평',
  '금호(영천)': '금호',
  '남포(보령)': '남포',
  // 2026-11 전수조사: 서로 다른 곳의 동명이역(수도권 역은 원래 이름 유지, 다른 지역에 지역명을 붙임)
  '가정(곡성)': '가정',
  '고촌(부산)': '고촌',
  '공항(광주)': '공항',
  '공항(부산)': '공항',
  '교대(대구)': '교대',
  '교대(부산)': '교대',
  '구암(대구)': '구암',
  '구암(대전)': '구암',
  '금곡(부산)': '금곡',
  '남산(대구)': '남산',
  '남산(부산)': '남산',
  '대곡(대구)': '대곡',
  '동백(부산)': '동백',
  '동천(대구)': '동천',
  '마산(김포)': '마산',
  '박물관(김해)': '박물관',
  '송정(부산)': '송정',
  '시청(대전)': '시청',
  '시청(부산)': '시청',
  '신기(대구)': '신기',
  '신기(삼척)': '신기',
  '신천(대구)': '신천',
  '신흥(대전)': '신흥',
  '양정(부산)': '양정',
  '용문(대전)': '용문',
  '용산(대구)': '용산',
  '운천(광주)': '운천',
  '월드컵경기장(대전)': '월드컵경기장',
  '종합운동장(부산)': '종합운동장',
  '좌천(기장)': '좌천',
  '좌천(동구)': '좌천',
  '죽전(대구)': '죽전',
  '중동(부산)': '중동',
  '중앙(부산)': '중앙',
  '중앙로(대구)': '중앙로',
  '중앙로(대전)': '중앙로',
  '증산(부산)': '증산',
  '화정(광주)': '화정',
  // 2026-12 전수조사: 같은 도시 내에서도 물리적으로 떨어져 환승 통로가 없는 동명이역 분리
  '가야(코레일)': '가야',
  '곡성(기차마을)': '곡성',
  '동래(동해선)': '동래',
  '범일(코레일)': '범일',
  '부산진(코레일)': '부산진',
  '부전(부산1호선)': '부전',
  '부전(코레일)': '부전',
  '송정(블루라인)': '송정',
  '신기(양산)': '신기',
  '신촌(경의선)': '신촌',
  '주례(코레일)': '주례',
  '화명(경부선)': '화명',
};

export function displayStationName(name) {
  return DISPLAY_NAME_OVERRIDES[name] || name;
}

export function hasOfficialColor(line) {
  return Boolean(line && line.color);
}

export function displayColor(line) {
  if (hasOfficialColor(line)) return line.color;
  return '#262626'; // Default dark neutral color for physical lines
}

export function getUnderlyingPhysicalIds(line) {
  if (!line) return [];
  if (line.kind === 'physical') return [line.id];
  if (line.physicalLineId) return [line.physicalLineId];
  if (line.physicalSegments && Array.isArray(line.physicalSegments)) {
    const ids = [];
    line.physicalSegments.forEach((s) => {
      if (s.physicalLineId) ids.push(s.physicalLineId);
      if (Array.isArray(s.parts)) {
        s.parts.forEach((p) => {
          if (p.physicalLineId) ids.push(p.physicalLineId);
        });
      }
    });
    return Array.from(new Set(ids));
  }
  // 용인 에버라인·인천 1/2호선·의정부경전철처럼 공유 선로가 없어 별도의 물리 노선 항목이 없는
  // 단독 운행계통은 자기 자신의 id를 물리 id로 취급한다. (빈 배열을 반환하면 splitTripBySegments가
  // 기록을 line.id로 저장하는 것과 어긋나서, 기록은 저장되는데 화면엔 영영 안 뜨는 버그가 있었다.)
  return [line.id];
}

export function getPhysicalStations(line) {
  if (!line) return [];
  if (line.kind === 'physical') return line.stations || [];
  return line.stations || [];
}

// 용인 에버라인·인천 1/2호선·대구/부산/대전/광주 도시철도처럼 다른 노선과 선로를 공유하지 않는
// 단독 운행계통은 별도의 물리 노선 항목이 없다(getUnderlyingPhysicalIds가 자기 자신 id를 물리 id로 씀).
// "노선으로 찾기"에서도 이런 노선을 볼 수 있어야 하고, 전체 완주율 집계에도 빠지면 안 되므로
// 물리 노선 목록에 함께 포함시킨다.
//
// 부전선·우암선처럼 여객 운행계통이 아예 없는(화물 전용) 물리 노선은 passengerAccessible: false로
// 표시해 데이터에는 남겨두되(다른 노선의 physicalSegments가 참조할 가능성, 향후 참고용) "노선으로
// 찾기"와 완주 통계에서는 제외한다. 사용자가 실제로 탈 수 없는 구간을 완주율 분모에 넣는 건 의미가
// 없기 때문.
export function getPhysicalLineList() {
  const physical = ALL_LINES.filter((l) => l.kind === 'physical' && l.passengerAccessible !== false);
  const standaloneUrban = ALL_LINES.filter(
    (l) => l.kind === 'urban' && !l.physicalLineId && !(l.physicalSegments && l.physicalSegments.length)
  );
  return [...physical, ...standaloneUrban];
}

// 배열 첫 역과 마지막 역 이름이 같으면 순환선으로 본다(서울 2호선처럼 순환 구간을 표현하려고
// 첫 역을 배열 끝에 한 번 더 등록해둔 경우).
export function isCircularStations(stations) {
  return Array.isArray(stations) && stations.length > 2 && stations[0] === stations[stations.length - 1];
}

export function edgeKey(a, b, oneWay = false) {
  if (oneWay) return `${a}>${b}`;
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

// from~to 트립 하나가 실제로 지나는 구간(인접 역 인덱스 쌍, i는 stations[i]↔stations[i+1] 구간을 뜻함)을
// 반환한다.
// - 순환선에서 출발역과 도착역이 같으면(같은 역 승·하차) 한 바퀴 전체 구간을 완주한 것으로 취급한다.
// - 단방향 순환선(oneWay: true)은 배열 순서(정해진 운행 방향)대로만 이동한다.
// - 양방향 순환선은 방향을 따로 입력하지 않으므로 더 짧은 쪽 구간을 탄 것으로 가정한다.
function getTripEdgeIndices(stations, from, to, oneWay = false) {
  const i1 = stations.indexOf(from);
  const i2 = stations.indexOf(to);
  if (i1 === -1 || i2 === -1) return [];

  const circular = isCircularStations(stations);
  const lastIdx = stations.length - 1;

  if (i1 === i2) {
    if (!circular) return [];
    const full = [];
    for (let i = 0; i < lastIdx; i++) full.push(i);
    return full;
  }

  if (circular && oneWay) {
    const path = [];
    if (i1 < i2) {
      for (let i = i1; i < i2; i++) path.push(i);
    } else {
      for (let i = i1; i < lastIdx; i++) path.push(i);
      for (let i = 0; i < i2; i++) path.push(i);
    }
    return path;
  }

  const lo = Math.min(i1, i2);
  const hi = Math.max(i1, i2);
  const forward = [];
  for (let i = lo; i < hi; i++) forward.push(i);

  if (!circular) return forward;

  const wrap = [];
  for (let i = hi; i < lastIdx; i++) wrap.push(i);
  for (let i = 0; i < lo; i++) wrap.push(i);

  return wrap.length < forward.length ? wrap : forward;
}

// 노선(서비스/물리 노선 모두)에서 실제로 탄 구간(인접 역 이름 쌍)의 집합을 구한다. 트립 하나하나를
// 독립적으로 구간화하고 그 이름 쌍만 모으므로("A~B 탔음", "C~D 탔음"인데 B와 C가 우연히 인접역이라고
// B~C 구간까지 탄 것으로 잘못 잡히는 일이 없다), 여러 물리 노선에 걸친 복합 서비스도 각 물리 노선
// 자체의 역 순서(순환·단방향 여부 포함) 기준으로 올바르게 해석된다.
// 또한 KTX·관광열차처럼 중간 물리 역을 무정차 통과하거나 비정차 분기점(예: 영등포→금천구청→광명)을
// 거치는 운행계통은 인접 정차역 사이를 구성하는 모든 물리 구간이 완주됐을 때 해당 구간을 탄 것으로 본다.
export function deriveRiddenEdges(line, trips) {
  const edges = new Set();
  const physicalIds = getUnderlyingPhysicalIds(line);
  const physMetaById = new Map();

  physicalIds.forEach((pid) => {
    // 해외 노선은 ALL_LINES에 없으므로, 자기 자신이 곧 물리 노선이면 넘겨받은 line을 그대로 쓴다
    const targetLine = pid === line.id ? line : ALL_LINES.find((l) => l.id === pid);
    const stations = getPhysicalStations(targetLine);
    const oneWay = Boolean(targetLine?.oneWay);
    const pidEdges = new Set();
    const list = trips[pid] || [];
    list.forEach((t) => {
      getTripEdgeIndices(stations, t.from, t.to, oneWay).forEach((i) => {
        const key = edgeKey(stations[i], stations[i + 1], oneWay);
        edges.add(key);
        pidEdges.add(key);
      });
    });
    physMetaById.set(pid, { stations, oneWay, pidEdges });
  });

  if (line && line.kind === 'urban' && (line.physicalLineId || (line.physicalSegments && line.physicalSegments.length))) {
    const stations = line.stations || [];
    const oneWay = Boolean(line.oneWay);
    for (let i = 0; i < stations.length - 1; i++) {
      const a = stations[i];
      const b = stations[i + 1];
      const key = edgeKey(a, b, oneWay);
      if (edges.has(key)) continue;
      const parts = splitTripBySegments(line, a, b);
      if (!parts.length) continue;
      const allCovered = parts.every((p) => {
        const meta = physMetaById.get(p.physicalLineId);
        if (!meta) return false;
        const idxs = getTripEdgeIndices(meta.stations, p.from, p.to, meta.oneWay);
        if (!idxs.length) return false;
        return idxs.every((idx) =>
          meta.pidEdges.has(edgeKey(meta.stations[idx], meta.stations[idx + 1], meta.oneWay))
        );
      });
      if (allCovered) edges.add(key);
    }
  }

  return edges;
}

export function isEdgeRidden(riddenEdges, stationA, stationB, oneWay = false) {
  return riddenEdges.has(edgeKey(stationA, stationB, oneWay));
}

// 트립 하나가 지나는 역 수(표시용, "N개 역 구간"). 순환선은 getTripEdgeIndices와 동일한 기준으로 센다.
export function getTripStationCount(stations, from, to, oneWay = false) {
  if (stations.indexOf(from) === -1 || stations.indexOf(to) === -1) return 0;
  const edges = getTripEdgeIndices(stations, from, to, oneWay);
  return edges.length + 1;
}

export function computeLineStats(line, visitedSet, trips) {
  const stations = getPhysicalStations(line);
  const uniqueStations = isCircularStations(stations) ? stations.slice(0, -1) : stations;
  const totalStations = uniqueStations.length;
  const visitedStations = uniqueStations.filter((s) => visitedSet.has(s)).length;
  const totalSegments = Math.max(0, stations.length - 1);
  const oneWay = Boolean(line?.oneWay);
  const riddenEdges = deriveRiddenEdges(line, trips);
  let riddenSegments = 0;
  for (let i = 0; i < stations.length - 1; i++) {
    if (isEdgeRidden(riddenEdges, stations[i], stations[i + 1], oneWay)) {
      riddenSegments++;
    }
  }
  return { totalStations, visitedStations, totalSegments, riddenSegments };
}

export function computePhysicalLineStats(trips) {
  const physicalLines = getPhysicalLineList();
  return physicalLines.map((l) => {
    const totalSegments = Math.max(0, (l.stations || []).length - 1);
    const covered = derivedPhysicalSegments(l.stations || [], trips[l.id] || [], Boolean(l.oneWay));
    const riddenSegments = covered.size;
    const pct = totalSegments ? Math.round((riddenSegments / totalSegments) * 100) : 0;
    return {
      ...l,
      totalSegments,
      riddenSegments,
      pct,
    };
  });
}

// 서울 2호선(seoul2-full)처럼 순환선이라 배열 처음·끝에 같은 역 이름(시청)이 두 번 나오는 노선도
// getTripEdgeIndices가 정방향/반대편(배열 경계를 넘는 쪽) 중 더 짧은 구간을 골라주므로 정확히 처리된다.
export function derivedPhysicalSegments(stations, tripList, oneWay = false) {
  const covered = new Set();
  if (!tripList || !Array.isArray(tripList)) return covered;
  tripList.forEach((t) => {
    getTripEdgeIndices(stations, t.from, t.to, oneWay).forEach((i) => {
      covered.add(`${i}-${i + 1}`);
    });
  });
  return covered;
}

export function computePhysicalRegistry() {
  const map = new Map();
  getPhysicalLineList().forEach((l) => {
    map.set(l.id, l.stations || []);
  });
  return map;
}

// 노선의 각 구간(stations[i]↔stations[i+1])을 칠할 운행계통 색. 국철(공식 색이 없는 물리 노선)은
// 그 선로 위를 실제로 다니는 도시철도·광역전철 운행계통(이 물리 노선을 physicalLineId/physicalSegments로
// 쓰는 운행계통) 중 두 역에 연달아 서는 것이 있으면 그 상징색을 쓴다(예: 경부선 서울역~천안 -> 1호선 색,
// 동해선 부전~태화강 -> 동해선 운행계통 색). 예전 기준(양 끝 역을 둘 다 지나는 아무 노선)은 다른 선로의
// 노선까지 잡아서, 경부선 대구~동대구가 대구 도시철도 1호선 색으로 칠해지는 식의 오류가 있었다.
// 그런 운행계통이 없는 구간은 null. 공식 색이 있는 노선은 모든 구간이 자기 색이다.
const MAINLINE_SERVICE_NETWORK_IDS = new Set(['ktx', 'itx', 'saemaeul', 'mugunghwa']);

function serviceColorPriority(line) {
  if (!MAINLINE_SERVICE_NETWORK_IDS.has(line.networkId)) return 0; // 도시철도·광역전철 최우선
  if (line.networkId === 'ktx') return line.id.startsWith('ktx-suseo-') ? 11 : 10; // KTX 남청 > 수서발 SRT
  if (line.networkId === 'itx') return 20; // ITX 빨강 (청춘은 초록)
  if (line.networkId === 'saemaeul') return 25; // 새마을호 청색
  if (line.networkId === 'mugunghwa') return 30; // 무궁화 다홍
  return 40;
}

const servicesByPhysical = new Map();
ALL_LINES.forEach((l) => {
  // 관광열차(S-train·바다열차 등)는 운행계통 상징색이 아니라서 제외한다
  if (l.kind !== 'urban' || l.networkId === 'tourist' || !hasOfficialColor(l)) return;
  if (!l.physicalLineId && !(l.physicalSegments && l.physicalSegments.length)) return;
  getUnderlyingPhysicalIds(l).forEach((pid) => {
    if (!servicesByPhysical.has(pid)) servicesByPhysical.set(pid, []);
    servicesByPhysical.get(pid).push(l);
  });
});
// 도시철도·광역전철 > KTX·SRT > ITX·새마을호 > 무궁화호 순으로 매칭되도록 정렬한다
servicesByPhysical.forEach((list) => {
  list.sort((a, b) => serviceColorPriority(a) - serviceColorPriority(b));
});

function stopsConsecutively(stations, a, b) {
  for (let i = 0; i < stations.length - 1; i++) {
    if ((stations[i] === a && stations[i + 1] === b) || (stations[i] === b && stations[i + 1] === a)) return true;
  }
  return false;
}

// KTX·ITX·새마을·무궁화호처럼 중간 일반역을 무정차 통과하는 간선 운행계통이 특정 물리 노선에서
// 실제로 지나는 구간 인덱스(stations[i]↔stations[i+1]) 집합을 구해 캐싱한다.
const servicePhysicalSegmentsCache = new Map();
function getServicePhysicalSegmentSet(serviceLine, physicalLineId, physicalStations, oneWay = false) {
  const cacheKey = `${serviceLine.id}::${physicalLineId}`;
  if (servicePhysicalSegmentsCache.has(cacheKey)) return servicePhysicalSegmentsCache.get(cacheKey);
  const covered = new Set();
  const stns = serviceLine.stations || [];
  if (stns.length >= 2) {
    const parts = splitTripBySegments(serviceLine, stns[0], stns[stns.length - 1]);
    parts.forEach((p) => {
      if (p.physicalLineId !== physicalLineId) return;
      getTripEdgeIndices(physicalStations, p.from, p.to, oneWay).forEach((idx) => covered.add(idx));
    });
  }
  servicePhysicalSegmentsCache.set(cacheKey, covered);
  return covered;
}

const segmentColorsCache = new Map();
export function getSegmentColors(line) {
  const stations = getPhysicalStations(line);
  const n = Math.max(0, stations.length - 1);
  if (hasOfficialColor(line)) return Array(n).fill(line.color);
  if (line && segmentColorsCache.has(line.id)) return segmentColorsCache.get(line.id);
  const services = (line.kind === 'physical' && servicesByPhysical.get(line.id)) || [];
  const oneWay = Boolean(line?.oneWay);
  const out = [];
  for (let i = 0; i < n; i++) {
    const svc = services.find((l) =>
      getServicePhysicalSegmentSet(l, line.id, stations, oneWay).has(i)
    );
    out.push(svc ? svc.color : null);
  }
  if (line && line.id) segmentColorsCache.set(line.id, out);
  return out;
}

// 목록의 노선 색 표시(동그라미/네모, 진행 막대)에 쓸 대표 색. 공식 색이 있으면 그 색, 없으면 구간의
// 절반 이상을 한 운행계통이 맡을 때 그 운행계통 색(예: 경인선 -> 1호선 색), 그것도 아니면 기본 짙은 회색.
const representativeColorCache = new Map();
export function representativeColor(line) {
  if (!line) return '#262626';
  if (hasOfficialColor(line)) return line.color;
  if (line.kind !== 'physical') return displayColor(line);
  if (representativeColorCache.has(line.id)) return representativeColorCache.get(line.id);
  const colors = getSegmentColors(line);
  const counts = new Map();
  colors.forEach((c) => c && counts.set(c, (counts.get(c) || 0) + 1));
  let best = null;
  counts.forEach((cnt, c) => {
    if (!best || cnt > best[1]) best = [c, cnt];
  });
  const color = best && colors.length && best[1] * 2 >= colors.length ? best[0] : displayColor(line);
  representativeColorCache.set(line.id, color);
  return color;
}

export function getStationStyles(line, transferInfo) {
  const stations = getPhysicalStations(line);
  const lineHasColor = hasOfficialColor(line);
  const lineCol = displayColor(line);
  const info = transferInfo || getTransferInfo(line);

  return stations.map((st) => {
    if (lineHasColor) {
      return { station: st, colored: true, color: lineCol };
    }
    // getTransferInfo와 동일한 지역/동명이역 필터를 통과한 목록에서 대표 노선 색을 가져온다.
    // (예전에는 필터 없이 이름만으로 아무 도시철도 노선이나 매칭해서, 경부선 "상동"역이
    // 부천 7호선 "상동"역과 이름이 겹친다는 이유만으로 올리브색으로 잘못 칠해지던 버그가 있었다.)
    const urbanAtStation = (info[st] && info[st].urban) || [];
    const colored = urbanAtStation.length > 0;
    const color = colored ? urbanAtStation[0].color : '#262626';
    return { station: st, colored, color };
  });
}

export function getTransferInfo(currentLine) {
  if (!currentLine || !currentLine.stations) return {};

  // family 기반 중복 제거는 "같은 운행계통의 하위 지선"을 걸러내기 위한 것이라 urban 노선끼리
  // 비교할 때만 의미가 있다. 물리 노선(수인선(남부), 분당선, 경의선 등)은 이름이 우연히 같은 접두어로
  // 시작한다는 이유만으로 자기 자신과 대응하는 도시철도 노선이 통째로 걸러지면 안 된다.
  // (예: 수인선(남부) 물리 노선에서 수원역을 볼 때 "수인·분당선"이 family가 같다는 이유로 사라지던 버그)
  const currentFamily = currentLine.kind === 'urban' ? getLineFamily(currentLine) : '';
  const transferMap = {};
  // 고속·일반 간선열차(KTX·SRT·ITX·새마을·무궁화)는 전철 환승 배지가 아니라 여객열차 다이아몬드로 표시되므로 urban 환승 목록에서 제외한다
  const urbanLines = ALL_LINES.filter((l) => l.kind === 'urban' && !MAINLINE_SERVICE_NETWORK_IDS.has(l.networkId));

  currentLine.stations.forEach((st, stIdx) => {
    const connectedUrban = [];

    urbanLines.forEach((l) => {
      if (l.id === currentLine.id) return;
      if (!l.stations.includes(st)) return;

      const otherFamily = getLineFamily(l);

      // Check explicit branch junction exceptions (성수, 신도림, 강동, 구로, 병점, 금천구청, 가좌)
      let isBranchJunction = false;
      if (st === '성수' && ('s2' === currentLine.id || 's2' === l.id) && ('s2b1' === currentLine.id || 's2b1' === l.id)) {
        isBranchJunction = true;
      } else if (st === '신도림' && ('s2' === currentLine.id || 's2' === l.id) && ('s2b2' === currentLine.id || 's2b2' === l.id)) {
        isBranchJunction = true;
      } else if (st === '강동' && ('s5-hanam' === currentLine.id || 's5-hanam' === l.id) && ('s5-macheon' === currentLine.id || 's5-macheon' === l.id)) {
        isBranchJunction = true;
      } else if (st === '병점' && ('s1-seodongtan' === currentLine.id || 's1-seodongtan' === l.id)) {
        isBranchJunction = true;
      } else if (st === '구로' && ('s1-gyeongbu' === currentLine.id || 's1-gyeongbu' === l.id) && ('s1-gyeongin' === currentLine.id || 's1-gyeongin' === l.id)) {
        isBranchJunction = true;
      } else if (st === '금천구청' && ('gwangmyeong-shuttle' === currentLine.id || 'gwangmyeong-shuttle' === l.id)) {
        isBranchJunction = true;
      } else if (st === '가좌' && ('gj' === currentLine.id || 'gj' === l.id) && ('gyeongui-seoul' === currentLine.id || 'gyeongui-seoul' === l.id)) {
        isBranchJunction = true;
      }

      // If same line family and NOT a branch junction, skip (deduplicate sub-branches)
      if (currentFamily && otherFamily && currentFamily === otherFamily && !isBranchJunction) {
        return;
      }

      // Regional scoping: 완전히 다른 지역에 있는 동명이역(예: 경부선 "용산" vs 대구 도시철도 "용산")이
      // 이름만 같다는 이유로 환승역 취급되는 걸 막는다.
      // 도시철도 노선은 networkId 하나로 지역이 고정되지만, 물리 노선(경부선 등)은 여러 지역을 관통하므로
      // regions 배열 전체가 아니라 해당 역 위치(regionBoundaries)를 기준으로 그 역이 실제로 속한 지역만 사용한다.
      const currentRegions = getStationRegions(currentLine, stIdx);
      const otherRegions = getStationRegions(l, l.stations.indexOf(st));
      if (currentRegions.length > 0 && otherRegions.length > 0 && !currentRegions.some((r) => otherRegions.includes(r))) {
        return;
      }

      connectedUrban.push({ line: l, isBranchJunction });
    });

    // 같은 운행계통(예: 경의중앙선 본선 gj / 경의선 gyeongui-seoul)이 겹치는 구간에서 서로 다른
    // 노선처럼 중복 표시되는 것을 막는다. 실제로 갈라지는 분기점(가좌 등)은 위에서 이미
    // isBranchJunction으로 표시해뒀으니 여기서는 건드리지 않고, 대표 노선만 남긴다.
    const familyGroups = new Map();
    connectedUrban.forEach((item) => {
      if (item.isBranchJunction) return;
      const fam = getLineFamily(item.line);
      const repId = FAMILY_REPRESENTATIVES[fam];
      if (!repId) return;
      if (!familyGroups.has(fam)) familyGroups.set(fam, []);
      familyGroups.get(fam).push(item);
    });
    familyGroups.forEach((items, fam) => {
      if (items.length <= 1) return;
      const repId = FAMILY_REPRESENTATIVES[fam];
      items.forEach((item) => {
        if (item.line.id === repId) return;
        const idx = connectedUrban.indexOf(item);
        if (idx !== -1) connectedUrban.splice(idx, 1);
      });
    });

    const uniqueUrban = [];
    const seenNames = new Set();

    connectedUrban.forEach(({ line: l, isBranchJunction }) => {
      const cleanName = simplifyLineName(l.name, currentLine.id, l.id, isBranchJunction);
      if (!seenNames.has(cleanName)) {
        seenNames.add(cleanName);
        uniqueUrban.push({
          id: l.id,
          name: cleanName,
          color: displayColor(l),
          fullName: l.name,
        });
      }
    });

    // 여객열차 정차 표시는 "운행계통으로 찾기"(도시철도 kind: 'urban')에서만 보여준다.
    // "노선으로 찾기"(kind: 'physical', 경부선 등 물리 노선 그 자체)와 간선열차(KTX·ITX·새마을·무궁화)는
    // 그 자체가 여객열차이므로 중복 표시하지 않는다.
    const currentStRegions = getStationRegions(currentLine, stIdx);
    const passengerEntries =
      currentLine.kind === 'physical' || MAINLINE_SERVICE_NETWORK_IDS.has(currentLine.networkId)
        ? []
        : (PASSENGER_STATION_ENTRIES[st] || []).filter((p) => {
            if (p.lineId === currentLine.id) return true;
            const otherLine = ALL_LINES.find((x) => x.id === p.lineId);
            const otherRegions = getStationRegions(otherLine, p.stationIdx);
            if (currentStRegions.length > 0 && otherRegions.length > 0 && !currentStRegions.some((r) => otherRegions.includes(r))) {
              return false;
            }
            return true;
          });
    const hasPassenger = passengerEntries.length > 0;
    const passengerLines = hasPassenger
      ? Array.from(new Set(passengerEntries.map((p) => p.lineName))).sort()
      : [];

    if (uniqueUrban.length > 0 || hasPassenger) {
      transferMap[st] = {
        urban: uniqueUrban,
        hasPassenger,
        passengerLines,
      };
    }
  });

  return transferMap;
}

// 같은 운행계통으로 묶이는 family 중, 환승역 표시에서 대표로 남길 노선.
// (예: 경의중앙선 본선 gj / 경의선 gyeongui-seoul은 같은 계통이므로 gj만 대표로 남긴다.
// 실제로 갈라지는 분기점은 isBranchJunction으로 별도 처리되므로 이 목록과 무관하게 둘 다 보인다.)
const FAMILY_REPRESENTATIVES = {
  '경의중앙선': 'gj',
};

// 이름만 우연히 같을 뿐 실제로는 다른 위치에 있는 역 쌍(순수 동명이역)은 예전에는 예외 목록으로
// 걸러냈지만, 그 방식은 "환승 배지"만 가려줄 뿐 방문 기록(visited)이나 구간 기록(trips)처럼
// 역 이름을 그대로 키로 쓰는 다른 모든 곳까지는 못 막아서 예를 들어 신분당선 판교(성남)를
// 방문 체크하면 장항선 판교(서천)도 같이 방문 처리되는 문제가 있었다. 지금은 데이터
// 자체에서 "판교(서천)"처럼 두 역을 아예 다른 문자열로 구분해 저장해 근본적으로 막는다
// (아래 DISPLAY_NAME_OVERRIDES가 화면에는 원래 역명만 보이도록 해준다).

// 물리 노선(경부선 등)이 여러 지역을 관통할 때, 해당 역이 실제로 속한 지역만 반환한다.
// regionBoundaries가 없으면(단일 지역 노선 등) 기존처럼 regions 배열 전체를 반환한다.
function getStationRegions(line, stationIdx) {
  if (!line) return [];
  if (line.kind === 'physical') {
    if (line.regionBoundaries && line.regionBoundaries.length > 0 && stationIdx !== -1) {
      const stations = line.stations || [];
      for (const b of line.regionBoundaries) {
        const boundaryIdx = stations.indexOf(b.upTo);
        if (boundaryIdx === -1 || stationIdx <= boundaryIdx) return [b.region];
      }
      return [line.regionBoundaries[line.regionBoundaries.length - 1].region];
    }
    return line.regions || [];
  }
  if (MAINLINE_SERVICE_NETWORK_IDS.has(line.networkId) || line.networkId === 'tourist') return [];
  return line.networkId ? [line.networkId] : [];
}

function getLineFamily(line) {
  if (!line || !line.name) return '';
  if (line.name.startsWith('1호선')) return '1호선';
  if (line.name.startsWith('2호선')) return '2호선';
  if (line.name.startsWith('3호선')) return '3호선';
  if (line.name.startsWith('4호선')) return '4호선';
  if (line.name.startsWith('5호선')) return '5호선';
  if (line.name.startsWith('6호선')) return '6호선';
  if (line.name.startsWith('7호선')) return '7호선';
  if (line.name.startsWith('8호선')) return '8호선';
  if (line.name.startsWith('9호선')) return '9호선';
  if (line.name.startsWith('수인') || line.name.startsWith('분당')) return '수인분당선';
  if (line.name.startsWith('경의')) return '경의중앙선';
  return line.name;
}

function simplifyLineName(name, currentLineId, targetLineId, isBranchJunction) {
  const disp = displayLineName(name);
  if (isBranchJunction) {
    if (targetLineId === 's2b1') return '2호선 성수지선';
    if (targetLineId === 's2b2') return '2호선 신정지선';
    if (targetLineId === 's5-macheon') return '5호선 마천지선';
    if (targetLineId === 's1-seodongtan') return '1호선 서동탄행';
    if (targetLineId === 'gwangmyeong-shuttle') return '1호선 광명셔틀';
  }

  if (disp.startsWith('1호선')) return '1호선';
  if (disp.startsWith('2호선')) return '2호선';
  if (disp.startsWith('3호선')) return '3호선';
  if (disp.startsWith('4호선')) return '4호선';
  if (disp.startsWith('5호선')) return '5호선';
  if (disp.startsWith('6호선')) return '6호선';
  if (disp.startsWith('7호선')) return '7호선';
  if (disp.startsWith('8호선')) return '8호선';
  if (disp.startsWith('9호선')) return '9호선';
  return disp;
}

export function splitTripBySegments(line, from, to) {
  const underlyingIds = getUnderlyingPhysicalIds(line);
  if (underlyingIds.length <= 1 && !(line?.physicalSegments && line.physicalSegments.some((s) => s.parts))) {
    return [{ physicalLineId: underlyingIds[0] || line.id, from, to }];
  }

  const stations = line.stations || [];
  const idxFrom = stations.indexOf(from);
  const idxTo = stations.indexOf(to);

  // 역을 못 찾으면(데이터 문제 등) 예전처럼 안전하게 첫 물리 노선에 통째로 저장
  if (idxFrom === -1 || idxTo === -1) {
    return [{ physicalLineId: underlyingIds[0] || line.id, from, to }];
  }

  // 실제로 탄 방향: from이 to보다 노선상 앞이면 정방향, 아니면 역방향
  const forward = idxFrom <= idxTo;
  const lowIdx = Math.min(idxFrom, idxTo);
  const highIdx = Math.max(idxFrom, idxTo);

  // physicalSegments의 upTo 역을 기준으로 각 물리 노선이 담당하는 역 인덱스 범위를 계산.
  // 경계역은 앞 구간의 끝이자 다음 구간의 시작으로 공유된다 (예: 4호선 불암산 = 진접선 끝 = 서울4호선 시작).
  // KTX처럼 무정차 분기점(예: 영등포→금천구청→광명)을 거치는 구간은 parts 배열로 세분화해 저장한다.
  let segStart = 0;
  const ranges = (line.physicalSegments || []).map((seg) => {
    const endIdx = stations.indexOf(seg.upTo);
    const range = {
      physicalLineId: seg.physicalLineId,
      parts: Array.isArray(seg.parts) ? seg.parts : null,
      start: segStart,
      end: endIdx === -1 ? stations.length - 1 : endIdx,
    };
    segStart = range.end;
    return range;
  });

  const forwardParts = [];
  ranges.forEach(({ physicalLineId, parts, start, end }) => {
    const subStart = Math.max(start, lowIdx);
    const subEnd = Math.min(end, highIdx);
    if (subStart >= subEnd) return; // 경계역만 스쳐 지나갈 뿐, 이 물리 노선은 실제로 타지 않음
    if (parts) {
      parts.forEach((p) => {
        forwardParts.push({ physicalLineId: p.physicalLineId, from: p.from, to: p.to });
      });
    } else {
      forwardParts.push({
        physicalLineId,
        from: stations[subStart],
        to: stations[subEnd],
      });
    }
  });

  // 같은 물리 노선이 연달아 이어지면 하나의 구간으로 합친다(예: 서울역→영등포 + 영등포→금천구청 = 서울역→금천구청)
  const merged = [];
  forwardParts.forEach((p) => {
    const last = merged[merged.length - 1];
    if (last && last.physicalLineId === p.physicalLineId && last.to === p.from) {
      last.to = p.to;
    } else {
      merged.push({ ...p });
    }
  });

  if (!merged.length) {
    return [{ physicalLineId: underlyingIds[0] || line.id, from, to }];
  }

  if (forward) return merged;
  return merged.reverse().map((p) => ({ physicalLineId: p.physicalLineId, from: p.to, to: p.from }));
}

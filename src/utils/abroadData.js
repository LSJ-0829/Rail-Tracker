import countriesData from "../data/abroadRail.json";
import { deriveRiddenEdges, isEdgeRidden, displayColor, edgeKey, isCircularStations } from "./railData";

// 데이터 구조: 나라 > companies(회사) > lines(노선) > stations(역 순서)

// 공백·대소문자 차이는 무시하고 비교한다 (손으로 적은 기록도 맞춰 주기 위해)
const norm = (s) => (s || "").replace(/\s+/g, "").toLowerCase();
const isNamed = (item, name) => [item.name, ...(item.aliases || [])].some((n) => norm(n) === norm(name));

// 노선 id는 전체에서 겹치지 않게 "나라/회사/노선"으로 만들고, 국내 화면 부품이 쓰는 모양(kind)을 맞춘다
const CATALOG = countriesData.map((country) => ({
  ...country,
  companies: country.companies.map((company) => ({
    ...company,
    id: `${country.id}/${company.id}`,
    lines: company.lines.map((line) => ({ ...line, id: `${country.id}/${company.id}/${line.id}`, kind: "urban" })),
  })),
}));

export const isSameCountry = (country) => (name) => isNamed(country, name);

/** 방문 역 키. 회사가 다르면 이름이 같아도 다른 역으로 본다. */
export const stationKey = (company, station) => `${company.id}|${station}`;

// "올드타운 (Old Town)"처럼 한국어·원문 병기 역명은 전체 문자열뿐 아니라
// 괄호 앞(한국어)이나 괄호 안(원문)만 적은 기존/수동 기록도 맞춰 준다.
function isStationNamed(station, query) {
  const q = norm(query);
  if (!q) return false;
  if (norm(station) === q) return true;
  const m = station.match(/^(.+?)\s*\(([^)]+)\)$/);
  return Boolean(m && (norm(m[1]) === q || norm(m[2]) === q));
}

// 기록이 등록된 어느 회사·노선·역인지 찾는다. 없으면 null.
// 회사를 적지 않은 기록은 노선 이름이 한 회사에만 있을 때만 인정한다("본선"처럼 겹치는 이름이 있어서).
function resolveRide(country, ride) {
  const companies = norm(ride.company) ? country.companies.filter((c) => isNamed(c, ride.company)) : country.companies;
  const lines = companies.flatMap((c) => c.lines.filter((l) => isNamed(l, ride.line)));
  if (lines.length !== 1) return null;
  const from = lines[0].stations.find((s) => isStationNamed(s, ride.from));
  const to = lines[0].stations.find((s) => isStationNamed(s, ride.to));
  const ok = from && to && (from !== to || isCircularStations(lines[0].stations));
  return ok ? { ...ride, from, to, lineId: lines[0].id } : null;
}

const linePairs = (line) => line.stations.slice(1).map((s, i) => [line.stations[i], s]);

/**
 * 화면에 쓸 나라 목록. 등록된 나라 + 기록에만 있는 나라.
 * 나라마다 rides(노선에 연결된 기록)와 unmatched(아직 노선이 없는 기록), 나라·회사별 done/total 구간 수를 붙인다.
 * trips는 국내의 trips와 같은 모양({ 노선 id: [{from, to}] })이라 computeLineStats 등을 그대로 쓸 수 있다.
 * 같은 회사 안에서 선로를 함께 쓰는 노선(블루·그린 등)은 이웃한 두 역이 같으므로 탄 구간이 서로 채워진다.
 */
export function buildAbroad(records) {
  const extra = records
    .filter((r) => !CATALOG.some((c) => isNamed(c, r.name)))
    .map((r) => ({ id: `record:${r.id}`, name: r.name, companies: [] }));
  const trips = {};

  const countries = [...CATALOG, ...extra].map((country) => {
    const mine = records.filter((r) => isNamed(country, r.name));
    const rides = [];
    const unmatched = [];
    mine
      .flatMap((r) => r.rides || [])
      .forEach((ride) => {
        const found = resolveRide(country, ride);
        if (found) rides.push(found);
        else unmatched.push(ride);
      });

    const companies = country.companies.map((company) => {
      const ridden = new Set();
      company.lines.forEach((line) => {
        const own = rides.filter((r) => r.lineId === line.id);
        deriveRiddenEdges(line, { [line.id]: own }).forEach((e) => ridden.add(e));
      });
      const all = new Set();
      company.lines.forEach((line) => {
        const oneWay = Boolean(line.oneWay);
        linePairs(line).forEach(([a, b]) => all.add(edgeKey(a, b, oneWay)));
        trips[line.id] = linePairs(line)
          .filter(([a, b]) => isEdgeRidden(ridden, a, b, oneWay))
          .map(([from, to]) => ({ from, to }));
      });
      return { ...company, done: ridden.size, total: all.size };
    });

    const sum = (key) => companies.reduce((n, c) => n + c[key], 0);
    const notes = mine.map((r) => r.note).filter(Boolean);
    return { ...country, companies, rides, unmatched, note: notes.join(" · "), done: sum("done"), total: sum("total") };
  });

  return { countries, trips };
}

/** 이 노선 화면에 보일 기록: 이 노선의 기록 + 선로를 함께 쓰는 같은 회사 노선의 기록 */
export function ridesForLine(line, company, rides) {
  return rides.flatMap((ride) => {
    const rideLine = company.lines.find((l) => l.id === ride.lineId);
    if (!rideLine) return [];
    const edges = deriveRiddenEdges(rideLine, { [rideLine.id]: [ride] });
    const oneWay = Boolean(line.oneWay);
    if (rideLine.id !== line.id && !linePairs(line).some(([a, b]) => isEdgeRidden(edges, a, b, oneWay))) return [];
    return [{ ...ride, _pidName: rideLine.name, _pidStations: rideLine.stations, _pidOneWay: Boolean(rideLine.oneWay) }];
  });
}

export function sharingLines(line, company) {
  const oneWay = Boolean(line.oneWay);
  const mine = new Set(linePairs(line).map(([a, b]) => edgeKey(a, b, oneWay)));
  return company.lines.filter(
    (l) => l.id !== line.id && linePairs(l).some(([a, b]) => mine.has(edgeKey(a, b, Boolean(l.oneWay))))
  );
}

/** 같은 회사의 다른 노선과 만나는 역. 국내 getTransferInfo와 같은 모양. */
export function abroadTransferInfo(line, company) {
  const info = {};
  line.stations.forEach((st) => {
    const urban = company.lines
      .filter((l) => l.id !== line.id && l.stations.includes(st))
      .map((l) => ({ id: l.id, name: l.name, color: displayColor(l) }));
    if (urban.length) info[st] = { urban, hasPassenger: false, passengerLines: [] };
  });
  return info;
}

import countries from "../data/abroadRail.json";

// 데이터 구조: 나라 > companies(회사) > lines(노선) > stations(역 순서)

// 공백·대소문자 차이는 무시하고 비교한다 (손으로 적은 기록도 맞춰 주기 위해)
const norm = (s) => (s || "").replace(/\s+/g, "").toLowerCase();
const isNamed = (item, name) => [item.name, ...(item.aliases || [])].some((n) => norm(n) === norm(name));

export function companiesForCountry(countryName) {
  return countries.find((c) => isNamed(c, countryName))?.companies || [];
}

/**
 * 기록이 등록된 어느 회사·노선인지 찾는다. 없으면 null.
 * 회사를 적지 않은 기록은 노선 이름이 한 회사에만 있을 때만 인정한다
 * (회사마다 "본선"처럼 같은 이름의 노선이 있을 수 있어서).
 */
export function resolveRide(countryName, ride) {
  const companies = companiesForCountry(countryName);
  const candidates = norm(ride.company) ? companies.filter((c) => isNamed(c, ride.company)) : companies;
  const matches = candidates.flatMap((company) =>
    company.lines.filter((line) => isNamed(line, ride.line)).map((line) => ({ company, line }))
  );
  return matches.length === 1 ? matches[0] : null;
}

/** 화면에 보일 "회사 노선" 이름 */
export function rideLineLabel(countryName, ride) {
  const found = resolveRide(countryName, ride);
  const company = found ? found.company.name : (ride.company || "").trim();
  const line = found ? found.line.name : (ride.line || "").trim();
  return [company, line].filter(Boolean).join(" ");
}

// 이웃한 두 역 사이 한 칸. 방향과 노선에 상관없이 같은 키라서,
// 같은 회사 안에서 선로를 함께 쓰는 노선(블루·그린 등)끼리 탄 구간이 공유된다.
const segmentKey = (a, b) => [norm(a), norm(b)].sort().join("|");

function lineSegments(line) {
  return line.stations.slice(1).map((s, i) => segmentKey(line.stations[i], s));
}

/** 회사마다 노선별 { done, total, percent }를 붙여 돌려준다. 역이 아니라 구간 단위로 센다. */
export function computeAbroadProgress(countryName, rides) {
  const resolved = rides.map((ride) => ({ ride, found: resolveRide(countryName, ride) }));
  return companiesForCountry(countryName).map((company) => {
    const ridden = new Set();
    resolved.forEach(({ ride, found }) => {
      if (found?.company !== company) return;
      const from = found.line.stations.findIndex((s) => norm(s) === norm(ride.from));
      const to = found.line.stations.findIndex((s) => norm(s) === norm(ride.to));
      if (from < 0 || to < 0) return;
      lineSegments(found.line)
        .slice(Math.min(from, to), Math.max(from, to))
        .forEach((key) => ridden.add(key));
    });
    return {
      ...company,
      lines: company.lines.map((line) => {
        const segments = lineSegments(line);
        const done = segments.filter((key) => ridden.has(key)).length;
        return { ...line, done, total: segments.length, percent: Math.floor((done / segments.length) * 100) };
      }),
    };
  });
}

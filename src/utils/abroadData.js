import networks from "../data/abroadNetworks.json";

// 공백·대소문자 차이는 무시하고 비교한다 (손으로 적은 기록도 맞춰 주기 위해)
const norm = (s) => (s || "").replace(/\s+/g, "").toLowerCase();

export function networksForCountry(countryName) {
  return networks.filter((n) => n.countries.some((c) => norm(c) === norm(countryName)));
}

// 이웃한 두 역 사이 한 칸. 방향과 노선에 상관없이 같은 키라서,
// 선로를 함께 쓰는 노선(블루·그린 등)끼리 탄 구간이 공유된다.
const segmentKey = (a, b) => [norm(a), norm(b)].sort().join("|");

function lineSegments(line) {
  return line.stations.slice(1).map((s, i) => segmentKey(line.stations[i], s));
}

/** 노선망마다 노선별 { done, total, percent }를 붙여 돌려준다. 역이 아니라 구간 단위로 센다. */
export function computeAbroadProgress(countryNetworks, rides) {
  return countryNetworks.map((network) => {
    const ridden = new Set();
    rides.forEach((ride) => {
      const line = network.lines.find((l) => [l.name, ...l.aliases].some((n) => norm(n) === norm(ride.line)));
      if (!line) return;
      const from = line.stations.findIndex((s) => norm(s) === norm(ride.from));
      const to = line.stations.findIndex((s) => norm(s) === norm(ride.to));
      if (from < 0 || to < 0) return;
      lineSegments(line)
        .slice(Math.min(from, to), Math.max(from, to))
        .forEach((key) => ridden.add(key));
    });
    return {
      ...network,
      lines: network.lines.map((line) => {
        const segments = lineSegments(line);
        const done = segments.filter((key) => ridden.has(key)).length;
        return { ...line, done, total: segments.length, percent: Math.floor((done / segments.length) * 100) };
      }),
    };
  });
}

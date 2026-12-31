import { displayStationName, getSegmentColors, isEdgeRidden } from "../utils/railData";

// 한글/한자/가나는 1.0배, 영문/숫자/기호는 0.6배 폭으로 대략의 글자 폭(px)을 계산한다.
function estimateTextWidth(text, fontSize) {
  let units = 0;
  for (const ch of text) {
    units += /[\u1100-\uFFFF]/.test(ch) ? 1.0 : 0.58;
  }
  return units * fontSize;
}

// "한국어 (원문)" 병기 역명은 두 줄로 나눠 가로 길이를 줄인다.
function splitBilingualLabel(label) {
  const m = label.match(/^(.+?)\s*\(([^)]+)\)$/);
  if (!m) return [label];
  return [m[1].trim(), m[2].trim()];
}

export default function LineDiagram({ line, visited, riddenEdges, onToggleStation, stationStyles, transferInfo }) {
  const stations = line.stations || [];
  const styles = stationStyles || stations.map(() => ({ color: "#111827", colored: false }));
  const labels = stations.map((s) => splitBilingualLabel(displayStationName(s)));

  const hasBilingual = labels.some((parts) => parts.length > 1);
  const labelWidths = labels.map((parts) =>
    Math.max(
      estimateTextWidth(parts[0], 12),
      parts[1] ? estimateTextWidth(parts[1], 10.5) : 0
    )
  );
  const maxTextWidth = Math.max(48, ...labelWidths);

  // 모든 역명을 통일된 '/' 방향(-45°)으로 선로 위에 배치한다.
  const angleDeg = 45;
  const rad = (angleDeg * Math.PI) / 180;
  const sinA = Math.sin(rad);
  const cosA = Math.cos(rad);

  // 각 역의 마커 + 환승 링 바깥 반지름을 미리 계산해, 환승 링이 많은 역(서울역·도쿄·신주쿠 등)에서도
  // 역명 라벨과 이웃 역 마커가 겹치지 않도록 여유 간격을 둔다.
  const stationMeta = stations.map((st, i) => {
    const isVisited = visited.has(st);
    const size = isVisited ? 11 : 8;
    const { color, colored } = styles[i] || { color: "#111827", colored: false };
    const stTransfers = (transferInfo && transferInfo[st]) || { urban: [], hasPassenger: false, passengerLines: [] };
    const urbanTransfers = stTransfers.urban || [];
    const hasPassenger = Boolean(stTransfers.hasPassenger);
    // 역 마커 색은 이미 이 역을 지나는 도시철도 노선 중 하나의 색을 쓰고 있으므로(자체 공식
    // 색이 있는 서울교통공사 N호선 물리 노선이거나, 공식 색이 없어 첫 매칭 노선 색을 빌려온 경우),
    // 그 노선을 또 링으로 그리면 안쪽 마커와 바깥 링에 같은 색이 겹쳐 보인다. 배열에서의 위치와
    // 무관하게 마커와 색이 같은 항목은 전부 링에서 제외하고, 진짜 다른 노선만 링으로 보여준다.
    const ringTransfers = urbanTransfers.filter((t) => t.color !== color);
    const outerRadius = ringTransfers.length > 0
      ? size + 4 + (ringTransfers.length - 1) * 3.5 + 2
      : size + 2;
    return { isVisited, size, color, colored, stTransfers, urbanTransfers, hasPassenger, ringTransfers, outerRadius };
  });

  const maxOuterRadius = Math.max(12, ...stationMeta.map((m) => m.outerRadius));
  const baseStep = hasBilingual ? 76 : 64;
  const padLeft = Math.max(
    40,
    Math.ceil((stationMeta[0]?.outerRadius || 12) + 20) + (labels[0]?.length > 1 ? 12 : 0)
  );

  // 각 역의 X 좌표를 누적 계산: '/' 방향으로 뻗은 역명 라벨의 가로 투영 길이가 다음 역 위치를
  // 침범하지 않고, 인접 역 환승 링끼리도 여유를 두도록 구간별 역간 거리를 조절한다.
  const stationXs = [];
  let cursorX = padLeft;
  for (let i = 0; i < stations.length; i++) {
    stationXs.push(cursorX);
    if (i < stations.length - 1) {
      const labelReachX = Math.min(160, Math.ceil(labelWidths[i] * cosA) + 18);
      const ringGap = Math.ceil(stationMeta[i].outerRadius + stationMeta[i + 1].outerRadius + 22);
      const gap = Math.max(baseStep, labelReachX, ringGap);
      cursorX += gap;
    }
  }

  const lastLabelWidth = labelWidths[stations.length - 1] || 48;
  const padRight = Math.ceil(lastLabelWidth * cosA) + 36;
  const baseClearance = Math.max(20, Math.ceil(maxOuterRadius) + 10);
  const labelBlockHeight = hasBilingual ? 28 : 16;
  const padTop = Math.ceil(maxTextWidth * sinA) + labelBlockHeight + baseClearance + 18;
  const padBottom = Math.max(36, Math.ceil(maxOuterRadius) + 22);
  const cy = padTop;
  const height = padTop + padBottom;
  const lastX = stationXs[stations.length - 1] ?? padLeft;
  const width = Math.max(600, lastX + padRight);

  // 구간(두 역 사이) 색: 노선 공식 색, 없으면 그 선로를 실제로 다니는 운행계통 중 두 역에 연달아 서는
  // 운행계통의 색(getSegmentColors 참고), 그것도 없으면 검정.
  const segColors = getSegmentColors(line);
  const segmentColor = (i) => segColors[i] || "#111827";

  return (
    <div className="card overflow-x-auto [scrollbar-width:thin]">
      <svg width={width} height={height} style={{ minWidth: width }}>
        {/* 1. 노선 선로 및 단방향 화살표 */}
        {stations.map((st, i) => {
          if (i === stations.length - 1) return null;
          const x1 = stationXs[i];
          const x2 = stationXs[i + 1];
          const midX = (x1 + x2) / 2;
          const oneWay = Boolean(line.oneWay);
          const isRidden = isEdgeRidden(riddenEdges, st, stations[i + 1], oneWay);
          const strokeColor = isRidden ? segmentColor(i) : "#D9D9D9";
          return (
            <g key={`${line.id}-seg-${i}`}>
              <line
                x1={x1}
                y1={cy}
                x2={x2}
                y2={cy}
                stroke={strokeColor}
                strokeWidth={isRidden ? 6 : 4}
                strokeDasharray={isRidden ? "0" : "2 6"}
              />
              {oneWay && (
                <polygon
                  points={`${midX - 4},${cy - 5} ${midX + 5},${cy} ${midX - 4},${cy + 5}`}
                  fill={isRidden ? segmentColor(i) : "#B0B0B5"}
                />
              )}
            </g>
          );
        })}

        {/* 2. 역 마커 및 환승 링 */}
        {stations.map((st, i) => {
          const x = stationXs[i];
          const { isVisited, size, color, colored, stTransfers, urbanTransfers, hasPassenger, ringTransfers, outerRadius } = stationMeta[i];
          const stemGap = baseClearance - outerRadius;

          return (
            <g key={`marker-${st}-${i}`} style={{ cursor: "pointer" }} onClick={() => onToggleStation(st)}>
              {stemGap > 12 && (
                <line
                  x1={x}
                  y1={cy - outerRadius - 3}
                  x2={x}
                  y2={cy - baseClearance + 4}
                  stroke="#e5e5ea"
                  strokeWidth={1}
                />
              )}

              {ringTransfers.map((trItem, trIdx) => {
                const ringRadius = size + 4 + trIdx * 3.5;
                return (
                  <circle
                    key={`${st}-tr-${trIdx}`}
                    cx={x}
                    cy={cy}
                    r={ringRadius}
                    fill="none"
                    stroke={trItem.color || "#9CA3AF"}
                    strokeWidth={2.5}
                  />
                );
              })}

              {colored ? (
                <circle
                  cx={x}
                  cy={cy}
                  r={size}
                  fill={isVisited ? color : "#FFFFFF"}
                  stroke={color}
                  strokeWidth={3}
                />
              ) : (
                <rect
                  x={x - size}
                  y={cy - size}
                  width={size * 2}
                  height={size * 2}
                  fill={isVisited ? color : "#FFFFFF"}
                  stroke={color}
                  strokeWidth={3}
                />
              )}

              {hasPassenger && (
                <rect
                  x={x + size - 2}
                  y={cy + size + 3}
                  width={9}
                  height={9}
                  transform={`rotate(45 ${x + size + 2.5} ${cy + size + 7.5})`}
                  fill="#9A3412"
                  stroke="#FFFFFF"
                  strokeWidth={1.5}
                />
              )}

              {(urbanTransfers.length > 0 || hasPassenger) && (
                <title>
                  {`${displayStationName(st)}${urbanTransfers.length > 0 ? ` (전철 환승: ${urbanTransfers.map((t) => t.name).join(", ")})` : ""}${hasPassenger ? ` (여객열차: ${stTransfers.passengerLines.join(", ")})` : ""}`}
                </title>
              )}
            </g>
          );
        })}

        {/* 3. 역명 라벨: 모든 역명을 선로 위 '/' 방향(-45°)으로 통일 정렬하고 흰 테두리로 가독성 유지 */}
        {stations.map((st, i) => {
          const x = stationXs[i];
          const { isVisited } = stationMeta[i];
          const parts = labels[i];
          const isTwoLine = parts.length > 1;
          const anchorY = cy - baseClearance;

          return (
            <g
              key={`label-${st}-${i}`}
              style={{ cursor: "pointer" }}
              onClick={() => onToggleStation(st)}
              transform={`translate(${x}, ${anchorY}) rotate(${-angleDeg})`}
            >
              <text
                x={0}
                y={isTwoLine ? -13 : 0}
                textAnchor="start"
                fontSize="12"
                fontWeight={isVisited ? 700 : 500}
                fill={isVisited ? "#1a1a1a" : "#6e6e73"}
                stroke="#FFFFFF"
                strokeWidth={4}
                strokeLinejoin="round"
                paintOrder="stroke"
              >
                <tspan x={0} dy={0}>
                  {parts[0]}
                </tspan>
                {isTwoLine && (
                  <tspan
                    x={0}
                    dy={13}
                    fontSize="10.5"
                    fontWeight={isVisited ? 600 : 400}
                    fill={isVisited ? "#48484a" : "#8e8e93"}
                  >
                    {parts[1]}
                  </tspan>
                )}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

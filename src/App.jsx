import { useState, useMemo, useEffect } from "react";
import {
  ALL_LINES,
  ALL_STATION_NAMES,
  SERVICE_NETWORKS,
  computeLineStats,
  computePhysicalLineStats,
  deriveRiddenEdges,
  derivedPhysicalSegments,
  computePhysicalRegistry,
  displayLineName,
  getPhysicalStations,
  getPhysicalLineList,
  getStationStyles,
  getTransferInfo,
  getUnderlyingPhysicalIds,
  splitTripBySegments,
} from "./utils/railData";
import { useProgress } from "./hooks/useProgress";
import { useAbroad } from "./hooks/useAbroad";
import NavBar from "./components/NavBar";
import Lobby from "./components/Lobby";
import LineBrowser from "./components/LineBrowser";
import ServiceBrowser from "./components/ServiceBrowser";
import ProgressPage from "./components/ProgressPage";
import LineDetailView from "./components/LineDetailView";
import RideMap from "./components/RideMap";
import AbroadPage from "./components/AbroadPage";

export default function App() {
  const { visited, trips, startDate, loaded, toggleStation, addTrip, deleteTrip, resetAll } = useProgress();
  const abroad = useAbroad();
  const [view, setView] = useState("lobby"); // lobby | physical | service | map | abroad | progress | detail
  const [returnView, setReturnView] = useState("lobby");
  const [selectedLineId, setSelectedLineId] = useState(null);
  const [selectedNetworkId, setSelectedNetworkId] = useState(null);
  // 상단 바를 누를 때마다 바뀌는 값. 해외 화면처럼 안에 상세 화면을 가진 페이지를 처음 상태(목록)로 되돌린다.
  const [navKey, setNavKey] = useState(0);

  const physicalLineList = useMemo(() => getPhysicalLineList(), []);

  const selectedLine =
    ALL_LINES.find((l) => l.id === selectedLineId) || physicalLineList.find((l) => l.id === selectedLineId) || null;

  const overallStats = useMemo(() => {
    const totalStations = ALL_STATION_NAMES.length;
    const visitedCount = ALL_STATION_NAMES.filter((s) => visited.has(s)).length;
    const registry = computePhysicalRegistry();
    let totalSeg = 0;
    let riddenSeg = 0;
    registry.forEach((stations, physicalId) => {
      totalSeg += stations.length - 1;
      riddenSeg += derivedPhysicalSegments(stations, trips[physicalId]).size;
    });
    return { totalStations, visitedCount, totalSeg, riddenSeg };
  }, [visited, trips]);

  const physicalStats = useMemo(() => computePhysicalLineStats(trips), [trips]);

  // 화면이 바뀌면 맨 위에서 시작
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view, selectedLineId, selectedNetworkId]);

  if (!loaded) {
    return <div className="min-h-screen flex items-center justify-center text-sub text-[15px]">불러오는 중...</div>;
  }

  const navigate = (next) => {
    setSelectedLineId(null);
    setSelectedNetworkId(null);
    setNavKey((k) => k + 1);
    setView(next);
  };

  const selectLine = (id) => {
    setReturnView(view === "detail" ? returnView : view);
    setSelectedLineId(id);
    setView("detail");
  };

  const backFromDetail = () => {
    setSelectedLineId(null);
    setView(returnView === "detail" ? "lobby" : returnView);
  };

  const activeServiceNetwork = SERVICE_NETWORKS.find((n) => n.id === selectedNetworkId);

  let page;
  if (view === "lobby") {
    page = <Lobby overallStats={overallStats} startDate={startDate} abroadCount={abroad.countries.filter((c) => (c.rides || []).length > 0).length} onEnter={navigate} />;
  } else if (view === "progress") {
    page = <ProgressPage overallStats={overallStats} physicalStats={physicalStats} onSelectLine={selectLine} />;
  } else if (view === "map") {
    page = <RideMap trips={trips} onSelectLine={selectLine} />;
  } else if (view === "abroad") {
    page = <AbroadPage key={navKey} abroad={abroad} />;
  } else if (view === "physical") {
    page = (
      <LineBrowser
        title="노선"
        subtitle="실제 선로 기준 전체 구간이에요. 개별 지선이나 연결선 구간은 여기서도 바로 기록할 수 있어요."
        flatLines={physicalLineList}
        visited={visited}
        trips={trips}
        onSelectLine={selectLine}
      />
    );
  } else if (view === "service") {
    page = (
      <ServiceBrowser
        networks={SERVICE_NETWORKS}
        selectedNetworkId={selectedNetworkId}
        onSelectNetwork={setSelectedNetworkId}
        visited={visited}
        trips={trips}
        onSelectLine={selectLine}
      />
    );
  } else if (!selectedLine) {
    page = null;
  } else {
    page = (
      <LineDetail
        line={selectedLine}
        visited={visited}
        trips={trips}
        toggleStation={toggleStation}
        addTrip={addTrip}
        deleteTrip={deleteTrip}
        resetAll={resetAll}
        onBack={backFromDetail}
        backLabel={
          returnView === "progress"
            ? "완주 현황"
            : returnView === "service"
              ? activeServiceNetwork?.name || "운행계통"
              : returnView === "map"
                ? "지도"
                : "노선"
        }
      />
    );
  }

  if (view === "detail" && !selectedLine) {
    // 선택한 노선을 찾을 수 없으면 첫 화면으로
    setTimeout(() => navigate("lobby"), 0);
  }

  return (
    <div className="min-h-screen bg-canvas">
      <NavBar current={view === "detail" ? returnView : view} onNavigate={navigate} />
      {page}
    </div>
  );
}

function LineDetail({
  line,
  visited,
  trips,
  toggleStation,
  addTrip,
  deleteTrip,
  resetAll,
  onBack,
  backLabel,
}) {
  const underlyingIds = getUnderlyingPhysicalIds(line);
  const physicalStations = getPhysicalStations(line);
  // 각 기록의 역 구간 수는 그 기록이 실제로 속한 물리 노선(_pid)의 역 목록 기준으로 세야 한다.
  // 예: "1호선 경부·장항선 계통"과 "대경선"은 경부선을 공유하므로, 대경선에서 기록한 구미↔경산
  // 구간도 1호선 쪽 화면에 같이 뜨는데, 이때 1호선의 역 목록에는 구미·경산이 아예 없어서
  // indexOf가 둘 다 -1이 되어 "(1개 역 구간)"처럼 엉뚱한 값이 나오던 버그가 있었다.
  const lineTrips = underlyingIds.flatMap((pid) => {
    const pidLine = ALL_LINES.find((l) => l.id === pid);
    return (trips[pid] || []).map((t) => ({
      ...t,
      _pid: pid,
      _pidName: pidLine ? displayLineName(pidLine) : pid,
      _pidStations: getPhysicalStations(pidLine),
    }));
  });
  const riddenEdges = deriveRiddenEdges(line, trips);
  const sharingLines = ALL_LINES.filter((l) => {
    if (l.id === line.id) return false;
    return getUnderlyingPhysicalIds(l).some((id) => underlyingIds.includes(id));
  });
  const transferInfo = getTransferInfo(line);
  const stationStyles = getStationStyles(line, transferInfo);
  const isMixedColor = line.kind === "physical" && stationStyles.some((s) => s.colored);

  return (
    <LineDetailView
      line={line}
      visited={visited}
      stats={computeLineStats(line, visited, trips)}
      riddenEdges={riddenEdges}
      stationStyles={stationStyles}
      transferInfo={transferInfo}
      isMixedColor={isMixedColor}
      stations={physicalStations}
      lineTrips={lineTrips}
      onToggleStation={toggleStation}
      onAddTrip={(from, to, date, note, via) => {
        const parts = splitTripBySegments(line, from, to);
        parts.forEach((p) => addTrip(p.physicalLineId, p.from, p.to, date, note, via));
      }}
      onDeleteTrip={(trip) => deleteTrip(trip._pid, trip.id)}
      onBack={onBack}
      backLabel={backLabel}
      sharingNote={
        sharingLines.length > 0 &&
        `이 노선은 ${Array.from(new Set(sharingLines.map((l) => displayLineName(l)))).join(", ")}와(과) 같은 선로를 써서 구간 기록이 자동으로 공유돼요. 예를 들어 무궁화호로 탄 구간도 여기에 반영돼요.`
      }
      footnote="구간 완주는 노선별로 입력한 출발역·도착역·날짜 기록으로 자동 계산돼요. 같은 선로를 쓰는 노선(예: 1호선 경부선 구간과 경부선)은 기록이 자동으로 공유되고, 4호선·3호선·5호선처럼 여러 노선에 걸친 운행계통은 기록할 때 노선별로 나눠 저장돼요. 모든 기록은 이 브라우저에만 저장돼요."
      resetLabel="전체 기록 초기화…"
      resetQuestion="모든 노선의 기록을 지울까요? 되돌릴 수 없어요."
      onReset={resetAll}
    />
  );
}

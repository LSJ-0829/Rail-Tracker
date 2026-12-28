import { useEffect, useMemo, useState } from "react";
import { computeLineStats, deriveRiddenEdges, displayColor } from "../utils/railData";
import { abroadTransferInfo, buildAbroad, isSameCountry, ridesForLine, sharingLines, stationKey } from "../utils/abroadData";
import BackButton from "./BackButton";
import LineBrowser from "./LineBrowser";
import LineDetailView from "./LineDetailView";
import { Chevron } from "./Lobby";
import TripList from "./TripList";

const NOT_COUNTED = "국내 완주율에는 포함되지 않아요.";

/** 해외 화면. 나라 → 회사 → 노선 → 노선 상세 순으로 눌러 들어간다. */
export default function AbroadPage({ abroad }) {
  const { countries: records, visited, addRide, deleteRide, toggleStation, resetAll } = abroad;
  const [path, setPath] = useState([]); // [나라 id, 회사 id, 노선 id]
  const { countries, trips } = useMemo(() => buildAbroad(records), [records]);

  const country = countries.find((c) => c.id === path[0]);
  const company = country?.companies.find((c) => c.id === path[1]);
  const line = company?.lines.find((l) => l.id === path[2]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [path]);

  const enter = (id) => setPath([...path, id]);
  const back = () => setPath(path.slice(0, -1));

  if (!country) {
    return (
      <FolderList
        title="해외"
        subtitle={`나라, 회사, 노선 순으로 들어가서 기록해요. ${NOT_COUNTED}`}
        items={countries.map((c) => ({ ...c, detail: c.companies.length ? `${c.companies.length}개 회사` : "등록된 노선 없음" }))}
        onSelect={enter}
      />
    );
  }

  if (!company) {
    return (
      <FolderList
        title={country.name}
        subtitle={country.note}
        items={country.companies.map((c) => ({ ...c, detail: `${c.lines.length}개 노선` }))}
        emptyText="아직 등록된 회사가 없어요."
        onSelect={enter}
        onBack={back}
        backLabel="해외"
      >
        {country.unmatched.length > 0 && (
          <section className="mt-10">
            <h2 className="text-[22px] font-semibold tracking-tight text-ink mb-1 px-1">노선 등록 전 기록</h2>
            <p className="text-[13px] text-sub mb-3 px-1">같은 이름의 노선과 역이 등록되면 그 노선에 자동으로 반영돼요.</p>
            <TripList
              physicalStations={[]}
              lineTrips={country.unmatched.map((r) => ({ ...r, _pidName: [r.company, r.line, r.trip].filter(Boolean).join(" ") }))}
              onDelete={(ride) => deleteRide(ride.id)}
            />
          </section>
        )}
      </FolderList>
    );
  }

  // 방문 역은 회사별 키로 저장하므로, 화면 부품이 쓰는 역 이름으로 바꿔 준다
  const visitedNames = new Set(company.lines.flatMap((l) => l.stations).filter((s) => visited.has(stationKey(company, s))));

  if (!line) {
    return (
      <LineBrowser
        title={company.name}
        flatLines={company.lines}
        visited={visitedNames}
        trips={trips}
        onSelectLine={enter}
        onBack={back}
        backLabel={country.name}
      />
    );
  }

  const shared = sharingLines(line, company);
  return (
    <LineDetailView
      key={line.id}
      line={line}
      visited={visitedNames}
      stats={computeLineStats(line, visitedNames, trips)}
      riddenEdges={deriveRiddenEdges(line, trips)}
      stationStyles={line.stations.map((s) => ({ station: s, colored: true, color: displayColor(line) }))}
      transferInfo={abroadTransferInfo(line, company)}
      stations={line.stations}
      lineTrips={ridesForLine(line, company, country.rides)}
      onToggleStation={(s) => toggleStation(stationKey(company, s))}
      onAddTrip={(from, to, date, note, via) =>
        addRide(country.name, isSameCountry(country), { company: company.name, line: line.name, from, to, date, via, note })
      }
      onDeleteTrip={(ride) => deleteRide(ride.id)}
      onBack={back}
      backLabel={company.name}
      sharingNote={
        shared.length > 0 && `이 노선은 ${shared.map((l) => l.name).join(", ")}와(과) 같은 선로를 써서 겹치는 구간의 기록이 자동으로 공유돼요.`
      }
      footnote={`구간 완주는 입력한 출발역·도착역·날짜 기록으로 자동 계산돼요. ${NOT_COUNTED} 모든 기록은 이 브라우저에만 저장돼요.`}
      resetLabel="해외 전체 기록 초기화…"
      resetQuestion="모든 나라의 해외 기록을 지울까요? 되돌릴 수 없어요."
      onReset={resetAll}
      viaSuggestions={[]}
      viaPlaceholder="예: 급행"
      simpleLegend
    />
  );
}

// 나라 목록과 회사 목록. 국내 노선 목록(LineBrowser)과 같은 모양이다.
function FolderList({ title, subtitle, items, emptyText, onSelect, onBack, backLabel, children }) {
  return (
    <main className="max-w-[720px] mx-auto px-4 sm:px-6 pt-10 sm:pt-14 pb-16">
      {onBack && <BackButton label={backLabel} onClick={onBack} />}
      <h1 className="headline text-[34px] sm:text-[48px] leading-tight mb-2">{title}</h1>
      {subtitle && <p className="text-[17px] text-sub leading-snug">{subtitle}</p>}
      <div className="mt-7">
        {items.length === 0 ? (
          <div className="card px-5 py-8 text-center text-[15px] text-sub">{emptyText}</div>
        ) : (
          <div className="grouped">
            {items.map((item) => {
              const pct = item.total ? Math.round((item.done / item.total) * 100) : 0;
              return (
                <button
                  key={item.id}
                  onClick={() => onSelect(item.id)}
                  className="w-full text-left px-4 sm:px-5 py-3.5 flex items-center gap-3.5 transition hover:bg-[#fafafc] active:bg-[#f0f0f3]"
                >
                  <span className="flex-1 min-w-0">
                    <span className="block text-[17px] text-ink truncate">{item.name}</span>
                    <span className="block text-[13px] text-sub truncate">{item.detail}</span>
                  </span>
                  {item.total > 0 && (
                    <span className={`text-[17px] tabular-nums shrink-0 ${pct > 0 ? "text-ink font-medium" : "text-sub"}`}>{pct}%</span>
                  )}
                  <Chevron className="text-[#c7c7cc] ml-0.5" />
                </button>
              );
            })}
          </div>
        )}
      </div>
      {children}
    </main>
  );
}

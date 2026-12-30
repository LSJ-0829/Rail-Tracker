import { useState } from "react";
import { displayLineName, hasOfficialColor } from "../utils/railData";
import BackButton from "./BackButton";
import { LineSwatch } from "./LineBrowser";
import LineDiagram from "./LineDiagram";
import TripForm from "./TripForm";
import TripList from "./TripList";

/**
 * 노선 상세 화면(노선도·통계·기록 폼·기록 목록). 국내(App.jsx)와 해외(AbroadPage.jsx)가 함께 쓴다.
 * 무엇을 어떻게 계산·저장하는지는 부르는 쪽이 정하고, 여기서는 그리기만 한다.
 * simpleLegend: 국내 전용 범례(도시철도/여객열차 구분)를 뺀다
 */
export default function LineDetailView({
  line,
  visited,
  stats: st,
  riddenEdges,
  stationStyles,
  transferInfo,
  isMixedColor = false,
  stations,
  lineTrips,
  onToggleStation,
  onAddTrip,
  onDeleteTrip,
  onBack,
  backLabel,
  sharingNames,
  sharingNote,
  footnote,
  resetLabel,
  resetQuestion,
  onReset,
  viaSuggestions,
  viaPlaceholder,
  simpleLegend = false,
}) {
  const [confirmReset, setConfirmReset] = useState(false);
  const [expandSharing, setExpandSharing] = useState(false);
  const pct = st.totalSegments ? Math.round((st.riddenSegments / st.totalSegments) * 100) : 0;
  const sharedList = sharingNames && sharingNames.length > 0 ? sharingNames : null;
  const hasManyShared = sharedList && sharedList.length > 4;

  return (
    <main className="max-w-[980px] mx-auto px-4 sm:px-6 pt-6 sm:pt-8 pb-16">
      <BackButton label={backLabel} onClick={onBack} />

      <div className="flex items-center gap-3 mb-2">
        <LineSwatch line={line} size={16} />
        <h1 className="headline text-[34px] sm:text-[48px] leading-tight">{displayLineName(line)}</h1>
      </div>
      {line.note && <p className="text-[15px] text-sub leading-relaxed max-w-[720px] mb-1">{line.note}</p>}
      {!hasOfficialColor(line) && <p className="text-[13px] text-sub">공식 노선색 없음</p>}

      <div className="grid grid-cols-3 gap-3.5 mt-7 mb-3.5">
        <DetailStat label="구간 완주" value={`${pct}%`} />
        <DetailStat label="완주 구간" value={`${st.riddenSegments}/${st.totalSegments}`} />
        <DetailStat label="방문한 역" value={`${st.visitedStations}/${st.totalStations}`} />
      </div>

      {sharedList ? (
        <div className="card px-5 py-3.5 text-[14px] text-ink/80 leading-relaxed mb-3.5">
          <div className="flex items-baseline justify-between gap-3 flex-wrap">
            <p className="flex-1 min-w-0">
              <span className="font-medium text-ink">선로 공유</span>
              {" · "}
              {expandSharing || !hasManyShared
                ? sharedList.join(", ")
                : `${sharedList.slice(0, 3).join(", ")} 외 ${sharedList.length - 3}개 노선`}
              {" — 겹치는 구간 기록이 자동으로 반영돼요."}
            </p>
            {hasManyShared && (
              <button
                type="button"
                onClick={() => setExpandSharing((v) => !v)}
                className="text-[13px] text-link font-medium shrink-0 hover:opacity-75 transition"
              >
                {expandSharing ? "접기" : `전체 ${sharedList.length}개 보기`}
              </button>
            )}
          </div>
        </div>
      ) : (
        sharingNote && <p className="card px-5 py-3.5 text-[14px] text-ink/80 leading-relaxed mb-3.5">{sharingNote}</p>
      )}

      <LineDiagram
        line={line}
        visited={visited}
        riddenEdges={riddenEdges}
        onToggleStation={onToggleStation}
        stationStyles={stationStyles}
        transferInfo={transferInfo}
      />
      <div className="flex gap-x-5 gap-y-2 text-[12px] text-sub flex-wrap px-1 mt-3 mb-12">
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-3 h-3 rounded-full bg-[#86868b]" /> 방문한 역{!simpleLegend && " (원: 도시철도 운행계통 있음)"}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-3 h-3 border-2 border-[#86868b] bg-white" /> 미방문 역{!simpleLegend && " (네모: 여객열차만 운행)"}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-4 h-1 rounded bg-[#86868b]" /> 완주한 구간
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-3.5 h-3.5 rounded-full border-2 border-[#86868b]" /> {simpleLegend ? "환승역" : "전철 환승역"}
        </span>
        {!simpleLegend && line.kind !== "physical" && (
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-2.5 h-2.5 rotate-45 bg-[#9A3412]" /> 여객열차(KTX·SRT·무궁화 등) 환승 가능
          </span>
        )}
        {isMixedColor && <span>역 색은 그 역을 지나는 도시철도 운행계통 색이고, 운행계통이 없는 구간은 검정 네모예요.</span>}
        <span>역을 누르면 방문 표시가 바뀌어요.</span>
      </div>

      <section className="mb-12">
        <h2 className="headline text-[28px] mb-4 px-1">구간 기록 추가</h2>
        <TripForm
          stations={stations}
          onAdd={onAddTrip}
          viaSuggestions={viaSuggestions}
          viaPlaceholder={viaPlaceholder}
        />
      </section>

      <section className="mb-14">
        <h2 className="headline text-[28px] mb-4 px-1">
          기록된 구간 <span className="text-sub font-normal tabular-nums">{lineTrips.length}</span>
        </h2>
        <TripList physicalStations={stations} lineTrips={lineTrips} onDelete={onDeleteTrip} oneWay={Boolean(line.oneWay)} />
      </section>

      <footer className="border-t border-hair pt-5 text-[12px] text-sub leading-relaxed space-y-3">
        <p>{footnote}</p>
        <p>
          {!confirmReset ? (
            <button onClick={() => setConfirmReset(true)} className="text-link">
              {resetLabel}
            </button>
          ) : (
            <span className="inline-flex items-center gap-3 flex-wrap">
              <span className="text-ink">{resetQuestion}</span>
              <button
                onClick={() => {
                  onReset();
                  setConfirmReset(false);
                }}
                className="text-[#e30000] font-medium"
              >
                모두 지우기
              </button>
              <button onClick={() => setConfirmReset(false)} className="text-link">
                취소
              </button>
            </span>
          )}
        </p>
      </footer>
    </main>
  );
}

function DetailStat({ label, value }) {
  return (
    <div className="card px-4 py-5 text-center">
      <div className="text-[12px] sm:text-[13px] text-sub mb-1">{label}</div>
      <div className="font-semibold tracking-tight text-[22px] sm:text-[28px] leading-tight tabular-nums">{value}</div>
    </div>
  );
}

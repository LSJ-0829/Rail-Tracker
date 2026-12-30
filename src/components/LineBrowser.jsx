import { useState, useMemo } from "react";
import { computeLineStats, displayLineName, displayStationName, hasOfficialColor, representativeColor } from "../utils/railData";
import { Chevron } from "./Lobby";
import BackButton from "./BackButton";

export function LineSwatch({ line, size = 12 }) {
  return (
    <span
      className={`inline-block shrink-0 ${hasOfficialColor(line) ? "rounded-full" : "rounded-[3px]"}`}
      style={{ width: size, height: size, backgroundColor: representativeColor(line) }}
    />
  );
}

function LineRow({ line, visited, trips, onSelectLine }) {
  const st = computeLineStats(line, visited, trips);
  const pct = st.totalSegments ? Math.round((st.riddenSegments / st.totalSegments) * 100) : 0;
  return (
    <button
      onClick={() => onSelectLine(line.id)}
      className="w-full text-left px-4 sm:px-5 py-3.5 flex items-center gap-3.5 transition hover:bg-[#fafafc] active:bg-[#f0f0f3]"
    >
      <LineSwatch line={line} />
      <span className="flex-1 min-w-0">
        <span className="block text-[17px] text-ink truncate">{displayLineName(line)}</span>
        <span className="block text-[13px] text-sub truncate">{st.totalStations}개 역</span>
      </span>
      <span className={`text-[17px] tabular-nums shrink-0 ${pct > 0 ? "text-ink font-semibold" : "text-sub"}`}>{pct}%</span>
      <Chevron className="text-[#c7c7cc] ml-0.5" />
    </button>
  );
}

/**
 * 물리노선 모드: flatLines (그룹 없음)
 * 서비스 모드: groups ([{id,name,lines}]) - 지역별로 묶어서 보여줌
 * onBack/backLabel, children(목록 아래 내용)은 해외 화면에서 쓴다
 */
export default function LineBrowser({ title, subtitle, logo, flatLines, groups, visited, trips, onSelectLine, onBack, backLabel, children }) {
  const [query, setQuery] = useState("");
  const q = query.trim();
  // 영문 역 이름도 대소문자 구분 없이 찾는다
  const has = (text) => text.toLowerCase().includes(q.toLowerCase());
  const match = (l) =>
    has(displayLineName(l)) || has(l.name) || l.stations.some((s) => has(displayStationName(s)) || has(s));

  const filteredFlat = useMemo(() => {
    if (!flatLines) return null;
    return q ? flatLines.filter(match) : flatLines;
  }, [flatLines, q]);

  const filteredGroups = useMemo(() => {
    if (!groups) return null;
    if (!q) return groups;
    return groups.map((g) => ({ ...g, lines: g.lines.filter(match) })).filter((g) => g.lines.length > 0);
  }, [groups, q]);

  const empty = (filteredFlat && filteredFlat.length === 0) || (filteredGroups && filteredGroups.length === 0);

  return (
    <main className={`max-w-[720px] mx-auto px-4 sm:px-6 pb-16 ${onBack ? "pt-6 sm:pt-8" : "pt-10 sm:pt-14"}`}>
      {onBack && <BackButton label={backLabel} onClick={onBack} />}
      <div className="flex items-center gap-4 flex-wrap mb-2">
        {logo && (
          <img
            src={logo}
            alt={`${title} 공식 로고`}
            className="max-h-9 sm:max-h-10 max-w-[172px] h-auto w-auto object-contain shrink-0"
          />
        )}
        <h1 className="headline text-[34px] sm:text-[48px] leading-tight">{title}</h1>
      </div>
      {subtitle && <p className="text-[17px] text-sub leading-snug mb-7">{subtitle}</p>}

      <div className={`relative mb-8 ${subtitle ? "" : "mt-6"}`}>
        <svg className="absolute left-4 top-1/2 -translate-y-1/2 text-[#86868b]" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-3.5-3.5" />
        </svg>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="노선 이름 또는 역 이름"
          className="search-pill"
        />
        {q && (
          <button
            type="button"
            onClick={() => setQuery("")}
            aria-label="검색어 지우기"
            className="absolute right-3.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-[#e8e8ed] text-sub text-[12px] flex items-center justify-center hover:bg-[#d2d2d7]"
          >
            ✕
          </button>
        )}
      </div>

      {filteredFlat && filteredFlat.length > 0 && (
        <div className="grouped">
          {filteredFlat.map((l) => (
            <LineRow key={l.id} line={l} visited={visited} trips={trips} onSelectLine={onSelectLine} />
          ))}
        </div>
      )}

      {filteredGroups && (
        <div className="space-y-9">
          {filteredGroups.map((g) => (
            <section key={g.id}>
              <h2 className="text-[22px] font-semibold tracking-tight text-ink mb-3 px-1">{g.name}</h2>
              <div className="grouped">
                {g.lines.map((l) => (
                  <LineRow key={l.id} line={l} visited={visited} trips={trips} onSelectLine={onSelectLine} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {empty && <p className="text-[17px] text-sub text-center py-16">일치하는 노선이 없어요.</p>}
      {children}
    </main>
  );
}

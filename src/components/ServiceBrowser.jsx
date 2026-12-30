import { useMemo, useState } from "react";
import { computeLineStats, displayLineName, displayStationName } from "../utils/railData";
import { NETWORK_LOGOS } from "../utils/networkLogos";
import LineBrowser, { LineSwatch } from "./LineBrowser";
import { Chevron } from "./Lobby";

/**
 * 국내 운행계통 선택 화면.
 * 상위 9개 카테고리(수도권 전철·동남권·대경권·충청권·전남권 + KTX·ITX·새마을호·무궁화호)를
 * 각 공식 로고와 함께 3×3 갤러리 카드로 보여주고, 선택해서 노선 목록으로 들어간다.
 */
export default function ServiceBrowser({
  networks,
  selectedNetworkId,
  onSelectNetwork,
  visited,
  trips,
  onSelectLine,
}) {
  const [query, setQuery] = useState("");
  const q = query.trim();

  const selectedNetwork = useMemo(
    () => networks.find((n) => n.id === selectedNetworkId) || null,
    [networks, selectedNetworkId]
  );

  // 카테고리별 구간 완주율 집계
  const networkStats = useMemo(() => {
    const map = new Map();
    networks.forEach((net) => {
      let total = 0;
      let ridden = 0;
      net.lines.forEach((line) => {
        const st = computeLineStats(line, visited, trips);
        total += st.totalSegments;
        ridden += st.riddenSegments;
      });
      map.set(net.id, {
        total,
        ridden,
        pct: total ? Math.round((ridden / total) * 100) : 0,
      });
    });
    return map;
  }, [networks, visited, trips]);

  // 전체 운행계통 통합 검색
  const searchResults = useMemo(() => {
    if (!q) return null;
    const has = (text) => text.toLowerCase().includes(q.toLowerCase());
    const match = (l) =>
      has(displayLineName(l)) || has(l.name) || (l.stations || []).some((s) => has(displayStationName(s)) || has(s));
    return networks
      .map((net) => ({ ...net, lines: net.lines.filter(match) }))
      .filter((net) => net.lines.length > 0);
  }, [networks, q]);

  // 특정 카테고리에 들어간 상태
  if (selectedNetwork) {
    return (
      <LineBrowser
        key={selectedNetwork.id}
        title={selectedNetwork.name}
        subtitle={selectedNetwork.subtitle}
        logo={NETWORK_LOGOS[selectedNetwork.id]}
        flatLines={selectedNetwork.lines}
        visited={visited}
        trips={trips}
        onSelectLine={onSelectLine}
        onBack={() => onSelectNetwork(null)}
        backLabel="운행계통"
      />
    );
  }

  const primaryNetworks = networks.filter((n) => !n.secondary);
  const secondaryNetworks = networks.filter((n) => n.secondary);

  return (
    <main className="max-w-[920px] mx-auto px-4 sm:px-6 pt-10 sm:pt-14 pb-16">
      <h1 className="headline text-[34px] sm:text-[48px] leading-tight mb-2">운행계통</h1>
      <p className="text-[17px] text-sub leading-snug mb-7">
        5개 권역 광역전철과 KTX·ITX·새마을·무궁화호를 선택해 기록해요. 노선 간 연결선도 자동으로 반영돼요.
      </p>

      <div className="relative mb-9 max-w-[540px]">
        <svg
          className="absolute left-4 top-1/2 -translate-y-1/2 text-[#86868b]"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          aria-hidden
        >
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-3.5-3.5" />
        </svg>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="전체 운행계통 · 역 이름 검색"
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

      {searchResults ? (
        searchResults.length > 0 ? (
          <div className="space-y-8 max-w-[720px]">
            {searchResults.map((g) => (
              <section key={g.id}>
                <div className="flex items-center gap-2.5 mb-3 px-1">
                  {NETWORK_LOGOS[g.id] && (
                    <img src={NETWORK_LOGOS[g.id]} alt="" className="h-5 w-auto max-w-[52px] object-contain" />
                  )}
                  <h2 className="text-[20px] font-semibold tracking-tight text-ink">{g.name}</h2>
                  <span className="text-[13px] text-sub tabular-nums">{g.lines.length}</span>
                </div>
                <div className="grouped">
                  {g.lines.map((line) => {
                    const st = computeLineStats(line, visited, trips);
                    const pct = st.totalSegments ? Math.round((st.riddenSegments / st.totalSegments) * 100) : 0;
                    return (
                      <button
                        key={line.id}
                        onClick={() => onSelectLine(line.id)}
                        className="w-full text-left px-4 sm:px-5 py-3.5 flex items-center gap-3.5 transition hover:bg-[#fafafc] active:bg-[#f0f0f3]"
                      >
                        <LineSwatch line={line} />
                        <span className="flex-1 min-w-0">
                          <span className="block text-[17px] text-ink truncate">{displayLineName(line)}</span>
                          <span className="block text-[13px] text-sub truncate">{st.totalStations}개 역</span>
                        </span>
                        <span className={`text-[17px] tabular-nums shrink-0 ${pct > 0 ? "text-ink font-semibold" : "text-sub"}`}>
                          {pct}%
                        </span>
                        <Chevron className="text-[#c7c7cc] ml-0.5" />
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        ) : (
          <p className="text-[17px] text-sub text-center py-16">일치하는 운행계통이나 역이 없어요.</p>
        )
      ) : (
        <>
          {/* 상위 9개 카테고리 3×3 갤러리 그리드 */}
          <section aria-label="국내 운행계통 카테고리" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {primaryNetworks.map((net) => {
              const stat = networkStats.get(net.id) || { pct: 0, total: 0, ridden: 0 };
              const tierLabel = net.tier === "rail" ? "간선열차" : "광역전철";
              const logoUrl = NETWORK_LOGOS[net.id];
              return (
                <button
                  key={net.id}
                  onClick={() => onSelectNetwork(net.id)}
                  className="cat-card text-left p-5 flex flex-col justify-between min-h-[176px] group"
                >
                  <div className="flex items-start justify-between gap-2 mb-4">
                    <div className="h-10 flex items-center min-w-0">
                      {logoUrl ? (
                        <img
                          src={logoUrl}
                          alt={`${net.name} 공식 로고`}
                          className="max-h-9 max-w-[164px] w-auto object-contain object-left"
                        />
                      ) : (
                        <span
                          className="inline-block w-9 h-1.5 rounded-full"
                          style={{ backgroundColor: net.accent || "#0066cc" }}
                          aria-hidden
                        />
                      )}
                    </div>
                    <span className="text-[11px] font-medium text-sub bg-canvas px-2.5 py-1 rounded-full shrink-0">
                      {tierLabel}
                    </span>
                  </div>

                  <div>
                    <div className="flex items-baseline justify-between gap-2 mb-1">
                      <h2 className="text-[19px] font-semibold tracking-tight text-ink truncate">{net.name}</h2>
                      <span
                        className={`text-[15px] tabular-nums shrink-0 ${
                          stat.pct > 0 ? "text-ink font-semibold" : "text-sub"
                        }`}
                      >
                        {stat.pct}%
                      </span>
                    </div>
                    <p className="text-[13px] text-sub leading-snug truncate mb-3.5">{net.subtitle}</p>

                    <div className="h-[3px] w-full rounded-full bg-[#e8e8ed] overflow-hidden mb-2.5">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.min(100, stat.pct)}%`,
                          backgroundColor: net.accent || "#0066cc",
                        }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-[13px]">
                      <span className="text-sub tabular-nums">{net.lines.length}개 운행계통</span>
                      <span className="text-link font-medium inline-flex items-center group-hover:translate-x-0.5 transition-transform">
                        선택
                        <Chevron />
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </section>

          {/* 기존 관광열차는 보조 영역에 유지해 기존 데이터·접근성 보존 */}
          {secondaryNetworks.length > 0 && (
            <section className="mt-10 max-w-[920px]">
              <h2 className="text-[14px] font-semibold text-sub tracking-tight mb-2.5 px-1">기타 운행계통</h2>
              <div className="grouped">
                {secondaryNetworks.map((net) => {
                  const stat = networkStats.get(net.id) || { pct: 0 };
                  return (
                    <button
                      key={net.id}
                      onClick={() => onSelectNetwork(net.id)}
                      className="w-full text-left px-5 py-3.5 flex items-center gap-3.5 transition hover:bg-[#fafafc] active:bg-[#f0f0f3]"
                    >
                      <span className="flex-1 min-w-0">
                        <span className="block text-[17px] text-ink truncate">{net.name}</span>
                        <span className="block text-[13px] text-sub truncate">
                          {net.subtitle} · {net.lines.length}개 노선
                        </span>
                      </span>
                      <span className={`text-[16px] tabular-nums shrink-0 ${stat.pct > 0 ? "text-ink font-semibold" : "text-sub"}`}>
                        {stat.pct}%
                      </span>
                      <Chevron className="text-[#c7c7cc]" />
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}
    </main>
  );
}

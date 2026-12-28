import { useEffect, useState } from "react";

// 해외 철도 기록은 국내 완주 기록(rail-progress-v2)과 일부러 다른 키에 따로 저장한다.
// 국내 노선 데이터가 아니라 자유 입력이라 완주율·역 방문 집계에 섞이면 안 되고,
// 국내 데이터 버전 마이그레이션(migrations.js)의 영향도 받지 않게 하기 위해서다.
const STORAGE_KEY = "rail-abroad-v2";
// v1은 여행(슬롯) 단위였다. 처음 한 번 나라 단위로 옮기고, 원본은 그대로 남겨 둔다.
const LEGACY_KEY = "rail-abroad-v1";

function makeId(prefix) {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function countryKey(name) {
  return (name || "").replace(/\s+/g, "").toLowerCase();
}

// v1 여행 → v2 나라. 같은 나라의 여행은 하나로 합치고, 나라를 안 적은 여행은 "나라 미입력"으로 모은다.
// 원래 여행 이름은 각 구간의 trip 필드에 남긴다.
function migrateLegacy(raw) {
  const parsed = JSON.parse(raw);
  const journeys = Array.isArray(parsed.journeys) ? parsed.journeys : [];
  const byKey = new Map();
  journeys.forEach((j) => {
    // 나라도 구간도 없는 빈 여행은 옮길 것이 없다
    if (!(j.country || "").trim() && !(j.rides || []).length) return;
    const name = (j.country || "").trim() || "나라 미입력";
    const key = countryKey(name);
    if (!byKey.has(key)) byKey.set(key, { id: makeId("c"), name, note: "", rides: [], createdAt: j.createdAt || Date.now() });
    const c = byKey.get(key);
    (j.rides || []).forEach((r) => c.rides.push({ ...r, trip: j.title || "" }));
  });
  return Array.from(byKey.values());
}

// 저장소 전체를 읽는다. visited는 나중에 생긴 필드라 없을 수 있다.
function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        countries: Array.isArray(parsed.countries) ? parsed.countries : [],
        visited: new Set(Array.isArray(parsed.visited) ? parsed.visited : []),
      };
    }
    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy) {
      const state = { countries: migrateLegacy(legacy), visited: new Set() };
      save(state);
      return state;
    }
  } catch (e) {
    console.error("해외 기록을 불러오지 못했어요", e);
  }
  return { countries: [], visited: new Set() };
}

function save({ countries, visited }) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 2, countries, visited: Array.from(visited) }));
  } catch (e) {
    console.error("해외 기록 저장 실패", e);
  }
}

/**
 * 해외 철도 기록 (나라 단위).
 * Country: { id, name, note, rides: Ride[], createdAt }
 * Ride: { id, company?, line, from, to, date, via, note, trip? }
 *   company: 철도 회사 이름 (이 필드가 생기기 전 기록에는 없다), trip: v1에서 옮겨 온 여행 이름
 * visited: 방문한 역 키의 집합 (키는 abroadData.js의 stationKey 참고)
 */
export function useAbroad() {
  const [state, setState] = useState(() => load());

  // 다른 탭에서 바뀐 내용도 따라가게 한다
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key === STORAGE_KEY) setState(load());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const update = (fn) => {
    setState((prev) => {
      const next = { ...prev, ...fn(prev) };
      save(next);
      return next;
    });
  };

  // isSameCountry(name): 이미 있는 나라 기록 중 어디에 넣을지 고르는 함수. 없으면 name으로 새로 만든다.
  const addRide = (name, isSameCountry, ride) => {
    const rideId = makeId("r");
    const countryId = makeId("c");
    update(({ countries }) => {
      const target = countries.find((c) => isSameCountry(c.name));
      const withId = { id: rideId, ...ride };
      if (!target) return { countries: [...countries, { id: countryId, name, note: "", rides: [withId], createdAt: Date.now() }] };
      return { countries: countries.map((c) => (c === target ? { ...c, rides: [...(c.rides || []), withId] } : c)) };
    });
  };

  const deleteRide = (rideId) => {
    update(({ countries }) => ({
      countries: countries.map((c) => ({ ...c, rides: (c.rides || []).filter((r) => r.id !== rideId) })),
    }));
  };

  const toggleStation = (key) => {
    update(({ visited }) => {
      const next = new Set(visited);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return { visited: next };
    });
  };

  const resetAll = () => update(() => ({ countries: [], visited: new Set() }));

  return { countries: state.countries, visited: state.visited, addRide, deleteRide, toggleStation, resetAll };
}

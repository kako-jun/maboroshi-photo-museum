// 地図画面の地図本体（React 島）。Leaflet + OpenStreetMap タイルで表示する。
// Leaflet はブラウザ専用なので、初期化は useEffect の中でだけ行い、
// leaflet 本体も動的 import で読み込む（SSR では window を触らない）。
// 帰属表示（© OpenStreetMap contributors）は Leaflet の attribution control で出す。
//
// ピンは「定義の座標がある場所」と「投稿から導出された座標がある場所」に立つ
// （browse/pinnable.ts / place-location.ts）。導出は読み込み時にリレーから
// 投稿を取得して行い、取得に失敗した場合は定義の座標だけで描く。
// 座標のない場所は、地図下の一覧からのみ入れる。
// 意匠は global.css の .map-* を使う。タイル自体は標準のまま、枠とピンで寄せる。

import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";
import { findPlace } from "../data/places.ts";
import type { Place } from "../data/places.ts";
import { PIN_ICON_ANCHOR, PIN_ICON_HTML, PIN_ICON_SIZE } from "./pin-icon.ts";
import { pinnablePlaces } from "./pinnable.ts";
import { loadDerivedPlaceLocations } from "./place-location.ts";

// 初期表示の中心と縮尺。最初の実座標として確認できた金沢・ダイエー跡
// （data/places.ts の daiei-kanazawa の location）に寄せる。座標の正本は
// places.ts なので、ここではその値を引いて使う（二重に持たない）。
// ダイエー跡の座標が無い場合だけ、金沢市街の汎用の中心に倒す。
const DAIEI_LOCATION = findPlace("daiei-kanazawa")?.location;
export const INITIAL_CENTER: [number, number] = DAIEI_LOCATION
  ? [DAIEI_LOCATION.lat, DAIEI_LOCATION.lng]
  : [36.5613, 136.6562];
const INITIAL_ZOOM = 13;

export default function PlaceMap({ places }: { places: readonly Place[] }) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let map: import("leaflet").Map | undefined;

    void (async () => {
      const L = await import("leaflet");
      if (cancelled || !containerRef.current) return;

      map = L.map(containerRef.current).setView(INITIAL_CENTER, INITIAL_ZOOM);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(map);

      // 投稿から導出されるピン（定義に座標の無い場所）。取得に失敗しても
      // 地図自体は定義の座標だけで使えるため、失敗は握って定義だけに倒す。
      const derived = await loadDerivedPlaceLocations().catch(
        () => new Map<string, { lat: number; lng: number }>(),
      );
      if (cancelled || map === undefined) return;

      for (const { place, lat, lng } of pinnablePlaces(places, derived)) {
        const icon = L.divIcon({
          className: "map-pin",
          html: PIN_ICON_HTML,
          iconSize: PIN_ICON_SIZE,
          iconAnchor: PIN_ICON_ANCHOR,
          popupAnchor: [0, -36],
        });
        // ポップアップは DOM で組み立てる（場所名などを HTML 文字列に埋め込まない）。
        const popup = document.createElement("div");
        popup.className = "map-popup";
        const name = document.createElement("strong");
        name.textContent = place.name;
        const era = document.createElement("span");
        era.textContent = place.eraNote;
        const link = document.createElement("a");
        link.href = `/place/${place.id}/`;
        link.textContent = "場所の画面へ";
        popup.append(name, era, link);
        L.marker([lat, lng], { icon, title: place.name }).addTo(map).bindPopup(popup);
      }
    })();

    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [places]);

  return <div ref={containerRef} className="map-canvas" aria-label="場所の地図" />;
}

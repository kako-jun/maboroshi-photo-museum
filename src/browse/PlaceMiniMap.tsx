// 場所ページに出す、その場所のピンだけの小さい地図（React 島）。
// Leaflet はブラウザ専用なので、初期化は useEffect の中でだけ行い、
// leaflet 本体も動的 import で読み込む（PlaceMap と同じ作法）。
// 閲覧専用: ドラッグとスクロールズームは止め、ピンの位置を見るためだけに使う。
// 地図が初期化できなくても場所ページの本文は読めるため、失敗は握る。
//
// タッチ操作は地図ページと同じ協調ジェスチャ（cooperative-gestures.ts、
// スライス32）: 1本指のスワイプはページスクロールに譲り、2本指のときだけ
// 地図を動かせる。普段のドラッグ無効（閲覧専用）はそのまま既定に戻す。

import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";
import { attachCooperativeGestures } from "./cooperative-gestures.ts";
import { PIN_ICON_ANCHOR, PIN_ICON_HTML, PIN_ICON_SIZE } from "./pin-icon.ts";

export default function PlaceMiniMap({
  lat,
  lng,
  name,
}: {
  lat: number;
  lng: number;
  name: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const hintRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let map: import("leaflet").Map | undefined;
    let detachGestures: (() => void) | undefined;

    void (async () => {
      try {
        const L = await import("leaflet");
        if (cancelled || !containerRef.current) return;

        map = L.map(containerRef.current, {
          dragging: false,
          scrollWheelZoom: false,
          doubleClickZoom: false,
          zoomControl: false,
          attributionControl: true,
        }).setView([lat, lng], 15);
        if (hintRef.current) {
          detachGestures = attachCooperativeGestures(
            map.dragging,
            containerRef.current,
            hintRef.current,
            { draggingByDefault: false },
          );
        }
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        }).addTo(map);
        const icon = L.divIcon({
          className: "map-pin",
          html: PIN_ICON_HTML,
          iconSize: PIN_ICON_SIZE,
          iconAnchor: PIN_ICON_ANCHOR,
        });
        L.marker([lat, lng], { icon, title: name }).addTo(map);
      } catch {
        // 小地図は補助表示。失敗しても場所ページはそのまま読める。
      }
    })();

    return () => {
      cancelled = true;
      detachGestures?.();
      map?.remove();
    };
  }, [lat, lng, name]);

  return (
    <div className="place-pin-holder">
      <div
        ref={containerRef}
        className="place-pin-map"
        aria-label={`${name}のピンの地図`}
      />
      <div ref={hintRef} className="map-gesture-hint" aria-hidden="true">
        2本指で地図を動かせます
      </div>
    </div>
  );
}

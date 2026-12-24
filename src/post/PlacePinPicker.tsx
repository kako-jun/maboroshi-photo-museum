// 場所のピン設定用の地図ピッカー（投稿画面の React 島の一部）。
// Leaflet + OpenStreetMap タイルで表示し、ピンはドラッグで動かせ、
// 地図のタップ（クリック）でも置ける。Leaflet はブラウザ専用なので、
// 初期化は useEffect の中でだけ行い、本体も動的 import で読み込む
// （browse/PlaceMap と同じ作法）。
// 座標の検証・保存形式は nostr/place-location.ts の責務で、ここは
// 「置いた位置を親へ渡す」ことだけを持つ。

import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";
import type { PlaceLocation } from "../data/places.ts";
import { PIN_ICON_ANCHOR, PIN_ICON_HTML, PIN_ICON_SIZE } from "../browse/pin-icon.ts";

// ピンも候補も無いときの初期中心（金沢市街の汎用の中心。PlaceMap の
// フォールバックと同じ値）。
const FALLBACK_CENTER: [number, number] = [36.5613, 136.6562];

export default function PlacePinPicker({
  pin,
  centerHint,
  onChange,
}: {
  /** 現在のピン。null は「まだ置いていない」。 */
  pin: PlaceLocation | null;
  /** 初期表示の中心の候補（写真の EXIF GPS 等）。ピンがある場合はそちらが優先。 */
  centerHint?: PlaceLocation | null;
  onChange: (pin: PlaceLocation) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<import("leaflet").Map | null>(null);
  const markerRef = useRef<import("leaflet").Marker | null>(null);
  const leafletRef = useRef<typeof import("leaflet") | null>(null);
  // 初期化（非同期）が終わる前に pin が変わっても、初期化側が最新の値を
  // 引けるよう、最新の pin を ref にも持つ。
  const pinRef = useRef<PlaceLocation | null>(pin);
  pinRef.current = pin;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // 地図の初期化（1回だけ）。中心は「ピン → 候補 → 金沢市街」の順。
  useEffect(() => {
    let cancelled = false;

    void (async () => {
      const L = await import("leaflet");
      if (cancelled || !containerRef.current) return;
      leafletRef.current = L;

      const initial = pinRef.current ?? centerHint ?? null;
      const center: [number, number] =
        initial !== null ? [initial.lat, initial.lng] : FALLBACK_CENTER;
      const map = L.map(containerRef.current).setView(center, initial !== null ? 15 : 13);
      mapRef.current = map;
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(map);

      map.on("click", (event: import("leaflet").LeafletMouseEvent) => {
        const wrapped = event.latlng.wrap();
        onChangeRef.current({ lat: wrapped.lat, lng: wrapped.lng });
      });

      syncMarker();
    })();

    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // 初期化は1回だけ（centerHint は初期表示専用で、後からの変化では動かさない）。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** pin の現在値にマーカーを同期させる（初期化の前後どちらからでも呼べる）。 */
  function syncMarker() {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (L === null || map === null) return;
    const current = pinRef.current;
    if (current === null) {
      markerRef.current?.remove();
      markerRef.current = null;
      return;
    }
    if (markerRef.current === null) {
      const icon = L.divIcon({
        className: "map-pin",
        html: PIN_ICON_HTML,
        iconSize: PIN_ICON_SIZE,
        iconAnchor: PIN_ICON_ANCHOR,
      });
      const marker = L.marker([current.lat, current.lng], { icon, draggable: true }).addTo(map);
      marker.on("dragend", () => {
        const wrapped = marker.getLatLng().wrap();
        onChangeRef.current({ lat: wrapped.lat, lng: wrapped.lng });
      });
      markerRef.current = marker;
    } else {
      markerRef.current.setLatLng([current.lat, current.lng]);
    }
  }

  // pin が外から変わったら（EXIF 候補の採用・ピンを外す等）マーカーを同期する。
  useEffect(() => {
    syncMarker();
    // syncMarker は ref だけを見るため、依存は pin のみでよい。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pin]);

  return (
    <div
      ref={containerRef}
      className="post-pin-map"
      aria-label="場所のピンを置く地図（タップで置く、ドラッグで動かす）"
    />
  );
}

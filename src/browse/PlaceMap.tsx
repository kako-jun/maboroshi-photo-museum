// 地図画面の地図本体（React 島）。Leaflet + OpenStreetMap タイルで表示する。
// Leaflet はブラウザ専用なので、初期化は useEffect の中でだけ行い、
// leaflet 本体も動的 import で読み込む（SSR では window を触らない）。
// 帰属表示（© OpenStreetMap contributors）は Leaflet の attribution control で出す。
//
// ピンは「定義の座標がある場所」と「投稿から導出された座標がある場所」に立つ
// （browse/pinnable.ts / place-location.ts）。場所の一覧は「組み込み定義＋
// 定義イベント」の統合（定義イベントの場所は、定義にピンが載っていれば
// その座標で立つ）で、導出は読み込み時にリレーから投稿を取得して行う。
// 取得に失敗した場合は、渡された定義（組み込み）の座標だけで描く。
// 他のパネルで投稿・場所追加・場所編集があった場合は、共有取得を
// 無効化してピンを読み直す（browse/content-changed.ts の
// usePanelContentRefresh: 地図パネルが表示中ならその場で、伏せられて
// いれば次に表示されたタイミングで。ピンは専用レイヤーに載せて
// 丸ごと差し替える）。
// 座標のない場所は、地図下の一覧からのみ入れる。
// 意匠は global.css の .map-* を使う。タイル自体は標準のまま、枠とピンで寄せる。
//
// タッチ操作は協調ジェスチャ（cooperative-gestures.ts、スライス32）:
// 1本指のスワイプはページスクロールに譲り、2本指で地図を動かす。
// 1本指で動かそうとすると「2本指で地図を動かせます」のヒントを出す。

import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";
import { findPlace } from "../data/places.ts";
import { PANEL_ACTIVATED_EVENT } from "../nav/tab-shell.ts";
import type { Place } from "../data/places.ts";
import { usePanelContentRefresh } from "./content-changed.ts";
import { attachCooperativeGestures } from "./cooperative-gestures.ts";
import { PIN_ICON_ANCHOR, PIN_ICON_HTML, PIN_ICON_SIZE } from "./pin-icon.ts";
import { pinnablePlaces } from "./pinnable.ts";
import { loadDerivedPlaceLocations } from "./place-location.ts";
import {
  invalidateMergedPlacesShared,
  loadMergedPlacesShared,
  placePageHref,
} from "./place-definitions.ts";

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
  const hintRef = useRef<HTMLDivElement>(null);
  // 地図の初期化（下の useEffect の非同期処理）が済んだあとの、ピンの
  // 読み直し口。初期化前は null で、その間の変更は共有取得の無効化だけ
  // 効かせておけば、初期表示の取得が新しい一覧を引く。
  const reloadMarkersRef = useRef<(() => void) | null>(null);

  // 他のパネルで投稿・場所追加・場所編集があったらピンを読み直す
  // （content-changed.ts）。地図パネルが表示中ならその場で、伏せられて
  // いれば次に表示されたタイミングで（他の島と同じ作法）。
  usePanelContentRefresh("/map/", () => {
    invalidateMergedPlacesShared();
    reloadMarkersRef.current?.();
  });

  useEffect(() => {
    let cancelled = false;
    let map: import("leaflet").Map | undefined;
    let detachGestures: (() => void) | undefined;
    let detachActivated: (() => void) | undefined;

    void (async () => {
      const L = await import("leaflet");
      if (cancelled || !containerRef.current) return;

      map = L.map(containerRef.current).setView(INITIAL_CENTER, INITIAL_ZOOM);
      // ピンは専用のレイヤーグループに載せ、読み直しでは丸ごと差し替える。
      const markerLayer = L.layerGroup().addTo(map);

      // 統合した場所一覧と導出ピンからピンを描き直す。初期表示と、
      // 内容が変わったあとの読み直し（表示中はその場で、伏せられて
      // いた間は表示されたタイミングで）の両方で使う。
      const loadMarkers = async (): Promise<void> => {
        // 統合した場所一覧（定義イベントで追加された場所を含む）。取得に
        // 失敗したら、渡された定義（組み込み）だけで描く。
        const mergedPlaces = await loadMergedPlacesShared().catch(() => places);
        if (cancelled || map === undefined) return;

        // 投稿から導出されるピン（定義に座標の無い場所）。取得に失敗しても
        // 地図自体は定義の座標だけで使えるため、失敗は握って定義だけに倒す。
        const derived = await loadDerivedPlaceLocations().catch(
          () => new Map<string, { lat: number; lng: number }>(),
        );
        if (cancelled || map === undefined) return;

        markerLayer.clearLayers();
        for (const { place, lat, lng } of pinnablePlaces(mergedPlaces, derived)) {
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
          link.href = placePageHref(place);
          link.textContent = "場所の画面へ";
          popup.append(name, era, link);
          markerLayer.addLayer(L.marker([lat, lng], { icon, title: place.name }).bindPopup(popup));
        }
      };

      // 内容変更時の読み直し口を表に出す（usePanelContentRefresh から
      // 呼ばれる。共有取得の無効化は呼び出し側が済ませている）。
      reloadMarkersRef.current = () => {
        void loadMarkers();
      };

      // タブシェル（スライス49）の中では、パネルは画面外にある間も
      // 実寸を持つため、この初期化は本物の寸法で効く。それでも、
      // パネルが表示側に切り替わるタイミングでは invalidateSize で
      // 寸法を合わせ直す（フォント読み込み等で実寸が変わっていた
      // 場合の保険）。内容の読み直しは usePanelContentRefresh が担う
      // （表示中の変更はその場で、伏せられている間の変更は表示時に）。
      const panel = containerRef.current.closest("[data-tab-panel]");
      if (panel) {
        const onActivated = () => {
          map?.invalidateSize();
        };
        panel.addEventListener(PANEL_ACTIVATED_EVENT, onActivated);
        detachActivated = () => {
          panel.removeEventListener(PANEL_ACTIVATED_EVENT, onActivated);
        };
      }
      // 協調ジェスチャは地図ができた直後から効かせる（ピンの読み込みを待たない）。
      // 普段のドラッグは有効が既定（マウス操作は従来どおり）。
      if (hintRef.current) {
        detachGestures = attachCooperativeGestures(
          map.dragging,
          containerRef.current,
          hintRef.current,
          { draggingByDefault: true },
        );
      }
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(map);

      await loadMarkers();
    })();

    return () => {
      cancelled = true;
      reloadMarkersRef.current = null;
      detachGestures?.();
      detachActivated?.();
      map?.remove();
    };
  }, [places]);

  return (
    <div className="map-holder">
      <div ref={containerRef} className="map-canvas" aria-label="場所の地図" />
      <div ref={hintRef} className="map-gesture-hint" aria-hidden="true">
        2本指で地図を動かせます
      </div>
    </div>
  );
}

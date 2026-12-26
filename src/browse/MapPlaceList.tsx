// 地図ページ下の場所の一覧（React 島）。座標の有無によらず全ての場所を
// 並べ、場所ページへ入れるようにする（地図のピンは座標のある場所だけ）。
// 場所の一覧は「組み込み定義＋定義イベント」の統合で、初期表示は
// 組み込み定義、統合一覧が届いたら差し替える（取得に失敗したら
// 組み込み定義のまま）。地図本体（PlaceMap）とは loadMergedPlacesShared
// で取得を共有する。一覧の末尾には場所の追加導線（AddPlaceForm）を置く
// （場所の登録は写真と独立に完結する。トップの場所一覧と同じ導線）。
// 導線（案内文＋ボタン）はカード状に囲まず素の並びにし、開いた追加
// フォームだけ窓枠（.win）で囲む（スライス40）。
// 意匠は global.css の .map-row 系を使う。

import { useEffect, useState } from "react";
import { PLACES, type Place } from "../data/places.ts";
import AddPlaceForm from "../post/AddPlaceForm.tsx";
import { usePanelContentRefresh } from "./content-changed.ts";
import {
  invalidateMergedPlacesShared,
  loadMergedPlacesShared,
  placePageHref,
} from "./place-definitions.ts";

export default function MapPlaceList() {
  const [places, setPlaces] = useState<readonly Place[]>(PLACES);
  const [showAddForm, setShowAddForm] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // 他のパネルで場所追加・場所編集があれば、次にこのパネルが表示された
  // ときに共有取得を無効化して読み直す（content-changed.ts）。
  usePanelContentRefresh("/map/", () => {
    invalidateMergedPlacesShared();
    setAttempt((n) => n + 1);
  });

  useEffect(() => {
    let cancelled = false;
    loadMergedPlacesShared()
      .then((merged) => {
        if (!cancelled) setPlaces(merged);
      })
      .catch(() => {
        // 統合一覧が引けなければ組み込み定義のまま出す。
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  return (
    <>
      {places.map((place) => (
        <a className="map-row" href={placePageHref(place)} key={place.id}>
          <span className="map-row-name">{place.name}</span>
          <span className="map-row-era">{place.eraNote}</span>
        </a>
      ))}
      <div className={showAddForm ? "win add-place-entry" : "add-place-entry"}>
        {showAddForm ? (
          <AddPlaceForm onCancel={() => setShowAddForm(false)} />
        ) : (
          <>
            <p className="add-place-lead">集めたい場所は、どなたでも追加できます。</p>
            <button type="button" className="post-secondary" onClick={() => setShowAddForm(true)}>
              場所を追加する
            </button>
          </>
        )}
      </div>
    </>
  );
}

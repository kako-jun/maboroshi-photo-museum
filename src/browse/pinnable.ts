// 地図にピンを置ける場所（座標を持つ場所）の抽出。純粋関数。
//
// 場所のピンは「定義の座標があればそれ、無ければ投稿から導出された座標」
// （browse/place-location.ts の resolvePlaceLocation）。導出された座標は
// 呼び出し側が投稿から導いて渡す。座標の無い場所はピンに出さず、
// 地図ページの場所リストからのみ入れる（Issue #30）。
// ここでは定義の並び順を保ったまま、座標持ちだけを抜き出す。

import type { Place, PlaceLocation } from "../data/places.ts";
import { resolvePlaceLocation } from "./place-location.ts";

/** ピン表示用に、場所定義へ緯度経度を平たく付けた形。 */
export interface PinnablePlace {
  place: Place;
  lat: number;
  lng: number;
}

/**
 * ピンになる場所だけを、定義の並び順のまま返す。
 * derivedLocations は投稿から導出された場所ごとの座標（任意）。
 */
export function pinnablePlaces(
  places: readonly Place[],
  derivedLocations: ReadonlyMap<string, PlaceLocation> = new Map(),
): PinnablePlace[] {
  const result: PinnablePlace[] = [];
  for (const place of places) {
    const location = resolvePlaceLocation(place, derivedLocations);
    if (location) {
      result.push({ place, lat: location.lat, lng: location.lng });
    }
  }
  return result;
}

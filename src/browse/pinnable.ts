// 地図にピンを置ける場所（座標を持つ場所）の抽出。純粋関数。
//
// 場所定義（data/places.ts）の location は、座標が確認できた場所だけが持つ。
// 座標の無い場所はピンに出さず、地図ページの場所リストからのみ入れる
// （Issue #30）。ここでは定義の並び順を保ったまま、座標持ちだけを抜き出す。

import type { Place } from "../data/places.ts";

/** ピン表示用に、場所定義へ緯度経度を平たく付けた形。 */
export interface PinnablePlace {
  place: Place;
  lat: number;
  lng: number;
}

/** 座標（location）を持つ場所だけを、定義の並び順のまま返す。 */
export function pinnablePlaces(places: readonly Place[]): PinnablePlace[] {
  const result: PinnablePlace[] = [];
  for (const place of places) {
    if (place.location) {
      result.push({ place, lat: place.location.lat, lng: place.location.lng });
    }
  }
  return result;
}

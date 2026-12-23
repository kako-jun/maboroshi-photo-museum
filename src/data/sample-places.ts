// トップページの「場所の一覧」表示用のサンプルデータ。
// （「集まっている写真」フィードと場所ページのゲージは実データ。
//   トップの一覧だけは、実投稿の集計を出す投稿フロー後のスライスまでサンプルのまま。）
//
// 場所の定義そのものは data/places.ts が正本で、ここでは参照するだけ。
// ここに置くのはサンプルの写真メタ（どの面を写したか）と表示用のサムネイル色だけ。
// 復元ゲージの表示は state/gauge.ts の computeGauge で定義＋写真メタから導く。
// ページ側に「表示サンプル」である旨を明記すること。
//
// 充足率（復元ゲージ %）と写真枚数は承認モック（トップページモック v6）の
// 例示値に合わせている。一方「あと○面」の残数は computeGauge が場所定義から
// 導出するため、モックの例示値（あと2面/4面/1面）とは異なる。モック側の率と
// 残数は、整数の面数では両立しない例示値だったための意図的な差異であり、
// 表示は常に定義から導出した残数が正になる。

import type { PhotoMeta } from "../state/gauge.ts";
import { PLACES, type Place } from "./places.ts";

export interface SamplePlace {
  /** 場所定義（data/places.ts の正本への参照）。 */
  definition: Place;
  photos: readonly PhotoMeta[];
  /** サムネイル色ブロックのクラス（実写真が無い間の仮置き）。 */
  thumbClass: "t1" | "t2" | "t3" | "t4";
}

/** 面ごとの写真枚数から PhotoMeta の列を組み立てる（サンプルデータ生成用）。 */
function buildPhotos(placeId: string, counts: readonly (readonly [facetId: string, count: number])[]): PhotoMeta[] {
  const photos: PhotoMeta[] = [];
  for (const [facetId, count] of counts) {
    for (let i = 1; i <= count; i++) {
      photos.push({ id: `${placeId}-${facetId}-${i}`, placeId, facetId });
    }
  }
  return photos;
}

function placeById(placeId: string): Place {
  const place = PLACES.find((p) => p.id === placeId);
  if (place === undefined) throw new Error(`unknown sample place: ${placeId}`);
  return place;
}

export const SAMPLE_PLACES: readonly SamplePlace[] = [
  {
    definition: placeById("daiei-kanazawa"),
    photos: buildPhotos("daiei-kanazawa", [
      ["north", 6],
      ["south", 5],
      ["east", 4],
      ["sign", 4],
      ["interior-1f", 4],
    ]),
    thumbClass: "t1",
  },
  {
    definition: placeById("saigawa-pool"),
    photos: buildPhotos("saigawa-pool", [
      ["north", 3],
      ["poolside", 3],
      ["diving", 2],
      ["entrance", 2],
      ["sign", 1],
    ]),
    thumbClass: "t2",
  },
  {
    definition: placeById("kosaka-station"),
    photos: buildPhotos("kosaka-station", [
      ["station-building", 3],
      ["platform", 3],
      ["sign", 2],
      ["track", 2],
      ["waiting-room", 2],
      ["north", 1],
      ["south", 1],
      ["east", 1],
      ["west", 2],
    ]),
    thumbClass: "t3",
  },
  {
    definition: placeById("hokuriku-shokudo"),
    photos: buildPhotos("hokuriku-shokudo", [
      ["north", 8],
      ["south", 7],
      ["entrance", 6],
      ["sign", 5],
      ["interior", 9],
      ["kitchen", 7],
    ]),
    thumbClass: "t4",
  },
];

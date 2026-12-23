// トップページの「場所の一覧」表示用のサンプルデータ。
// （「集まっている写真」フィードは実データ。場所定義と実投稿のひも付けは場所ページのスライスで扱う。）
//
// 場所の定義（必要な面の一覧）と写真メタ（どの面を写したか）の組になっていて、
// 復元ゲージの表示は state/gauge.ts の computeGauge でこのデータから導く。
// ページ側に「表示サンプル」である旨を明記すること。
//
// 充足率（復元ゲージ %）と写真枚数は承認モック（トップページモック v6）の
// 例示値に合わせている。一方「あと○面」の残数は computeGauge が場所定義から
// 導出するため、モックの例示値（あと2面/4面/1面）とは異なる。モック側の率と
// 残数は、整数の面数では両立しない例示値だったための意図的な差異であり、
// 表示は常に定義から導出した残数が正になる。

import type { PhotoMeta, PlaceDefinition } from "../state/gauge.ts";

export interface SamplePlace {
  definition: PlaceDefinition;
  photos: readonly PhotoMeta[];
  /** 「1998年閉店」のような場所の素性メモ。 */
  eraNote: string;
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

export const SAMPLE_PLACES: readonly SamplePlace[] = [
  {
    definition: {
      id: "daiei-kanazawa",
      name: "金沢・ダイエー跡",
      facets: [
        { id: "north", label: "北面" },
        { id: "south", label: "南面" },
        { id: "east", label: "東面" },
        { id: "west", label: "西面" },
        { id: "sign", label: "看板" },
        { id: "entrance", label: "入口" },
        { id: "interior-1f", label: "内部1F" },
        { id: "interior-2f", label: "内部2F" },
      ],
    },
    photos: buildPhotos("daiei-kanazawa", [
      ["north", 6],
      ["south", 5],
      ["east", 4],
      ["sign", 4],
      ["interior-1f", 4],
    ]),
    eraNote: "1998年閉店",
    thumbClass: "t1",
  },
  {
    definition: {
      id: "saigawa-pool",
      name: "犀川プール",
      facets: [
        { id: "north", label: "北面" },
        { id: "south", label: "南面" },
        { id: "east", label: "東面" },
        { id: "west", label: "西面" },
        { id: "poolside", label: "プールサイド" },
        { id: "diving", label: "飛び込み台" },
        { id: "changing", label: "更衣室" },
        { id: "entrance", label: "入口" },
        { id: "sign", label: "看板" },
        { id: "interior", label: "内部" },
        { id: "aerial", label: "空撮" },
        { id: "night", label: "夜景" },
        { id: "winter", label: "冬季" },
      ],
    },
    photos: buildPhotos("saigawa-pool", [
      ["north", 3],
      ["poolside", 3],
      ["diving", 2],
      ["entrance", 2],
      ["sign", 1],
    ]),
    eraNote: "2009年閉鎖",
    thumbClass: "t2",
  },
  {
    definition: {
      id: "kosaka-station",
      name: "廃線・小坂駅",
      facets: [
        { id: "station-building", label: "駅舎" },
        { id: "platform", label: "ホーム" },
        { id: "sign", label: "駅名標" },
        { id: "track", label: "線路側" },
        { id: "waiting-room", label: "待合室" },
        { id: "north", label: "北面" },
        { id: "south", label: "南面" },
        { id: "east", label: "東面" },
        { id: "west", label: "西面" },
        { id: "entrance", label: "入口" },
        { id: "aerial", label: "空撮" },
      ],
    },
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
    eraNote: "2005年廃駅",
    thumbClass: "t3",
  },
  {
    definition: {
      id: "hokuriku-shokudo",
      name: "旧・北陸駅前食堂",
      facets: [
        { id: "north", label: "北面" },
        { id: "south", label: "南面" },
        { id: "entrance", label: "入口" },
        { id: "sign", label: "看板" },
        { id: "interior", label: "店内" },
        { id: "kitchen", label: "厨房" },
      ],
    },
    photos: buildPhotos("hokuriku-shokudo", [
      ["north", 8],
      ["south", 7],
      ["entrance", 6],
      ["sign", 5],
      ["interior", 9],
      ["kitchen", 7],
    ]),
    eraNote: "1987年閉店",
    thumbClass: "t4",
  },
];

// 場所定義の正本（編集データ）。
//
// 場所の定義（場所ID・名前・時代メモ）はここにだけ置く。
// 定義は不変で、進捗（どれだけ集まったか）は持たない。進捗は投稿
// （Nostr イベント）から都度導く（定義と実行時状態の分離）。
//
// 投稿とのひも付けはタグ規約による: 写真投稿に ["place", "<場所ID>"] を
// 付ける（規約の正本は docs/architecture.md の「投稿タグ規約（place）」）。
// 投稿は「場所＋写真（＋任意の日付）」だけで、写真ごとに属性を選ばせる
// 仕様は持たない（投稿する人の負担にしない。写真に「映っている面」を
// 選ばせる仕様は 2026-12-24 に kako の指示で全廃した。経緯は docs/spec.md）。
//
// location（緯度経度）は地図のピン用の任意項目。判明している場所だけが持ち、
// 不明な場所には値を入れない（推測で埋めない）。定義に座標の無い場所でも、
// 投稿で採用された座標（place-location タグ）からピンが導出されることがある
// （導出規則は docs/architecture.md の「場所のピン」、解決は
// browse/place-location.ts の resolvePlaceLocation）。

/** 場所の所在地（地図のピン用）。判明している場合だけ持つ。 */
export interface PlaceLocation {
  lat: number;
  lng: number;
}

/** 場所定義の正本の1件。進捗は持たない（不変）。 */
export interface Place {
  /** 場所ID（組み込み定義ではスラッグ、定義イベントの場所ではイベントID）。 */
  id: string;
  /** 場所名。 */
  name: string;
  /** 「1981年開店・2005年閉店」のような場所の素性メモ。 */
  eraNote: string;
  /** 所在地。不明な場所は持たない。 */
  location?: PlaceLocation;
}

export const PLACES: readonly Place[] = [
  {
    id: "daiei-kanazawa",
    name: "金沢・ダイエー跡",
    eraNote: "1981年開店・2005年閉店",
    // 実在したダイエー金沢店（1981〜2005）の跡地。金沢市武蔵ヶ辻の
    // 金沢三和東洋ビルに入居していた（跡地は現在のル・キューブ金沢、
    // 2014年開業）。出典: Wikipedia「過去に存在した北陸地区・甲信越地区・
    // 東海地区のダイエーの店舗」「武蔵ヶ辻」。座標は武蔵ヶ辻交差点付近の
    // 街区レベル（武蔵町の街区でジオコーディング確認、2026-12-24）。
    location: { lat: 36.5713, lng: 136.6547 },
  },
  {
    id: "saigawa-pool",
    name: "犀川プール",
    eraNote: "2009年閉鎖",
  },
  {
    id: "kosaka-station",
    name: "廃線・小坂駅",
    eraNote: "2005年廃駅",
  },
  {
    id: "hokuriku-shokudo",
    name: "旧・北陸駅前食堂",
    eraNote: "1987年閉店",
  },
];

/** 場所IDから定義を引く。定義に無いIDは undefined。 */
export function findPlace(placeId: string): Place | undefined {
  return PLACES.find((place) => place.id === placeId);
}

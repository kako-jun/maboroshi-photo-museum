// 探すページの検索まわりの純粋関数（DOM・ネットワークに依存しない）。
// クエリの正規化と、場所定義（data/places.ts）からの絞り込みをここに閉じる。
// 投稿本文の検索（NIP-50）は nostr/client.ts の searchPosts の責務。

import { PLACES, type Place } from "../data/places.ts";

/**
 * 検索クエリを正規化する。
 * 前後の空白を取り除き、途中の連続する空白（半角・全角とも）は半角スペース1つに丸める。
 * 空白だけの入力は空文字になる（＝検索しない）。
 */
export function normalizeQuery(raw: string): string {
  return raw.trim().replace(/\s+/g, " ");
}

/**
 * 場所定義から、名前か時代メモにクエリを含む場所を定義順のまま返す。
 * クエリが空なら何も返さない（未検索と区別するため）。
 * 英字の大小は無視する（「KANAZAWA」のような入力でも id 由来の英字に当たる余地を残す）。
 */
export function matchPlaces(query: string, places: readonly Place[] = PLACES): Place[] {
  if (query === "") return [];
  const needle = query.toLowerCase();
  return places.filter(
    (place) =>
      place.name.toLowerCase().includes(needle) || place.eraNote.toLowerCase().includes(needle),
  );
}

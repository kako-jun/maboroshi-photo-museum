// 場所のピン（座標）の導出。純粋関数＋取得の合成。
//
// 決定事項（kako、2026-12-24）: 座標は場所に付く（1場所1ピン）。
// 場所のピンの出どころは4つあり、優先順位は次のとおり（規約の正本は
// docs/architecture.md の「場所のピン」）:
//   1. 組み込みの場所定義（data/places.ts）の location（確認済みの座標）
//   2. 最新の編集イベント（スライス35）のピン
//      （定義イベントの場所だけが対象。組み込みの場所は編集の対象外）
//   3. 場所の定義イベント（スライス19）に載せられた place-location タグ
//   4. その場所の写真投稿で最も古くに採用された place-location タグ（導出）
// 2 と 3 は解釈・統合時に Place.location へ入る（browse/place-definitions.ts、
// browse/place-edits.ts）ため、このモジュールの導出が扱うのは 4 だけで、
// resolvePlaceLocation は「定義の座標 ?? 導出」で足りる。
// 定義に座標の無い場所でも、誰かの投稿でピンが採用されれば地図に出る。
// 導出はクライアント側で投稿イベントから都度行う（定義と実行時状態の分離）。
//
// 編集イベントがある場所の導出（4）の絞りは次のとおり:
// - 最新の編集にピンがあれば、ピンは編集が決める（2）ため、導出は
//   その場所について行わない。
// - 最新の編集にピンが無ければ（ピンを外す編集）、その編集より前に
//   採用された座標は無効になり、導出の候補は編集より後の採用だけになる
//   （編集後に誰かが写真でピンを採用すれば、それが新しいピンになる）。

import { findPlace, type Place, type PlaceLocation } from "../data/places.ts";
import { fetchTaggedEvents } from "../nostr/client.ts";
import { parsePlaceLocationValue } from "../nostr/place-location.ts";
import type { NostrEvent } from "../nostr/types.ts";
import { firstTagValue, isGeneratedPost, parsePhotoPost } from "./parse.ts";
import { latestPlaceEdits } from "./place-edits.ts";

/**
 * イベントから「場所のピン候補」を取り出す。
 *
 * - ["place", "<場所ID>"] と ["place-location", "<緯度>,<経度>"] の両方が
 *   あり、座標が検証を通る場合だけ候補にする。
 * - ピンは写真投稿に乗せて残す規約のため、写真として表示できない投稿
 *   （画像の無い投稿）は候補にしない（場所の投稿の数え方と揃える）。
 * - 生成物の投稿は候補にしない（ピンは写真の投稿で採用するもの。
 *   生成物にはピンを残さない規約でもある。スライス50）。
 */
export function eventPlaceLocation(
  event: NostrEvent,
): { placeId: string; location: PlaceLocation } | null {
  if (isGeneratedPost(event)) return null;
  const placeId = firstTagValue(event, "place");
  if (placeId === null) return null;
  const raw = firstTagValue(event, "place-location");
  if (raw === null) return null;
  const location = parsePlaceLocationValue(raw);
  if (location === null) return null;
  if (parsePhotoPost(event) === null) return null;
  return { placeId, location };
}

/**
 * イベント群から、場所ごとのピンを導出する（定義の座標は含まない）。
 *
 * 場所ごとに「最も古くに採用された座標」を採る: created_at が最小の
 * 候補を優先し、同点の場合はイベント id の辞書順で小さい方を採る
 * （決定的タイブレーク。入力順に左右されない）。後から別の座標が
 * 投稿されてもピンは動かない（ピンの変更は場所の編集＝スライス35で
 * 行う。編集イベントがある場所の候補の絞りは冒頭のコメントのとおり:
 * 編集にピンがあれば導出せず、ピン無しの編集より前の採用は無効）。
 */
export function derivePlaceLocations(
  events: readonly NostrEvent[],
): Map<string, PlaceLocation> {
  const edits = latestPlaceEdits(events);
  const best = new Map<string, { location: PlaceLocation; createdAt: number; id: string }>();
  for (const event of events) {
    const candidate = eventPlaceLocation(event);
    if (candidate === null) continue;
    // 組み込みの場所は編集の対象外（コードが正）なので、編集イベントが
    // あっても導出には効かせない。
    const edit =
      findPlace(candidate.placeId) === undefined ? edits.get(candidate.placeId) : undefined;
    if (edit !== undefined) {
      // 編集にピンがあれば、ピンは編集が決める（導出はしない）。
      if (edit.location !== undefined) continue;
      // ピン無しの編集より前の採用は、編集のスナップショットで無効。
      // 編集より後の採用（(created_at, id) の順で後）だけが候補になる。
      const afterEdit =
        event.created_at > edit.createdAt ||
        (event.created_at === edit.createdAt && event.id > edit.eventId);
      if (!afterEdit) continue;
    }
    const current = best.get(candidate.placeId);
    if (
      current === undefined ||
      event.created_at < current.createdAt ||
      (event.created_at === current.createdAt && event.id < current.id)
    ) {
      best.set(candidate.placeId, {
        location: candidate.location,
        createdAt: event.created_at,
        id: event.id,
      });
    }
  }
  const result = new Map<string, PlaceLocation>();
  for (const [placeId, entry] of best) {
    result.set(placeId, entry.location);
  }
  return result;
}

/**
 * 場所のピンを解決する: 定義の座標があればそれ、無ければ導出された座標、
 * どちらも無ければ undefined（ピンは立たない）。
 */
export function resolvePlaceLocation(
  place: Place,
  derivedLocations: ReadonlyMap<string, PlaceLocation>,
): PlaceLocation | undefined {
  return place.location ?? derivedLocations.get(place.id);
}

/**
 * 全場所ぶんのピンの導出元（タグ付き投稿）を1回の取得で読み、導出して返す。
 * 地図画面と投稿画面（既にピンがあるかの判定）が使う。
 * 取得失敗時は throw する（呼び出し側が定義だけに倒す等の判断をする）。
 */
export async function loadDerivedPlaceLocations(
  limit = 200,
): Promise<Map<string, PlaceLocation>> {
  const events = await fetchTaggedEvents(limit);
  return derivePlaceLocations(events);
}

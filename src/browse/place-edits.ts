// 場所の編集イベントの解釈と、定義への上書き適用（純粋関数）。
//
// 場所の定義イベントは不変なので、名前・時代メモ・ピンの直しは編集
// イベント（kind 1＋アプリタグ＋["place-edit", "<場所ID>"]）として残し、
// 読み取り側が元の定義へ最新の編集を上書き適用する（スライス35、
// Issue #89。規約の正本は docs/architecture.md の「場所の編集イベント」）。
// 編集は誰でもできる（追加した本人だけに限らない。みんなで直し合う
// ウィキ的な前提で、発行者の鍵は問わない。kako の訂正、2026-12-24）。
// 組み込みの場所（data/places.ts）はアプリ内編集の対象外とし、
// 編集イベントがあっても適用しない（コードが正）。

import { findPlace, type Place, type PlaceLocation } from "../data/places.ts";
import { TAG_MABOROSHI } from "../nostr/constants.ts";
import { PLACE_EDIT_TAG, PLACE_ERA_TAG, PLACE_NAME_TAG } from "../nostr/place-definition.ts";
import { parsePlaceLocationValue } from "../nostr/place-location.ts";
import type { NostrEvent } from "../nostr/types.ts";
import { firstTagValue } from "./parse.ts";

/** 解釈済みの場所の編集（スナップショット）。 */
export interface PlaceEdit {
  /** 編集対象の場所 ID。 */
  placeId: string;
  /** 編集後の場所名。 */
  name: string;
  /** 編集後の時代メモ。無ければ空文字（時代メモを消す編集）。 */
  eraNote: string;
  /**
   * 編集後のピン。place-location が検証を通った場合だけ持つ。
   * 持たない場合は「ピンは無い」が編集の確定内容（定義のピンは復活せず、
   * 写真からの導出もこの編集より前の採用は無効になる。導出側の規則は
   * browse/place-location.ts）。
   */
  location?: PlaceLocation;
  /** 編集イベントの created_at（最新判定に使う）。 */
  createdAt: number;
  /** 編集イベントの id（同点の決定的タイブレークに使う）。 */
  eventId: string;
}

/**
 * 場所の編集イベントを PlaceEdit に解釈する。編集イベントでなければ null。
 *
 * 編集イベントの条件:
 * - kind 1 で、アプリタグ（t = maboroshi-photo-museum）を持つ。
 * - ["place-edit", "<場所ID>"] がある（編集イベントの目印。空は不可）。
 * - ["place-name", "<場所名>"] がある（編集は名前を含むスナップショット。
 *   空は不可）。
 * 時代メモ（place-era）が無ければ空文字、ピン（place-location）が
 * 検証を通れば location に載せる（定義イベントの解釈と同じ流儀）。
 */
export function parsePlaceEditEvent(event: NostrEvent): PlaceEdit | null {
  if (event.kind !== 1) return null;
  const hasAppTag = event.tags.some(
    (tag) => tag[0] === "t" && tag[1] === TAG_MABOROSHI,
  );
  if (!hasAppTag) return null;
  const placeId = firstTagValue(event, PLACE_EDIT_TAG)?.trim();
  if (placeId === undefined || placeId === "") return null;
  const name = firstTagValue(event, PLACE_NAME_TAG)?.trim();
  if (name === undefined || name === "") return null;

  const edit: PlaceEdit = {
    placeId,
    name,
    eraNote: firstTagValue(event, PLACE_ERA_TAG)?.trim() ?? "",
    createdAt: event.created_at,
    eventId: event.id,
  };
  const rawLocation = firstTagValue(event, "place-location");
  if (rawLocation !== null) {
    const location = parsePlaceLocationValue(rawLocation);
    if (location !== null) edit.location = location;
  }
  return edit;
}

/**
 * イベント群から、場所ごとの最新の編集を取り出す（純粋関数）。
 *
 * 「最新の編集が勝つ」: created_at が最大のものを採り、同点の場合は
 * イベント id の辞書順で大きい方を採る（決定的タイブレーク。
 * 入力順に左右されない）。発行者の鍵は問わない（誰の編集でも反映する）。
 */
export function latestPlaceEdits(
  events: readonly NostrEvent[],
): Map<string, PlaceEdit> {
  const best = new Map<string, PlaceEdit>();
  for (const event of events) {
    const edit = parsePlaceEditEvent(event);
    if (edit === null) continue;
    const current = best.get(edit.placeId);
    if (
      current === undefined ||
      edit.createdAt > current.createdAt ||
      (edit.createdAt === current.createdAt && edit.eventId > current.eventId)
    ) {
      best.set(edit.placeId, edit);
    }
  }
  return best;
}

/**
 * 1件の編集を場所へ上書き適用した新しい Place を返す（純粋関数）。
 * 名前・時代メモ・ピンの全体を編集の内容で置き換える（スナップショット）。
 * 編集にピンが無ければ、場所のピンは外れる（location を持たない形にする）。
 */
export function applyPlaceEdit(place: Place, edit: PlaceEdit): Place {
  const result: Place = { id: place.id, name: edit.name, eraNote: edit.eraNote };
  if (edit.location !== undefined) result.location = edit.location;
  return result;
}

/**
 * 場所一覧へ、イベント群から拾った最新の編集を上書き適用する（純粋関数）。
 * 組み込みの場所（data/places.ts）には適用しない（アプリ内編集の対象外で、
 * コードが正）。編集の無い場所はそのまま返す。
 */
export function applyLatestPlaceEdits(
  places: readonly Place[],
  events: readonly NostrEvent[],
): Place[] {
  const edits = latestPlaceEdits(events);
  if (edits.size === 0) return [...places];
  return places.map((place) => {
    if (findPlace(place.id) !== undefined) return place;
    const edit = edits.get(place.id);
    return edit === undefined ? place : applyPlaceEdit(place, edit);
  });
}

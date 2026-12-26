// 場所の定義イベントの解釈と、場所一覧の統合（純粋関数＋取得の合成）。
//
// 利用者が追加した場所は、定義が Nostr イベント（kind 1＋アプリタグ）に
// 残る（スライス19、Issue #57。規約の正本は docs/architecture.md の
// 「場所の定義イベント」）。読み取り側は「組み込み定義（data/places.ts）＋
// 定義イベント」を統合した場所一覧を作り、写真投稿・検索・地図・
// 場所ページ・投稿画面はその一覧に対して従来どおり動く。
// 場所 ID は定義イベントの id そのもの（安定・一意）。
// 名前・時代メモ・ピンの直しは編集イベントとして残り、統合の最後に
// 最新の編集を上書き適用する（スライス35。解釈と適用は
// browse/place-edits.ts、規約の正本は docs/architecture.md の
// 「場所の編集イベント」）。

import { PLACES, findPlace, type Place } from "../data/places.ts";
import { fetchTaggedEvents } from "../nostr/client.ts";
import { TAG_MABOROSHI } from "../nostr/constants.ts";
import { PLACE_EDIT_TAG, PLACE_ERA_TAG, PLACE_NAME_TAG } from "../nostr/place-definition.ts";
import { parsePlaceLocationValue } from "../nostr/place-location.ts";
import type { NostrEvent } from "../nostr/types.ts";
import { firstTagValue } from "./parse.ts";
import { applyLatestPlaceEdits } from "./place-edits.ts";

/**
 * 場所の定義イベントを Place に解釈する。定義イベントでなければ null。
 *
 * 定義イベントの条件:
 * - kind 1 で、アプリタグ（t = maboroshi-photo-museum）を持つ。
 * - ["place-name", "<場所名>"] がある（定義イベントの目印。写真投稿には付かない）。
 * - ["place-edit", "<場所ID>"] が無い（編集イベントは place-name も持つため、
 *   これで区別する。編集イベントは定義として解釈しない。スライス35）。
 * 時代メモ（place-era）が無ければ空文字、ピン（place-location）が
 * 検証を通れば location に載せる（導出の優先順位は docs/architecture.md）。
 * 定義が持つのは名前・時代メモ・ピンだけ（「集める面」の仕様は
 * 2026-12-24 に全廃したため、place-facet タグは読まない）。
 */
export function parsePlaceDefinitionEvent(event: NostrEvent): Place | null {
  if (event.kind !== 1) return null;
  const hasAppTag = event.tags.some(
    (tag) => tag[0] === "t" && tag[1] === TAG_MABOROSHI,
  );
  if (!hasAppTag) return null;
  if (firstTagValue(event, PLACE_EDIT_TAG) !== null) return null;
  const name = firstTagValue(event, PLACE_NAME_TAG)?.trim();
  if (name === undefined || name === "") return null;

  const place: Place = {
    id: event.id,
    name,
    eraNote: firstTagValue(event, PLACE_ERA_TAG)?.trim() ?? "",
  };
  const rawLocation = firstTagValue(event, "place-location");
  if (rawLocation !== null) {
    const location = parsePlaceLocationValue(rawLocation);
    if (location !== null) place.location = location;
  }
  return place;
}

/**
 * イベント群から場所一覧を統合する（純粋関数）。
 *
 * - 組み込み定義（places.ts）を先頭に定義順のまま置き、正とする。
 * - 定義イベントから解釈できた場所を、定義イベントの created_at の古い順
 *   （同点はイベント id の辞書順で小さい方）に追加していく。
 * - 同じ ID の重複は最初のものを正とする（組み込みと ID が衝突する
 *   定義イベントは、組み込みが勝つので追加しない）。
 * - 最後に、編集イベントの最新のものを定義イベントの場所へ上書き適用する
 *   （スライス35。組み込みには適用しない。browse/place-edits.ts）。
 */
export function mergePlaceDefinitions(
  events: readonly NostrEvent[],
  builtIns: readonly Place[] = PLACES,
): Place[] {
  const seen = new Set<string>();
  const result: Place[] = [];
  for (const place of builtIns) {
    if (seen.has(place.id)) continue;
    seen.add(place.id);
    result.push(place);
  }
  const candidates: { place: Place; createdAt: number }[] = [];
  for (const event of events) {
    const place = parsePlaceDefinitionEvent(event);
    if (place !== null) candidates.push({ place, createdAt: event.created_at });
  }
  candidates.sort(
    (a, b) =>
      a.createdAt - b.createdAt ||
      (a.place.id < b.place.id ? -1 : a.place.id > b.place.id ? 1 : 0),
  );
  for (const { place } of candidates) {
    if (seen.has(place.id)) continue;
    seen.add(place.id);
    result.push(place);
  }
  return applyLatestPlaceEdits(result, events);
}

/**
 * イベント群から、指定 ID の場所の定義イベントを解釈して返す。
 * 組み込み定義に無い場所のピンの解決（place-feed の loadPlacePosts）が使う。
 * 該当する定義イベントが無ければ null。
 */
export function findPlaceDefinition(
  events: readonly NostrEvent[],
  placeId: string,
): Place | null {
  const event = events.find((candidate) => candidate.id === placeId);
  if (event === undefined) return null;
  return parsePlaceDefinitionEvent(event);
}

/**
 * 場所ページへの URL。組み込みの場所は静的ページ（/place/<場所ID>/）、
 * 定義イベントの場所は静的生成できないため、クライアント側で定義を
 * 引く汎用ページ（/place/?id=<場所ID>）へ送る。
 */
export function placePageHref(place: Place): string {
  return findPlace(place.id) !== undefined
    ? `/place/${place.id}/`
    : `/place/?id=${place.id}`;
}

/**
 * タグ付きイベントを1回取得し、統合した場所一覧を返す。
 * 取得失敗時は throw する（呼び出し側が組み込みだけに倒す等の判断をする）。
 */
export async function loadMergedPlaces(limit = 200): Promise<Place[]> {
  const events = await fetchTaggedEvents(limit);
  return mergePlaceDefinitions(events);
}

let sharedMergedPlaces: Promise<Place[]> | null = null;

/**
 * loadMergedPlaces の共有版。同じ画面の複数の島（地図・一覧など）が
 * 取得を二重に走らせないよう、最初の呼び出しの Promise を共有する。
 * 失敗した場合は共有を破棄し、次の呼び出しで取得し直せるようにする
 * （place-feed の loadAllPlacePostsShared と同じ流儀）。
 */
export function loadMergedPlacesShared(limit = 200): Promise<Place[]> {
  if (sharedMergedPlaces === null) {
    sharedMergedPlaces = loadMergedPlaces(limit).catch((error: unknown) => {
      sharedMergedPlaces = null;
      throw error;
    });
  }
  return sharedMergedPlaces;
}

/**
 * 共有取得のキャッシュを破棄する。場所追加・場所編集で内容が変わった
 * あと、パネル表示時の再取得（browse/content-changed.ts）が新しい取得を
 * 走らせるために使う（place-feed の invalidateAllPlaceDataShared と同じ作法）。
 */
export function invalidateMergedPlacesShared(): void {
  sharedMergedPlaces = null;
}

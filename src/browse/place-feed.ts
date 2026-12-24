// 場所ページの読み込み。取得（nostr/client）と変換（browse/parse）の合成だけを行う。
//
// リレーのフィルタ（NIP-01）は単一文字のタグ名しか絞れないため、place タグでの
// 絞り込みは取得後にクライアント側で行う（タグ付き投稿をまとめて取り、
// parsePhotoMeta で場所が一致するものだけを残す）。

import { findPlace, type Place, type PlaceLocation } from "../data/places.ts";
import { fetchTaggedEvents } from "../nostr/client.ts";
import type { NostrEvent } from "../nostr/types.ts";
import type { PhotoMeta } from "../state/gauge.ts";
import { parsePhotoMeta, parsePhotoPost, type PhotoPost } from "./parse.ts";
import { findPlaceDefinition, mergePlaceDefinitions } from "./place-definitions.ts";
import { derivePlaceLocations } from "./place-location.ts";
import { applyAuthorNames, loadAuthorNames, withAuthorNames } from "./profiles.ts";

/** 場所ページの表示データ。写真一覧と、ゲージ算出用の写真メタ（同じ投稿の組）。 */
export interface PlacePosts {
  posts: PhotoPost[];
  metas: PhotoMeta[];
  /**
   * 場所のピン（組み込み定義の座標 ＞ 定義イベントのピン ＞ 同じ取得の
   * 投稿から導出された座標の優先順位で解決）。どれも無ければ
   * undefined（ピンは立たない）。
   */
  location?: PlaceLocation;
}

/**
 * 取得済みイベントを場所ごとに振り分ける（純粋な振り分け）。
 *
 * - place タグが場所を指す投稿だけを入れる（face タグの有無は問わない）。
 * - 写真の無い投稿は数えない（ゲージは写真の充足で測る）。写真として表示できる
 *   投稿だけを posts / metas の両方に同じ順（新しい順）で入れる。
 */
function collectPlacePosts(events: readonly NostrEvent[]): Map<string, PlacePosts> {
  const byPlace = new Map<string, PlacePosts>();
  for (const event of events) {
    const meta = parsePhotoMeta(event);
    if (meta === null) continue;
    const post = parsePhotoPost(event);
    if (post === null) continue;
    let entry = byPlace.get(meta.placeId);
    if (entry === undefined) {
      entry = { posts: [], metas: [] };
      byPlace.set(meta.placeId, entry);
    }
    entry.posts.push(post);
    entry.metas.push(meta);
  }
  return byPlace;
}

/**
 * 指定した場所の写真投稿をリレーから取得する。
 * 投稿者の表示名（kind:0）が引ければ authorLabel を名前で出す（profiles.ts）。
 * 取得失敗時は throw する（呼び出し側が失敗表示を出す）。
 */
export async function loadPlacePosts(placeId: string, limit = 200): Promise<PlacePosts> {
  const events = await fetchTaggedEvents(limit);
  const entry = collectPlacePosts(events).get(placeId) ?? { posts: [], metas: [] };
  // ピンは同じ取得のイベントから解決する（追加の取得はしない）。優先順位は
  // 「組み込み定義 ＞ 定義イベントのピン ＞ 投稿で最も古い採用」
  // （docs/architecture.md の「場所のピン」）。
  const location =
    findPlace(placeId)?.location ??
    findPlaceDefinition(events, placeId)?.location ??
    derivePlaceLocations(events).get(placeId);
  return { posts: await withAuthorNames(entry.posts), metas: entry.metas, location };
}

/** 全場所ぶんの読み込み結果。統合した場所一覧と、場所ごとの投稿の組。 */
export interface AllPlaceData {
  /** 組み込み定義＋定義イベントを統合した場所一覧（place-definitions.ts）。 */
  places: Place[];
  /** 場所IDで引く投稿の組。投稿の無い場所は現れない（呼び出し側は空として扱う）。 */
  byPlace: ReadonlyMap<string, PlacePosts>;
}

/**
 * 全場所ぶんをまとめて1回の取得で読む中核。場所一覧の統合（定義イベントの
 * 解釈）と投稿の振り分けは、同じ取得のイベントから行う（追加の取得はしない）。
 * 表示名の解決も全場所ぶんまとめて1回だけ行う（場所ごとに取得を走らせない）。
 */
async function loadAll(limit: number): Promise<AllPlaceData> {
  const events = await fetchTaggedEvents(limit);
  const places = mergePlaceDefinitions(events);
  const byPlace = collectPlacePosts(events);
  const allPosts = [...byPlace.values()].flatMap((entry) => entry.posts);
  if (allPosts.length === 0) return { places, byPlace };
  const names = await loadAuthorNames(allPosts.map((post) => post.pubkey));
  if (names.size === 0) return { places, byPlace };
  const named = new Map<string, PlacePosts>();
  for (const [placeId, entry] of byPlace) {
    named.set(placeId, { posts: applyAuthorNames(entry.posts, names), metas: entry.metas });
  }
  return { places, byPlace: named };
}

/**
 * 全場所ぶんの写真投稿と場所一覧をまとめて1回の取得で読む。
 * トップページの場所一覧（場所ごとのゲージ表示と、定義イベントで追加された
 * 場所の表示）が使う。取得失敗時は throw する（呼び出し側が失敗表示を出す）。
 */
export async function loadAllPlaceData(limit = 200): Promise<AllPlaceData> {
  return loadAll(limit);
}

/**
 * 全場所ぶんの写真投稿をまとめて1回の取得で読み、場所IDで引ける Map にして返す。
 * 振り分けは loadPlacePosts と同じ collectPlacePosts を共有する。
 * 投稿の無い場所は Map に現れない（呼び出し側は空として扱う）。
 * 取得失敗時は throw する（呼び出し側が失敗表示を出す）。
 */
export async function loadAllPlacePosts(limit = 200): Promise<ReadonlyMap<string, PlacePosts>> {
  return (await loadAll(limit)).byPlace;
}

let sharedAllPlaceData: Promise<AllPlaceData> | null = null;

/**
 * loadAllPlaceData の共有版。トップページの複数の島（場所カード・活動ログ）が
 * 同じ取得を二重に走らせないよう、最初の呼び出しの Promise をモジュール内で
 * 共有する。失敗した場合は共有を破棄し、次の呼び出し（再読み込み）で
 * 取得し直せるようにする。
 */
export function loadAllPlaceDataShared(limit = 200): Promise<AllPlaceData> {
  if (sharedAllPlaceData === null) {
    sharedAllPlaceData = loadAllPlaceData(limit).catch((error: unknown) => {
      sharedAllPlaceData = null;
      throw error;
    });
  }
  return sharedAllPlaceData;
}

let sharedAllPlacePosts: Promise<ReadonlyMap<string, PlacePosts>> | null = null;

/**
 * loadAllPlacePosts の共有版。トップページの複数の島（場所カード・協力
 * ストリップ・活動ログ）が同じ取得を二重に走らせないよう、最初の呼び出しの
 * Promise をモジュール内で共有する。実体は loadAllPlaceDataShared と同じ
 * 1回の取得で、こちらは投稿の組だけを返す。失敗した場合は共有を破棄し、
 * 次の呼び出し（再読み込み）で取得し直せるようにする。
 */
export function loadAllPlacePostsShared(
  limit = 200,
): Promise<ReadonlyMap<string, PlacePosts>> {
  if (sharedAllPlacePosts === null) {
    sharedAllPlacePosts = loadAllPlaceDataShared(limit)
      .then((data) => data.byPlace)
      .catch((error: unknown) => {
        sharedAllPlacePosts = null;
        throw error;
      });
  }
  return sharedAllPlacePosts;
}

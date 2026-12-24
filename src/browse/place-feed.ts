// 場所ページの読み込み。取得（nostr/client）と変換（browse/parse）の合成だけを行う。
//
// リレーのフィルタ（NIP-01）は単一文字のタグ名しか絞れないため、place タグでの
// 絞り込みは取得後にクライアント側で行う（タグ付き投稿をまとめて取り、
// parsePhotoMeta で場所が一致するものだけを残す）。

import { findPlace, type PlaceLocation } from "../data/places.ts";
import { fetchTaggedEvents } from "../nostr/client.ts";
import type { NostrEvent } from "../nostr/types.ts";
import type { PhotoMeta } from "../state/gauge.ts";
import { parsePhotoMeta, parsePhotoPost, type PhotoPost } from "./parse.ts";
import { derivePlaceLocations } from "./place-location.ts";
import { applyAuthorNames, loadAuthorNames, withAuthorNames } from "./profiles.ts";

/** 場所ページの表示データ。写真一覧と、ゲージ算出用の写真メタ（同じ投稿の組）。 */
export interface PlacePosts {
  posts: PhotoPost[];
  metas: PhotoMeta[];
  /**
   * 場所のピン（定義の座標があればそれ、無ければ同じ取得の投稿から
   * 導出された座標）。どちらも無ければ undefined（ピンは立たない）。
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
  // ピンは同じ取得の投稿から導出する（追加の取得はしない）。
  const location = findPlace(placeId)?.location ?? derivePlaceLocations(events).get(placeId);
  return { posts: await withAuthorNames(entry.posts), metas: entry.metas, location };
}

/**
 * 全場所ぶんの写真投稿をまとめて1回の取得で読み、場所IDで引ける Map にして返す。
 * トップページの場所一覧（場所ごとのゲージ表示）が使う。取得は1回だけで、
 * 振り分けは loadPlacePosts と同じ collectPlacePosts を共有する。
 * 投稿の無い場所は Map に現れない（呼び出し側は空として扱う）。
 * 取得失敗時は throw する（呼び出し側が失敗表示を出す）。
 */
export async function loadAllPlacePosts(limit = 200): Promise<ReadonlyMap<string, PlacePosts>> {
  const events = await fetchTaggedEvents(limit);
  const byPlace = collectPlacePosts(events);
  // 表示名の解決は全場所ぶんまとめて1回だけ行う（場所ごとに取得を走らせない）。
  const allPosts = [...byPlace.values()].flatMap((entry) => entry.posts);
  if (allPosts.length === 0) return byPlace;
  const names = await loadAuthorNames(allPosts.map((post) => post.pubkey));
  if (names.size === 0) return byPlace;
  const result = new Map<string, PlacePosts>();
  for (const [placeId, entry] of byPlace) {
    result.set(placeId, { posts: applyAuthorNames(entry.posts, names), metas: entry.metas });
  }
  return result;
}

let sharedAllPlacePosts: Promise<ReadonlyMap<string, PlacePosts>> | null = null;

/**
 * loadAllPlacePosts の共有版。トップページの複数の島（場所カード・協力
 * ストリップ・活動ログ）が同じ取得を二重に走らせないよう、最初の呼び出しの
 * Promise をモジュール内で共有する。失敗した場合は共有を破棄し、
 * 次の呼び出し（再読み込み）で取得し直せるようにする。
 */
export function loadAllPlacePostsShared(
  limit = 200,
): Promise<ReadonlyMap<string, PlacePosts>> {
  if (sharedAllPlacePosts === null) {
    sharedAllPlacePosts = loadAllPlacePosts(limit).catch((error: unknown) => {
      sharedAllPlacePosts = null;
      throw error;
    });
  }
  return sharedAllPlacePosts;
}

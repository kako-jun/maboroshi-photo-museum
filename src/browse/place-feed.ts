// 場所ページの読み込み。取得（nostr/client）と変換（browse/parse）の合成だけを行う。
//
// リレーのフィルタ（NIP-01）は単一文字のタグ名しか絞れないため、place タグでの
// 絞り込みは取得後にクライアント側で行う（タグ付き投稿をまとめて取り、
// parsePhotoPlaceId で場所が一致するものだけを残す）。

import { type Place, type PlaceLocation } from "../data/places.ts";
import { fetchTaggedEvents } from "../nostr/client.ts";
import type { NostrEvent } from "../nostr/types.ts";
import { parsePhotoPlaceId, parsePhotoPost, type PhotoPost } from "./parse.ts";
import { mergePlaceDefinitions } from "./place-definitions.ts";
import { derivePlaceLocations } from "./place-location.ts";
import { applyAuthorNames, loadAuthorNames, withAuthorNames } from "./profiles.ts";

/** 場所ページの表示データ。その場所の写真投稿の一覧。 */
export interface PlacePosts {
  /** 本物の写真の投稿（集まり具合の集計と「集まった写真」の区画の対象）。 */
  posts: PhotoPost[];
  /**
   * 生成物（AI で生成した画像・動画）の投稿（スライス50）。
   * 写真とは分けて「生成された姿」の区画に出す。集まり具合（写真の
   * 枚数・協力者数）には数えないため、posts とは別の組で持つ。
   */
  generatedPosts: PhotoPost[];
  /**
   * 場所のピン（組み込み定義の座標 ＞ 編集イベントのピン ＞ 定義イベント
   * のピン ＞ 同じ取得の投稿から導出された座標の優先順位で解決。
   * 編集と導出の関係は docs/architecture.md の「場所のピン」）。
   * どれも無ければ undefined（ピンは立たない）。
   */
  location?: PlaceLocation;
}

/**
 * 取得済みイベントを場所ごとに振り分ける（純粋な振り分け）。
 *
 * - place タグが場所を指す投稿だけを入れる（写真ごとの属性タグは読まない）。
 * - 写真の無い投稿は数えない（進み具合は写真の枚数で測る）。写真として
 *   表示できる投稿だけを posts に新しい順で入れる。
 * - 生成物の投稿は posts には入れず、generatedPosts に分ける
 *   （写真と混ぜない・集まり具合に数えない。スライス50）。
 */
function collectPlacePosts(events: readonly NostrEvent[]): Map<string, PlacePosts> {
  const byPlace = new Map<string, PlacePosts>();
  for (const event of events) {
    const placeId = parsePhotoPlaceId(event);
    if (placeId === null) continue;
    const post = parsePhotoPost(event);
    if (post === null) continue;
    let entry = byPlace.get(placeId);
    if (entry === undefined) {
      entry = { posts: [], generatedPosts: [] };
      byPlace.set(placeId, entry);
    }
    if (post.generated) {
      entry.generatedPosts.push(post);
    } else {
      entry.posts.push(post);
    }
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
  const entry = collectPlacePosts(events).get(placeId) ?? { posts: [], generatedPosts: [] };
  // ピンは同じ取得のイベントから解決する（追加の取得はしない）。実効の
  // 定義（組み込み／定義イベント＋最新の編集の上書き）は統合一覧から
  // 引き、その location を最優先に、無ければ投稿からの導出を使う。
  // 優先順位は「組み込み定義 ＞ 編集イベントのピン ＞ 定義イベントの
  // ピン ＞ 投稿で最も古い採用」（docs/architecture.md の「場所のピン」）。
  const place = mergePlaceDefinitions(events).find(
    (candidate) => candidate.id === placeId,
  );
  const location = place?.location ?? derivePlaceLocations(events).get(placeId);
  const named = await withAuthorNames([...entry.posts, ...entry.generatedPosts]);
  return {
    posts: named.slice(0, entry.posts.length),
    generatedPosts: named.slice(entry.posts.length),
    location,
  };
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
  const allPosts = [...byPlace.values()].flatMap((entry) => [
    ...entry.posts,
    ...entry.generatedPosts,
  ]);
  if (allPosts.length === 0) return { places, byPlace };
  const names = await loadAuthorNames(allPosts.map((post) => post.pubkey));
  if (names.size === 0) return { places, byPlace };
  const named = new Map<string, PlacePosts>();
  for (const [placeId, entry] of byPlace) {
    named.set(placeId, {
      posts: applyAuthorNames(entry.posts, names),
      generatedPosts: applyAuthorNames(entry.generatedPosts, names),
    });
  }
  return { places, byPlace: named };
}

/**
 * 全場所ぶんの写真投稿と場所一覧をまとめて1回の取得で読む。
 * トップページの場所一覧（場所ごとの集まり具合の表示と、定義イベントで
 * 追加された場所の表示）が使う。取得失敗時は throw する（呼び出し側が失敗表示を出す）。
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

/**
 * 共有取得のキャッシュを破棄する。投稿・場所追加・場所編集で内容が
 * 変わったあと、パネル表示時の再取得（browse/content-changed.ts）が
 * 古い取得結果ではなく新しい取得を走らせるために使う。破棄後に
 * loadAllPlaceDataShared を呼んだ島が新しい取得を始め、同時の他の島は
 * それを共有する。
 */
export function invalidateAllPlaceDataShared(): void {
  sharedAllPlaceData = null;
  sharedAllPlacePosts = null;
}

let sharedAllPlacePosts: Promise<ReadonlyMap<string, PlacePosts>> | null = null;

/**
 * loadAllPlacePosts の共有版。トップページの複数の島（場所カード・活動
 * ログ）が同じ取得を二重に走らせないよう、最初の呼び出しの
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

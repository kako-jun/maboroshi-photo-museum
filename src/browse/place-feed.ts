// 場所ページの読み込み。取得（nostr/client）と変換（browse/parse）の合成だけを行う。
//
// リレーのフィルタ（NIP-01）は単一文字のタグ名しか絞れないため、place タグでの
// 絞り込みは取得後にクライアント側で行う（タグ付き投稿をまとめて取り、
// parsePhotoMeta で場所が一致するものだけを残す）。

import { fetchTaggedEvents } from "../nostr/client.ts";
import type { PhotoMeta } from "../state/gauge.ts";
import { parsePhotoMeta, parsePhotoPost, type PhotoPost } from "./parse.ts";

/** 場所ページの表示データ。写真一覧と、ゲージ算出用の写真メタ（同じ投稿の組）。 */
export interface PlacePosts {
  posts: PhotoPost[];
  metas: PhotoMeta[];
}

/**
 * 指定した場所の写真投稿をリレーから取得する。
 *
 * - place タグがその場所を指す投稿だけを残す（face タグの有無は問わない）。
 * - 写真の無い投稿は数えない（ゲージは写真の充足で測る）。写真として表示できる
 *   投稿だけを posts / metas の両方に同じ順（新しい順）で入れる。
 * - 取得失敗時は throw する（呼び出し側が失敗表示を出す）。
 */
export async function loadPlacePosts(placeId: string, limit = 200): Promise<PlacePosts> {
  const events = await fetchTaggedEvents(limit);
  const posts: PhotoPost[] = [];
  const metas: PhotoMeta[] = [];
  for (const event of events) {
    const meta = parsePhotoMeta(event);
    if (meta === null || meta.placeId !== placeId) continue;
    const post = parsePhotoPost(event);
    if (post === null) continue;
    posts.push(post);
    metas.push(meta);
  }
  return { posts, metas };
}

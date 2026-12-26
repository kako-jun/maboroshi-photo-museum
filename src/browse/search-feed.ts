// 探すページの投稿検索の読み込み。取得（nostr/client）と変換（browse/parse）の
// 合成だけを行う（feed.ts / own-feed.ts と同じ作法）。

import { searchPosts } from "../nostr/client.ts";
import { parsePhotoPost, type PhotoPost } from "./parse.ts";
import { withAuthorNames } from "./profiles.ts";

/**
 * 本文にクエリを含むタグ付き投稿を検索リレーから取得し、写真のあるものだけを
 * 表示データにして返す。生成物（AI 生成）の投稿は写真の検索結果には
 * 混ぜない（場所ページの「生成された姿」の区画だけで出す）。
 * 投稿者の表示名（kind:0）が引ければ authorLabel を
 * 名前で出す（profiles.ts）。並びは新しい順（取得層で整列済み）。
 * 取得失敗時は throw する（呼び出し側が失敗表示を出す）。
 */
export async function loadSearchPosts(query: string): Promise<PhotoPost[]> {
  const events = await searchPosts(query);
  const posts: PhotoPost[] = [];
  for (const event of events) {
    const post = parsePhotoPost(event);
    if (post !== null && !post.generated) posts.push(post);
  }
  return withAuthorNames(posts);
}

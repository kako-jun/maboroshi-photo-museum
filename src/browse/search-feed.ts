// 探すページの投稿検索の読み込み。取得（nostr/client）と変換（browse/parse）の
// 合成だけを行う（feed.ts / own-feed.ts と同じ作法）。

import { searchPosts } from "../nostr/client.ts";
import { parsePhotoPost, type PhotoPost } from "./parse.ts";

/**
 * 本文にクエリを含むタグ付き投稿を検索リレーから取得し、写真のあるものだけを
 * 表示データにして返す。並びは新しい順（取得層で整列済み）。
 * 取得失敗時は throw する（呼び出し側が失敗表示を出す）。
 */
export async function loadSearchPosts(query: string): Promise<PhotoPost[]> {
  const events = await searchPosts(query);
  const posts: PhotoPost[] = [];
  for (const event of events) {
    const post = parsePhotoPost(event);
    if (post !== null) posts.push(post);
  }
  return posts;
}

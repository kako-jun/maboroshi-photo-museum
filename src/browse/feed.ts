// 実フィードの読み込み。取得（nostr/client）と変換（browse/parse）の合成だけを行う。

import { fetchTaggedEvents } from "../nostr/client.ts";
import { parsePhotoPost, type PhotoPost } from "./parse.ts";
import { withAuthorNames } from "./profiles.ts";

/**
 * タグ付き投稿をリレーから取得し、写真のあるものだけを表示データにして返す。
 * 投稿者の表示名（kind:0）が引ければ authorLabel を名前で出す（profiles.ts）。
 * 並びは新しい順（取得層で整列済み）。取得失敗時は throw する（呼び出し側が失敗表示を出す）。
 */
export async function loadFeedPosts(): Promise<PhotoPost[]> {
  const events = await fetchTaggedEvents();
  const posts: PhotoPost[] = [];
  for (const event of events) {
    const post = parsePhotoPost(event);
    if (post !== null) posts.push(post);
  }
  return withAuthorNames(posts);
}

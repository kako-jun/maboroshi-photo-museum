// 褒め数・コメント数（カードの関与表示）の読み込み。取得（nostr/client の
// fetchEngagementCounts）と表示用への整形の合成だけを行う（スライス51）。
//
// カードが並ぶグリッド（場所ページ・トップのフィード・マイページ）は、
// 投稿の一覧が揃ったあとにこの関数を1回だけ呼び、投稿 id で引ける
// Map をカードへ渡す（カードごとに取得を走らせない＝N+1 を避ける。
// hanoba の fetchEngagementCountsBatch と同じ作法）。
// 取得の失敗は client 側で空に倒れるため、ここは throw しない
// （カードは数を出さないだけになる）。

import { fetchEngagementCounts } from "../nostr/client.ts";

/** 投稿1件ぶんの関与表示（褒め数・コメント数・自分の褒め）。 */
export interface PostEngagementCounts {
  /** 褒めの数（browse/reactions.ts の数え方＝1人1つ・最新の反応・否定除外）。 */
  reactionCount: number;
  /** コメントの数（browse/comments.ts の数え方＝本物のリプライだけ）。 */
  commentCount: number;
  /** 自分が褒めている場合、その kind:7 の id（トグルの取り消し用）。無ければ undefined。 */
  myReactionId: string | undefined;
}

/**
 * 投稿 id 群の褒め数・コメント数を一括で取得し、id で引ける Map にする。
 * 対象の全 id がキーになる（0件の投稿は数が 0 で入る）。
 */
export async function loadEngagementCounts(
  postIds: readonly string[],
): Promise<Map<string, PostEngagementCounts>> {
  const { reactions, comments, myReactionIds } = await fetchEngagementCounts([...postIds]);
  const result = new Map<string, PostEngagementCounts>();
  for (const id of postIds) {
    result.set(id, {
      reactionCount: reactions.get(id) ?? 0,
      commentCount: comments.get(id) ?? 0,
      myReactionId: myReactionIds.get(id),
    });
  }
  return result;
}

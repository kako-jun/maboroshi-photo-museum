// タグ関連の純粋関数。
//
// 契約:
//   自動付与タグは [[\"t\",\"maboroshi-photo-museum\"],[\"client\",\"maboroshi-photo-museum\"]]
//   （この順序）。t タグがフィードの絞り込みと nostr-keep-relay の蓄積対象の識別子になり、
//   client タグは出自の明示（可視性には影響しない）。
//   ここにあるのは書き込み側のタグ生成だけ。集約（読み取り）の検索は browse/ 側の責務。

import { CLIENT_NAME, TAG_MABOROSHI } from "./constants.ts";

/**
 * 全投稿に自動付与するタグを返す。
 * 厳密にこの順序: [[\"t\",\"maboroshi-photo-museum\"],[\"client\",\"maboroshi-photo-museum\"]]。
 * 呼ぶたびに新しい配列を返す（共有参照を破壊されないため）。
 */
export function buildAutoTags(): string[][] {
  return [
    ["t", TAG_MABOROSHI],
    ["client", CLIENT_NAME],
  ];
}

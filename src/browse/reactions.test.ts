// 褒め（kind:7 リアクション）集計の純粋関数のテスト。数え方は hanoba と
// 同じ（1人1つ・最新の反応を採用・否定は数えない）ことを固定する。

import { describe, expect, it } from "vitest";
import type { NostrEvent } from "../nostr/types.ts";
import { countLikes, countLikesByEvent, isLike, latestReaction } from "./reactions.ts";

function reaction(partial: Partial<NostrEvent> & { id: string }): NostrEvent {
  return {
    pubkey: "pk-a",
    created_at: 100,
    kind: 7,
    tags: [["e", "post-1"]],
    content: "+",
    sig: "sig",
    ...partial,
  };
}

describe("isLike", () => {
  it("否定（-）だけを除外し、+・空・絵文字は褒めとして扱う", () => {
    expect(isLike(reaction({ id: "1", content: "-" }))).toBe(false);
    expect(isLike(reaction({ id: "2", content: "+" }))).toBe(true);
    expect(isLike(reaction({ id: "3", content: "" }))).toBe(true);
    expect(isLike(reaction({ id: "4", content: "⭐" }))).toBe(true);
  });
});

describe("latestReaction", () => {
  it("created_at が最大のものを選び、同秒は id の辞書順で大きい方を採る", () => {
    const older = reaction({ id: "b", created_at: 100 });
    const newer = reaction({ id: "a", created_at: 200 });
    expect(latestReaction([older, newer])).toBe(newer);
    const sameTimeSmall = reaction({ id: "a", created_at: 200 });
    const sameTimeLarge = reaction({ id: "c", created_at: 200 });
    expect(latestReaction([sameTimeSmall, sameTimeLarge])).toBe(sameTimeLarge);
    expect(latestReaction([])).toBeUndefined();
  });
});

describe("countLikes", () => {
  it("1人1つに畳み、同一人物の重複は最新の反応で判定する", () => {
    const reactions = [
      reaction({ id: "1", pubkey: "pk-a", content: "+", created_at: 100 }),
      reaction({ id: "2", pubkey: "pk-a", content: "+", created_at: 200 }),
      reaction({ id: "3", pubkey: "pk-b", content: "+", created_at: 100 }),
    ];
    expect(countLikes(reactions)).toBe(2);
  });

  it("後から否定に変えた人は褒めから落ち、肯定に変えた人は数える", () => {
    const reactions = [
      reaction({ id: "1", pubkey: "pk-a", content: "+", created_at: 100 }),
      reaction({ id: "2", pubkey: "pk-a", content: "-", created_at: 200 }),
      reaction({ id: "3", pubkey: "pk-b", content: "-", created_at: 100 }),
      reaction({ id: "4", pubkey: "pk-b", content: "+", created_at: 200 }),
    ];
    expect(countLikes(reactions)).toBe(1);
  });

  it("空なら 0", () => {
    expect(countLikes([])).toBe(0);
  });
});

describe("countLikesByEvent", () => {
  it("投稿 id ごとに振り分け、対象外の e タグは無視する", () => {
    const reactions = [
      reaction({ id: "1", pubkey: "pk-a", tags: [["e", "post-1"]] }),
      reaction({ id: "2", pubkey: "pk-b", tags: [["e", "post-2"]] }),
      reaction({ id: "3", pubkey: "pk-c", tags: [["e", "post-9"]] }),
      reaction({ id: "4", pubkey: "pk-d", tags: [["e", "post-2"], ["e", "post-1"]] }),
    ];
    const counts = countLikesByEvent(reactions, ["post-1", "post-2", "post-3"]);
    // post-1: pk-a のみ（pk-d は最初の一致＝post-2 へ割り当てる）
    expect(counts.get("post-1")).toBe(1);
    expect(counts.get("post-2")).toBe(2);
    expect(counts.get("post-3")).toBe(0);
  });
});

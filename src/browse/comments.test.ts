// コメント（kind:1 リプライ）のパース・集計の純粋関数のテスト。
// 数え方は hanoba と同じ（本物のリプライだけ・引用リポストは除外・
// id で重複除去）ことを固定する。

import { describe, expect, it } from "vitest";
import type { NostrEvent } from "../nostr/types.ts";
import { countCommentsByEvent, sortComments, toComments, type Comment } from "./comments.ts";

function reply(partial: Partial<NostrEvent> & { id: string }): NostrEvent {
  return {
    pubkey: "pk-a",
    created_at: 100,
    kind: 1,
    tags: [["e", "post-1", "", "root"]],
    content: "すてきな写真ですね",
    sig: "sig",
    ...partial,
  };
}

describe("toComments", () => {
  it("本物のリプライだけを残し、id で重複を畳む", () => {
    const events = [
      reply({ id: "c1", content: "一言目" }),
      reply({ id: "c1", content: "一言目" }),
      reply({ id: "c2", content: "二言目", tags: [["e", "post-1", "", "reply"]] }),
      reply({ id: "c3", content: "マーカー無し", tags: [["e", "post-1"]] }),
    ];
    const comments = toComments(events, "post-1");
    expect(comments.map((c) => c.id)).toEqual(["c1", "c2", "c3"]);
    expect(comments[0]).toEqual({
      id: "c1",
      pubkey: "pk-a",
      content: "一言目",
      createdAt: 100,
    });
  });

  it("引用リポスト（mention マーカー）と別投稿宛の返信は除外する", () => {
    const events = [
      reply({ id: "q1", tags: [["e", "post-1", "", "mention"]] }),
      reply({ id: "o1", tags: [["e", "post-2", "", "root"]] }),
    ];
    expect(toComments(events, "post-1")).toEqual([]);
  });
});

describe("countCommentsByEvent", () => {
  it("カードのコメント数とコメント欄の件数が同じ数え方になる", () => {
    const replies = [
      reply({ id: "c1" }),
      reply({ id: "c1" }),
      reply({ id: "c2", tags: [["e", "post-2", "", "root"]] }),
      reply({ id: "q1", tags: [["e", "post-1", "", "mention"]] }),
    ];
    const counts = countCommentsByEvent(replies, ["post-1", "post-2", "post-3"]);
    expect(counts.get("post-1")).toBe(1);
    expect(counts.get("post-2")).toBe(1);
    expect(counts.get("post-3")).toBe(0);
  });
});

describe("sortComments", () => {
  const base: Comment[] = [
    { id: "b", pubkey: "pk", content: "新しい", createdAt: 200 },
    { id: "a", pubkey: "pk", content: "古い", createdAt: 100 },
    { id: "c", pubkey: "pk", content: "同秒", createdAt: 200 },
  ];

  it("old は古い順、new は新しい順。同値は入力順を保ち、入力は壊さない", () => {
    expect(sortComments(base, "old").map((c) => c.id)).toEqual(["a", "b", "c"]);
    expect(sortComments(base, "new").map((c) => c.id)).toEqual(["b", "c", "a"]);
    expect(base.map((c) => c.id)).toEqual(["b", "a", "c"]);
  });
});

// fetchTaggedEvents のリレー問い合わせを検証するため SimplePool をモックする（hanoba の作法）。
// pool は client.ts の遅延シングルトンなので、querySync 等を hoisted な vi.fn に差し替える。
const { querySyncMock, listConnectionStatusMock, publishMock } = vi.hoisted(() => ({
  querySyncMock: vi.fn(),
  listConnectionStatusMock: vi.fn(),
  publishMock: vi.fn(),
}));

vi.mock("nostr-tools/pool", () => ({
  SimplePool: vi.fn(() => ({
    querySync: querySyncMock,
    listConnectionStatus: listConnectionStatusMock,
    publish: publishMock,
  })),
}));

import { describe, expect, it, vi, beforeEach } from "vitest";
import { getPublicKey } from "nostr-tools/pure";
import { normalizeURL } from "nostr-tools/utils";
import {
  confirmEventStored,
  deleteComment,
  deleteReaction,
  fetchEngagementCounts,
  fetchOwnEvents,
  fetchProfileEvents,
  fetchProfileEventsForSave,
  fetchReactionState,
  fetchReplies,
  fetchTaggedEvents,
  publishReaction,
  publishReply,
  searchPosts,
} from "./client.ts";
import { RELAYS, SEARCH_RELAYS, TAG_MABOROSHI } from "./constants.ts";
import { generateAndStoreSecretKey } from "./keys.ts";
import type { NostrEvent } from "./types.ts";

// listConnectionStatus が実際に返す形は、キーが nostr-tools の正規化形 URL
// （末尾スラッシュ付き、例 wss://nos.lol/）の Map。素の URL をキーにしたモックでは
// 本物のプールの形とずれて照合バグ（スライス29）を見逃すので、モックも必ずこの形で作る。
function statusMap(relays: readonly string[], connected: boolean): Map<string, boolean> {
  return new Map(relays.map((r) => [normalizeURL(r), connected]));
}

function event(id: string, createdAt: number): NostrEvent {
  return {
    id,
    pubkey: "pk",
    created_at: createdAt,
    kind: 1,
    tags: [["t", TAG_MABOROSHI]],
    content: "",
    sig: "sig",
  };
}

describe("fetchTaggedEvents", () => {
  beforeEach(() => {
    querySyncMock.mockReset();
    listConnectionStatusMock.mockReset();
    listConnectionStatusMock.mockReturnValue(statusMap(RELAYS, true));
  });

  it("RELAYS へ kinds:[1] と #t タグで問い合わせる", async () => {
    querySyncMock.mockResolvedValue([]);
    await fetchTaggedEvents();
    expect(querySyncMock).toHaveBeenCalledTimes(1);
    expect(querySyncMock.mock.calls[0]?.[0]).toEqual(RELAYS);
    expect(querySyncMock.mock.calls[0]?.[1]).toEqual({
      kinds: [1],
      "#t": [TAG_MABOROSHI],
      limit: 60,
    });
  });

  it("重複イベントを id で一意化し、新しい順に並べる", async () => {
    querySyncMock.mockResolvedValue([
      event("a", 100),
      event("b", 300),
      event("a", 100),
      event("c", 200),
    ]);
    const events = await fetchTaggedEvents();
    expect(events.map((e) => e.id)).toEqual(["b", "c", "a"]);
  });

  it("接続できたうえで 0 件なら空配列を返す", async () => {
    querySyncMock.mockResolvedValue([]);
    await expect(fetchTaggedEvents()).resolves.toEqual([]);
  });

  it("どのリレーにも接続できなければ throw する", async () => {
    querySyncMock.mockResolvedValue([]);
    listConnectionStatusMock.mockReturnValue(statusMap(RELAYS, false));
    await expect(fetchTaggedEvents()).rejects.toThrow("no relay reachable");
  });

  // スライス29の回帰: 本物のプールが返す状態マップは、キーが末尾スラッシュ付きの
  // 正規化形。リテラルでその形を再現し、照合が素の URL で行われると落ちることを固定する。
  it("状態マップのキーが末尾スラッシュ付きで、接続成功が1つでもあれば throw しない", async () => {
    querySyncMock.mockResolvedValue([]);
    const map = new Map<string, boolean>();
    for (const [i, r] of RELAYS.entries()) map.set(`${r}/`, i === 0);
    listConnectionStatusMock.mockReturnValue(map);
    await expect(fetchTaggedEvents()).resolves.toEqual([]);
  });

  it("状態マップのキーが末尾スラッシュ付きで、全て未接続なら throw する", async () => {
    querySyncMock.mockResolvedValue([]);
    listConnectionStatusMock.mockReturnValue(
      new Map<string, boolean>(RELAYS.map((r) => [`${r}/`, false])),
    );
    await expect(fetchTaggedEvents()).rejects.toThrow("no relay reachable");
  });
});

describe("fetchOwnEvents", () => {
  beforeEach(() => {
    querySyncMock.mockReset();
    listConnectionStatusMock.mockReset();
    listConnectionStatusMock.mockReturnValue(statusMap(RELAYS, true));
  });

  it("RELAYS へ kinds:[1] と #t タグと authors で問い合わせる", async () => {
    querySyncMock.mockResolvedValue([]);
    await fetchOwnEvents("mypubkey");
    expect(querySyncMock).toHaveBeenCalledTimes(1);
    expect(querySyncMock.mock.calls[0]?.[0]).toEqual(RELAYS);
    expect(querySyncMock.mock.calls[0]?.[1]).toEqual({
      kinds: [1],
      "#t": [TAG_MABOROSHI],
      authors: ["mypubkey"],
      limit: 60,
    });
  });

  it("重複イベントを id で一意化し、新しい順に並べる", async () => {
    querySyncMock.mockResolvedValue([
      event("a", 100),
      event("b", 300),
      event("a", 100),
      event("c", 200),
    ]);
    const events = await fetchOwnEvents("mypubkey");
    expect(events.map((e) => e.id)).toEqual(["b", "c", "a"]);
  });

  it("どのリレーにも接続できなければ throw する", async () => {
    querySyncMock.mockResolvedValue([]);
    listConnectionStatusMock.mockReturnValue(statusMap(RELAYS, false));
    await expect(fetchOwnEvents("mypubkey")).rejects.toThrow("no relay reachable");
  });
});

describe("searchPosts", () => {
  beforeEach(() => {
    querySyncMock.mockReset();
    listConnectionStatusMock.mockReset();
    listConnectionStatusMock.mockReturnValue(statusMap(SEARCH_RELAYS, true));
  });

  it("検索リレーへだけ、kinds:[1] と #t タグと search で問い合わせる", async () => {
    querySyncMock.mockResolvedValue([]);
    await searchPosts("駅前食堂");
    expect(querySyncMock).toHaveBeenCalledTimes(1);
    expect(querySyncMock.mock.calls[0]?.[0]).toEqual([...SEARCH_RELAYS]);
    expect(querySyncMock.mock.calls[0]?.[1]).toEqual({
      kinds: [1],
      "#t": [TAG_MABOROSHI],
      search: "駅前食堂",
      limit: 60,
    });
  });

  it("重複イベントを id で一意化し、新しい順に並べる", async () => {
    querySyncMock.mockResolvedValue([
      event("a", 100),
      event("b", 300),
      event("a", 100),
      event("c", 200),
    ]);
    const events = await searchPosts("食堂");
    expect(events.map((e) => e.id)).toEqual(["b", "c", "a"]);
  });

  it("接続できたうえで 0 件なら空配列を返す", async () => {
    querySyncMock.mockResolvedValue([]);
    await expect(searchPosts("食堂")).resolves.toEqual([]);
  });

  it("検索リレーに接続できなければ throw する", async () => {
    querySyncMock.mockResolvedValue([]);
    listConnectionStatusMock.mockReturnValue(statusMap(SEARCH_RELAYS, false));
    await expect(searchPosts("食堂")).rejects.toThrow("no relay reachable");
  });
});

describe("fetchProfileEvents", () => {
  beforeEach(() => {
    querySyncMock.mockReset();
    listConnectionStatusMock.mockReset();
    listConnectionStatusMock.mockReturnValue(statusMap(RELAYS, true));
  });

  it("RELAYS へ kinds:[0] と authors で問い合わせ、limit は著者数の2倍にする", async () => {
    querySyncMock.mockResolvedValue([]);
    await fetchProfileEvents(["pk-a", "pk-b"]);
    expect(querySyncMock).toHaveBeenCalledTimes(1);
    expect(querySyncMock.mock.calls[0]?.[0]).toEqual(RELAYS);
    expect(querySyncMock.mock.calls[0]?.[1]).toEqual({
      kinds: [0],
      authors: ["pk-a", "pk-b"],
      limit: 4,
    });
  });

  it("pubkey が空なら問い合わせず空配列を返す", async () => {
    await expect(fetchProfileEvents([])).resolves.toEqual([]);
    expect(querySyncMock).not.toHaveBeenCalled();
  });

  it("どのリレーにも接続できなければ throw する", async () => {
    querySyncMock.mockResolvedValue([]);
    listConnectionStatusMock.mockReturnValue(statusMap(RELAYS, false));
    await expect(fetchProfileEvents(["pk-a"])).rejects.toThrow("no relay reachable");
  });
});

describe("fetchProfileEventsForSave", () => {
  beforeEach(() => {
    querySyncMock.mockReset();
    listConnectionStatusMock.mockReset();
    listConnectionStatusMock.mockReturnValue(statusMap(RELAYS, true));
  });

  it("RELAYS へ kinds:[0] と authors で問い合わせ、EOSE 待ちの上限（maxWait）を延ばして渡す", async () => {
    querySyncMock.mockResolvedValue([]);
    await fetchProfileEventsForSave("pk-a");
    expect(querySyncMock).toHaveBeenCalledTimes(1);
    expect(querySyncMock.mock.calls[0]?.[0]).toEqual(RELAYS);
    expect(querySyncMock.mock.calls[0]?.[1]).toEqual({
      kinds: [0],
      authors: ["pk-a"],
      limit: 2,
    });
    // 保存の土台は全リレーの EOSE を待つため、読み取り用（4000）より長い上限を渡す。
    expect(querySyncMock.mock.calls[0]?.[2]).toEqual({ maxWait: 15000 });
  });

  it("読み取り用の fetchProfileEvents は従来どおり maxWait 4000 のまま（挙動を変えない）", async () => {
    querySyncMock.mockResolvedValue([]);
    await fetchProfileEvents(["pk-a"]);
    expect(querySyncMock.mock.calls[0]?.[2]).toEqual({ maxWait: 4000 });
  });

  it("どのリレーにも接続できなければ throw する（保存を中止できる）", async () => {
    querySyncMock.mockResolvedValue([]);
    listConnectionStatusMock.mockReturnValue(statusMap(RELAYS, false));
    await expect(fetchProfileEventsForSave("pk-a")).rejects.toThrow("no relay reachable");
  });

  it("状態マップのキーが末尾スラッシュ付きでも、接続成功があれば throw しない", async () => {
    querySyncMock.mockResolvedValue([]);
    listConnectionStatusMock.mockReturnValue(
      new Map<string, boolean>(RELAYS.map((r) => [`${r}/`, true])),
    );
    await expect(fetchProfileEventsForSave("pk-a")).resolves.toEqual([]);
  });
});

// ---- 褒める・コメント（スライス51） -----------------------------------------
//
// 署名は実 keys.ts（localStorage の鍵）を使い、プールだけ差し替える。
// querySync はフィルタで応答を出し分ける: ids 指定（保存確認）はその id の
// イベントが保存されたことにし、それ以外は各テストが用意した応答を返す。

function fullEvent(partial: Partial<NostrEvent> & { id: string }): NostrEvent {
  return {
    pubkey: "pk",
    created_at: 100,
    kind: 1,
    tags: [],
    content: "",
    sig: "sig",
    ...partial,
  };
}

describe("褒める・コメント（スライス51）", () => {
  let myPubkey: string;
  // ids クエリ以外への応答（テストごとに差し替える）。
  let queryResponse: NostrEvent[];

  beforeEach(() => {
    window.localStorage.clear();
    myPubkey = getPublicKey(generateAndStoreSecretKey());
    querySyncMock.mockReset();
    listConnectionStatusMock.mockReset();
    listConnectionStatusMock.mockReturnValue(statusMap(RELAYS, true));
    publishMock.mockReset();
    publishMock.mockReturnValue([Promise.resolve("ok")]);
    queryResponse = [];
    querySyncMock.mockImplementation(async (_relays: string[], filter: { ids?: string[] }) => {
      if (filter.ids !== undefined) {
        return filter.ids.map((id) => fullEvent({ id }));
      }
      return queryResponse;
    });
  });

  describe("confirmEventStored", () => {
    it("ids で引けて1件でも返れば true", async () => {
      await expect(confirmEventStored("some-id")).resolves.toBe(true);
    });

    it("どのリレーにも接続できなければ false（楽観成功にしない）", async () => {
      listConnectionStatusMock.mockReturnValue(statusMap(RELAYS, false));
      await expect(confirmEventStored("some-id")).resolves.toBe(false);
    });
  });

  describe("fetchReactionState", () => {
    it("褒め数を hanoba と同じ数え方で集計し、自分の反応 id を返す", async () => {
      queryResponse = [
        fullEvent({ id: "r1", kind: 7, pubkey: "other", content: "+", created_at: 100, tags: [["e", "post-1"]] }),
        fullEvent({ id: "r2", kind: 7, pubkey: myPubkey, content: "+", created_at: 100, tags: [["e", "post-1"]] }),
        // 同じ人の古い肯定は畳まれる（最新が否定なら落ちる）
        fullEvent({ id: "r3", kind: 7, pubkey: "other2", content: "+", created_at: 100, tags: [["e", "post-1"]] }),
        fullEvent({ id: "r4", kind: 7, pubkey: "other2", content: "-", created_at: 200, tags: [["e", "post-1"]] }),
      ];
      const state = await fetchReactionState("post-1");
      expect(state.count).toBe(2);
      expect(state.myReactionId).toBe("r2");
    });

    it("excludeReactionId は件数と自分の反応の両方から外す（削除直後の再取得）", async () => {
      queryResponse = [
        fullEvent({ id: "r2", kind: 7, pubkey: myPubkey, content: "+", created_at: 100, tags: [["e", "post-1"]] }),
      ];
      const state = await fetchReactionState("post-1", { excludeReactionId: "r2" });
      expect(state.count).toBe(0);
      expect(state.myReactionId).toBeUndefined();
    });

    it("取得に失敗したら throw せず 0 件に倒す", async () => {
      listConnectionStatusMock.mockReturnValue(statusMap(RELAYS, false));
      await expect(fetchReactionState("post-1")).resolves.toEqual({
        count: 0,
        myReactionId: undefined,
      });
    });
  });

  describe("publishReaction", () => {
    it("kind:7 を publish し、保存が確認できれば published", async () => {
      const result = await publishReaction("post-1", "author-pk");
      expect(result).toEqual({ status: "published" });
      expect(publishMock).toHaveBeenCalledTimes(1);
      const published = publishMock.mock.calls[0]?.[1] as NostrEvent;
      expect(published.kind).toBe(7);
      expect(published.content).toBe("+");
      expect(published.tags).toEqual([
        ["e", "post-1"],
        ["p", "author-pk"],
      ]);
      expect(published.pubkey).toBe(myPubkey);
    });

    it("既に自分の肯定の反応があれば publish せず already-reacted", async () => {
      queryResponse = [
        fullEvent({ id: "r1", kind: 7, pubkey: myPubkey, content: "+", created_at: 100, tags: [["e", "post-1"]] }),
      ];
      const result = await publishReaction("post-1", "author-pk");
      expect(result).toEqual({ status: "already-reacted" });
      expect(publishMock).not.toHaveBeenCalled();
    });

    it("保存が確認できなければ throw する", async () => {
      // ids クエリが空を返す＝保存されていない。
      querySyncMock.mockImplementation(async () => []);
      await expect(publishReaction("post-1", "author-pk")).rejects.toThrow(
        "褒めたことを読み取りリレーで確認できませんでした",
      );
    });
  });

  describe("deleteReaction", () => {
    it("kind:5 を publish し、保存が確認できれば解決する", async () => {
      await expect(deleteReaction("reaction-1")).resolves.toBeUndefined();
      const published = publishMock.mock.calls[0]?.[1] as NostrEvent;
      expect(published.kind).toBe(5);
      expect(published.tags).toEqual([["e", "reaction-1"]]);
    });

    it("保存が確認できなければ throw する", async () => {
      querySyncMock.mockImplementation(async () => []);
      await expect(deleteReaction("reaction-1")).rejects.toThrow(
        "褒めの取り消しを読み取りリレーで確認できませんでした",
      );
    });
  });

  describe("fetchEngagementCounts", () => {
    it("kind:7 と kind:1 を1クエリで取り、kind で分けて数える", async () => {
      queryResponse = [
        fullEvent({ id: "r1", kind: 7, pubkey: "other", content: "+", tags: [["e", "post-1"]] }),
        fullEvent({ id: "r2", kind: 7, pubkey: myPubkey, content: "+", tags: [["e", "post-1"]] }),
        fullEvent({ id: "c1", kind: 1, pubkey: "other", content: "いい写真", tags: [["e", "post-1", "", "root"]] }),
        fullEvent({ id: "c2", kind: 1, pubkey: "other", content: "引用", tags: [["e", "post-1", "", "mention"]] }),
      ];
      const counts = await fetchEngagementCounts(["post-1", "post-2"]);
      expect(querySyncMock).toHaveBeenCalledTimes(1);
      expect(querySyncMock.mock.calls[0]?.[1]).toMatchObject({
        kinds: [7, 1],
        "#e": ["post-1", "post-2"],
      });
      expect(counts.reactions.get("post-1")).toBe(2);
      expect(counts.reactions.get("post-2")).toBe(0);
      // 引用リポスト（mention）はコメントに数えない。
      expect(counts.comments.get("post-1")).toBe(1);
      expect(counts.myReactionIds.get("post-1")).toBe("r2");
    });

    it("対象が空なら問い合わせず、失敗したら空 Map に倒す", async () => {
      const empty = await fetchEngagementCounts([]);
      expect(empty.reactions.size).toBe(0);
      expect(querySyncMock).not.toHaveBeenCalled();
      listConnectionStatusMock.mockReturnValue(statusMap(RELAYS, false));
      const failed = await fetchEngagementCounts(["post-1"]);
      expect(failed.reactions.size).toBe(0);
      expect(failed.comments.size).toBe(0);
    });
  });

  describe("fetchReplies / publishReply / deleteComment", () => {
    it("fetchReplies は #e で引き、失敗したら空配列に倒す", async () => {
      queryResponse = [
        fullEvent({ id: "c1", kind: 1, content: "コメント", tags: [["e", "post-1", "", "root"]] }),
      ];
      await expect(fetchReplies("post-1")).resolves.toHaveLength(1);
      expect(querySyncMock.mock.calls[0]?.[1]).toMatchObject({ kinds: [1], "#e": ["post-1"] });
      listConnectionStatusMock.mockReturnValue(statusMap(RELAYS, false));
      await expect(fetchReplies("post-1")).resolves.toEqual([]);
    });

    it("publishReply は root マーカー付きの kind:1 を publish して返す", async () => {
      const signed = await publishReply({ content: "  すてきですね ", parentId: "post-1" });
      expect(signed.kind).toBe(1);
      expect(signed.content).toBe("すてきですね");
      expect(signed.tags[0]).toEqual(["e", "post-1", "", "root"]);
      expect(publishMock).toHaveBeenCalledTimes(1);
    });

    it("deleteComment は kind:5 を publish する", async () => {
      await deleteComment("comment-1");
      const published = publishMock.mock.calls[0]?.[1] as NostrEvent;
      expect(published.kind).toBe(5);
      expect(published.tags).toEqual([["e", "comment-1"]]);
    });
  });
});

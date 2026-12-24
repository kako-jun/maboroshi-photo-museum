// fetchTaggedEvents のリレー問い合わせを検証するため SimplePool をモックする（hanoba の作法）。
// pool は client.ts の遅延シングルトンなので、querySync 等を hoisted な vi.fn に差し替える。
const { querySyncMock, listConnectionStatusMock } = vi.hoisted(() => ({
  querySyncMock: vi.fn(),
  listConnectionStatusMock: vi.fn(),
}));

vi.mock("nostr-tools/pool", () => ({
  SimplePool: vi.fn(() => ({
    querySync: querySyncMock,
    listConnectionStatus: listConnectionStatusMock,
  })),
}));

import { describe, expect, it, vi, beforeEach } from "vitest";
import { normalizeURL } from "nostr-tools/utils";
import {
  fetchOwnEvents,
  fetchProfileEvents,
  fetchProfileEventsForSave,
  fetchTaggedEvents,
  searchPosts,
} from "./client.ts";
import { RELAYS, SEARCH_RELAYS, TAG_MABOROSHI } from "./constants.ts";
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

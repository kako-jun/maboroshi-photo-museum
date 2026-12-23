// loadOwnPosts の変換・選別を検証する。取得層（nostr/client）はモックし、
// 写真の有無での選別と並びだけを見る（place-feed.test.ts と同じ作法）。
const { fetchOwnEventsMock } = vi.hoisted(() => ({
  fetchOwnEventsMock: vi.fn(),
}));

vi.mock("../nostr/client.ts", () => ({
  fetchOwnEvents: fetchOwnEventsMock,
}));

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NostrEvent } from "../nostr/types.ts";
import { loadOwnPosts } from "./own-feed.ts";

const PUBKEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

function event(overrides: Partial<NostrEvent> = {}): NostrEvent {
  return {
    id: "event-id",
    pubkey: PUBKEY,
    created_at: 1766625000,
    kind: 1,
    tags: [["t", "maboroshi-photo-museum"]],
    content: "https://example.com/a.jpg",
    sig: "sig",
    ...overrides,
  };
}

describe("loadOwnPosts", () => {
  beforeEach(() => {
    fetchOwnEventsMock.mockReset();
  });

  it("指定 pubkey で取得し、写真のある投稿だけを新しい順のまま返す", async () => {
    fetchOwnEventsMock.mockResolvedValue([
      event({ id: "new", created_at: 200, content: "思い出\nhttps://example.com/b.jpg" }),
      event({ id: "old", created_at: 100 }),
    ]);
    const posts = await loadOwnPosts(PUBKEY);
    expect(fetchOwnEventsMock).toHaveBeenCalledWith(PUBKEY);
    expect(posts.map((p) => p.id)).toEqual(["new", "old"]);
    expect(posts[0]?.caption).toBe("思い出");
    expect(posts[0]?.imageUrls).toEqual(["https://example.com/b.jpg"]);
  });

  it("写真の無い投稿は返さない", async () => {
    fetchOwnEventsMock.mockResolvedValue([
      event({ id: "text-only", content: "写真なしの一言" }),
      event({ id: "with-photo" }),
    ]);
    const posts = await loadOwnPosts(PUBKEY);
    expect(posts.map((p) => p.id)).toEqual(["with-photo"]);
  });

  it("0件なら空配列を返す", async () => {
    fetchOwnEventsMock.mockResolvedValue([]);
    await expect(loadOwnPosts(PUBKEY)).resolves.toEqual([]);
  });

  it("取得失敗は throw を伝える", async () => {
    fetchOwnEventsMock.mockRejectedValue(new Error("no relay reachable"));
    await expect(loadOwnPosts(PUBKEY)).rejects.toThrow("no relay reachable");
  });
});

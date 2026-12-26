// トップの写真フィードと探すページの検索結果が、生成物（AI 生成）の
// 投稿を混ぜないことを検証する（スライス50）。取得層はモックする。

const { fetchTaggedEventsMock, searchPostsMock, fetchProfileEventsMock } = vi.hoisted(
  () => ({
    fetchTaggedEventsMock: vi.fn(),
    searchPostsMock: vi.fn(),
    fetchProfileEventsMock: vi.fn(),
  }),
);

vi.mock("../nostr/client.ts", () => ({
  fetchTaggedEvents: fetchTaggedEventsMock,
  searchPosts: searchPostsMock,
  fetchProfileEvents: fetchProfileEventsMock,
}));

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NostrEvent } from "../nostr/types.ts";
import { loadFeedPosts } from "./feed.ts";
import { loadSearchPosts } from "./search-feed.ts";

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

const PHOTO = event({ id: "photo" });
const GENERATED = event({
  id: "gen",
  tags: [
    ["t", "maboroshi-photo-museum"],
    ["generated", "ai"],
    ["imeta", "url https://example.com/gen.jpg", "m image/jpeg"],
  ],
  content: "https://example.com/gen.jpg",
});

describe("loadFeedPosts", () => {
  beforeEach(() => {
    fetchTaggedEventsMock.mockReset();
    fetchProfileEventsMock.mockReset();
    fetchProfileEventsMock.mockResolvedValue([]);
  });

  it("生成物の投稿は写真フィードに混ぜない", async () => {
    fetchTaggedEventsMock.mockResolvedValue([PHOTO, GENERATED]);
    const posts = await loadFeedPosts();
    expect(posts.map((p) => p.id)).toEqual(["photo"]);
  });
});

describe("loadSearchPosts", () => {
  beforeEach(() => {
    searchPostsMock.mockReset();
    fetchProfileEventsMock.mockReset();
    fetchProfileEventsMock.mockResolvedValue([]);
  });

  it("生成物の投稿は写真の検索結果に混ぜない", async () => {
    searchPostsMock.mockResolvedValue([PHOTO, GENERATED]);
    const posts = await loadSearchPosts("ダイエー");
    expect(posts.map((p) => p.id)).toEqual(["photo"]);
  });
});

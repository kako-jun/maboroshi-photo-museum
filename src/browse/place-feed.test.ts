// loadPlacePosts の絞り込みを検証する。取得層（nostr/client）はモックし、
// place タグの一致・写真の有無での選別だけを見る。
const { fetchTaggedEventsMock, fetchProfileEventsMock } = vi.hoisted(() => ({
  fetchTaggedEventsMock: vi.fn(),
  fetchProfileEventsMock: vi.fn(),
}));

vi.mock("../nostr/client.ts", () => ({
  fetchTaggedEvents: fetchTaggedEventsMock,
  fetchProfileEvents: fetchProfileEventsMock,
}));

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NostrEvent } from "../nostr/types.ts";
import { PLACES } from "../data/places.ts";
import { loadAllPlaceData, loadAllPlacePosts, loadPlacePosts } from "./place-feed.ts";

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

describe("loadPlacePosts", () => {
  beforeEach(() => {
    fetchTaggedEventsMock.mockReset();
    fetchProfileEventsMock.mockReset();
    fetchProfileEventsMock.mockResolvedValue([]);
  });

  it("place タグが一致する写真投稿だけを返す（face タグが付いていても読まない）", async () => {
    fetchTaggedEventsMock.mockResolvedValue([
      event({
        id: "hit",
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place", "daiei-kanazawa"],
          ["face", "north"],
        ],
      }),
      event({
        id: "other-place",
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place", "saigawa-pool"],
          ["face", "north"],
        ],
      }),
      event({ id: "no-place", tags: [["t", "maboroshi-photo-museum"]] }),
    ]);
    const { posts } = await loadPlacePosts("daiei-kanazawa");
    expect(posts.map((p) => p.id)).toEqual(["hit"]);
  });

  it("生成物の投稿は posts に入れず generatedPosts に分ける（スライス50）", async () => {
    fetchTaggedEventsMock.mockResolvedValue([
      event({
        id: "photo",
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place", "daiei-kanazawa"],
        ],
      }),
      event({
        id: "gen",
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place", "daiei-kanazawa"],
          ["generated", "ai"],
          ["imeta", "url https://example.com/gen.jpg", "m image/jpeg"],
        ],
        content: "https://example.com/gen.jpg",
      }),
      event({
        id: "gen-video",
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place", "daiei-kanazawa"],
          ["generated", "ai"],
          ["imeta", "url https://example.com/movie.mp4", "m video/mp4", "duration 12"],
        ],
        content: "https://example.com/movie.mp4",
      }),
    ]);
    const { posts, generatedPosts } = await loadPlacePosts("daiei-kanazawa");
    expect(posts.map((p) => p.id)).toEqual(["photo"]);
    expect(generatedPosts.map((p) => p.id)).toEqual(["gen", "gen-video"]);
    expect(generatedPosts[1]?.media[0]?.isVideo).toBe(true);
  });

  it("生成物の投稿に place-location が付いていてもピンは導出しない（スライス50）", async () => {
    fetchTaggedEventsMock.mockResolvedValue([
      event({
        id: "gen-with-pin",
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place", "saigawa-pool"],
          ["generated", "ai"],
          ["place-location", "36.0,136.0"],
          ["imeta", "url https://example.com/gen.jpg", "m image/jpeg"],
        ],
        content: "https://example.com/gen.jpg",
      }),
    ]);
    const { location } = await loadPlacePosts("saigawa-pool");
    expect(location).toBeUndefined();
  });

  it("face タグの無い投稿も写真として数える", async () => {
    fetchTaggedEventsMock.mockResolvedValue([
      event({
        id: "no-face",
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place", "daiei-kanazawa"],
        ],
      }),
    ]);
    const { posts } = await loadPlacePosts("daiei-kanazawa");
    expect(posts.map((p) => p.id)).toEqual(["no-face"]);
  });

  it("写真の無い投稿は入れない（進み具合は写真の枚数で測る）", async () => {
    fetchTaggedEventsMock.mockResolvedValue([
      event({
        id: "text-only",
        content: "写真のない投稿",
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place", "daiei-kanazawa"],
          ["face", "north"],
        ],
      }),
    ]);
    const { posts } = await loadPlacePosts("daiei-kanazawa");
    expect(posts).toEqual([]);
  });

  it("取得失敗はそのまま throw する", async () => {
    fetchTaggedEventsMock.mockRejectedValue(new Error("no relay reachable"));
    await expect(loadPlacePosts("daiei-kanazawa")).rejects.toThrow("no relay reachable");
  });

  it("ピンは定義の座標を優先して返す（ダイエー跡）", async () => {
    fetchTaggedEventsMock.mockResolvedValue([
      event({
        id: "with-pin",
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place", "daiei-kanazawa"],
          ["place-location", "35.0,135.0"],
        ],
      }),
    ]);
    const { location } = await loadPlacePosts("daiei-kanazawa");
    expect(location).toEqual({ lat: 36.5713, lng: 136.6547 });
  });

  it("定義に座標が無い場所は、投稿の place-location から導出したピンを返す", async () => {
    fetchTaggedEventsMock.mockResolvedValue([
      event({
        id: "with-pin",
        created_at: 1766625000,
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place", "saigawa-pool"],
          ["place-location", "36.55,136.65"],
        ],
      }),
    ]);
    const { location } = await loadPlacePosts("saigawa-pool");
    expect(location).toEqual({ lat: 36.55, lng: 136.65 });
  });

  it("定義イベントの場所は、定義イベントのピンが投稿の採用より優先される", async () => {
    const defId = "d".repeat(64);
    fetchTaggedEventsMock.mockResolvedValue([
      event({
        id: defId,
        created_at: 1766624000,
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place-name", "旧・山田商店"],
          ["place-location", "35.1,135.1"],
        ],
        content: "",
      }),
      event({
        id: "post-with-pin",
        created_at: 1766623000,
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place", defId],
          ["place-location", "36.55,136.65"],
        ],
      }),
    ]);
    const { location } = await loadPlacePosts(defId);
    expect(location).toEqual({ lat: 35.1, lng: 135.1 });
  });

  it("定義イベントにピンが無い場所は、投稿の place-location から導出したピンを返す", async () => {
    const defId = "d".repeat(64);
    fetchTaggedEventsMock.mockResolvedValue([
      event({
        id: defId,
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place-name", "旧・山田商店"],
        ],
        content: "",
      }),
      event({
        id: "post-with-pin",
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place", defId],
          ["place-location", "36.55,136.65"],
        ],
      }),
    ]);
    const { location } = await loadPlacePosts(defId);
    expect(location).toEqual({ lat: 36.55, lng: 136.65 });
  });

  it("編集イベントのピンが、定義イベントのピンより優先される（スライス35）", async () => {
    const defId = "d".repeat(64);
    fetchTaggedEventsMock.mockResolvedValue([
      event({
        id: defId,
        created_at: 1766624000,
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place-name", "旧・山田商店"],
          ["place-location", "35.1,135.1"],
        ],
        content: "",
      }),
      event({
        id: "e".repeat(64),
        created_at: 1766626000,
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place-edit", defId],
          ["place-name", "旧・山田商店"],
          ["place-location", "35.5,136.5"],
        ],
        content: "",
      }),
    ]);
    const { location } = await loadPlacePosts(defId);
    expect(location).toEqual({ lat: 35.5, lng: 136.5 });
  });

  it("ピンを外す編集があれば、定義のピンは復活せず、編集前の採用も導出されない（スライス35）", async () => {
    const defId = "d".repeat(64);
    fetchTaggedEventsMock.mockResolvedValue([
      event({
        id: defId,
        created_at: 1766624000,
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place-name", "旧・山田商店"],
          ["place-location", "35.1,135.1"],
        ],
        content: "",
      }),
      event({
        id: "post-with-pin",
        created_at: 1766624500,
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place", defId],
          ["place-location", "36.55,136.65"],
        ],
      }),
      event({
        id: "e".repeat(64),
        created_at: 1766626000,
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place-edit", defId],
          ["place-name", "旧・山田商店"],
        ],
        content: "",
      }),
    ]);
    const { location } = await loadPlacePosts(defId);
    expect(location).toBeUndefined();
  });

  it("ピンを外す編集より後に採用されたピンは導出される（スライス35）", async () => {
    const defId = "d".repeat(64);
    fetchTaggedEventsMock.mockResolvedValue([
      event({
        id: defId,
        created_at: 1766624000,
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place-name", "旧・山田商店"],
        ],
        content: "",
      }),
      event({
        id: "e".repeat(64),
        created_at: 1766626000,
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place-edit", defId],
          ["place-name", "旧・山田商店"],
        ],
        content: "",
      }),
      event({
        id: "post-with-pin",
        created_at: 1766627000,
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place", defId],
          ["place-location", "36.55,136.65"],
        ],
      }),
    ]);
    const { location } = await loadPlacePosts(defId);
    expect(location).toEqual({ lat: 36.55, lng: 136.65 });
  });

  it("定義にも投稿にも座標が無ければピンは undefined", async () => {
    fetchTaggedEventsMock.mockResolvedValue([
      event({
        id: "no-pin",
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place", "saigawa-pool"],
        ],
      }),
    ]);
    const { location } = await loadPlacePosts("saigawa-pool");
    expect(location).toBeUndefined();
  });

  it("kind:0 に名前があれば authorLabel を名前で出す", async () => {
    fetchTaggedEventsMock.mockResolvedValue([
      event({
        id: "hit",
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place", "daiei-kanazawa"],
          ["face", "north"],
        ],
      }),
    ]);
    fetchProfileEventsMock.mockResolvedValue([
      event({
        id: "profile",
        kind: 0,
        tags: [],
        content: JSON.stringify({ name: "まぼろし太郎" }),
      }),
    ]);
    const { posts } = await loadPlacePosts("daiei-kanazawa");
    expect(posts[0]?.authorLabel).toBe("まぼろし太郎");
  });
});

describe("loadAllPlacePosts", () => {
  beforeEach(() => {
    fetchTaggedEventsMock.mockReset();
    fetchProfileEventsMock.mockReset();
    fetchProfileEventsMock.mockResolvedValue([]);
  });

  it("1回の取得で全場所ぶんを場所IDごとの Map に振り分ける", async () => {
    fetchTaggedEventsMock.mockResolvedValue([
      event({
        id: "daiei-1",
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place", "daiei-kanazawa"],
          ["face", "north"],
        ],
      }),
      event({
        id: "daiei-2",
        content: "入口の写真 https://example.com/b.jpg",
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place", "daiei-kanazawa"],
          ["face", "entrance"],
        ],
      }),
      event({
        id: "pool-1",
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place", "saigawa-pool"],
          ["face", "poolside"],
        ],
      }),
      event({ id: "no-place", tags: [["t", "maboroshi-photo-museum"]] }),
    ]);
    const byPlace = await loadAllPlacePosts();
    expect(fetchTaggedEventsMock).toHaveBeenCalledTimes(1);
    expect(byPlace.get("daiei-kanazawa")?.posts.map((p) => p.id)).toEqual(["daiei-1", "daiei-2"]);
    expect(byPlace.get("saigawa-pool")?.posts.map((p) => p.id)).toEqual(["pool-1"]);
    // 投稿の無い場所は Map に現れない
    expect(byPlace.has("kosaka-station")).toBe(false);
  });

  it("写真の無い投稿はどの場所にも入れない", async () => {
    fetchTaggedEventsMock.mockResolvedValue([
      event({
        id: "text-only",
        content: "写真のない投稿",
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place", "daiei-kanazawa"],
          ["face", "north"],
        ],
      }),
    ]);
    const byPlace = await loadAllPlacePosts();
    expect(byPlace.size).toBe(0);
  });

  it("取得失敗はそのまま throw する", async () => {
    fetchTaggedEventsMock.mockRejectedValue(new Error("no relay reachable"));
    await expect(loadAllPlacePosts()).rejects.toThrow("no relay reachable");
  });

  it("表示名の解決は全場所ぶんまとめて1回だけ取得し、各場所の投稿に付ける", async () => {
    fetchTaggedEventsMock.mockResolvedValue([
      event({
        id: "daiei-1",
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place", "daiei-kanazawa"],
          ["face", "north"],
        ],
      }),
      event({
        id: "pool-1",
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place", "saigawa-pool"],
          ["face", "poolside"],
        ],
      }),
    ]);
    fetchProfileEventsMock.mockResolvedValue([
      event({
        id: "profile",
        kind: 0,
        tags: [],
        content: JSON.stringify({ name: "まぼろし太郎" }),
      }),
    ]);
    const byPlace = await loadAllPlacePosts();
    expect(fetchProfileEventsMock).toHaveBeenCalledTimes(1);
    expect(fetchProfileEventsMock).toHaveBeenCalledWith([PUBKEY]);
    expect(byPlace.get("daiei-kanazawa")?.posts[0]?.authorLabel).toBe("まぼろし太郎");
    expect(byPlace.get("saigawa-pool")?.posts[0]?.authorLabel).toBe("まぼろし太郎");
  });
});

describe("loadAllPlacePostsShared", () => {
  // 共有はモジュール内の状態なので、テストごとにモジュールを読み直して初期化する。
  let loadAllPlacePostsShared: typeof import("./place-feed.ts").loadAllPlacePostsShared;

  beforeEach(async () => {
    fetchTaggedEventsMock.mockReset();
    fetchProfileEventsMock.mockReset();
    fetchProfileEventsMock.mockResolvedValue([]);
    vi.resetModules();
    ({ loadAllPlacePostsShared } = await import("./place-feed.ts"));
  });

  it("複数回呼んでも取得は1回だけで、同じ結果を返す（Promise 共有）", async () => {
    fetchTaggedEventsMock.mockResolvedValue([
      event({
        id: "daiei-1",
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place", "daiei-kanazawa"],
          ["face", "north"],
        ],
      }),
    ]);
    const first = loadAllPlacePostsShared();
    const second = loadAllPlacePostsShared();
    expect(second).toBe(first);
    const [a, b] = await Promise.all([first, second]);
    expect(b).toBe(a);
    expect(a.get("daiei-kanazawa")?.posts.map((p) => p.id)).toEqual(["daiei-1"]);
    expect(fetchTaggedEventsMock).toHaveBeenCalledTimes(1);
    // 解決した後も共有が保たれ、再取得は走らない
    const third = await loadAllPlacePostsShared();
    expect(third).toBe(a);
    expect(fetchTaggedEventsMock).toHaveBeenCalledTimes(1);
  });

  it("取得が失敗したら共有を破棄し、次回の呼び出しで再取得する", async () => {
    fetchTaggedEventsMock.mockRejectedValueOnce(new Error("no relay reachable"));
    await expect(loadAllPlacePostsShared()).rejects.toThrow("no relay reachable");
    fetchTaggedEventsMock.mockResolvedValue([
      event({
        id: "pool-1",
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place", "saigawa-pool"],
          ["face", "poolside"],
        ],
      }),
    ]);
    const byPlace = await loadAllPlacePostsShared();
    expect(fetchTaggedEventsMock).toHaveBeenCalledTimes(2);
    expect(byPlace.get("saigawa-pool")?.posts.map((p) => p.id)).toEqual(["pool-1"]);
  });
});

describe("loadAllPlaceData", () => {
  beforeEach(() => {
    fetchTaggedEventsMock.mockReset();
    fetchProfileEventsMock.mockReset();
    fetchProfileEventsMock.mockResolvedValue([]);
  });

  it("統合した場所一覧と、場所ごとの投稿を同じ取得から返す", async () => {
    const defId = "d".repeat(64);
    fetchTaggedEventsMock.mockResolvedValue([
      event({
        id: defId,
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place-name", "旧・山田商店"],
          ["place-facet", "北面"],
        ],
        content: "",
      }),
      event({
        id: "post-1",
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place", defId],
        ],
      }),
    ]);
    const { places, byPlace } = await loadAllPlaceData();
    // 定義イベントに全廃前の place-facet タグが残っていても、定義として
    // 成立し、面は読み取らない。
    expect(places.map((place) => place.id)).toEqual([
      ...PLACES.map((place) => place.id),
      defId,
    ]);
    expect(places.find((place) => place.id === defId)).toEqual({
      id: defId,
      name: "旧・山田商店",
      eraNote: "",
    });
    expect(byPlace.get(defId)?.posts.map((p) => p.id)).toEqual(["post-1"]);
    expect(fetchTaggedEventsMock).toHaveBeenCalledTimes(1);
  });

  it("定義イベントが無ければ、場所一覧は組み込み定義だけになる", async () => {
    fetchTaggedEventsMock.mockResolvedValue([]);
    const { places, byPlace } = await loadAllPlaceData();
    expect(places.map((place) => place.id)).toEqual(PLACES.map((place) => place.id));
    expect(byPlace.size).toBe(0);
  });
});

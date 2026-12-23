// 表示名（kind:0）の解決を検証する。純粋関数（parseProfileName /
// resolveProfileNames / applyAuthorNames）は直接、合成（loadAuthorNames /
// withAuthorNames）は取得層（nostr/client）をモックして検証する。
const { fetchProfileEventsMock } = vi.hoisted(() => ({
  fetchProfileEventsMock: vi.fn(),
}));

vi.mock("../nostr/client.ts", () => ({
  fetchProfileEvents: fetchProfileEventsMock,
}));

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NostrEvent } from "../nostr/types.ts";
import type { PhotoPost } from "./parse.ts";
import {
  applyAuthorNames,
  loadAuthorNames,
  parseProfileName,
  resolveProfileNames,
  withAuthorNames,
} from "./profiles.ts";

const PK_A = "aa".repeat(32);
const PK_B = "bb".repeat(32);

function profileEvent(overrides: Partial<NostrEvent> = {}): NostrEvent {
  return {
    id: "profile-id",
    pubkey: PK_A,
    created_at: 100,
    kind: 0,
    tags: [],
    content: JSON.stringify({ name: "まぼろし太郎" }),
    sig: "sig",
    ...overrides,
  };
}

function post(overrides: Partial<PhotoPost> = {}): PhotoPost {
  return {
    id: "post-id",
    pubkey: PK_A,
    authorLabel: "aaaaaaaa…aaaa",
    createdAt: 100,
    dateLabel: "2026年12月24日 10:30",
    caption: "",
    imageUrls: ["https://example.com/a.jpg"],
    ...overrides,
  };
}

describe("parseProfileName", () => {
  it("name を取り出す", () => {
    expect(parseProfileName(JSON.stringify({ name: "太郎" }))).toBe("太郎");
  });

  it("name が無ければ display_name に倒す", () => {
    expect(parseProfileName(JSON.stringify({ display_name: "表示名" }))).toBe("表示名");
  });

  it("name が空白だけなら display_name に倒す", () => {
    expect(parseProfileName(JSON.stringify({ name: "  ", display_name: "表示名" }))).toBe("表示名");
  });

  it("前後の空白を取り除く", () => {
    expect(parseProfileName(JSON.stringify({ name: "  太郎  " }))).toBe("太郎");
  });

  it("壊れた JSON は null", () => {
    expect(parseProfileName("{not json")).toBeNull();
  });

  it("オブジェクトでない JSON は null", () => {
    expect(parseProfileName(JSON.stringify("ただの文字列"))).toBeNull();
    expect(parseProfileName("null")).toBeNull();
  });

  it("名前が無い・文字列でない場合は null", () => {
    expect(parseProfileName(JSON.stringify({ about: "自己紹介" }))).toBeNull();
    expect(parseProfileName(JSON.stringify({ name: 42 }))).toBeNull();
    expect(parseProfileName(JSON.stringify({ name: "" }))).toBeNull();
  });
});

describe("resolveProfileNames", () => {
  it("pubkey → 表示名の Map を作る", () => {
    const names = resolveProfileNames([
      profileEvent(),
      profileEvent({ id: "p2", pubkey: PK_B, content: JSON.stringify({ display_name: "花子" }) }),
    ]);
    expect(names.get(PK_A)).toBe("まぼろし太郎");
    expect(names.get(PK_B)).toBe("花子");
  });

  it("同じ pubkey は最新の kind:0 を正とする", () => {
    const names = resolveProfileNames([
      profileEvent({ id: "new", created_at: 200, content: JSON.stringify({ name: "新しい名前" }) }),
      profileEvent({ id: "old", created_at: 100, content: JSON.stringify({ name: "古い名前" }) }),
    ]);
    expect(names.get(PK_A)).toBe("新しい名前");
  });

  it("最新の kind:0 に名前が無ければ、その著者は Map に入らない", () => {
    const names = resolveProfileNames([
      profileEvent({ id: "old", created_at: 100, content: JSON.stringify({ name: "古い名前" }) }),
      profileEvent({ id: "new", created_at: 200, content: JSON.stringify({ about: "名無し" }) }),
    ]);
    expect(names.has(PK_A)).toBe(false);
  });

  it("kind:0 でないイベントは無視する", () => {
    const names = resolveProfileNames([profileEvent({ kind: 1 })]);
    expect(names.size).toBe(0);
  });

  it("壊れた JSON の kind:0 は無視する", () => {
    const names = resolveProfileNames([profileEvent({ content: "{broken" })]);
    expect(names.size).toBe(0);
  });
});

describe("applyAuthorNames", () => {
  it("名前が引けた著者の authorLabel だけを差し替える", () => {
    const posts = [post(), post({ id: "b", pubkey: PK_B, authorLabel: "bbbbbbbb…bbbb" })];
    const applied = applyAuthorNames(posts, new Map([[PK_A, "まぼろし太郎"]]));
    expect(applied[0]?.authorLabel).toBe("まぼろし太郎");
    expect(applied[1]?.authorLabel).toBe("bbbbbbbb…bbbb");
  });
});

describe("loadAuthorNames", () => {
  beforeEach(() => {
    fetchProfileEventsMock.mockReset();
  });

  it("pubkey 群をまとめて1回で取得し、重複は除いて渡す", async () => {
    fetchProfileEventsMock.mockResolvedValue([profileEvent()]);
    const names = await loadAuthorNames([PK_A, PK_A, PK_B]);
    expect(fetchProfileEventsMock).toHaveBeenCalledTimes(1);
    expect(fetchProfileEventsMock).toHaveBeenCalledWith([PK_A, PK_B]);
    expect(names.get(PK_A)).toBe("まぼろし太郎");
  });

  it("pubkey が空なら問い合わせない", async () => {
    const names = await loadAuthorNames([]);
    expect(names.size).toBe(0);
    expect(fetchProfileEventsMock).not.toHaveBeenCalled();
  });

  it("取得失敗時は throw せず空 Map を返す", async () => {
    fetchProfileEventsMock.mockRejectedValue(new Error("no relay reachable"));
    await expect(loadAuthorNames([PK_A])).resolves.toEqual(new Map());
  });
});

describe("withAuthorNames", () => {
  beforeEach(() => {
    fetchProfileEventsMock.mockReset();
  });

  it("名前が引けた投稿の authorLabel を差し替えて返す", async () => {
    fetchProfileEventsMock.mockResolvedValue([profileEvent()]);
    const posts = await withAuthorNames([post()]);
    expect(posts[0]?.authorLabel).toBe("まぼろし太郎");
  });

  it("名前の取得に失敗しても投稿そのものは短縮表示のまま返す", async () => {
    fetchProfileEventsMock.mockRejectedValue(new Error("no relay reachable"));
    const posts = await withAuthorNames([post()]);
    expect(posts[0]?.authorLabel).toBe("aaaaaaaa…aaaa");
  });

  it("投稿が無ければ取得しない", async () => {
    await expect(withAuthorNames([])).resolves.toEqual([]);
    expect(fetchProfileEventsMock).not.toHaveBeenCalled();
  });
});

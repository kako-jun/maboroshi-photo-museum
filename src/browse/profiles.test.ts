// 表示名（kind:0）の解決と保存を検証する。純粋関数（parseProfileName /
// resolveProfileNames / applyAuthorNames / mergeProfileName /
// resolveLatestProfileContent）は直接、合成（loadAuthorNames /
// withAuthorNames / loadOwnProfileContent / loadOwnDisplayName /
// saveDisplayName）は取得層
// （nostr/client）と署名（nostr/keys）をモックして検証する。
const { fetchProfileEventsMock, fetchProfileEventsForSaveMock, publishEventMock, signTemplateMock } =
  vi.hoisted(() => ({
    fetchProfileEventsMock: vi.fn(),
    fetchProfileEventsForSaveMock: vi.fn(),
    publishEventMock: vi.fn(),
    signTemplateMock: vi.fn(),
  }));

vi.mock("../nostr/client.ts", () => ({
  fetchProfileEvents: fetchProfileEventsMock,
  fetchProfileEventsForSave: fetchProfileEventsForSaveMock,
  publishEvent: publishEventMock,
}));

vi.mock("../nostr/keys.ts", () => ({
  signTemplate: signTemplateMock,
}));

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EventTemplate, NostrEvent } from "../nostr/types.ts";
import type { PhotoPost } from "./parse.ts";
import {
  applyAuthorNames,
  loadAuthorNames,
  loadOwnDisplayName,
  loadOwnProfileContent,
  mergeProfileName,
  parseProfileName,
  resolveLatestProfileContent,
  resolveProfileNames,
  saveDisplayName,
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
    dateLabel: "2026年12月24日",
    caption: "",
    imageUrls: ["https://example.com/a.jpg"],
    media: [
      {
        url: "https://example.com/a.jpg",
        mime: "image/jpeg",
        isVideo: false,
        durationSec: null,
      },
    ],
    generated: false,
  takenDates: [null],
  takenLabel: null,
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

describe("mergeProfileName", () => {
  it("既存の他の項目（about・picture 等）を保持し、name だけを差し替える", () => {
    const existing = JSON.stringify({
      name: "古い名前",
      display_name: "古い表示名",
      about: "自己紹介",
      picture: "https://example.com/me.jpg",
      nip05: "taro@example.com",
    });
    const merged = JSON.parse(mergeProfileName(existing, "新しい名前")) as Record<string, unknown>;
    expect(merged).toEqual({
      name: "新しい名前",
      display_name: "古い表示名",
      about: "自己紹介",
      picture: "https://example.com/me.jpg",
      nip05: "taro@example.com",
    });
  });

  it("kind:0 がまだ無い（null）場合は name だけの content になる", () => {
    expect(JSON.parse(mergeProfileName(null, "まぼろし太郎"))).toEqual({ name: "まぼろし太郎" });
  });

  it("壊れた JSON の既存 content は空として扱い、name だけにする", () => {
    expect(JSON.parse(mergeProfileName("{broken json", "太郎"))).toEqual({ name: "太郎" });
  });

  it("オブジェクトでない JSON の既存 content は空として扱う", () => {
    expect(JSON.parse(mergeProfileName(JSON.stringify("ただの文字列"), "太郎"))).toEqual({
      name: "太郎",
    });
    expect(JSON.parse(mergeProfileName("null", "太郎"))).toEqual({ name: "太郎" });
    expect(JSON.parse(mergeProfileName(JSON.stringify([1, 2]), "太郎"))).toEqual({ name: "太郎" });
  });

  it("新しい名前は前後の空白を除いて入れる", () => {
    expect(JSON.parse(mergeProfileName(null, "  太郎  "))).toEqual({ name: "太郎" });
  });

  it("入力の既存 content は変更しない（文字列なので当然だが、再パースしても元のまま）", () => {
    const existing = JSON.stringify({ about: "自己紹介" });
    mergeProfileName(existing, "太郎");
    expect(JSON.parse(existing)).toEqual({ about: "自己紹介" });
  });
});

describe("resolveLatestProfileContent", () => {
  it("指定 pubkey の最新の kind:0 の content を返す（名前が無くても返す）", () => {
    const content = resolveLatestProfileContent(
      [
        profileEvent({ id: "old", created_at: 100, content: JSON.stringify({ name: "古い" }) }),
        profileEvent({ id: "new", created_at: 200, content: JSON.stringify({ about: "名無し" }) }),
      ],
      PK_A,
    );
    expect(content).toBe(JSON.stringify({ about: "名無し" }));
  });

  it("該当する kind:0 が無ければ null", () => {
    expect(resolveLatestProfileContent([], PK_A)).toBeNull();
    expect(resolveLatestProfileContent([profileEvent({ pubkey: PK_B })], PK_A)).toBeNull();
    expect(resolveLatestProfileContent([profileEvent({ kind: 1 })], PK_A)).toBeNull();
  });

  it("created_at が同点なら、イベント id の辞書順で大きい方を採用する（入力順に依らない）", () => {
    const a = profileEvent({
      id: "aaaa",
      created_at: 200,
      content: JSON.stringify({ name: "A" }),
    });
    const b = profileEvent({
      id: "bbbb",
      created_at: 200,
      content: JSON.stringify({ name: "B" }),
    });
    expect(resolveLatestProfileContent([a, b], PK_A)).toBe(b.content);
    expect(resolveLatestProfileContent([b, a], PK_A)).toBe(b.content);
  });

  it("created_at が違えば、同点タイブレークより created_at の大きい方を優先する", () => {
    const newer = profileEvent({
      id: "aaaa",
      created_at: 300,
      content: JSON.stringify({ name: "新しい" }),
    });
    const older = profileEvent({
      id: "zzzz",
      created_at: 200,
      content: JSON.stringify({ name: "古い" }),
    });
    expect(resolveLatestProfileContent([older, newer], PK_A)).toBe(newer.content);
  });
});

describe("loadOwnProfileContent", () => {
  beforeEach(() => {
    fetchProfileEventsMock.mockReset();
    fetchProfileEventsForSaveMock.mockReset();
  });

  it("EOSE 待ちの専用取得（fetchProfileEventsForSave）で自分の kind:0 を取り、最新の content を返す", async () => {
    fetchProfileEventsForSaveMock.mockResolvedValue([
      profileEvent({ id: "old", created_at: 100, content: JSON.stringify({ name: "古い" }) }),
      profileEvent({ id: "new", created_at: 200, content: JSON.stringify({ name: "新しい" }) }),
    ]);
    await expect(loadOwnProfileContent(PK_A)).resolves.toBe(JSON.stringify({ name: "新しい" }));
    expect(fetchProfileEventsForSaveMock).toHaveBeenCalledTimes(1);
    expect(fetchProfileEventsForSaveMock).toHaveBeenCalledWith(PK_A);
    // 読み取り用の取得（部分結果で進む方）は保存の土台には使わない。
    expect(fetchProfileEventsMock).not.toHaveBeenCalled();
  });

  it("kind:0 がまだ無ければ null", async () => {
    fetchProfileEventsForSaveMock.mockResolvedValue([]);
    await expect(loadOwnProfileContent(PK_A)).resolves.toBeNull();
  });

  it("取得失敗時は throw する（空として扱わない）", async () => {
    fetchProfileEventsForSaveMock.mockRejectedValue(new Error("no relay reachable"));
    await expect(loadOwnProfileContent(PK_A)).rejects.toThrow("no relay reachable");
  });
});

describe("loadOwnDisplayName", () => {
  beforeEach(() => {
    fetchProfileEventsMock.mockReset();
    fetchProfileEventsForSaveMock.mockReset();
  });

  // スライス39の回帰: 自分の表示名は、読み取り用の取得（maxWait 4000・部分結果で
  // 前へ進む）ではなく EOSE 待ちの専用取得で引く。応答の遅いリレーにしか無い
  // kind:0 を取りこぼすと、取り込んだ鍵の名前が再読み込みまで反映されなかった。
  it("EOSE 待ちの専用取得（fetchProfileEventsForSave）で自分の kind:0 を取り、名前を返す", async () => {
    fetchProfileEventsForSaveMock.mockResolvedValue([profileEvent()]);
    await expect(loadOwnDisplayName(PK_A)).resolves.toBe("まぼろし太郎");
    expect(fetchProfileEventsForSaveMock).toHaveBeenCalledTimes(1);
    expect(fetchProfileEventsForSaveMock).toHaveBeenCalledWith(PK_A);
    // 読み取り用の取得は使わない（取りこぼしの原因になるため）。
    expect(fetchProfileEventsMock).not.toHaveBeenCalled();
  });

  it("複数の kind:0 が届いたら最新のものの名前を返す", async () => {
    fetchProfileEventsForSaveMock.mockResolvedValue([
      profileEvent({ id: "new", created_at: 200, content: JSON.stringify({ name: "新しい" }) }),
      profileEvent({ id: "old", created_at: 100, content: JSON.stringify({ name: "古い" }) }),
    ]);
    await expect(loadOwnDisplayName(PK_A)).resolves.toBe("新しい");
  });

  it("kind:0 が無ければ null", async () => {
    fetchProfileEventsForSaveMock.mockResolvedValue([]);
    await expect(loadOwnDisplayName(PK_A)).resolves.toBeNull();
  });

  it("最新の kind:0 に名前が無ければ null（古い名前には戻らない）", async () => {
    fetchProfileEventsForSaveMock.mockResolvedValue([
      profileEvent({ id: "new", created_at: 200, content: JSON.stringify({ about: "自己紹介" }) }),
      profileEvent({ id: "old", created_at: 100, content: JSON.stringify({ name: "古い" }) }),
    ]);
    await expect(loadOwnDisplayName(PK_A)).resolves.toBeNull();
  });

  it("取得に失敗しても throw せず null を返す（読み取りなので未設定に倒す）", async () => {
    fetchProfileEventsForSaveMock.mockRejectedValue(new Error("no relay reachable"));
    await expect(loadOwnDisplayName(PK_A)).resolves.toBeNull();
  });
});

describe("saveDisplayName", () => {
  beforeEach(() => {
    fetchProfileEventsMock.mockReset();
    fetchProfileEventsForSaveMock.mockReset();
    publishEventMock.mockReset();
    signTemplateMock.mockReset();
    signTemplateMock.mockImplementation(async (template: EventTemplate) => ({
      id: "signed-id",
      pubkey: PK_A,
      sig: "sig",
      ...template,
    }));
    publishEventMock.mockResolvedValue(undefined);
  });

  it("既存 kind:0 の他の項目を保持し、name だけ差し替えた kind:0 を署名・公開する", async () => {
    fetchProfileEventsForSaveMock.mockResolvedValue([
      profileEvent({
        content: JSON.stringify({ name: "古い名前", about: "自己紹介", picture: "https://example.com/me.jpg" }),
      }),
    ]);
    await saveDisplayName(PK_A, "新しい名前");
    expect(signTemplateMock).toHaveBeenCalledTimes(1);
    const template = signTemplateMock.mock.calls[0]?.[0] as EventTemplate;
    expect(template.kind).toBe(0);
    expect(template.tags).toEqual([]);
    expect(JSON.parse(template.content)).toEqual({
      name: "新しい名前",
      about: "自己紹介",
      picture: "https://example.com/me.jpg",
    });
    expect(publishEventMock).toHaveBeenCalledTimes(1);
    expect(publishEventMock).toHaveBeenCalledWith(expect.objectContaining({ id: "signed-id", kind: 0 }));
  });

  it("kind:0 がまだ無い場合は name だけの content で公開する", async () => {
    fetchProfileEventsForSaveMock.mockResolvedValue([]);
    await saveDisplayName(PK_A, "まぼろし太郎");
    const template = signTemplateMock.mock.calls[0]?.[0] as EventTemplate;
    expect(JSON.parse(template.content)).toEqual({ name: "まぼろし太郎" });
    expect(publishEventMock).toHaveBeenCalledTimes(1);
  });

  it("最新の kind:0 の取得に失敗したら、署名・公開をせず throw する（他の項目を消さない）", async () => {
    fetchProfileEventsForSaveMock.mockRejectedValue(new Error("no relay reachable"));
    await expect(saveDisplayName(PK_A, "新しい名前")).rejects.toThrow("no relay reachable");
    expect(signTemplateMock).not.toHaveBeenCalled();
    expect(publishEventMock).not.toHaveBeenCalled();
  });

  it("土台の取得（EOSE 待ち）が完了するまでは署名・公開に進まない", async () => {
    let resolveFetch: (events: NostrEvent[]) => void = () => {};
    fetchProfileEventsForSaveMock.mockReturnValue(
      new Promise<NostrEvent[]>((resolve) => {
        resolveFetch = resolve;
      }),
    );
    const saving = saveDisplayName(PK_A, "新しい名前");
    // 取得が保留中（全リレーの応答が揃っていない段階）では前へ進まない。
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(signTemplateMock).not.toHaveBeenCalled();
    expect(publishEventMock).not.toHaveBeenCalled();
    resolveFetch([
      profileEvent({
        content: JSON.stringify({ name: "古い名前", about: "自己紹介" }),
      }),
    ]);
    await saving;
    expect(signTemplateMock).toHaveBeenCalledTimes(1);
    expect(publishEventMock).toHaveBeenCalledTimes(1);
  });

  it("公開に失敗したら throw する", async () => {
    fetchProfileEventsForSaveMock.mockResolvedValue([]);
    publishEventMock.mockRejectedValue(new Error("publish failed"));
    await expect(saveDisplayName(PK_A, "太郎")).rejects.toThrow("publish failed");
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

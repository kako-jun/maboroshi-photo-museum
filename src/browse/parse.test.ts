import { describe, expect, it } from "vitest";
import type { NostrEvent } from "../nostr/types.ts";
import {
  extractContentImageUrls,
  extractImageUrls,
  extractImetaImageUrls,
  formatDateTime,
  parsePhotoPost,
  shortPubkey,
} from "./parse.ts";

const PUBKEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

function event(overrides: Partial<NostrEvent> = {}): NostrEvent {
  return {
    id: "event-id",
    pubkey: PUBKEY,
    created_at: 1766625000,
    kind: 1,
    tags: [],
    content: "",
    sig: "sig",
    ...overrides,
  };
}

describe("extractImetaImageUrls", () => {
  it("imeta タグの url を出現順に取り出す（m 等の他キーは無視）", () => {
    const e = event({
      tags: [
        ["t", "maboroshi-photo-museum"],
        ["imeta", "url https://nostr.build/i/aaa.jpg", "m image/jpeg"],
        ["imeta", "url https://nostr.build/i/bbb.png", "m image/png", "dim 800x600"],
      ],
    });
    expect(extractImetaImageUrls(e)).toEqual([
      "https://nostr.build/i/aaa.jpg",
      "https://nostr.build/i/bbb.png",
    ]);
  });

  it("imeta が無ければ空配列", () => {
    expect(extractImetaImageUrls(event({ tags: [["t", "x"]] }))).toEqual([]);
  });

  it("中身の無い imeta タグは例外にならず無視される", () => {
    expect(extractImetaImageUrls(event({ tags: [["imeta"]] }))).toEqual([]);
  });

  it("url の値が空の imeta は無視される", () => {
    expect(extractImetaImageUrls(event({ tags: [["imeta", "url "]] }))).toEqual([]);
  });

  it("url キーを欠く imeta は無視される", () => {
    expect(extractImetaImageUrls(event({ tags: [["imeta", "m image/jpeg"]] }))).toEqual([]);
  });

  it("壊れた imeta が混ざっても正常な imeta は取り出せる", () => {
    const e = event({
      tags: [
        ["imeta"],
        ["imeta", "url "],
        ["imeta", "m image/jpeg"],
        ["imeta", "url https://nostr.build/i/ok.jpg", "m image/jpeg"],
      ],
    });
    expect(extractImetaImageUrls(e)).toEqual(["https://nostr.build/i/ok.jpg"]);
  });
});

describe("extractContentImageUrls", () => {
  it("本文中の画像 URL を出現順に取り出す（クエリ文字列付きも含む）", () => {
    const content =
      "駅前の食堂 https://example.com/a.jpg 閉店の日\nhttps://example.com/b.webp?x=1 も見て";
    expect(extractContentImageUrls(content)).toEqual([
      "https://example.com/a.jpg",
      "https://example.com/b.webp?x=1",
    ]);
  });

  it("画像でない URL は拾わない", () => {
    expect(extractContentImageUrls("https://example.com/page.html と https://example.com/")).toEqual(
      [],
    );
  });
});

describe("extractImageUrls", () => {
  it("imeta があれば本文 URL より imeta を優先する", () => {
    const e = event({
      tags: [["imeta", "url https://nostr.build/i/imeta.jpg"]],
      content: "本文 https://example.com/content.jpg",
    });
    expect(extractImageUrls(e)).toEqual(["https://nostr.build/i/imeta.jpg"]);
  });

  it("imeta が無ければ本文 URL にフォールバックする", () => {
    const e = event({ content: "写真 https://example.com/a.png" });
    expect(extractImageUrls(e)).toEqual(["https://example.com/a.png"]);
  });

  it("imeta が壊れているだけなら本文 URL にフォールバックする", () => {
    const e = event({
      tags: [["imeta"], ["imeta", "url "], ["imeta", "m image/jpeg"]],
      content: "写真 https://example.com/a.png",
    });
    expect(extractImageUrls(e)).toEqual(["https://example.com/a.png"]);
  });

  it("重複した URL は1つにまとめる", () => {
    const e = event({
      content: "https://example.com/a.jpg https://example.com/a.jpg",
    });
    expect(extractImageUrls(e)).toEqual(["https://example.com/a.jpg"]);
  });
});

describe("shortPubkey", () => {
  it("先頭8桁…末尾4桁に短縮する", () => {
    expect(shortPubkey(PUBKEY)).toBe("01234567…cdef");
  });

  it("短い入力はそのまま返す", () => {
    expect(shortPubkey("abc")).toBe("abc");
  });
});

describe("formatDateTime", () => {
  it("UNIX 秒を日本時間の表記に整える", () => {
    // 2026-12-24T01:30:00Z = 日本時間 2026年12月24日 10:30
    const ts = Math.floor(Date.UTC(2026, 11, 24, 1, 30) / 1000);
    expect(formatDateTime(ts)).toBe("2026年12月24日 10:30");
  });
});

describe("parsePhotoPost", () => {
  it("写真のある投稿を表示データに変換する（caption から画像 URL を除く）", () => {
    const post = parsePhotoPost(
      event({
        id: "id-1",
        content: "閉店した駅前食堂\nhttps://example.com/shop.jpg\n最後の日",
      }),
    );
    expect(post).not.toBeNull();
    expect(post?.id).toBe("id-1");
    expect(post?.imageUrls).toEqual(["https://example.com/shop.jpg"]);
    expect(post?.caption).toBe("閉店した駅前食堂\n最後の日");
    expect(post?.authorLabel).toBe("01234567…cdef");
    expect(post?.createdAt).toBe(1766625000);
    expect(post?.dateLabel).toBe(formatDateTime(1766625000));
  });

  it("写真の無い投稿は null を返す", () => {
    expect(parsePhotoPost(event({ content: "写真のない投稿" }))).toBeNull();
  });

  it("壊れた imeta だけで本文にも画像が無ければ null を返す", () => {
    const e = event({
      tags: [["imeta"], ["imeta", "url "], ["imeta", "m image/jpeg"]],
      content: "写真のない投稿",
    });
    expect(parsePhotoPost(e)).toBeNull();
  });

  it("本文が画像 URL だけなら caption は空文字", () => {
    const post = parsePhotoPost(event({ content: "https://example.com/only.jpg" }));
    expect(post?.caption).toBe("");
  });
});

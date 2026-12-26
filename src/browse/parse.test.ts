import { describe, expect, it } from "vitest";
import type { NostrEvent } from "../nostr/types.ts";
import {
  extractContentImageUrls,
  extractImageUrls,
  extractImetaImageUrls,
  firstTagValue,
  formatDateTime,
  formatDurationSec,
  isGeneratedPost,
  parsePhotoPlaceId,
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
  it("UNIX 秒を日本時間の日付表記に整える（時刻は出さない）", () => {
    // 2026-12-24T01:30:00Z = 日本時間 2026年12月24日 10:30。
    // 投稿日は目立たせないため日付だけにし、時刻は出さない（スライス50）。
    const ts = Math.floor(Date.UTC(2026, 11, 24, 1, 30) / 1000);
    expect(formatDateTime(ts)).toBe("2026年12月24日");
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

  it("返信（コメント）は、本文に画像 URL があっても写真投稿として扱わない（スライス51）", () => {
    // コメントはアプリタグを持つためタグ付き取得に混ざって届く。本文に
    // 画像 URL を貼ったコメントが「写真」として数えられないことを固定する。
    const reply = event({
      tags: [
        ["e", "parent-id", "", "root"],
        ["t", "maboroshi-photo-museum"],
        ["client", "maboroshi-photo-museum"],
      ],
      content: "この写真すてきですね https://example.com/a.jpg",
    });
    expect(parsePhotoPost(reply)).toBeNull();
  });

  it("place タグ付きの返信も写真投稿として扱わない（場所の集計に混ぜない・スライス51）", () => {
    const reply = event({
      tags: [
        ["e", "parent-id", "", "root"],
        ["t", "maboroshi-photo-museum"],
        ["place", "daiei-kanazawa"],
      ],
      content: "コメント https://example.com/a.jpg",
    });
    expect(parsePhotoPost(reply)).toBeNull();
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

  it("imeta の taken から写真ごとの撮影年を取り、メタ行用のまとめを作る", () => {
    // 既存の完全な日付（YYYY-MM-DD）も年だけに直して扱う（スライス50）。
    const post = parsePhotoPost(
      event({
        tags: [
          ["imeta", "url https://example.com/a.jpg", "m image/jpeg", "taken 1995-05-01"],
          ["imeta", "url https://example.com/b.jpg", "taken 1998-10-31"],
          ["imeta", "url https://example.com/c.jpg"],
        ],
        content: "写真3枚",
      }),
    );
    expect(post?.imageUrls).toEqual([
      "https://example.com/a.jpg",
      "https://example.com/b.jpg",
      "https://example.com/c.jpg",
    ]);
    expect(post?.takenDates).toEqual(["1995", "1998", null]);
    expect(post?.takenLabel).toBe("撮影 1995年、1998年");
  });

  it("年だけ（YYYY）の taken もそのまま撮影年にする", () => {
    const post = parsePhotoPost(
      event({
        tags: [["imeta", "url https://example.com/a.jpg", "taken 1993"]],
        content: "",
      }),
    );
    expect(post?.takenDates).toEqual(["1993"]);
    expect(post?.takenLabel).toBe("撮影 1993年");
  });

  it("同じ撮影年はまとめで1回だけ出す", () => {
    const post = parsePhotoPost(
      event({
        tags: [
          ["imeta", "url https://example.com/a.jpg", "taken 1995-05-01"],
          ["imeta", "url https://example.com/b.jpg", "taken 1995"],
        ],
        content: "",
      }),
    );
    expect(post?.takenLabel).toBe("撮影 1995年");
  });

  it("不正な taken は年なしとして扱う", () => {
    const post = parsePhotoPost(
      event({
        tags: [["imeta", "url https://example.com/a.jpg", "taken 2023-02-29"]],
        content: "",
      }),
    );
    expect(post?.takenDates).toEqual([null]);
    expect(post?.takenLabel).toBeNull();
  });

  it("imeta が無く本文 URL から取る場合は撮影年なし", () => {
    const post = parsePhotoPost(event({ content: "https://example.com/only.jpg" }));
    expect(post?.takenDates).toEqual([null]);
    expect(post?.takenLabel).toBeNull();
  });
});

describe("生成物の投稿（スライス50）", () => {
  it("印 [\"generated\", \"ai\"] で生成物と判定する", () => {
    expect(isGeneratedPost(event({ tags: [["generated", "ai"]] }))).toBe(true);
    expect(isGeneratedPost(event({ tags: [] }))).toBe(false);
    expect(isGeneratedPost(event({ tags: [["generated", "other"]] }))).toBe(false);
  });

  it("生成物の画像は generated=true で取り、撮影年は付けない", () => {
    const post = parsePhotoPost(
      event({
        tags: [
          ["generated", "ai"],
          ["imeta", "url https://example.com/gen.jpg", "m image/jpeg", "taken 2020"],
        ],
        content: "生成した姿\nhttps://example.com/gen.jpg",
      }),
    );
    expect(post?.generated).toBe(true);
    expect(post?.imageUrls).toEqual(["https://example.com/gen.jpg"]);
    expect(post?.takenDates).toEqual([null]);
    expect(post?.takenLabel).toBeNull();
    expect(post?.caption).toBe("生成した姿");
  });

  it("生成物の動画は media が動画になり、duration と本文からの URL 除去が効く", () => {
    const post = parsePhotoPost(
      event({
        tags: [
          ["generated", "ai"],
          ["imeta", "url https://example.com/movie.mp4", "m video/mp4", "duration 12"],
        ],
        content: "動く姿\nhttps://example.com/movie.mp4",
      }),
    );
    expect(post?.generated).toBe(true);
    expect(post?.media).toEqual([
      {
        url: "https://example.com/movie.mp4",
        mime: "video/mp4",
        isVideo: true,
        durationSec: 12,
      },
    ]);
    expect(post?.caption).toBe("動く姿");
  });

  it("MIME が無くても拡張子で動画と判定する", () => {
    const post = parsePhotoPost(
      event({
        tags: [["generated", "ai"], ["imeta", "url https://example.com/movie.webm"]],
        content: "",
      }),
    );
    expect(post?.media[0]?.isVideo).toBe(true);
    expect(post?.media[0]?.durationSec).toBeNull();
  });

  it("写真の投稿は generated=false", () => {
    const post = parsePhotoPost(event({ content: "https://example.com/a.jpg" }));
    expect(post?.generated).toBe(false);
  });
});

describe("formatDurationSec", () => {
  it("秒を「分:秒」に整える", () => {
    expect(formatDurationSec(12)).toBe("0:12");
    expect(formatDurationSec(75)).toBe("1:15");
    expect(formatDurationSec(600)).toBe("10:00");
  });
});

describe("firstTagValue", () => {
  it("指定名タグの値を取り出す", () => {
    const e = event({
      tags: [
        ["t", "maboroshi-photo-museum"],
        ["place", "daiei-kanazawa"],
      ],
    });
    expect(firstTagValue(e, "place")).toBe("daiei-kanazawa");
  });

  it("タグが無ければ null", () => {
    expect(firstTagValue(event({ tags: [["t", "x"]] }), "place")).toBeNull();
  });

  it("値を持たないタグは null（例外にならない）", () => {
    expect(firstTagValue(event({ tags: [["place"]] }), "place")).toBeNull();
  });

  it("値が空文字なら null", () => {
    expect(firstTagValue(event({ tags: [["place", ""]] }), "place")).toBeNull();
  });

  it("同名タグが複数あれば最初のものを正とする", () => {
    const e = event({
      tags: [
        ["place", "first"],
        ["place", "second"],
      ],
    });
    expect(firstTagValue(e, "place")).toBe("first");
  });

  it("最初の同名タグの値が空なら、後続に値があっても null", () => {
    const e = event({
      tags: [
        ["place", ""],
        ["place", "second"],
      ],
    });
    expect(firstTagValue(e, "place")).toBeNull();
  });
});

describe("parsePhotoPlaceId", () => {
  it("place タグから場所IDを取り出す", () => {
    expect(
      parsePhotoPlaceId(
        event({
          tags: [
            ["t", "maboroshi-photo-museum"],
            ["place", "daiei-kanazawa"],
          ],
        }),
      ),
    ).toBe("daiei-kanazawa");
  });

  it("place タグが無ければ null（場所に属さない投稿）", () => {
    expect(parsePhotoPlaceId(event({ tags: [] }))).toBeNull();
  });

  it("place タグの値が空なら null", () => {
    expect(parsePhotoPlaceId(event({ tags: [["place", ""]] }))).toBeNull();
  });

  it("写真ごとの属性タグ（face など）が付いていても読まず、場所だけを見る", () => {
    expect(
      parsePhotoPlaceId(
        event({
          tags: [
            ["place", "daiei-kanazawa"],
            ["face", "north"],
          ],
        }),
      ),
    ).toBe("daiei-kanazawa");
  });
});

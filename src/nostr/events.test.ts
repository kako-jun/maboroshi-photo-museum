import { describe, expect, it } from "vitest";
import {
  buildDeletionTemplate,
  buildNip98AuthEvent,
  buildPhotoPostTemplate,
  buildPlaceDefinitionTemplate,
  buildPlaceEditTemplate,
  buildProfileTemplate,
  buildReactionTemplate,
  buildReplyTemplate,
} from "./events.ts";

const IMG1 = "https://image.nostr.build/aaa.jpg";
const IMG2 = "https://image.nostr.build/bbb.png";

describe("buildNip98AuthEvent", () => {
  it("kind 27235 で u / method タグを持つ", () => {
    const ev = buildNip98AuthEvent("https://nostr.build/api/v2/upload/files", "POST", 1700000000);
    expect(ev.kind).toBe(27235);
    expect(ev.created_at).toBe(1700000000);
    expect(ev.tags).toEqual([
      ["u", "https://nostr.build/api/v2/upload/files"],
      ["method", "POST"],
    ]);
    expect(ev.content).toBe("");
  });
});

describe("buildPhotoPostTemplate", () => {
  it("自動付与タグ＋place＋imeta の順でタグを並べる（写真ごとの属性タグは付けない）", () => {
    const ev = buildPhotoPostTemplate({
      placeId: "daiei-kanazawa",
      caption: "1995年ごろ",
      images: [{ url: IMG1, mime: "image/jpeg" }],
      createdAt: 1700000000,
    });
    expect(ev.kind).toBe(1);
    expect(ev.created_at).toBe(1700000000);
    expect(ev.tags).toEqual([
      ["t", "maboroshi-photo-museum"],
      ["client", "maboroshi-photo-museum"],
      ["place", "daiei-kanazawa"],
      ["imeta", `url ${IMG1}`, "m image/jpeg"],
    ]);
  });

  it("content は一言の後に写真 URL を1行ずつ並べる", () => {
    const ev = buildPhotoPostTemplate({
      placeId: "daiei-kanazawa",
      images: [{ url: IMG1 }, { url: IMG2 }],
    });
    expect(ev.content).toBe(`${IMG1}\n${IMG2}`);
    const withCaption = buildPhotoPostTemplate({
      placeId: "daiei-kanazawa",
      caption: "  閉店の年  ",
      images: [{ url: IMG1 }, { url: IMG2 }],
    });
    expect(withCaption.content).toBe(`閉店の年\n${IMG1}\n${IMG2}`);
  });

  it("MIME が無ければ imeta に m を載せない", () => {
    const ev = buildPhotoPostTemplate({
      placeId: "saigawa-pool",
      images: [{ url: IMG1 }],
    });
    expect(ev.tags).toContainEqual(["imeta", `url ${IMG1}`]);
  });

  it("撮影年があれば imeta に taken を年だけ（YYYY）で載せる（写真ごとに付けられる）", () => {
    const ev = buildPhotoPostTemplate({
      placeId: "daiei-kanazawa",
      images: [
        { url: IMG1, mime: "image/jpeg", date: "1995" },
        { url: IMG2, date: "1998" },
      ],
    });
    expect(ev.tags).toContainEqual(["imeta", `url ${IMG1}`, "m image/jpeg", "taken 1995"]);
    expect(ev.tags).toContainEqual(["imeta", `url ${IMG2}`, "taken 1998"]);
  });

  it("撮影年が無ければ taken を載せない", () => {
    const ev = buildPhotoPostTemplate({
      placeId: "saigawa-pool",
      images: [{ url: IMG1, mime: "image/jpeg" }],
    });
    expect(ev.tags).toContainEqual(["imeta", `url ${IMG1}`, "m image/jpeg"]);
  });

  it("不正な撮影年は保存しない（完全な日付・形式違い・空）", () => {
    // 保存は年だけが正本（スライス50）。完全な日付が渡されても載せない。
    for (const date of ["1995-05-01", "1995/05", "199", "0000", ""]) {
      const ev = buildPhotoPostTemplate({
        placeId: "saigawa-pool",
        images: [{ url: IMG1, date }],
      });
      expect(ev.tags).toContainEqual(["imeta", `url ${IMG1}`]);
    }
  });

  it("生成物の投稿は [\"generated\", \"ai\"] の印を place の直後に付け、撮影年とピンは載せない", () => {
    const ev = buildPhotoPostTemplate({
      placeId: "daiei-kanazawa",
      images: [{ url: IMG1, mime: "image/jpeg", date: "2020" }],
      placeLocation: { lat: 36.55, lng: 136.65 },
      generated: true,
    });
    const names = ev.tags.map((tag) => tag[0]);
    expect(ev.tags).toContainEqual(["generated", "ai"]);
    expect(names.indexOf("generated")).toBe(names.indexOf("place") + 1);
    expect(ev.tags.some((tag) => tag[0] === "place-location")).toBe(false);
    expect(ev.tags).toContainEqual(["imeta", `url ${IMG1}`, "m image/jpeg"]);
  });

  it("動画の長さが分かれば imeta に duration（整数秒）を載せる", () => {
    const ev = buildPhotoPostTemplate({
      placeId: "daiei-kanazawa",
      images: [{ url: IMG1, mime: "video/mp4", durationSec: 12.4 }],
      generated: true,
    });
    expect(ev.tags).toContainEqual(["imeta", `url ${IMG1}`, "m video/mp4", "duration 12"]);
  });

  it("動画の長さが不正なら duration を載せない", () => {
    for (const durationSec of [0, -3, Number.NaN, Number.POSITIVE_INFINITY]) {
      const ev = buildPhotoPostTemplate({
        placeId: "daiei-kanazawa",
        images: [{ url: IMG1, mime: "video/mp4", durationSec }],
        generated: true,
      });
      expect(ev.tags).toContainEqual(["imeta", `url ${IMG1}`, "m video/mp4"]);
    }
  });

  it("動画の長さが 0.5 秒未満なら、丸めて 0 になるため duration を載せない", () => {
    for (const durationSec of [0.1, 0.4]) {
      const ev = buildPhotoPostTemplate({
        placeId: "daiei-kanazawa",
        images: [{ url: IMG1, mime: "video/mp4", durationSec }],
        generated: true,
      });
      expect(ev.tags).toContainEqual(["imeta", `url ${IMG1}`, "m video/mp4"]);
    }
  });

  it("場所のピンを採用した場合は place-location タグを place の後・imeta の前に載せる", () => {
    const ev = buildPhotoPostTemplate({
      placeId: "saigawa-pool",
      images: [{ url: IMG1 }],
      placeLocation: { lat: 36.55, lng: 136.65 },
    });
    expect(ev.tags).toContainEqual(["place-location", "36.55,136.65"]);
    const names = ev.tags.map((tag) => tag[0]);
    expect(names.indexOf("place-location")).toBeGreaterThan(names.indexOf("place"));
    expect(names.indexOf("place-location")).toBeLessThan(names.indexOf("imeta"));
  });

  it("場所のピンが無ければ place-location タグを載せない", () => {
    const ev = buildPhotoPostTemplate({
      placeId: "saigawa-pool",
      images: [{ url: IMG1 }],
    });
    expect(ev.tags.some((tag) => tag[0] === "place-location")).toBe(false);
    const withNull = buildPhotoPostTemplate({
      placeId: "saigawa-pool",
      images: [{ url: IMG1 }],
      placeLocation: null,
    });
    expect(withNull.tags.some((tag) => tag[0] === "place-location")).toBe(false);
  });

  it("不正な座標は保存しない（範囲外・NaN）", () => {
    for (const placeLocation of [
      { lat: 91, lng: 0 },
      { lat: 0, lng: 181 },
      { lat: Number.NaN, lng: 136.65 },
    ]) {
      const ev = buildPhotoPostTemplate({
        placeId: "saigawa-pool",
        images: [{ url: IMG1 }],
        placeLocation,
      });
      expect(ev.tags.some((tag) => tag[0] === "place-location")).toBe(false);
    }
  });

  it("場所が空なら throw、写真が0枚なら throw", () => {
    expect(() => buildPhotoPostTemplate({ placeId: "", images: [{ url: IMG1 }] })).toThrow();
    expect(() => buildPhotoPostTemplate({ placeId: "  ", images: [{ url: IMG1 }] })).toThrow();
    expect(() => buildPhotoPostTemplate({ placeId: "daiei-kanazawa", images: [] })).toThrow();
  });
});

describe("buildProfileTemplate", () => {
  it("kind 0 でタグなし、content は渡された JSON 文字列そのまま", () => {
    const content = JSON.stringify({ name: "まぼろし太郎", about: "自己紹介" });
    const ev = buildProfileTemplate({ content, createdAt: 1700000000 });
    expect(ev.kind).toBe(0);
    expect(ev.created_at).toBe(1700000000);
    expect(ev.tags).toEqual([]);
    expect(ev.content).toBe(content);
  });

  it("createdAt を省略すると現在時刻（秒）が入る", () => {
    const before = Math.floor(Date.now() / 1000);
    const ev = buildProfileTemplate({ content: "{}" });
    const after = Math.floor(Date.now() / 1000);
    expect(ev.created_at).toBeGreaterThanOrEqual(before);
    expect(ev.created_at).toBeLessThanOrEqual(after);
  });
});

describe("buildPlaceDefinitionTemplate", () => {
  it("自動付与タグ＋place-name＋place-era の順でタグを並べる", () => {
    const ev = buildPlaceDefinitionTemplate({
      name: "旧・山田商店",
      eraNote: "1998年閉店",
      createdAt: 1700000000,
    });
    expect(ev.kind).toBe(1);
    expect(ev.created_at).toBe(1700000000);
    expect(ev.tags).toEqual([
      ["t", "maboroshi-photo-museum"],
      ["client", "maboroshi-photo-museum"],
      ["place-name", "旧・山田商店"],
      ["place-era", "1998年閉店"],
    ]);
    expect(ev.content).toBe("");
  });

  it("時代メモが無ければ place-era を付けず、ピンは検証を通った場合だけ載せる", () => {
    const withPin = buildPlaceDefinitionTemplate({
      name: "旧・山田商店",
      placeLocation: { lat: 36.5713, lng: 136.6547 },
      createdAt: 1700000000,
    });
    expect(withPin.tags).toContainEqual(["place-location", "36.5713,136.6547"]);
    expect(withPin.tags.some((tag) => tag[0] === "place-era")).toBe(false);

    const invalidPin = buildPlaceDefinitionTemplate({
      name: "旧・山田商店",
      placeLocation: { lat: 123, lng: 136.6547 },
      createdAt: 1700000000,
    });
    expect(invalidPin.tags.some((tag) => tag[0] === "place-location")).toBe(false);
  });

  it("名前は前後の空白を取り除き、空白だけの時代メモは付けない", () => {
    const ev = buildPlaceDefinitionTemplate({
      name: "  旧・山田商店  ",
      eraNote: "  ",
      createdAt: 1700000000,
    });
    expect(ev.tags).toContainEqual(["place-name", "旧・山田商店"]);
    expect(ev.tags.some((tag) => tag[0] === "place-era")).toBe(false);
  });

  it("名前が空なら throw する", () => {
    expect(() => buildPlaceDefinitionTemplate({ name: "  " })).toThrow(
      "場所の名前が入力されていません",
    );
  });
});

describe("buildPlaceEditTemplate", () => {
  const PLACE_ID = "d".repeat(64);

  it("自動付与タグ＋place-edit＋place-name＋place-era＋place-location の順でタグを並べる", () => {
    const ev = buildPlaceEditTemplate({
      placeId: PLACE_ID,
      name: "山田商店（新）",
      eraNote: "2001年閉店",
      placeLocation: { lat: 35.5, lng: 136.5 },
      createdAt: 1700000000,
    });
    expect(ev.kind).toBe(1);
    expect(ev.created_at).toBe(1700000000);
    expect(ev.tags).toEqual([
      ["t", "maboroshi-photo-museum"],
      ["client", "maboroshi-photo-museum"],
      ["place-edit", PLACE_ID],
      ["place-name", "山田商店（新）"],
      ["place-era", "2001年閉店"],
      ["place-location", "35.5,136.5"],
    ]);
    expect(ev.content).toBe("");
  });

  it("時代メモが無ければ place-era を付けず、ピンが無ければ place-location を付けない（ピンを外す編集）", () => {
    const ev = buildPlaceEditTemplate({
      placeId: PLACE_ID,
      name: "山田商店（新）",
      createdAt: 1700000000,
    });
    expect(ev.tags).toEqual([
      ["t", "maboroshi-photo-museum"],
      ["client", "maboroshi-photo-museum"],
      ["place-edit", PLACE_ID],
      ["place-name", "山田商店（新）"],
    ]);
  });

  it("ピンは検証を通った場合だけ載せる", () => {
    const ev = buildPlaceEditTemplate({
      placeId: PLACE_ID,
      name: "山田商店（新）",
      placeLocation: { lat: 123, lng: 136.5 },
      createdAt: 1700000000,
    });
    expect(ev.tags.some((tag) => tag[0] === "place-location")).toBe(false);
  });

  it("場所 ID が空なら throw する", () => {
    expect(() => buildPlaceEditTemplate({ placeId: "  ", name: "山田商店（新）" })).toThrow(
      "編集する場所が選ばれていません",
    );
  });

  it("名前が空なら throw する", () => {
    expect(() => buildPlaceEditTemplate({ placeId: PLACE_ID, name: "  " })).toThrow(
      "場所の名前が入力されていません",
    );
  });
});

describe("buildReactionTemplate（スライス51）", () => {
  it("kind 7 で e / p タグを持ち、content は +", () => {
    const ev = buildReactionTemplate("post-id", "author-pk", 1700000000);
    expect(ev.kind).toBe(7);
    expect(ev.created_at).toBe(1700000000);
    expect(ev.tags).toEqual([
      ["e", "post-id"],
      ["p", "author-pk"],
    ]);
    expect(ev.content).toBe("+");
  });

  it("対象の投稿 ID や投稿者が空なら throw", () => {
    expect(() => buildReactionTemplate("", "author-pk")).toThrow("褒める先の投稿がありません");
    expect(() => buildReactionTemplate("post-id", "")).toThrow("褒める先の投稿者がありません");
  });
});

describe("buildReplyTemplate（スライス51）", () => {
  it("kind 1 で e タグ（root）に自動付与タグが続き、本文は前後の空白を除く", () => {
    const ev = buildReplyTemplate("  すてきな写真ですね  ", "post-id", 1700000000);
    expect(ev.kind).toBe(1);
    expect(ev.created_at).toBe(1700000000);
    expect(ev.tags).toEqual([
      ["e", "post-id", "", "root"],
      ["t", "maboroshi-photo-museum"],
      ["client", "maboroshi-photo-museum"],
    ]);
    expect(ev.content).toBe("すてきな写真ですね");
  });

  it("本文が空なら throw、親の投稿 ID が空なら throw", () => {
    expect(() => buildReplyTemplate("   ", "post-id")).toThrow("コメントを入力してください");
    expect(() => buildReplyTemplate("本文", "")).toThrow("コメント先の投稿がありません");
  });
});

describe("buildDeletionTemplate（スライス51）", () => {
  it("kind 5 で対象ごとに e タグを並べる", () => {
    const ev = buildDeletionTemplate(["id-1", "id-2"], 1700000000);
    expect(ev.kind).toBe(5);
    expect(ev.tags).toEqual([
      ["e", "id-1"],
      ["e", "id-2"],
    ]);
    expect(ev.content).toBe("");
  });

  it("対象が0件なら throw", () => {
    expect(() => buildDeletionTemplate([])).toThrow("削除する対象がありません");
  });
});

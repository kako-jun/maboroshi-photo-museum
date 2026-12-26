// gathering.ts の純粋関数（協力者数・写真総数・最新の寄せ手・顔バッジ・活動ログ）を検証する。
import { describe, expect, it } from "vitest";
import { PLACES } from "../data/places.ts";
import {
  BADGE_COLORS,
  buildActivityLog,
  contributorBadges,
  summarizeAllGathering,
  summarizePlaceGathering,
} from "./gathering.ts";
import type { PhotoPost } from "./parse.ts";
import type { PlacePosts } from "./place-feed.ts";

function post(
  id: string,
  pubkey: string,
  createdAt: number,
  imageCount = 1,
  authorLabel?: string,
): PhotoPost {
  return {
    id,
    pubkey,
    authorLabel: authorLabel ?? `${pubkey.slice(0, 8)}…${pubkey.slice(-4)}`,
    createdAt,
    dateLabel: "2026年12月24日",
    caption: "",
    imageUrls: Array.from({ length: imageCount }, (_, i) => `https://example.com/${id}-${i}.jpg`),
    media: Array.from({ length: imageCount }, (_, i) => ({
      url: `https://example.com/${id}-${i}.jpg`,
      mime: "image/jpeg",
      isVideo: false,
      durationSec: null,
    })),
    generated: false,
    takenDates: Array.from({ length: imageCount }, () => null),
    takenLabel: null,
  };
}

const ALICE = "a".repeat(64);
const BOB = "b".repeat(64);

describe("summarizePlaceGathering", () => {
  it("投稿が無ければ協力者0・写真0・最新なし", () => {
    expect(summarizePlaceGathering([])).toEqual({
      contributorCount: 0,
      photoCount: 0,
      latestPost: null,
    });
  });

  it("協力者は pubkey の distinct 数、写真は画像の合計で数える", () => {
    const posts = [
      post("p1", ALICE, 100, 2),
      post("p2", ALICE, 300, 1),
      post("p3", BOB, 200, 3),
    ];
    const result = summarizePlaceGathering(posts);
    expect(result.contributorCount).toBe(2);
    expect(result.photoCount).toBe(6);
    expect(result.latestPost?.id).toBe("p2");
  });

  it("最新の同点はイベント id の辞書順で大きい方を採る（入力順に依存しない）", () => {
    const older = post("aaa", ALICE, 100);
    const tied1 = post("bbb", BOB, 200);
    const tied2 = post("ccc", ALICE, 200);
    expect(summarizePlaceGathering([tied1, older, tied2]).latestPost?.id).toBe("ccc");
    expect(summarizePlaceGathering([tied2, tied1, older]).latestPost?.id).toBe("ccc");
  });
});

describe("summarizeAllGathering", () => {
  it("同じ人が複数場所に寄せても協力者は1人として数える", () => {
    const map = new Map<string, PlacePosts>([
      ["daiei-kanazawa", { posts: [post("p1", ALICE, 100, 2)], generatedPosts: [] }],
      ["saigawa-pool", { posts: [post("p2", ALICE, 200, 1), post("p3", BOB, 300, 1)], generatedPosts: [] }],
    ]);
    const totals = summarizeAllGathering(map);
    expect(totals.contributorCount).toBe(2);
    expect(totals.photoCount).toBe(4);
    expect(totals.postCount).toBe(3);
  });

  it("空の Map は全て0", () => {
    expect(summarizeAllGathering(new Map())).toEqual({
      contributorCount: 0,
      photoCount: 0,
      postCount: 0,
    });
  });
});

describe("contributorBadges", () => {
  it("新しい投稿の著者から順に distinct で集め、頭文字と色を返す", () => {
    const map = new Map<string, PlacePosts>([
      [
        "daiei-kanazawa",
        {
          posts: [
            post("p1", ALICE, 100, 1, "ありす"),
            post("p2", BOB, 300, 1, "ぼぶ"),
            post("p3", ALICE, 200, 1, "ありす"),
          ],
          generatedPosts: [],
        },
      ],
    ]);
    const badges = contributorBadges(map);
    expect(badges.map((b) => b.initial)).toEqual(["ぼ", "あ"]);
    for (const badge of badges) {
      expect(badge.colorIndex).toBeGreaterThanOrEqual(0);
      expect(badge.colorIndex).toBeLessThan(BADGE_COLORS.length);
    }
    // 同じ pubkey からは常に同じ色になる
    expect(contributorBadges(map)).toEqual(badges);
  });

  it("上限（既定4）を超える著者は切り捨てる", () => {
    const posts = ["c", "d", "e", "f", "0"].map((ch, i) =>
      post(`p${i}`, ch.repeat(64), 100 + i, 1, `著者${i}`),
    );
    const map = new Map<string, PlacePosts>([["daiei-kanazawa", { posts, generatedPosts: [] }]]);
    expect(contributorBadges(map)).toHaveLength(4);
  });

  it("投稿が無ければ空", () => {
    expect(contributorBadges(new Map())).toEqual([]);
  });
});

describe("buildActivityLog", () => {
  it("全場所の投稿を新しい順に並べ、場所名と写真枚数を付ける", () => {
    const map = new Map<string, PlacePosts>([
      ["daiei-kanazawa", { posts: [post("p1", ALICE, 100, 2, "ありす")], generatedPosts: [] }],
      [
        "saigawa-pool",
        {
          posts: [post("p2", BOB, 300, 1, "ぼぶ"), post("p3", ALICE, 200, 3, "ありす")],
          generatedPosts: [],
        },
      ],
    ]);
    const log = buildActivityLog(map, PLACES);
    expect(log.map((e) => e.postId)).toEqual(["p2", "p3", "p1"]);
    expect(log[0]).toMatchObject({ placeName: "犀川プール", photoCount: 1, authorLabel: "ぼぶ" });
    expect(log[2]).toMatchObject({ placeName: "金沢・ダイエー跡", photoCount: 2 });
  });

  it("既定で最大5件に切る", () => {
    const posts = Array.from({ length: 7 }, (_, i) => post(`p${i}`, ALICE, 100 + i));
    const map = new Map<string, PlacePosts>([["daiei-kanazawa", { posts, generatedPosts: [] }]]);
    const log = buildActivityLog(map, PLACES);
    expect(log).toHaveLength(5);
    expect(log[0]?.postId).toBe("p6");
  });

  it("場所定義に無い場所IDの投稿はログに出さない", () => {
    const map = new Map<string, PlacePosts>([
      ["unknown-place", { posts: [post("p1", ALICE, 100)], generatedPosts: [] }],
    ]);
    expect(buildActivityLog(map, PLACES)).toEqual([]);
  });

  it("投稿が無ければ空", () => {
    expect(buildActivityLog(new Map(), PLACES)).toEqual([]);
  });
});

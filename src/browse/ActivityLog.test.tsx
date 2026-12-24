// ActivityLog の3状態（読み込み中／取得失敗／実データ表示）を検証する。
// 読み込み層（browse/place-feed）はモックし、島の表示分岐と導出の合成だけを見る。
const { loadSharedMock } = vi.hoisted(() => ({
  loadSharedMock: vi.fn(),
}));

vi.mock("./place-feed.ts", () => ({
  loadAllPlaceDataShared: loadSharedMock,
}));

import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PLACES } from "../data/places.ts";
import ActivityLog from "./ActivityLog.tsx";
import type { PhotoPost } from "./parse.ts";
import type { PlacePosts } from "./place-feed.ts";

function post(
  id: string,
  authorLabel: string,
  createdAt: number,
  imageCount = 1,
): PhotoPost {
  return {
    id,
    pubkey: "a".repeat(64),
    authorLabel,
    createdAt,
    dateLabel: "2026年12月24日 10:30",
    caption: "",
    imageUrls: Array.from({ length: imageCount }, (_, i) => `https://example.com/${id}-${i}.jpg`),
    takenDates: [null],
    takenLabel: null,
  };
}

describe("ActivityLog", () => {
  beforeEach(() => {
    loadSharedMock.mockReset();
  });

  it("取得が終わるまでは読み込み中を出す", () => {
    loadSharedMock.mockReturnValue(new Promise(() => {}));
    render(<ActivityLog />);
    expect(screen.getByText("みんなの活動を読み込んでいます…")).toBeInTheDocument();
  });

  it("投稿が無ければ誘いの1行を出す", async () => {
    loadSharedMock.mockResolvedValue({ places: PLACES, byPlace: new Map() });
    render(<ActivityLog />);
    expect(
      await screen.findByText(/まだ投稿がありません。最初の写真を寄せてみませんか。/),
    ).toBeInTheDocument();
  });

  it("最近の投稿を新しい順に「○○さんが 〈場所名〉 に写真を ○枚 寄せました」で出す", async () => {
    const byPlace = new Map<string, PlacePosts>([
      ["daiei-kanazawa", { posts: [post("p1", "ありす", 100, 1)], metas: [] }],
      ["saigawa-pool", { posts: [post("p2", "ぼぶ", 200, 2)], metas: [] }],
    ]);
    loadSharedMock.mockResolvedValue({ places: PLACES, byPlace });
    render(<ActivityLog />);
    const rows = await screen.findAllByText(/寄せました/);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain("ぼぶさんが 犀川プール に写真を 2枚 寄せました");
    expect(rows[1]?.textContent).toContain("ありすさんが 金沢・ダイエー跡 に写真を 1枚 寄せました");
  });

  it("定義イベントで追加された場所の投稿も、統合一覧の名前でログに出る", async () => {
    const addedPlace = {
      id: "e".repeat(64),
      name: "旧・山田商店",
      eraNote: "1998年閉店",
      facets: [{ id: "facet-1", label: "北面" }],
    };
    const byPlace = new Map<string, PlacePosts>([
      [addedPlace.id, { posts: [post("p9", "ちゃみ", 300, 3)], metas: [] }],
    ]);
    loadSharedMock.mockResolvedValue({ places: [...PLACES, addedPlace], byPlace });
    render(<ActivityLog />);
    const rows = await screen.findAllByText(/寄せました/);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.textContent).toContain("ちゃみさんが 旧・山田商店 に写真を 3枚 寄せました");
  });

  it("取得失敗時は静かに何も出さない", async () => {
    loadSharedMock.mockRejectedValue(new Error("no relay reachable"));
    const { container } = render(<ActivityLog />);
    // 失敗が島に伝わるまで待つ（読み込み中表示が消える）
    await vi.waitFor(() => {
      expect(container.querySelector(".activity")).toBeNull();
    });
  });
});

// CoopStrip の3状態（読み込み中／取得失敗／実データ表示）を検証する。
// 読み込み層（browse/place-feed）はモックし、島の表示分岐と集計の合成だけを見る。
const { loadSharedMock } = vi.hoisted(() => ({
  loadSharedMock: vi.fn(),
}));

vi.mock("./place-feed.ts", () => ({
  loadAllPlacePostsShared: loadSharedMock,
}));

import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CoopStrip from "./CoopStrip.tsx";
import type { PhotoPost } from "./parse.ts";
import type { PlacePosts } from "./place-feed.ts";

function post(id: string, pubkey: string, imageCount = 1): PhotoPost {
  return {
    id,
    pubkey,
    authorLabel: "ありす",
    createdAt: 100,
    dateLabel: "2026年12月24日 10:30",
    caption: "",
    imageUrls: Array.from({ length: imageCount }, (_, i) => `https://example.com/${id}-${i}.jpg`),
    takenDates: [null],
    takenLabel: null,
  };
}

const ALICE = "a".repeat(64);
const BOB = "b".repeat(64);

describe("CoopStrip", () => {
  beforeEach(() => {
    loadSharedMock.mockReset();
  });

  it("取得が終わるまでは読み込み中を出す", () => {
    loadSharedMock.mockReturnValue(new Promise(() => {}));
    render(<CoopStrip />);
    expect(screen.getByText("みんなの集まり具合を数えています…")).toBeInTheDocument();
  });

  it("投稿が無ければ 0人・0枚 と正直に出し、誘いの文を添える", async () => {
    loadSharedMock.mockResolvedValue(new Map());
    render(<CoopStrip />);
    expect(await screen.findByText(/0人/)).toBeInTheDocument();
    expect(screen.getByText(/みんなで集めた写真/)).toBeInTheDocument();
    expect(screen.getByText(/0枚/)).toBeInTheDocument();
    expect(screen.getByText(/まだ写真は集まっていません。最初の一枚をお待ちしています。/)).toBeInTheDocument();
  });

  it("協力者は全場所を通じた distinct 数、写真は総数で出す", async () => {
    const byPlace = new Map<string, PlacePosts>([
      ["daiei-kanazawa", { posts: [post("p1", ALICE, 2)], metas: [] }],
      ["saigawa-pool", { posts: [post("p2", ALICE, 1), post("p3", BOB, 3)], metas: [] }],
    ]);
    loadSharedMock.mockResolvedValue(byPlace);
    render(<CoopStrip />);
    expect(await screen.findByText(/2人/)).toBeInTheDocument();
    expect(screen.getByText(/6枚/)).toBeInTheDocument();
    expect(screen.queryByText(/まだ写真は集まっていません/)).not.toBeInTheDocument();
  });

  it("取得失敗時は静かに何も出さない", async () => {
    loadSharedMock.mockRejectedValue(new Error("no relay reachable"));
    const { container } = render(<CoopStrip />);
    // 失敗が島に伝わるまで待つ（読み込み中表示が消える）
    await vi.waitFor(() => {
      expect(container.querySelector(".party")).toBeNull();
    });
  });
});

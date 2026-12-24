// CoopStrip の3状態（読み込み中／取得失敗／実データ表示）を検証する。
// 読み込み層（browse/place-feed）はモックし、島の表示分岐と集計の合成だけを見る。
const { loadSharedMock } = vi.hoisted(() => ({
  loadSharedMock: vi.fn(),
}));

vi.mock("./place-feed.ts", () => ({
  loadAllPlacePostsShared: loadSharedMock,
}));

import { act, render, screen } from "@testing-library/react";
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

  it("取得が終わるまでは文言を出さず、同じ高さの箱に骨組みだけを出す", () => {
    loadSharedMock.mockReturnValue(new Promise(() => {}));
    const { container } = render(<CoopStrip />);
    // 一瞬出て消える読み込み文言は出さない
    expect(screen.queryByText(/数えています/)).not.toBeInTheDocument();
    // 最終表示と同じ .party の箱（min-height で高さ固定）に骨組みが入る
    const party = container.querySelector(".party");
    expect(party).not.toBeNull();
    expect(party?.querySelector(".skel")).not.toBeNull();
    expect(party?.querySelector(".skel-face")).not.toBeNull();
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

  it("取得失敗時も文言は出さず、箱の高さを変えない（骨組みのまま残す）", async () => {
    loadSharedMock.mockRejectedValue(new Error("no relay reachable"));
    const { container } = render(<CoopStrip />);
    // 失敗が島に伝わるまで進める
    await act(async () => {});
    // .party の箱は消えず（高さが変わらず）、文言も出ない
    const party = container.querySelector(".party");
    expect(party).not.toBeNull();
    expect(party?.textContent).toBe("");
    expect(party?.querySelector(".skel")).not.toBeNull();
  });
});

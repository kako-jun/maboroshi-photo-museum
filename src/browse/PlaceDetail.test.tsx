// PlaceDetail の3状態（読み込み中／0件・失敗／投稿あり）と実ゲージ表示を検証する。
// 読み込み層（browse/place-feed）はモックし、島の表示分岐と computeGauge の合成だけを見る。
const { loadPlacePostsMock } = vi.hoisted(() => ({
  loadPlacePostsMock: vi.fn(),
}));

vi.mock("./place-feed.ts", () => ({
  loadPlacePosts: loadPlacePostsMock,
}));

import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PhotoMeta, PlaceDefinition } from "../state/gauge.ts";
import PlaceDetail from "./PlaceDetail.tsx";
import type { PhotoPost } from "./parse.ts";

const DEFINITION: PlaceDefinition = {
  id: "daiei-kanazawa",
  name: "金沢・ダイエー跡",
  facets: [
    { id: "north", label: "北面" },
    { id: "south", label: "南面" },
  ],
};

const POST: PhotoPost = {
  id: "id-1",
  pubkey: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  authorLabel: "01234567…cdef",
  createdAt: 1766625000,
  dateLabel: "2026年12月24日 10:30",
  caption: "閉店した駅前食堂",
  imageUrls: ["https://example.com/shop.jpg"],
  takenDates: [null],
  takenLabel: null,
};

function meta(id: string, facetId: string): PhotoMeta {
  return { id, placeId: "daiei-kanazawa", facetId };
}

describe("PlaceDetail", () => {
  beforeEach(() => {
    loadPlacePostsMock.mockReset();
  });

  it("取得が終わるまでは読み込み中を出す", () => {
    loadPlacePostsMock.mockReturnValue(new Promise(() => {}));
    render(<PlaceDetail definition={DEFINITION} />);
    expect(screen.getByText("写真を集めています…")).toBeInTheDocument();
  });

  it("0件ならゲージ0%（全ての面が✗）と「まだ集まっていない」旨を出す", async () => {
    loadPlacePostsMock.mockResolvedValue({ posts: [], metas: [] });
    render(<PlaceDetail definition={DEFINITION} />);
    expect(await screen.findByText(/この場所の写真はまだ集まっていません/)).toBeInTheDocument();
    expect(screen.getByText("復元ゲージ 0%")).toBeInTheDocument();
    expect(screen.getByText("あと2面")).toBeInTheDocument();
    expect(screen.getByLabelText("北面：まだ集まっていません")).toBeInTheDocument();
    expect(screen.getByLabelText("南面：まだ集まっていません")).toBeInTheDocument();
  });

  it("取得失敗なら失敗表示と再読み込みボタンを出す", async () => {
    loadPlacePostsMock.mockRejectedValue(new Error("no relay reachable"));
    render(<PlaceDetail definition={DEFINITION} />);
    expect(await screen.findByText(/写真を読み込めませんでした/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "もう一度読み込む" })).toBeInTheDocument();
  });

  it("再読み込みボタンで取得を再実行し、成功すれば写真を出す", async () => {
    loadPlacePostsMock
      .mockRejectedValueOnce(new Error("no relay reachable"))
      .mockResolvedValue({ posts: [POST], metas: [meta("id-1", "north")] });
    render(<PlaceDetail definition={DEFINITION} />);
    const button = await screen.findByRole("button", { name: "もう一度読み込む" });
    fireEvent.click(button);
    const img = await screen.findByRole("img");
    expect(img).toHaveAttribute("src", "https://example.com/shop.jpg");
    expect(loadPlacePostsMock).toHaveBeenCalledTimes(2);
    expect(loadPlacePostsMock).toHaveBeenCalledWith("daiei-kanazawa");
  });

  it("投稿があれば写真と、面ごとの ✓/✗ と充足率を出す", async () => {
    loadPlacePostsMock.mockResolvedValue({ posts: [POST], metas: [meta("id-1", "north")] });
    render(<PlaceDetail definition={DEFINITION} />);
    const img = await screen.findByRole("img");
    expect(img).toHaveAttribute("src", "https://example.com/shop.jpg");
    expect(screen.getByText("復元ゲージ 50%")).toBeInTheDocument();
    expect(screen.getByText("あと1面")).toBeInTheDocument();
    expect(screen.getByLabelText("北面：集まっています")).toBeInTheDocument();
    expect(screen.getByLabelText("南面：まだ集まっていません")).toBeInTheDocument();
  });

  it("face の無い投稿は写真として出るがゲージには数えない", async () => {
    loadPlacePostsMock.mockResolvedValue({ posts: [POST], metas: [meta("id-1", "")] });
    render(<PlaceDetail definition={DEFINITION} />);
    expect(await screen.findByRole("img")).toBeInTheDocument();
    expect(screen.getByText("復元ゲージ 0%")).toBeInTheDocument();
    expect(screen.getByText("あと2面")).toBeInTheDocument();
  });

  it("全ての面が埋まれば幻想モード解放済みを出す", async () => {
    loadPlacePostsMock.mockResolvedValue({
      posts: [POST, { ...POST, id: "id-2" }],
      metas: [meta("id-1", "north"), meta("id-2", "south")],
    });
    render(<PlaceDetail definition={DEFINITION} />);
    expect(await screen.findByText("幻想モード解放済み")).toBeInTheDocument();
    expect(screen.getByText("復元ゲージ 100%")).toBeInTheDocument();
  });
});

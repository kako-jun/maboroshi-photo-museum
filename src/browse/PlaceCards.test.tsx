// PlaceCards の3状態（読み込み中／取得失敗／実データ表示）を検証する。
// 読み込み層（browse/place-feed）はモックし、島の表示分岐とゲージ表示だけを見る。
const { loadAllPlacePostsMock } = vi.hoisted(() => ({
  loadAllPlacePostsMock: vi.fn(),
}));

vi.mock("./place-feed.ts", () => ({
  loadAllPlacePosts: loadAllPlacePostsMock,
}));

import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PLACES } from "../data/places.ts";
import type { PhotoMeta } from "../state/gauge.ts";
import PlaceCards from "./PlaceCards.tsx";
import type { PhotoPost } from "./parse.ts";
import type { PlacePosts } from "./place-feed.ts";

function post(id: string): PhotoPost {
  return {
    id,
    pubkey: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    authorLabel: "01234567…cdef",
    createdAt: 1766625000,
    dateLabel: "2026年12月24日 10:30",
    caption: "",
    imageUrls: ["https://example.com/a.jpg"],
  takenDates: [null],
  takenLabel: null,
  };
}

function placePosts(placeId: string, facetIds: readonly string[]): PlacePosts {
  const metas: PhotoMeta[] = facetIds.map((facetId, i) => ({
    id: `${placeId}-${i}`,
    placeId,
    facetId,
  }));
  return { posts: facetIds.map((_, i) => post(`${placeId}-${i}`)), metas };
}

describe("PlaceCards", () => {
  beforeEach(() => {
    loadAllPlacePostsMock.mockReset();
  });

  it("取得が終わるまでは骨組み（場所名だけ・数値なし）を出す", () => {
    loadAllPlacePostsMock.mockReturnValue(new Promise(() => {}));
    render(<PlaceCards places={PLACES} />);
    expect(screen.getByText("最近集まっている場所")).toBeInTheDocument();
    expect(screen.getByText("金沢・ダイエー跡")).toBeInTheDocument();
    expect(screen.queryByText(/復元ゲージ/)).not.toBeInTheDocument();
  });

  it("投稿がまだ無い場所は 0%・0枚・あと全N面 と正直に出す", async () => {
    loadAllPlacePostsMock.mockResolvedValue(new Map());
    render(<PlaceCards places={PLACES} />);
    // ダイエーは全8面が未充足
    expect(await screen.findByText("あと8面")).toBeInTheDocument();
    expect(screen.getAllByText("復元ゲージ 0%")).toHaveLength(PLACES.length);
    expect(screen.getByText(/1981年開店・2005年閉店 ／ 写真 0枚/)).toBeInTheDocument();
    // どこも蘇っていないので「蘇った場所」の見出しは出ない
    expect(screen.queryByText("蘇った場所")).not.toBeInTheDocument();
    // カードは場所ページへのリンク
    expect(screen.getByRole("link", { name: /金沢・ダイエー跡/ })).toHaveAttribute(
      "href",
      "/place/daiei-kanazawa/",
    );
  });

  it("実投稿からゲージを計算して出す（1面充足で 12%・あと7面・写真1枚）", async () => {
    const byPlace = new Map<string, PlacePosts>([
      ["daiei-kanazawa", placePosts("daiei-kanazawa", ["north"])],
    ]);
    loadAllPlacePostsMock.mockResolvedValue(byPlace);
    render(<PlaceCards places={PLACES} />);
    expect(await screen.findByText("復元ゲージ 12%")).toBeInTheDocument();
    expect(screen.getByText("あと7面")).toBeInTheDocument();
    expect(screen.getByText(/1981年開店・2005年閉店 ／ 写真 1枚/)).toBeInTheDocument();
  });

  it("全ての面が埋まった場所は「蘇った場所」に分けて出す", async () => {
    const byPlace = new Map<string, PlacePosts>([
      [
        "hokuriku-shokudo",
        placePosts("hokuriku-shokudo", ["north", "south", "entrance", "sign", "interior", "kitchen"]),
      ],
    ]);
    loadAllPlacePostsMock.mockResolvedValue(byPlace);
    render(<PlaceCards places={PLACES} />);
    expect(await screen.findByText("蘇った場所")).toBeInTheDocument();
    expect(screen.getByText("復元ゲージ 100%")).toBeInTheDocument();
    expect(screen.getByText(/幻想モード解放済み ／ 写真 6枚/)).toBeInTheDocument();
    expect(screen.getByText("往時を見られる")).toBeInTheDocument();
  });

  it("取得失敗時は数値を出さず注記に倒し、再読み込みで復帰できる", async () => {
    loadAllPlacePostsMock
      .mockRejectedValueOnce(new Error("no relay reachable"))
      .mockResolvedValue(new Map());
    render(<PlaceCards places={PLACES} />);
    expect(await screen.findByText(/場所の集まり具合を読み込めませんでした/)).toBeInTheDocument();
    // サンプル数値のようなものは出ていない
    expect(screen.queryByText(/復元ゲージ/)).not.toBeInTheDocument();
    expect(screen.queryByText("金沢・ダイエー跡")).not.toBeInTheDocument();
    const button = screen.getByRole("button", { name: "もう一度読み込む" });
    fireEvent.click(button);
    expect(await screen.findByText("あと8面")).toBeInTheDocument();
    expect(loadAllPlacePostsMock).toHaveBeenCalledTimes(2);
  });
});

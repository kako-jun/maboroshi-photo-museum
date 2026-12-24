// PlaceCards の3状態（読み込み中／取得失敗／実データ表示）を検証する。
// 読み込み層（browse/place-feed）はモックし、島の表示分岐とゲージ・協力表示だけを見る。
const { loadSharedMock } = vi.hoisted(() => ({
  loadSharedMock: vi.fn(),
}));

vi.mock("./place-feed.ts", () => ({
  loadAllPlaceDataShared: loadSharedMock,
}));

import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PLACES } from "../data/places.ts";
import type { PhotoMeta } from "../state/gauge.ts";
import PlaceCards from "./PlaceCards.tsx";
import type { PhotoPost } from "./parse.ts";
import type { PlacePosts } from "./place-feed.ts";

function post(id: string, authorLabel = "01234567…cdef"): PhotoPost {
  return {
    id,
    pubkey: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    authorLabel,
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
    loadSharedMock.mockReset();
  });

  it("取得が終わるまでは骨組み（場所名だけ・数値なし）を出す", () => {
    loadSharedMock.mockReturnValue(new Promise(() => {}));
    const { container } = render(<PlaceCards places={PLACES} />);
    expect(screen.getByText("最近集まっている場所")).toBeInTheDocument();
    expect(screen.getByText("金沢・ダイエー跡")).toBeInTheDocument();
    expect(screen.queryByText(/みんなで集めた/)).not.toBeInTheDocument();
    // 骨組みは実カードと同じ構造（協力の行まで）＋末尾の追加導線の箱まで含み、
    // 差し替えても全体の高さが変わらない
    expect(container.querySelectorAll(".card .coop .skel")).toHaveLength(PLACES.length * 2);
    expect(container.querySelector(".add-place-entry .skel-button")).not.toBeNull();
  });

  it("投稿がまだ無い場所は 0面・あと全N面 で蘇る！・写真を募集中 と正直に出す", async () => {
    loadSharedMock.mockResolvedValue({ places: PLACES, byPlace: new Map() });
    render(<PlaceCards places={PLACES} />);
    // ダイエーは全8面が未充足
    expect(await screen.findAllByText(/みんなで集めた/)).toHaveLength(PLACES.length);
    expect(screen.getByText("1981年開店・2005年閉店")).toBeInTheDocument();
    // 0面のカードには「あと 8面 で蘇る！」が出る（ダイエー跡）
    const daiei = screen.getByRole("link", { name: /金沢・ダイエー跡/ });
    expect(daiei.textContent).toContain("みんなで集めた 0面");
    expect(daiei.textContent).toContain("あと 8面 で蘇る！");
    expect(daiei.textContent).toContain("写真を募集中");
    // どこも蘇っていないので「蘇った場所」の見出しは出ない
    expect(screen.queryByText("蘇った場所")).not.toBeInTheDocument();
    // カードは場所ページへのリンク
    expect(daiei).toHaveAttribute("href", "/place/daiei-kanazawa/");
  });

  it("実投稿からゲージと協力を出す（1面充足・1人が協力中・最新の寄せ手）", async () => {
    const byPlace = new Map<string, PlacePosts>([
      ["daiei-kanazawa", placePosts("daiei-kanazawa", ["north"])],
    ]);
    loadSharedMock.mockResolvedValue({ places: PLACES, byPlace });
    render(<PlaceCards places={PLACES} />);
    const daiei = await screen.findByRole("link", { name: /金沢・ダイエー跡/ });
    expect(daiei.textContent).toContain("みんなで集めた 1面");
    expect(daiei.textContent).toContain("あと 7面 で蘇る！");
    expect(daiei.textContent).toContain("1人が協力中");
    expect(daiei.textContent).toContain("01234567…cdefさんが写真を寄せました");
  });

  it("全ての面が埋まった場所は「蘇った場所」に分けて出す", async () => {
    const byPlace = new Map<string, PlacePosts>([
      [
        "hokuriku-shokudo",
        placePosts("hokuriku-shokudo", ["north", "south", "entrance", "sign", "interior", "kitchen"]),
      ],
    ]);
    loadSharedMock.mockResolvedValue({ places: PLACES, byPlace });
    render(<PlaceCards places={PLACES} />);
    expect(await screen.findByText("蘇った場所")).toBeInTheDocument();
    const shokudo = screen.getByRole("link", { name: /旧・北陸駅前食堂/ });
    expect(shokudo.textContent).toContain("幻想モード解放済み");
    expect(shokudo.textContent).toContain("みんなで集めた 6面");
    expect(shokudo.textContent).toContain("全部の面が集まりました！");
  });

  it("定義イベントで追加された場所もカードに出て、汎用ページへリンクする", async () => {
    const addedPlace = {
      id: "e".repeat(64),
      name: "旧・山田商店",
      eraNote: "1998年閉店",
      facets: [
        { id: "facet-1", label: "北面" },
        { id: "facet-2", label: "看板" },
      ],
    };
    loadSharedMock.mockResolvedValue({ places: [...PLACES, addedPlace], byPlace: new Map() });
    render(<PlaceCards places={PLACES} />);
    const card = await screen.findByRole("link", { name: /旧・山田商店/ });
    expect(card).toHaveAttribute("href", `/place/?id=${addedPlace.id}`);
    // 写真が0枚の場所は「写真を募集中」として出る（場所だけの登録で募集できる）
    expect(card.textContent).toContain("みんなで集めた 0面");
    expect(card.textContent).toContain("あと 2面 で蘇る！");
    expect(card.textContent).toContain("写真を募集中");
  });

  it("一覧の末尾に「場所を追加する」があり、開くと鍵の用意から始まる", async () => {
    loadSharedMock.mockResolvedValue({ places: PLACES, byPlace: new Map() });
    render(<PlaceCards places={PLACES} />);
    const button = await screen.findByRole("button", { name: "場所を追加する" });
    fireEvent.click(button);
    // 鍵が無い状態では、追加フォームの前に鍵の用意（KeySetup）が出る
    expect(await screen.findByRole("button", { name: "新しい鍵を作る" })).toBeInTheDocument();
  });

  it("取得失敗時は骨組みを出さず失敗表示に切り替え、再読み込みで復帰できる", async () => {
    loadSharedMock
      .mockRejectedValueOnce(new Error("no relay reachable"))
      .mockResolvedValue({ places: PLACES, byPlace: new Map() });
    const { container } = render(<PlaceCards places={PLACES} />);
    expect(await screen.findByText(/場所の集まり具合を読み込めませんでした/)).toBeInTheDocument();
    // サンプル数値のようなものは出ていない
    expect(screen.queryByText(/みんなで集めた/)).not.toBeInTheDocument();
    expect(screen.queryByText("金沢・ダイエー跡")).not.toBeInTheDocument();
    // 失敗時は骨組みのカードを残さず、失敗表示の箱に切り替える（スライス25）
    expect(container.querySelectorAll(".card")).toHaveLength(0);
    expect(container.querySelectorAll(".skel")).toHaveLength(0);
    expect(container.querySelector(".place-list-error-box")).not.toBeNull();
    const button = screen.getByRole("button", { name: "もう一度読み込む" });
    fireEvent.click(button);
    expect(await screen.findAllByText(/みんなで集めた/)).toHaveLength(PLACES.length);
    expect(loadSharedMock).toHaveBeenCalledTimes(2);
  });
});

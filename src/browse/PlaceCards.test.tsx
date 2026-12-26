// PlaceCards の3状態（読み込み中／取得失敗／実データ表示）を検証する。
// 読み込み層（browse/place-feed）はモックし、島の表示分岐と集まり具合・
// 協力表示だけを見る。進み具合は写真の枚数で出す（面の充足は全廃）。
const { loadSharedMock, invalidateMock } = vi.hoisted(() => ({
  loadSharedMock: vi.fn(),
  invalidateMock: vi.fn(),
}));

vi.mock("./place-feed.ts", () => ({
  loadAllPlaceDataShared: loadSharedMock,
  invalidateAllPlaceDataShared: invalidateMock,
}));

import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PLACES } from "../data/places.ts";
import { PANEL_ACTIVATED_EVENT } from "../nav/tab-shell.ts";
import { CONTENT_CHANGED_EVENT } from "./content-changed.ts";
import PlaceCards from "./PlaceCards.tsx";
import type { PhotoPost } from "./parse.ts";
import type { PlacePosts } from "./place-feed.ts";

function post(id: string, authorLabel = "01234567…cdef"): PhotoPost {
  return {
    id,
    pubkey: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    authorLabel,
    createdAt: 1766625000,
    dateLabel: "2026年12月24日",
    caption: "",
    imageUrls: ["https://example.com/a.jpg"],
    media: [
      {
        url: "https://example.com/a.jpg",
        mime: "image/jpeg",
        isVideo: false,
        durationSec: null,
      },
    ],
    generated: false,
    takenDates: [null],
    takenLabel: null,
  };
}

function placePosts(placeId: string, count: number): PlacePosts {
  return {
    posts: Array.from({ length: count }, (_, i) => post(`${placeId}-${i}`)),
    generatedPosts: [],
  };
}

describe("PlaceCards", () => {
  beforeEach(() => {
    loadSharedMock.mockReset();
    invalidateMock.mockClear();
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
    // 導線の骨組みはカード状に囲まない（実データ表示の導線と同じ形。スライス40）
    expect(container.querySelector(".add-place-entry")?.classList.contains("win")).toBe(false);
  });

  it("投稿がまだ無い場所は 写真0枚・写真を募集中 と正直に出す", async () => {
    loadSharedMock.mockResolvedValue({ places: PLACES, byPlace: new Map() });
    render(<PlaceCards places={PLACES} />);
    expect(await screen.findAllByText(/みんなで集めた写真/)).toHaveLength(PLACES.length);
    expect(screen.getByText("1981年開店・2005年閉店")).toBeInTheDocument();
    const daiei = screen.getByRole("link", { name: /金沢・ダイエー跡/ });
    expect(daiei.textContent).toContain("みんなで集めた写真 0枚");
    expect(daiei.textContent).toContain("写真を募集中");
    // カードは場所ページへのリンク
    expect(daiei).toHaveAttribute("href", "/place/daiei-kanazawa/");
  });

  it("実投稿から集まり具合と協力を出す（写真の枚数・1人が協力中・最新の寄せ手）", async () => {
    const byPlace = new Map<string, PlacePosts>([
      ["daiei-kanazawa", placePosts("daiei-kanazawa", 3)],
    ]);
    loadSharedMock.mockResolvedValue({ places: PLACES, byPlace });
    render(<PlaceCards places={PLACES} />);
    const daiei = await screen.findByRole("link", { name: /金沢・ダイエー跡/ });
    expect(daiei.textContent).toContain("みんなで集めた写真 3枚");
    expect(daiei.textContent).toContain("1人が協力中");
    expect(daiei.textContent).toContain("01234567…cdefさんが写真を寄せました");
  });

  it("面の充足のような表示は出ない（進み具合は枚数だけ）", async () => {
    const byPlace = new Map<string, PlacePosts>([
      ["hokuriku-shokudo", placePosts("hokuriku-shokudo", 6)],
    ]);
    loadSharedMock.mockResolvedValue({ places: PLACES, byPlace });
    render(<PlaceCards places={PLACES} />);
    const shokudo = await screen.findByRole("link", { name: /旧・北陸駅前食堂/ });
    expect(shokudo.textContent).toContain("みんなで集めた写真 6枚");
    expect(shokudo.textContent).not.toContain("面");
    expect(screen.queryByText("蘇った場所")).not.toBeInTheDocument();
    expect(screen.queryByText(/幻想モード/)).not.toBeInTheDocument();
  });

  it("定義イベントで追加された場所もカードに出て、汎用ページへリンクする", async () => {
    const addedPlace = {
      id: "e".repeat(64),
      name: "旧・山田商店",
      eraNote: "1998年閉店",
    };
    loadSharedMock.mockResolvedValue({ places: [...PLACES, addedPlace], byPlace: new Map() });
    render(<PlaceCards places={PLACES} />);
    const card = await screen.findByRole("link", { name: /旧・山田商店/ });
    expect(card).toHaveAttribute("href", `/place/?id=${addedPlace.id}`);
    // 写真が0枚の場所は「写真を募集中」として出る（場所だけの登録で募集できる）
    expect(card.textContent).toContain("みんなで集めた写真 0枚");
    expect(card.textContent).toContain("写真を募集中");
  });

  it("一覧の末尾に「場所を追加する」があり、開くと鍵の用意から始まる", async () => {
    loadSharedMock.mockResolvedValue({ places: PLACES, byPlace: new Map() });
    const { container } = render(<PlaceCards places={PLACES} />);
    const button = await screen.findByRole("button", { name: "場所を追加する" });
    // 導線（案内文＋ボタン）はカード状に囲まない（スライス40）
    expect(container.querySelector(".win.add-place-entry")).toBeNull();
    fireEvent.click(button);
    // 鍵が無い状態では、追加フォームの前に鍵の用意（KeySetup）が出る
    expect(await screen.findByRole("button", { name: "新しい鍵を作る" })).toBeInTheDocument();
    // 開いた追加フォームは入力フォームの体裁として窓枠で囲む（スライス40）
    expect(container.querySelector(".win.add-place-entry")).not.toBeNull();
  });

  it("他のパネルで投稿があれば、次に場所パネルが表示されたときに読み直す", async () => {
    loadSharedMock
      .mockResolvedValueOnce({ places: PLACES, byPlace: new Map() })
      .mockResolvedValue({
        places: PLACES,
        byPlace: new Map<string, PlacePosts>([["daiei-kanazawa", placePosts("daiei-kanazawa", 3)]]),
      });
    const { container } = render(
      <section data-tab-panel data-path="/" aria-hidden="true">
        <PlaceCards places={PLACES} />
      </section>,
    );
    const daiei = await screen.findByRole("link", { name: /金沢・ダイエー跡/, hidden: true });
    expect(daiei.textContent).toContain("みんなで集めた写真 0枚");
    expect(loadSharedMock).toHaveBeenCalledTimes(1);
    // 変更の通知だけでは（パネルが伏せられている間は）読み直さない。
    act(() => {
      window.dispatchEvent(new Event(CONTENT_CHANGED_EVENT));
    });
    expect(loadSharedMock).toHaveBeenCalledTimes(1);
    // パネルが表示されたら、共有取得を無効化して読み直す。
    const panel = container.querySelector('[data-tab-panel][data-path="/"]');
    act(() => {
      panel?.dispatchEvent(new Event(PANEL_ACTIVATED_EVENT, { bubbles: true }));
    });
    expect(invalidateMock).toHaveBeenCalled();
    const updated = await screen.findByRole("link", { name: /金沢・ダイエー跡/, hidden: true });
    expect(updated.textContent).toContain("みんなで集めた写真 3枚");
    expect(loadSharedMock).toHaveBeenCalledTimes(2);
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
    const errorBox = container.querySelector<HTMLElement>(".place-list-error-box");
    expect(errorBox).not.toBeNull();
    // 失敗は確定した状態なので高さは確保せず（min-height を付けない）、
    // 失敗文＋ボタンなりの高さにする（スライス28）
    expect(errorBox?.style.minHeight).toBe("");
    const button = screen.getByRole("button", { name: "もう一度読み込む" });
    fireEvent.click(button);
    expect(await screen.findAllByText(/みんなで集めた/)).toHaveLength(PLACES.length);
    expect(loadSharedMock).toHaveBeenCalledTimes(2);
  });
});

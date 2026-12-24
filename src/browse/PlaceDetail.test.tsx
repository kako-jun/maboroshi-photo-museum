// PlaceDetail の3状態（読み込み中／0件・失敗／投稿あり）と集まり具合の
// 表示を検証する。読み込み層（browse/place-feed）はモックし、島の表示
// 分岐と集計の合成だけを見る。進み具合は写真の枚数で出す（面の充足は全廃）。
const { loadPlacePostsMock } = vi.hoisted(() => ({
  loadPlacePostsMock: vi.fn(),
}));

vi.mock("./place-feed.ts", () => ({
  loadPlacePosts: loadPlacePostsMock,
}));

// 小地図（Leaflet）は差し替える。地図そのものの正しさは扱わない
// （PlaceMap と同じく、島の表示分岐だけを見る）。
vi.mock("./PlaceMiniMap.tsx", () => ({
  default: ({ lat, lng }: { lat: number; lng: number }) => (
    <div data-testid="place-mini-map" data-lat={lat} data-lng={lng} />
  ),
}));

import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Place } from "../data/places.ts";
import PlaceDetail from "./PlaceDetail.tsx";
import type { PhotoPost } from "./parse.ts";

const DEFINITION: Place = {
  id: "daiei-kanazawa",
  name: "金沢・ダイエー跡",
  eraNote: "1981年開店・2005年閉店",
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

describe("PlaceDetail", () => {
  beforeEach(() => {
    loadPlacePostsMock.mockReset();
  });

  it("取得が終わるまでは文言を出さず、実表示と同じ構造の骨組みを出す", () => {
    loadPlacePostsMock.mockReturnValue(new Promise(() => {}));
    const { container } = render(<PlaceDetail place={DEFINITION} />);
    // 一瞬出て消える読み込み文言は出さない
    expect(screen.queryByText(/集めています/)).not.toBeInTheDocument();
    // 集まり具合の箱・写真領域の予約箱が先に確保される
    expect(container.querySelector(".place-gathering")).not.toBeNull();
    expect(screen.getByText("この場所の写真")).toBeInTheDocument();
    expect(container.querySelector(".feed-reserve .skel")).not.toBeNull();
  });

  it("0件なら写真0枚と「まだ集まっていない」旨を出す", async () => {
    loadPlacePostsMock.mockResolvedValue({ posts: [] });
    const { container } = render(<PlaceDetail place={DEFINITION} />);
    expect(await screen.findByText(/この場所の写真はまだ集まっていません/)).toBeInTheDocument();
    expect(container.querySelector(".place-gathering")?.textContent).toContain("集まった写真 0枚");
    expect(container.querySelector(".place-gathering")?.textContent).toContain("写真を募集中");
  });

  it("取得失敗なら骨組みをやめて失敗表示と再読み込みボタンを出す", async () => {
    loadPlacePostsMock.mockRejectedValue(new Error("no relay reachable"));
    const { container } = render(<PlaceDetail place={DEFINITION} />);
    expect(await screen.findByText(/写真を読み込めませんでした/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "もう一度読み込む" })).toBeInTheDocument();
    // 失敗時は骨組み（集まり具合の箱・写真領域の予約箱）を残さず、失敗表示の
    // 箱に切り替える（高さは読み込み中の実測で確保する。スライス25）
    expect(container.querySelectorAll(".skel")).toHaveLength(0);
    expect(container.querySelector(".place-gathering")).toBeNull();
    expect(container.querySelector(".feed-reserve")).toBeNull();
    expect(container.querySelector(".place-detail-error")).not.toBeNull();
  });

  it("フォント読み込み完了後に測り直した高さで失敗表示の箱を確保する", async () => {
    // Webフォントの確定で折り返しが変わり骨組みの高さが変わるケースを、
    // offsetHeight の差し替えと fonts.ready の手動解決で再現する。
    let resolveFonts!: () => void;
    const fontsReady = new Promise<void>((resolve) => {
      resolveFonts = resolve;
    });
    const originalFonts = document.fonts;
    Object.defineProperty(document, "fonts", {
      value: { ready: fontsReady },
      configurable: true,
    });
    let height = 100;
    const offsetSpy = vi
      .spyOn(HTMLElement.prototype, "offsetHeight", "get")
      .mockImplementation(() => height);
    let rejectFetch!: (error: Error) => void;
    loadPlacePostsMock.mockReturnValue(
      new Promise((_, reject) => {
        rejectFetch = reject;
      }),
    );
    try {
      const { container } = render(<PlaceDetail place={DEFINITION} />);
      // マウント直後は 100px で測られる。フォント確定で高さが変わった
      // 想定にして fonts.ready を解決すると、測り直されて 140px になる。
      height = 140;
      await act(async () => {
        resolveFonts();
      });
      await act(async () => {
        rejectFetch(new Error("no relay reachable"));
      });
      expect(await screen.findByText(/写真を読み込めませんでした/)).toBeInTheDocument();
      const errorBox = container.querySelector<HTMLElement>(".place-detail-error");
      expect(errorBox?.style.minHeight).toBe("140px");
    } finally {
      offsetSpy.mockRestore();
      Object.defineProperty(document, "fonts", {
        value: originalFonts,
        configurable: true,
      });
    }
  });

  it("再読み込みボタンで取得を再実行し、成功すれば写真を出す", async () => {
    loadPlacePostsMock
      .mockRejectedValueOnce(new Error("no relay reachable"))
      .mockResolvedValue({ posts: [POST] });
    render(<PlaceDetail place={DEFINITION} />);
    const button = await screen.findByRole("button", { name: "もう一度読み込む" });
    fireEvent.click(button);
    const img = await screen.findByRole("img");
    expect(img).toHaveAttribute("src", "https://example.com/shop.jpg");
    expect(loadPlacePostsMock).toHaveBeenCalledTimes(2);
    expect(loadPlacePostsMock).toHaveBeenCalledWith("daiei-kanazawa");
  });

  it("投稿があれば写真と、集まった写真の枚数を出す", async () => {
    loadPlacePostsMock.mockResolvedValue({ posts: [POST] });
    const { container } = render(<PlaceDetail place={DEFINITION} />);
    const img = await screen.findByRole("img");
    expect(img).toHaveAttribute("src", "https://example.com/shop.jpg");
    expect(container.querySelector(".place-gathering")?.textContent).toContain("集まった写真 1枚");
  });

  it("枚数は投稿の件数でなく写真（画像）の合計で数える", async () => {
    const twoImages: PhotoPost = {
      ...POST,
      id: "id-2",
      imageUrls: ["https://example.com/a.jpg", "https://example.com/b.jpg"],
      takenDates: [null, null],
    };
    loadPlacePostsMock.mockResolvedValue({ posts: [POST, twoImages] });
    const { container } = render(<PlaceDetail place={DEFINITION} />);
    expect(await screen.findByText(/さんが写真を寄せました/)).toBeInTheDocument();
    expect(container.querySelector(".place-gathering")?.textContent).toContain("集まった写真 3枚");
  });

  it("協力者数と最新の寄せ手を出す（0件なら写真を募集中）", async () => {
    loadPlacePostsMock.mockResolvedValue({ posts: [POST] });
    const { container, unmount } = render(<PlaceDetail place={DEFINITION} />);
    expect(
      await screen.findByText(/01234567…cdefさんが写真を寄せました/),
    ).toBeInTheDocument();
    // 「1人」は <b> で強調されるため、協力の行の textContent で確認する
    expect(container.querySelector(".place-coop")?.textContent).toContain("1人が協力中");
    unmount();

    loadPlacePostsMock.mockResolvedValue({ posts: [] });
    render(<PlaceDetail place={DEFINITION} />);
    expect(await screen.findByText("写真を募集中")).toBeInTheDocument();
  });

  it("ピン（解決された座標）があれば小地図と座標を出す", async () => {
    loadPlacePostsMock.mockResolvedValue({
      posts: [POST],
      location: { lat: 36.5713, lng: 136.6547 },
    });
    render(<PlaceDetail place={DEFINITION} />);
    expect(await screen.findByText("場所のピン")).toBeInTheDocument();
    const miniMap = screen.getByTestId("place-mini-map");
    expect(miniMap).toHaveAttribute("data-lat", "36.5713");
    expect(miniMap).toHaveAttribute("data-lng", "136.6547");
    expect(screen.getByText(/緯度 36.5713、経度 136.6547/)).toBeInTheDocument();
  });

  it("ピンが無ければピンの欄を出さない", async () => {
    loadPlacePostsMock.mockResolvedValue({ posts: [POST] });
    render(<PlaceDetail place={DEFINITION} />);
    expect(await screen.findByRole("img")).toBeInTheDocument();
    expect(screen.queryByText("場所のピン")).not.toBeInTheDocument();
    expect(screen.queryByTestId("place-mini-map")).not.toBeInTheDocument();
  });
});

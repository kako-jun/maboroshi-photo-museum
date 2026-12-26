// PlaceDetail の3状態（読み込み中／0件・失敗／投稿あり）と集まり具合の
// 表示を検証する。読み込み層（browse/place-feed）はモックし、島の表示
// 分岐と集計の合成だけを見る。進み具合は写真の枚数で出す（面の充足は全廃）。
const { loadPlacePostsMock, loadEngagementCountsMock } = vi.hoisted(() => ({
  loadPlacePostsMock: vi.fn(),
  loadEngagementCountsMock: vi.fn(),
}));

vi.mock("./place-feed.ts", () => ({
  loadPlacePosts: loadPlacePostsMock,
}));

// 褒め数・コメント数の一括取得は差し替える（関与表示そのものは PostEngagement のテストで見る）。
vi.mock("./engagement.ts", () => ({
  loadEngagementCounts: loadEngagementCountsMock,
}));

// 小地図（Leaflet）は差し替える。地図そのものの正しさは扱わない
// （PlaceMap と同じく、島の表示分岐だけを見る）。
vi.mock("./PlaceMiniMap.tsx", () => ({
  default: ({ lat, lng }: { lat: number; lng: number }) => (
    <div data-testid="place-mini-map" data-lat={lat} data-lng={lng} />
  ),
}));

import { fireEvent, render, screen } from "@testing-library/react";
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
  dateLabel: "2026年12月24日",
  caption: "閉店した駅前食堂",
  imageUrls: ["https://example.com/shop.jpg"],
  media: [
    {
      url: "https://example.com/shop.jpg",
      mime: "image/jpeg",
      isVideo: false,
      durationSec: null,
    },
  ],
  generated: false,
  takenDates: [null],
  takenLabel: null,
};

describe("PlaceDetail", () => {
  beforeEach(() => {
    loadPlacePostsMock.mockReset();
    loadEngagementCountsMock.mockReset();
    loadEngagementCountsMock.mockResolvedValue(new Map());
  });

  it("取得が終わるまでは文言を出さず、実表示と同じ構造の骨組みを出す", () => {
    loadPlacePostsMock.mockReturnValue(new Promise(() => {}));
    const { container } = render(<PlaceDetail place={DEFINITION} />);
    // 一瞬出て消える読み込み文言は出さない
    expect(screen.queryByText(/集めています/)).not.toBeInTheDocument();
    // 集まり具合の箱・写真領域の予約箱が先に確保される
    expect(container.querySelector(".place-gathering")).not.toBeNull();
    expect(screen.getByText("集まった写真")).toBeInTheDocument();
    expect(container.querySelector(".feed-reserve .skel")).not.toBeNull();
  });

  it("0件なら写真0枚と「まだ集まっていない」旨を出す", async () => {
    loadPlacePostsMock.mockResolvedValue({ posts: [], generatedPosts: [] });
    const { container } = render(<PlaceDetail place={DEFINITION} />);
    expect(await screen.findByText(/この場所の写真はまだ集まっていません/)).toBeInTheDocument();
    expect(container.querySelector(".place-gathering")?.textContent).toContain("集まった写真 0枚");
    expect(container.querySelector(".place-gathering")?.textContent).toContain("写真を募集中");
    // 0件は確定した状態なので写真領域の予約（.feed-reserve）は付けず、
    // 文なりの高さにする（スライス28）
    expect(container.querySelector(".feed-reserve")).toBeNull();
  });

  it("取得失敗なら骨組みをやめて失敗表示と再読み込みボタンを出す", async () => {
    loadPlacePostsMock.mockRejectedValue(new Error("no relay reachable"));
    const { container } = render(<PlaceDetail place={DEFINITION} />);
    expect(await screen.findByText(/写真を読み込めませんでした/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "もう一度読み込む" })).toBeInTheDocument();
    // 失敗時は骨組み（集まり具合の箱・写真領域の予約箱）を残さず、失敗表示の
    // 箱に切り替える（スライス25）
    expect(container.querySelectorAll(".skel")).toHaveLength(0);
    expect(container.querySelector(".place-gathering")).toBeNull();
    expect(container.querySelector(".feed-reserve")).toBeNull();
    const errorBox = container.querySelector<HTMLElement>(".place-detail-error");
    expect(errorBox).not.toBeNull();
    // 失敗は確定した状態なので高さは確保せず（min-height を付けない）、
    // 失敗文＋ボタンなりの高さにする（スライス28）
    expect(errorBox?.style.minHeight).toBe("");
  });

  it("再読み込みボタンで取得を再実行し、成功すれば写真を出す", async () => {
    loadPlacePostsMock
      .mockRejectedValueOnce(new Error("no relay reachable"))
      .mockResolvedValue({ posts: [POST], generatedPosts: [] });
    render(<PlaceDetail place={DEFINITION} />);
    const button = await screen.findByRole("button", { name: "もう一度読み込む" });
    fireEvent.click(button);
    const img = await screen.findByRole("img");
    expect(img).toHaveAttribute("src", "https://example.com/shop.jpg");
    expect(loadPlacePostsMock).toHaveBeenCalledTimes(2);
    expect(loadPlacePostsMock).toHaveBeenCalledWith("daiei-kanazawa");
  });

  it("投稿があれば写真と、集まった写真の枚数を出す", async () => {
    loadPlacePostsMock.mockResolvedValue({ posts: [POST], generatedPosts: [] });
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
    loadPlacePostsMock.mockResolvedValue({ posts: [POST, twoImages], generatedPosts: [] });
    const { container } = render(<PlaceDetail place={DEFINITION} />);
    expect(await screen.findByText(/さんが写真を寄せました/)).toBeInTheDocument();
    expect(container.querySelector(".place-gathering")?.textContent).toContain("集まった写真 3枚");
  });

  it("協力者数と最新の寄せ手を出す（0件なら写真を募集中）", async () => {
    loadPlacePostsMock.mockResolvedValue({ posts: [POST], generatedPosts: [] });
    const { container, unmount } = render(<PlaceDetail place={DEFINITION} />);
    expect(
      await screen.findByText(/01234567…cdefさんが写真を寄せました/),
    ).toBeInTheDocument();
    // 「1人」は <b> で強調されるため、協力の行の textContent で確認する
    expect(container.querySelector(".place-coop")?.textContent).toContain("1人が協力中");
    unmount();

    loadPlacePostsMock.mockResolvedValue({ posts: [], generatedPosts: [] });
    render(<PlaceDetail place={DEFINITION} />);
    expect(await screen.findByText("写真を募集中")).toBeInTheDocument();
  });

  it("ピン（解決された座標）があれば小地図と座標を出す", async () => {
    loadPlacePostsMock.mockResolvedValue({
      posts: [POST],
      generatedPosts: [],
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
    loadPlacePostsMock.mockResolvedValue({ posts: [POST], generatedPosts: [] });
    render(<PlaceDetail place={DEFINITION} />);
    expect(await screen.findByRole("img")).toBeInTheDocument();
    expect(screen.queryByText("場所のピン")).not.toBeInTheDocument();
    expect(screen.queryByTestId("place-mini-map")).not.toBeInTheDocument();
  });

  it("生成物があれば「生成された姿」の区画を写真と分けて出し、集まり具合には数えない", async () => {
    const generatedPost: PhotoPost = {
      ...POST,
      id: "gen-1",
      caption: "AIで蘇らせた姿",
      imageUrls: ["https://example.com/gen.jpg"],
      media: [
        {
          url: "https://example.com/gen.jpg",
          mime: "image/jpeg",
          isVideo: false,
          durationSec: null,
        },
      ],
      generated: true,
    };
    loadPlacePostsMock.mockResolvedValue({
      posts: [POST],
      generatedPosts: [generatedPost],
    });
    const { container } = render(<PlaceDetail place={DEFINITION} />);
    expect(await screen.findByText("生成された姿")).toBeInTheDocument();
    expect(screen.getByText("AI生成")).toBeInTheDocument();
    expect(screen.getByText("AIで蘇らせた姿")).toBeInTheDocument();
    // 集まり具合は写真だけを数える（生成物は含めない）
    expect(container.querySelector(".place-gathering")?.textContent).toContain("集まった写真 1枚");
  });

  it("生成物が0件なら「生成された姿」の区画自体を出さない", async () => {
    loadPlacePostsMock.mockResolvedValue({ posts: [POST], generatedPosts: [] });
    render(<PlaceDetail place={DEFINITION} />);
    expect(await screen.findByRole("img")).toBeInTheDocument();
    expect(screen.queryByText("生成された姿")).not.toBeInTheDocument();
    expect(screen.queryByText("AI生成")).not.toBeInTheDocument();
  });

  it("生成物の動画は video で出し、時間チップを重ねる", async () => {
    const generatedVideo: PhotoPost = {
      ...POST,
      id: "gen-video",
      caption: "",
      imageUrls: ["https://example.com/movie.mp4"],
      media: [
        {
          url: "https://example.com/movie.mp4",
          mime: "video/mp4",
          isVideo: true,
          durationSec: 12,
        },
      ],
      generated: true,
    };
    loadPlacePostsMock.mockResolvedValue({
      posts: [],
      generatedPosts: [generatedVideo],
    });
    const { container } = render(<PlaceDetail place={DEFINITION} />);
    expect(await screen.findByText("生成された姿")).toBeInTheDocument();
    const video = container.querySelector("video");
    expect(video).not.toBeNull();
    expect(video).toHaveAttribute("src", "https://example.com/movie.mp4");
    expect(screen.getByText("▶ 0:12")).toBeInTheDocument();
  });
});

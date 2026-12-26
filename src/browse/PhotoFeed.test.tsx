// PhotoFeed の3状態（読み込み中／0件・失敗／投稿あり）を検証する。
// 読み込み層（browse/feed）はモックし、島の表示分岐だけを見る。
const { loadFeedPostsMock, loadEngagementCountsMock } = vi.hoisted(() => ({
  loadFeedPostsMock: vi.fn(),
  loadEngagementCountsMock: vi.fn(),
}));

vi.mock("./feed.ts", () => ({
  loadFeedPosts: loadFeedPostsMock,
}));

// 褒め数・コメント数の一括取得は差し替える（関与表示そのものは PostEngagement のテストで見る）。
vi.mock("./engagement.ts", () => ({
  loadEngagementCounts: loadEngagementCountsMock,
}));

import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PANEL_ACTIVATED_EVENT } from "../nav/tab-shell.ts";
import { CONTENT_CHANGED_EVENT } from "./content-changed.ts";
import PhotoFeed from "./PhotoFeed.tsx";
import type { PhotoPost } from "./parse.ts";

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

describe("PhotoFeed", () => {
  beforeEach(() => {
    loadFeedPostsMock.mockReset();
    loadEngagementCountsMock.mockReset();
    loadEngagementCountsMock.mockResolvedValue(new Map());
  });

  it("取得が終わるまでは文言を出さず、予約箱に骨組みだけを出す", () => {
    loadFeedPostsMock.mockReturnValue(new Promise(() => {}));
    const { container } = render(<PhotoFeed />);
    // 一瞬出て消える読み込み文言は出さない
    expect(screen.queryByText(/集めています/)).not.toBeInTheDocument();
    // 読み込み中の予約箱（.feed-reserve）に骨組みが入る
    const reserve = container.querySelector(".feed-reserve");
    expect(reserve).not.toBeNull();
    expect(reserve?.querySelector(".skel")).not.toBeNull();
  });

  it("0件なら「まだ集まっていない」旨と投稿への誘導を出す", async () => {
    loadFeedPostsMock.mockResolvedValue([]);
    const { container } = render(<PhotoFeed />);
    expect(await screen.findByText(/まだ写真が集まっていません/)).toBeInTheDocument();
    // 0件は確定した状態なので予約（.feed-reserve）は付けず、文なりの
    // 高さにする（スライス28）
    expect(container.querySelector(".feed-reserve")).toBeNull();
  });

  it("取得失敗なら失敗表示と再読み込みボタンを出す", async () => {
    loadFeedPostsMock.mockRejectedValue(new Error("no relay reachable"));
    const { container } = render(<PhotoFeed />);
    expect(await screen.findByText(/写真を読み込めませんでした/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "もう一度読み込む" })).toBeInTheDocument();
    // 失敗は確定した状態なので予約（.feed-reserve）は付けず、失敗文＋
    // ボタンなりの高さにする（スライス28）。骨組みは残らない（スライス25）
    expect(container.querySelector(".feed-reserve")).toBeNull();
    expect(container.querySelectorAll(".skel")).toHaveLength(0);
  });

  it("再読み込みボタンで取得を再実行し、成功すれば写真を出す", async () => {
    loadFeedPostsMock
      .mockRejectedValueOnce(new Error("no relay reachable"))
      .mockResolvedValue([POST]);
    render(<PhotoFeed />);
    const button = await screen.findByRole("button", { name: "もう一度読み込む" });
    fireEvent.click(button);
    const img = await screen.findByRole("img");
    expect(img).toHaveAttribute("src", "https://example.com/shop.jpg");
    expect(loadFeedPostsMock).toHaveBeenCalledTimes(2);
  });

  it("他のパネルで投稿があれば、次に場所パネルが表示されたときに読み直す", async () => {
    const POST2: PhotoPost = {
      ...POST,
      id: "id-2",
      caption: "取り壊された駅舎",
      imageUrls: ["https://example.com/station.jpg"],
    };
    loadFeedPostsMock
      .mockResolvedValueOnce([POST])
      .mockResolvedValue([POST, POST2]);
    const { container } = render(
      <section data-tab-panel data-path="/" aria-hidden="true">
        <PhotoFeed />
      </section>,
    );
    expect(await screen.findByText("閉店した駅前食堂")).toBeInTheDocument();
    expect(loadFeedPostsMock).toHaveBeenCalledTimes(1);
    act(() => {
      window.dispatchEvent(new Event(CONTENT_CHANGED_EVENT));
    });
    expect(loadFeedPostsMock).toHaveBeenCalledTimes(1);
    const panel = container.querySelector('[data-tab-panel][data-path="/"]');
    act(() => {
      panel?.dispatchEvent(new Event(PANEL_ACTIVATED_EVENT, { bubbles: true }));
    });
    expect(await screen.findByText("取り壊された駅舎")).toBeInTheDocument();
    expect(loadFeedPostsMock).toHaveBeenCalledTimes(2);
  });

  it("投稿があれば写真・キャプション・投稿者・日時を出す", async () => {
    loadFeedPostsMock.mockResolvedValue([POST]);
    render(<PhotoFeed />);
    const img = await screen.findByRole("img");
    expect(img).toHaveAttribute("src", "https://example.com/shop.jpg");
    expect(screen.getByText("閉店した駅前食堂")).toBeInTheDocument();
    expect(screen.getByText(/01234567…cdef/)).toBeInTheDocument();
    expect(screen.getByText(/2026年12月24日/)).toBeInTheDocument();
  });

  it("撮影年がある投稿はメタ行に撮影年を主役として出す", async () => {
    loadFeedPostsMock.mockResolvedValue([
      { ...POST, takenDates: ["1995"], takenLabel: "撮影 1995年" },
    ]);
    render(<PhotoFeed />);
    expect(await screen.findByText(/撮影 1995年/)).toBeInTheDocument();
  });
});

// DynamicPlacePage（定義イベントで追加された場所の汎用ページ）の状態を検証する。
// 統合一覧の取得（browse/place-definitions）と実データ欄の取得
// （browse/place-feed）はモックし、定義の解決と画面の組み立てだけを見る。
const { loadMergedPlacesMock, loadPlacePostsMock, loadEngagementCountsMock } = vi.hoisted(() => ({
  loadMergedPlacesMock: vi.fn(),
  loadPlacePostsMock: vi.fn(),
  loadEngagementCountsMock: vi.fn(),
}));

vi.mock("./place-definitions.ts", () => ({
  loadMergedPlaces: loadMergedPlacesMock,
}));

vi.mock("./place-feed.ts", () => ({
  loadPlacePosts: loadPlacePostsMock,
}));

// 褒め数・コメント数の一括取得は差し替える（実データ欄＝PlaceDetail が使う）。
vi.mock("./engagement.ts", () => ({
  loadEngagementCounts: loadEngagementCountsMock,
}));

// 編集フォーム（鍵・公開・ピッカーを含む）は替え玉にし、入口の出し分けだけを見る。
vi.mock("../post/EditPlaceForm.tsx", () => ({
  default: ({ place }: { place: Place }) => <div>編集フォーム: {place.name}</div>,
}));

import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PLACES, type Place } from "../data/places.ts";
import DynamicPlacePage, { PlaceDetailScreen } from "./DynamicPlacePage.tsx";

const ADDED_PLACE: Place = {
  id: "d".repeat(64),
  name: "旧・山田商店",
  eraNote: "1998年閉店",
};

describe("DynamicPlacePage", () => {
  beforeEach(() => {
    loadMergedPlacesMock.mockReset();
    loadPlacePostsMock.mockReset();
    loadPlacePostsMock.mockResolvedValue({ posts: [], generatedPosts: [] });
    loadEngagementCountsMock.mockReset();
    loadEngagementCountsMock.mockResolvedValue(new Map());
    window.history.replaceState(null, "", "/place/");
  });

  it("定義イベントの場所は、定義を引いて見出しと投稿導線と実データ欄を出す", async () => {
    loadMergedPlacesMock.mockResolvedValue([...PLACES, ADDED_PLACE]);
    window.history.replaceState(null, "", `/place/?id=${ADDED_PLACE.id}`);
    render(<DynamicPlacePage />);
    expect(await screen.findByRole("heading", { name: "旧・山田商店" })).toBeInTheDocument();
    expect(screen.getByText("1998年閉店")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /この場所に投稿する/ })).toHaveAttribute(
      "href",
      `/post/?place=${ADDED_PLACE.id}`,
    );
    // 実データ欄（PlaceDetail）が、その場所の投稿取得で描かれる
    expect(
      await screen.findByText(/この場所の写真はまだ集まっていません/),
    ).toBeInTheDocument();
    expect(loadPlacePostsMock).toHaveBeenCalledWith(ADDED_PLACE.id);
    expect(document.title).toBe("旧・山田商店 | まぼろし写真館");
  });

  it("組み込みの場所は取得を待たずに定義から描く", async () => {
    loadMergedPlacesMock.mockReturnValue(new Promise(() => {}));
    window.history.replaceState(null, "", "/place/?id=daiei-kanazawa");
    render(<DynamicPlacePage />);
    expect(await screen.findByRole("heading", { name: "金沢・ダイエー跡" })).toBeInTheDocument();
    expect(loadMergedPlacesMock).not.toHaveBeenCalled();
  });

  it("組み込みの場所は初期描画の時点で見出し・時代メモ・投稿導線が出る（SSR の静的 HTML に載る）", () => {
    // 取得を待たず同期的に出ることが、静的 HTML に載ることの裏付け
    // （島の初期状態が定義から ready になる）。
    loadMergedPlacesMock.mockReturnValue(new Promise(() => {}));
    render(<PlaceDetailScreen placeId={PLACES[0]!.id} />);
    expect(
      screen.getByRole("heading", { name: PLACES[0]!.name }),
    ).toBeInTheDocument();
    expect(screen.getByText(PLACES[0]!.eraNote)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /この場所に投稿する/ }),
    ).toHaveAttribute("href", `/post/?place=${PLACES[0]!.id}`);
  });

  it("定義イベントの場所には「場所を編集する」の入口が出て、押すと編集フォームが開く（スライス35）", async () => {
    loadMergedPlacesMock.mockResolvedValue([...PLACES, ADDED_PLACE]);
    window.history.replaceState(null, "", `/place/?id=${ADDED_PLACE.id}`);
    render(<DynamicPlacePage />);
    const button = await screen.findByRole("button", { name: "場所を編集する" });
    fireEvent.click(button);
    expect(await screen.findByText("編集フォーム: 旧・山田商店")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "場所を編集する" })).not.toBeInTheDocument();
  });

  it("組み込みの場所には編集の入口を出さない（スライス35）", async () => {
    loadMergedPlacesMock.mockReturnValue(new Promise(() => {}));
    window.history.replaceState(null, "", "/place/?id=daiei-kanazawa");
    render(<DynamicPlacePage />);
    expect(await screen.findByRole("heading", { name: "金沢・ダイエー跡" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "場所を編集する" })).not.toBeInTheDocument();
  });

  it("定義が引けない ID は「見つかりませんでした」を出す", async () => {
    loadMergedPlacesMock.mockResolvedValue(PLACES);
    window.history.replaceState(null, "", `/place/?id=${"f".repeat(64)}`);
    render(<DynamicPlacePage />);
    expect(await screen.findByText(/場所が見つかりませんでした/)).toBeInTheDocument();
  });

  it("ID が無ければ「見つかりませんでした」を出す", async () => {
    render(<DynamicPlacePage />);
    expect(await screen.findByText(/場所が見つかりませんでした/)).toBeInTheDocument();
    expect(loadMergedPlacesMock).not.toHaveBeenCalled();
  });

  it("取得失敗時は再読み込みできる失敗表示を出す", async () => {
    loadMergedPlacesMock.mockRejectedValue(new Error("no relay reachable"));
    window.history.replaceState(null, "", `/place/?id=${ADDED_PLACE.id}`);
    const { container } = render(<DynamicPlacePage />);
    expect(await screen.findByText(/場所を読み込めませんでした/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "もう一度読み込む" })).toBeInTheDocument();
    // 骨組みは残らない（スライス25）
    expect(container.querySelectorAll(".skel")).toHaveLength(0);
    // 失敗は確定した状態なので予約箱（.place-page-reserve）は付けず、
    // 失敗文＋ボタンなりの高さにする（スライス28）
    expect(container.querySelector(".place-page-reserve")).toBeNull();
  });
});

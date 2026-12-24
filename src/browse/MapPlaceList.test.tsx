// MapPlaceList（地図ページ下の場所の一覧）の表示を検証する。
// 統合一覧の取得（browse/place-definitions）はモックし、一覧の差し替えと
// 追加導線だけを見る。
const { loadMergedPlacesMock } = vi.hoisted(() => ({
  loadMergedPlacesMock: vi.fn(),
}));

vi.mock("./place-definitions.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./place-definitions.ts")>();
  return { ...actual, loadMergedPlacesShared: loadMergedPlacesMock };
});

import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PLACES, type Place } from "../data/places.ts";
import MapPlaceList from "./MapPlaceList.tsx";

const ADDED_PLACE: Place = {
  id: "d".repeat(64),
  name: "旧・山田商店",
  eraNote: "1998年閉店",
};

describe("MapPlaceList", () => {
  beforeEach(() => {
    loadMergedPlacesMock.mockReset();
    window.localStorage.clear();
  });

  it("最初は組み込み定義を出し、統合一覧が届いたら追加された場所も出す", async () => {
    loadMergedPlacesMock.mockResolvedValue([...PLACES, ADDED_PLACE]);
    render(<MapPlaceList />);
    expect(screen.getByRole("link", { name: /金沢・ダイエー跡/ })).toHaveAttribute(
      "href",
      "/place/daiei-kanazawa/",
    );
    const added = await screen.findByRole("link", { name: /旧・山田商店/ });
    expect(added).toHaveAttribute("href", `/place/?id=${ADDED_PLACE.id}`);
  });

  it("取得に失敗したら組み込み定義のまま出す", async () => {
    loadMergedPlacesMock.mockRejectedValue(new Error("no relay reachable"));
    render(<MapPlaceList />);
    expect(await screen.findByRole("link", { name: /金沢・ダイエー跡/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /旧・山田商店/ })).not.toBeInTheDocument();
  });

  it("一覧の末尾に「場所を追加する」があり、開くと鍵の用意から始まる", async () => {
    loadMergedPlacesMock.mockResolvedValue(PLACES);
    const { container } = render(<MapPlaceList />);
    const button = await screen.findByRole("button", { name: "場所を追加する" });
    // 導線（案内文＋ボタン）はカード状に囲まない（スライス40）
    expect(container.querySelector(".win.add-place-entry")).toBeNull();
    fireEvent.click(button);
    expect(await screen.findByRole("button", { name: "新しい鍵を作る" })).toBeInTheDocument();
    // 開いた追加フォームは入力フォームの体裁として窓枠で囲む（スライス40）
    expect(container.querySelector(".win.add-place-entry")).not.toBeNull();
  });
});

// SearchPage の状態（未検索／検索中／結果あり・0件／失敗）を検証する。
// 投稿の読み込み層（browse/search-feed）はモックし、島の表示分岐だけを見る。
// 場所の絞り込みは純粋関数（browse/search）＋定義の正本（PLACES）で実際に動かす。
const { loadSearchPostsMock } = vi.hoisted(() => ({
  loadSearchPostsMock: vi.fn(),
}));

vi.mock("./search-feed.ts", () => ({
  loadSearchPosts: loadSearchPostsMock,
}));

import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SearchPage from "./SearchPage.tsx";
import type { PhotoPost } from "./parse.ts";

const POST: PhotoPost = {
  id: "id-1",
  pubkey: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  authorLabel: "01234567…cdef",
  createdAt: 1766625000,
  dateLabel: "2026年12月24日 10:30",
  caption: "ダイエーの屋上から",
  imageUrls: ["https://example.com/daiei.jpg"],
};

function searchFor(container: HTMLElement, value: string) {
  fireEvent.change(screen.getByLabelText("検索する言葉"), { target: { value } });
  const form = container.querySelector("form");
  if (form === null) throw new Error("form not found");
  fireEvent.submit(form);
}

describe("SearchPage", () => {
  beforeEach(() => {
    loadSearchPostsMock.mockReset();
  });

  it("未検索では案内を出す", () => {
    render(<SearchPage />);
    expect(screen.getByText(/場所の名前や、投稿に書かれた言葉で探せます/)).toBeInTheDocument();
  });

  it("空白だけの検索は未検索のままにする", () => {
    const { container } = render(<SearchPage />);
    searchFor(container, "  　 ");
    expect(screen.getByText(/場所の名前や、投稿に書かれた言葉で探せます/)).toBeInTheDocument();
    expect(loadSearchPostsMock).not.toHaveBeenCalled();
  });

  it("検索すると、合う場所をリンク付きカードで出し、投稿も出す", async () => {
    loadSearchPostsMock.mockResolvedValue([POST]);
    const { container } = render(<SearchPage />);
    searchFor(container, "ダイエー");
    const link = await screen.findByRole("link", { name: /金沢・ダイエー跡/ });
    expect(link).toHaveAttribute("href", "/place/daiei-kanazawa/");
    const img = await screen.findByRole("img");
    expect(img).toHaveAttribute("src", "https://example.com/daiei.jpg");
    expect(loadSearchPostsMock).toHaveBeenCalledWith("ダイエー");
  });

  it("投稿の取得が終わるまでは検索中を出す", async () => {
    loadSearchPostsMock.mockReturnValue(new Promise(() => {}));
    const { container } = render(<SearchPage />);
    searchFor(container, "ダイエー");
    expect(await screen.findByText("探しています…")).toBeInTheDocument();
    // 場所の結果は取得を待たずに出る。
    expect(screen.getByRole("link", { name: /金沢・ダイエー跡/ })).toBeInTheDocument();
  });

  it("場所も投稿も 0 件なら、それぞれ 0 件と出す", async () => {
    loadSearchPostsMock.mockResolvedValue([]);
    const { container } = render(<SearchPage />);
    searchFor(container, "遊園地");
    expect(await screen.findByText("「遊園地」に合う場所は見つかりませんでした。")).toBeInTheDocument();
    expect(await screen.findByText("「遊園地」を含む投稿は見つかりませんでした。")).toBeInTheDocument();
  });

  it("取得失敗なら失敗表示を出し、再試行で成功すれば結果を出す", async () => {
    loadSearchPostsMock
      .mockRejectedValueOnce(new Error("no relay reachable"))
      .mockResolvedValue([POST]);
    const { container } = render(<SearchPage />);
    searchFor(container, "ダイエー");
    const button = await screen.findByRole("button", { name: "もう一度探す" });
    // 失敗しても場所の結果は残る。
    expect(screen.getByRole("link", { name: /金沢・ダイエー跡/ })).toBeInTheDocument();
    fireEvent.click(button);
    const img = await screen.findByRole("img");
    expect(img).toHaveAttribute("src", "https://example.com/daiei.jpg");
    expect(loadSearchPostsMock).toHaveBeenCalledTimes(2);
  });
});

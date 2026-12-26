// SearchPage の状態（未検索／検索中／結果あり・0件／失敗）を検証する。
// 投稿の読み込み層（browse/search-feed）と統合一覧の取得
// （browse/place-definitions）はモックし、島の表示分岐だけを見る。
// 場所の絞り込みは純粋関数（browse/search）で実際に動かす。
// 褒め数・コメント数の一括取得（browse/engagement）もモックし、
// 関与表示そのもの（PostEngagement）は実物を描く。
const { loadSearchPostsMock, loadMergedPlacesMock, loadEngagementCountsMock } = vi.hoisted(() => ({
  loadSearchPostsMock: vi.fn(),
  loadMergedPlacesMock: vi.fn(),
  loadEngagementCountsMock: vi.fn(),
}));

vi.mock("./search-feed.ts", () => ({
  loadSearchPosts: loadSearchPostsMock,
}));

vi.mock("./engagement.ts", () => ({
  loadEngagementCounts: loadEngagementCountsMock,
}));

vi.mock("./place-definitions.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./place-definitions.ts")>();
  return { ...actual, loadMergedPlacesShared: loadMergedPlacesMock };
});

import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PLACES } from "../data/places.ts";
import { PANEL_ACTIVATED_EVENT } from "../nav/tab-shell.ts";
import { CONTENT_CHANGED_EVENT } from "./content-changed.ts";
import SearchPage from "./SearchPage.tsx";
import type { PhotoPost } from "./parse.ts";

const POST: PhotoPost = {
  id: "id-1",
  pubkey: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  authorLabel: "01234567…cdef",
  createdAt: 1766625000,
  dateLabel: "2026年12月24日",
  caption: "ダイエーの屋上から",
  imageUrls: ["https://example.com/daiei.jpg"],
  media: [
    {
      url: "https://example.com/daiei.jpg",
      mime: "image/jpeg",
      isVideo: false,
      durationSec: null,
    },
  ],
  generated: false,
  takenDates: [null],
  takenLabel: null,
};

const POST_FIRST: PhotoPost = {
  ...POST,
  id: "id-first",
  caption: "1回目の結果",
  imageUrls: ["https://example.com/first.jpg"],
  takenDates: [null],
  takenLabel: null,
};

const POST_SECOND: PhotoPost = {
  ...POST,
  id: "id-second",
  caption: "2回目の結果",
  imageUrls: ["https://example.com/second.jpg"],
  takenDates: [null],
  takenLabel: null,
};

// 応答のタイミングをテスト側で制御するための遅延 Promise。
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function searchFor(container: HTMLElement, value: string) {
  fireEvent.change(screen.getByLabelText("検索する言葉"), { target: { value } });
  const form = container.querySelector("form");
  if (form === null) throw new Error("form not found");
  fireEvent.submit(form);
}

describe("SearchPage", () => {
  beforeEach(() => {
    loadSearchPostsMock.mockReset();
    loadMergedPlacesMock.mockReset();
    loadMergedPlacesMock.mockResolvedValue(PLACES);
    loadEngagementCountsMock.mockReset();
    loadEngagementCountsMock.mockResolvedValue(new Map());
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

  it("定義イベントで追加された場所も探せて、汎用ページへリンクする", async () => {
    const addedPlace = {
      id: "e".repeat(64),
      name: "旧・山田商店",
      eraNote: "1998年閉店",
    };
    loadMergedPlacesMock.mockResolvedValue([...PLACES, addedPlace]);
    loadSearchPostsMock.mockResolvedValue([]);
    const { container } = render(<SearchPage />);
    // 統合一覧の取得を反映させる。
    await act(async () => {});
    searchFor(container, "山田商店");
    const link = await screen.findByRole("link", { name: /旧・山田商店/ });
    expect(link).toHaveAttribute("href", `/place/?id=${addedPlace.id}`);
  });

  it("投稿の取得が終わるまでは文言を出さず、予約箱に骨組みだけを出す", async () => {
    loadSearchPostsMock.mockReturnValue(new Promise(() => {}));
    const { container } = render(<SearchPage />);
    searchFor(container, "ダイエー");
    // 一瞬出て消える検索中文言は出さず、予約箱（.feed-reserve）の骨組みを出す
    expect(screen.queryByText(/探しています/)).not.toBeInTheDocument();
    expect(container.querySelector(".feed-reserve .skel")).not.toBeNull();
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

  it("検索が重なると、遅れて返った古い結果は新しい結果を上書きしない", async () => {
    const first = deferred<PhotoPost[]>();
    loadSearchPostsMock
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue([POST_SECOND]);
    const { container } = render(<SearchPage />);
    // 1回目の検索は応答が遅れる。完了前に2回目を開始し、先に完了させる。
    searchFor(container, "ダイエー");
    searchFor(container, "プール");
    expect(await screen.findByText("2回目の結果")).toBeInTheDocument();
    // 1回目の応答が後から返っても、画面は2回目の結果のまま。
    await act(async () => {
      first.resolve([POST_FIRST]);
    });
    expect(screen.getByText("2回目の結果")).toBeInTheDocument();
    expect(screen.queryByText("1回目の結果")).not.toBeInTheDocument();
    expect(loadSearchPostsMock).toHaveBeenCalledTimes(2);
  });

  // スライス51のレビュー指摘（nit）: 検索結果カードにも他の面と同じ
  // 褒める／コメントを付ける。数はグリッド一括取得の初期値で出す。
  it("検索結果のカードに褒める／コメントが出て、数は一括取得で引いた初期値で出る", async () => {
    loadSearchPostsMock.mockResolvedValue([POST]);
    loadEngagementCountsMock.mockResolvedValue(
      new Map([[POST.id, { reactionCount: 3, commentCount: 2, myReactionId: undefined }]]),
    );
    const { container } = render(<SearchPage />);
    searchFor(container, "ダイエー");
    const praise = await screen.findByRole("button", { name: /褒める/ });
    await vi.waitFor(() => expect(praise).toHaveTextContent("3"));
    expect(screen.getByRole("button", { name: /^コメント( \d+)?$/ })).toHaveTextContent("2");
    // 件数は投稿 id 群で1回だけ一括取得する（カードごとの取得はしない）。
    expect(loadEngagementCountsMock).toHaveBeenCalledTimes(1);
    expect(loadEngagementCountsMock).toHaveBeenCalledWith([POST.id]);
  });

  it("検索結果の褒め数・コメント数が 0 のときは数を出さない", async () => {
    loadSearchPostsMock.mockResolvedValue([POST]);
    loadEngagementCountsMock.mockResolvedValue(
      new Map([[POST.id, { reactionCount: 0, commentCount: 0, myReactionId: undefined }]]),
    );
    const { container } = render(<SearchPage />);
    searchFor(container, "ダイエー");
    const praise = await screen.findByRole("button", { name: /褒める/ });
    // 一括取得が届いたあとでも 0 は出ない（取得前は数が出ないだけなので、
    // 取得が呼ばれたことを確認してから判定する）。
    await vi.waitFor(() => expect(loadEngagementCountsMock).toHaveBeenCalledWith([POST.id]));
    await act(async () => {});
    expect(praise).not.toHaveTextContent("0");
    expect(screen.getByRole("button", { name: /^コメント( \d+)?$/ })).not.toHaveTextContent("0");
  });

  it("古い検索の件数取得が遅れて返っても、新しい検索結果の数を上書きしない", async () => {
    const firstCounts = deferred<Map<string, unknown>>();
    loadSearchPostsMock
      .mockResolvedValueOnce([POST_FIRST])
      .mockResolvedValue([POST_SECOND]);
    loadEngagementCountsMock
      .mockReturnValueOnce(firstCounts.promise)
      .mockResolvedValue(
        new Map([
          [POST_SECOND.id, { reactionCount: 5, commentCount: 0, myReactionId: undefined }],
        ]),
      );
    const { container } = render(<SearchPage />);
    // 1回目の検索は投稿が返るが、件数の取得が遅れている。
    searchFor(container, "ダイエー");
    expect(await screen.findByText("1回目の結果")).toBeInTheDocument();
    // 2回目を開始し、結果と件数まで完了させる。
    searchFor(container, "プール");
    const praise = await screen.findByRole("button", { name: /褒める/ });
    await vi.waitFor(() => expect(praise).toHaveTextContent("5"));
    // 1回目ぶんの件数が後から返っても、画面は2回目の数のまま。
    await act(async () => {
      firstCounts.resolve(
        new Map([
          [POST_FIRST.id, { reactionCount: 9, commentCount: 9, myReactionId: undefined }],
        ]),
      );
    });
    expect(screen.getByRole("button", { name: /褒める/ })).toHaveTextContent("5");
    expect(loadEngagementCountsMock).toHaveBeenCalledTimes(2);
  });

  it("検索の実行中に空白で未検索へ戻すと、実行中だった結果は割り込まない", async () => {
    const pending = deferred<PhotoPost[]>();
    loadSearchPostsMock.mockReturnValue(pending.promise);
    const { container } = render(<SearchPage />);
    searchFor(container, "ダイエー");
    // 検索中（予約箱の骨組みが出ている）ことを確認してから、割り込みの検証へ進む
    await vi.waitFor(() => {
      expect(container.querySelector(".feed-reserve .skel")).not.toBeNull();
    });
    // 空白の検索で未検索（idle）に戻す。
    searchFor(container, "  　 ");
    expect(screen.getByText(/場所の名前や、投稿に書かれた言葉で探せます/)).toBeInTheDocument();
    // 実行中だった検索の応答が返っても、未検索のまま割り込まない。
    await act(async () => {
      pending.resolve([POST]);
    });
    expect(screen.getByText(/場所の名前や、投稿に書かれた言葉で探せます/)).toBeInTheDocument();
    expect(screen.queryByText("ダイエーの屋上から")).not.toBeInTheDocument();
  });

  it("取得失敗なら失敗表示を出し、再試行で成功すれば結果を出す", async () => {
    loadSearchPostsMock
      .mockRejectedValueOnce(new Error("no relay reachable"))
      .mockResolvedValue([POST]);
    const { container } = render(<SearchPage />);
    searchFor(container, "ダイエー");
    const button = await screen.findByRole("button", { name: "もう一度探す" });
    // 失敗しても場所の結果は残る。投稿欄は骨組みでなく失敗表示になっている。
    expect(screen.getByRole("link", { name: /金沢・ダイエー跡/ })).toBeInTheDocument();
    expect(container.querySelectorAll(".skel")).toHaveLength(0);
    // 失敗は確定した状態なので予約（.feed-reserve）は付けず、失敗文＋
    // ボタンなりの高さにする（スライス28）
    expect(container.querySelector(".feed-reserve")).toBeNull();
    fireEvent.click(button);
    const img = await screen.findByRole("img");
    expect(img).toHaveAttribute("src", "https://example.com/daiei.jpg");
    expect(loadSearchPostsMock).toHaveBeenCalledTimes(2);
  });

  // スライス49の再レビュー対応（should）: 他のパネルで場所が追加されても、
  // 絞り込み対象がマウント時の一覧のままでは、その場所を名前で探せない。
  // 表示時の再取得（content-changed.ts）の配線を固定する。
  it("他のパネルで場所が追加されたら、次に探すパネルが表示されたときにその場所も探せる", async () => {
    const addedPlace = {
      id: "d".repeat(64),
      name: "旧・山田商店",
      eraNote: "1998年閉店",
    };
    loadSearchPostsMock.mockResolvedValue([]);
    const { container } = render(
      <section data-tab-panel data-path="/search/" aria-hidden="true">
        <SearchPage />
      </section>,
    );
    await act(async () => {});
    expect(loadMergedPlacesMock).toHaveBeenCalledTimes(1);
    loadMergedPlacesMock.mockResolvedValue([...PLACES, addedPlace]);
    // 伏せられている間の変更は印だけ付ける（読み直さない）。
    act(() => {
      window.dispatchEvent(new Event(CONTENT_CHANGED_EVENT));
    });
    expect(loadMergedPlacesMock).toHaveBeenCalledTimes(1);
    const panel = container.querySelector('[data-tab-panel][data-path="/search/"]');
    panel?.setAttribute("aria-hidden", "false");
    act(() => {
      panel?.dispatchEvent(new Event(PANEL_ACTIVATED_EVENT, { bubbles: true }));
    });
    await act(async () => {});
    expect(loadMergedPlacesMock).toHaveBeenCalledTimes(2);
    // 読み直した一覧で探すと、追加された場所が見つかる。
    searchFor(container, "山田商店");
    const link = await screen.findByRole("link", { name: /旧・山田商店/ });
    expect(link).toHaveAttribute("href", `/place/?id=${addedPlace.id}`);
  });

  it("探すパネルが表示中の変更は、その場で絞り込み対象を読み直す", async () => {
    const addedPlace = {
      id: "d".repeat(64),
      name: "旧・山田商店",
      eraNote: "1998年閉店",
    };
    loadSearchPostsMock.mockResolvedValue([]);
    const { container } = render(
      <section data-tab-panel data-path="/search/" aria-hidden="false">
        <SearchPage />
      </section>,
    );
    await act(async () => {});
    expect(loadMergedPlacesMock).toHaveBeenCalledTimes(1);
    loadMergedPlacesMock.mockResolvedValue([...PLACES, addedPlace]);
    act(() => {
      window.dispatchEvent(new Event(CONTENT_CHANGED_EVENT));
    });
    await act(async () => {});
    expect(loadMergedPlacesMock).toHaveBeenCalledTimes(2);
    searchFor(container, "山田商店");
    const link = await screen.findByRole("link", { name: /旧・山田商店/ });
    expect(link).toHaveAttribute("href", `/place/?id=${addedPlace.id}`);
  });
});

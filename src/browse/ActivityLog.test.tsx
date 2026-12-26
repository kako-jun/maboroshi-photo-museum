// ActivityLog の3状態（読み込み中／取得失敗／実データ表示）を検証する。
// 冒頭の要約行（協力の総数。スライス24でヒーローの協力ストリップから移設）と
// 最近の動きの行の両方を見る。読み込み層（browse/place-feed）はモックし、
// 島の表示分岐と導出の合成だけを見る。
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
import ActivityLog from "./ActivityLog.tsx";
import type { PhotoPost } from "./parse.ts";
import type { PlacePosts } from "./place-feed.ts";

function post(
  id: string,
  authorLabel: string,
  createdAt: number,
  imageCount = 1,
  pubkey = "a".repeat(64),
): PhotoPost {
  return {
    id,
    pubkey,
    authorLabel,
    createdAt,
    dateLabel: "2026年12月24日",
    caption: "",
    imageUrls: Array.from({ length: imageCount }, (_, i) => `https://example.com/${id}-${i}.jpg`),
    media: Array.from({ length: imageCount }, (_, i) => ({
      url: `https://example.com/${id}-${i}.jpg`,
      mime: "image/jpeg",
      isVideo: false,
      durationSec: null,
    })),
    generated: false,
    takenDates: [null],
    takenLabel: null,
  };
}

const ALICE = "a".repeat(64);
const BOB = "b".repeat(64);

describe("ActivityLog", () => {
  beforeEach(() => {
    loadSharedMock.mockReset();
    invalidateMock.mockClear();
  });

  it("他のパネルで投稿があれば、次に場所パネルが表示されたときに読み直す", async () => {
    const v1 = new Map<string, PlacePosts>([
      ["daiei-kanazawa", { posts: [post("p1", "ありす", 100, 1, ALICE)], generatedPosts: [] }],
    ]);
    const v2 = new Map<string, PlacePosts>([
      [
        "daiei-kanazawa",
        {
          posts: [
            post("p1", "ありす", 100, 1, ALICE),
            post("p2", "ぼぶ", 200, 1, BOB),
          ],
          generatedPosts: [],
        },
      ],
    ]);
    loadSharedMock
      .mockResolvedValueOnce({ places: PLACES, byPlace: v1 })
      .mockResolvedValue({ places: PLACES, byPlace: v2 });
    const { container } = render(
      <section data-tab-panel data-path="/" aria-hidden="true">
        <ActivityLog />
      </section>,
    );
    expect(await screen.findByText(/寄せました/)).toBeInTheDocument();
    expect(screen.getByText("1人")).toBeInTheDocument();
    expect(loadSharedMock).toHaveBeenCalledTimes(1);
    act(() => {
      window.dispatchEvent(new Event(CONTENT_CHANGED_EVENT));
    });
    expect(loadSharedMock).toHaveBeenCalledTimes(1);
    const panel = container.querySelector('[data-tab-panel][data-path="/"]');
    act(() => {
      panel?.dispatchEvent(new Event(PANEL_ACTIVATED_EVENT, { bubbles: true }));
    });
    expect(invalidateMock).toHaveBeenCalled();
    expect(await screen.findByText("2人")).toBeInTheDocument();
    expect(await screen.findAllByText(/寄せました/)).toHaveLength(2);
    expect(loadSharedMock).toHaveBeenCalledTimes(2);
  });

  it("取得が終わるまでは文言を出さず、窓に要約行と行の骨組みだけを出す", () => {
    loadSharedMock.mockReturnValue(new Promise(() => {}));
    const { container } = render(<ActivityLog />);
    // 一瞬出て消える読み込み文言は出さない
    expect(screen.queryByText(/読み込んでいます/)).not.toBeInTheDocument();
    expect(screen.queryByText(/数えています/)).not.toBeInTheDocument();
    // 最大表示と同じ高さの窓（.log-reserve の min-height）に、要約行の
    // 骨組み（顔＋2行の棒）と活動5行ぶんの骨組みが入る
    const log = container.querySelector(".activity .log");
    expect(log).not.toBeNull();
    expect(log?.classList.contains("log-reserve")).toBe(true);
    const summary = log?.querySelector(".log-summary");
    expect(summary).not.toBeNull();
    expect(summary?.querySelectorAll(".skel-face")).toHaveLength(4);
    expect(summary?.querySelectorAll(".skel")).toHaveLength(2);
    expect(log?.querySelectorAll(".row .skel")).toHaveLength(5);
  });

  it("投稿が無ければ活動ログの箱ごと出さない（スライス41）", async () => {
    loadSharedMock.mockResolvedValue({ places: PLACES, byPlace: new Map() });
    const { container } = render(<ActivityLog />);
    // 取得の完了を待つ（モックが呼ばれ、骨組みが消えるまで）
    await vi.waitFor(() => {
      expect(container.querySelector(".activity .log .skel")).toBeNull();
    });
    // 要約行・空の案内・区切りは出さず、箱そのものが無い。写真0件の案内は
    // 写真フィード側の1回だけにする（同じことを2回言わない）
    expect(container.querySelector(".activity")).toBeNull();
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByText(/みんなで集めた写真/)).not.toBeInTheDocument();
    expect(screen.queryByText(/まだ写真は集まっていません/)).not.toBeInTheDocument();
  });

  it("要約行の協力者は全場所を通じた distinct 数、写真は総数で出す", async () => {
    const byPlace = new Map<string, PlacePosts>([
      ["daiei-kanazawa", { posts: [post("p1", "ありす", 100, 2, ALICE)], generatedPosts: [] }],
      [
        "saigawa-pool",
        {
          posts: [post("p2", "ありす", 200, 1, ALICE), post("p3", "ぼぶ", 300, 3, BOB)],
          generatedPosts: [],
        },
      ],
    ]);
    loadSharedMock.mockResolvedValue({ places: PLACES, byPlace });
    render(<ActivityLog />);
    expect(await screen.findByText(/2人/)).toBeInTheDocument();
    expect(screen.getByText(/6枚/)).toBeInTheDocument();
    expect(screen.queryByText(/まだ写真は集まっていません/)).not.toBeInTheDocument();
  });

  it("最近の投稿を新しい順に「○○さんが 〈場所名〉 に写真を ○枚 寄せました」で出す", async () => {
    const byPlace = new Map<string, PlacePosts>([
      ["daiei-kanazawa", { posts: [post("p1", "ありす", 100, 1)], generatedPosts: [] }],
      ["saigawa-pool", { posts: [post("p2", "ぼぶ", 200, 2)], generatedPosts: [] }],
    ]);
    loadSharedMock.mockResolvedValue({ places: PLACES, byPlace });
    render(<ActivityLog />);
    const rows = await screen.findAllByText(/寄せました/);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain("ぼぶさんが 犀川プール に写真を 2枚 寄せました");
    expect(rows[1]?.textContent).toContain("ありすさんが 金沢・ダイエー跡 に写真を 1枚 寄せました");
  });

  it("活動の行がある実表示では、読み込み中と同じ高さの予約を保つ", async () => {
    const byPlace = new Map<string, PlacePosts>([
      ["daiei-kanazawa", { posts: [post("p1", "ありす", 100, 1)], generatedPosts: [] }],
    ]);
    loadSharedMock.mockResolvedValue({ places: PLACES, byPlace });
    const { container } = render(<ActivityLog />);
    expect(await screen.findByText(/寄せました/)).toBeInTheDocument();
    // 実データ表示は従来どおり .log-reserve で最大表示と同じ高さを保つ
    expect(container.querySelector(".activity .log")?.classList.contains("log-reserve")).toBe(
      true,
    );
  });

  it("定義イベントで追加された場所の投稿も、統合一覧の名前でログに出る", async () => {
    const addedPlace = {
      id: "e".repeat(64),
      name: "旧・山田商店",
      eraNote: "1998年閉店",
    };
    const byPlace = new Map<string, PlacePosts>([
      [addedPlace.id, { posts: [post("p9", "ちゃみ", 300, 3)], generatedPosts: [] }],
    ]);
    loadSharedMock.mockResolvedValue({ places: [...PLACES, addedPlace], byPlace });
    render(<ActivityLog />);
    const rows = await screen.findAllByText(/寄せました/);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.textContent).toContain("ちゃみさんが 旧・山田商店 に写真を 3枚 寄せました");
  });

  it("取得失敗時は骨組みをやめて、窓の中で失敗表示と再読み込みを出す", async () => {
    loadSharedMock.mockRejectedValue(new Error("no relay reachable"));
    const { container } = render(<ActivityLog />);
    expect(await screen.findByText(/最近の活動を読み込めませんでした/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "もう一度読み込む" })).toBeInTheDocument();
    // 窓は残るが、骨組みは残らない（「まだ読み込み中」に見えない。スライス25）
    const log = container.querySelector(".activity .log");
    expect(log).not.toBeNull();
    expect(log?.querySelectorAll(".skel, .skel-face")).toHaveLength(0);
    expect(log?.querySelector(".log-summary")).toBeNull();
    // 失敗は確定した状態なので高さの予約（.log-reserve）は付けず、窓は
    // 失敗文＋ボタンなりの高さに縮む（スライス28）
    expect(log?.classList.contains("log-reserve")).toBe(false);
  });

  it("再読み込みで取得し直し、成功すれば要約行と活動を出す", async () => {
    const byPlace = new Map<string, PlacePosts>([
      ["daiei-kanazawa", { posts: [post("p1", "ありす", 100, 1)], generatedPosts: [] }],
    ]);
    loadSharedMock
      .mockRejectedValueOnce(new Error("no relay reachable"))
      .mockResolvedValue({ places: PLACES, byPlace });
    render(<ActivityLog />);
    const button = await screen.findByRole("button", { name: "もう一度読み込む" });
    fireEvent.click(button);
    expect(await screen.findByText(/寄せました/)).toBeInTheDocument();
    expect(screen.getByText(/1人/)).toBeInTheDocument();
    expect(loadSharedMock).toHaveBeenCalledTimes(2);
  });
});

// ShellPlaceDetail（タブシェルの場所の詳細の層の島）の検証。
// 統合一覧の取得と実データ欄の取得はモックし、シェルからの通知
// （PLACE_OPEN_EVENT）で場所が切り替わることと、初期表示の
// 3形態（組み込み ID 指定／汎用のクエリ／閉じた状態）を見る。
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

vi.mock("./engagement.ts", () => ({
  loadEngagementCounts: loadEngagementCountsMock,
}));

vi.mock("../post/EditPlaceForm.tsx", () => ({
  default: ({ place }: { place: Place }) => <div>編集フォーム: {place.name}</div>,
}));

import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PLACE_OPEN_EVENT } from "../nav/tab-shell.ts";
import { PLACES, type Place } from "../data/places.ts";
import ShellPlaceDetail from "./ShellPlaceDetail.tsx";

const ADDED_PLACE: Place = {
  id: "d".repeat(64),
  name: "旧・山田商店",
  eraNote: "1998年閉店",
};

function openPlace(placeId: string): void {
  act(() => {
    window.dispatchEvent(
      new CustomEvent(PLACE_OPEN_EVENT, { detail: { placeId } }),
    );
  });
}

describe("ShellPlaceDetail", () => {
  beforeEach(() => {
    loadMergedPlacesMock.mockReset();
    loadMergedPlacesMock.mockResolvedValue([...PLACES, ADDED_PLACE]);
    loadPlacePostsMock.mockReset();
    loadPlacePostsMock.mockResolvedValue({ posts: [], generatedPosts: [] });
    loadEngagementCountsMock.mockReset();
    loadEngagementCountsMock.mockResolvedValue(new Map());
    window.history.replaceState(null, "", "/");
  });

  it("タブページの初期状態（指定なし）では何も描かない", () => {
    const { container } = render(<ShellPlaceDetail />);
    expect(container).toBeEmptyDOMElement();
  });

  it("シェルの通知でその場所の詳細が開き、別の場所の通知で切り替わる", async () => {
    render(<ShellPlaceDetail />);
    openPlace(PLACES[0]!.id);
    expect(
      await screen.findByRole("heading", { name: PLACES[0]!.name }),
    ).toBeInTheDocument();
    openPlace(ADDED_PLACE.id);
    expect(
      await screen.findByRole("heading", { name: "旧・山田商店" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: PLACES[0]!.name }),
    ).not.toBeInTheDocument();
  });

  it("同じ場所を開き直すと画面が作り直される（取得が再び走る）", async () => {
    render(<ShellPlaceDetail />);
    openPlace(ADDED_PLACE.id);
    expect(
      await screen.findByRole("heading", { name: "旧・山田商店" }),
    ).toBeInTheDocument();
    const callsAfterFirst = loadMergedPlacesMock.mock.calls.length;
    openPlace(ADDED_PLACE.id);
    expect(
      await screen.findByRole("heading", { name: "旧・山田商店" }),
    ).toBeInTheDocument();
    expect(loadMergedPlacesMock.mock.calls.length).toBeGreaterThan(callsAfterFirst);
  });

  it("組み込み場所ページの初期表示（initialPlaceId）ではその場所が開いている", async () => {
    render(<ShellPlaceDetail initialPlaceId={PLACES[0]!.id} />);
    expect(
      await screen.findByRole("heading", { name: PLACES[0]!.name }),
    ).toBeInTheDocument();
  });

  it("汎用場所ページの初期表示（fromQuery）ではクエリの場所が開く", async () => {
    window.history.replaceState(null, "", `/place/?id=${ADDED_PLACE.id}`);
    render(<ShellPlaceDetail fromQuery />);
    expect(
      await screen.findByRole("heading", { name: "旧・山田商店" }),
    ).toBeInTheDocument();
  });

  it("汎用場所ページで id が無い場合は「見つからない」表示になる", async () => {
    window.history.replaceState(null, "", "/place/");
    render(<ShellPlaceDetail fromQuery />);
    expect(
      await screen.findByText("場所が見つかりませんでした。場所の一覧から探してください。"),
    ).toBeInTheDocument();
  });
});

// EditPlaceForm の振る舞い（鍵の用意ゲート／現在値の初期化／編集イベントの
// 公開／導出ピンの初期化）を検証する。公開層（nostr/client）と地図
// ピッカーはモックし、署名は実物の鍵（ダミー）で実際に行う。
const { publishMock, fetchTaggedEventsMock } = vi.hoisted(() => ({
  publishMock: vi.fn((..._args: unknown[]) => Promise.resolve()),
  fetchTaggedEventsMock: vi.fn(async () => [] as unknown[]),
}));

vi.mock("../nostr/client.ts", () => ({
  publishEvent: publishMock,
  fetchTaggedEvents: fetchTaggedEventsMock,
}));

// 地図ピッカー（Leaflet）は替え玉にする: ボタンで固定の座標を親へ渡す。
vi.mock("./PlacePinPicker.tsx", () => ({
  default: ({
    pin,
    onChange,
  }: {
    pin: { lat: number; lng: number } | null;
    onChange: (pin: { lat: number; lng: number }) => void;
  }) => (
    <div>
      <button type="button" onClick={() => onChange({ lat: 35.5, lng: 136.5 })}>
        ピッカーでピンを置く
      </button>
      <span>{pin === null ? "ピッカー: ピンなし" : `ピッカー: ${pin.lat},${pin.lng}`}</span>
    </div>
  ),
}));

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Place } from "../data/places.ts";
import type { NostrEvent } from "../nostr/types.ts";
import { generateAndStoreSecretKey } from "../nostr/keys.ts";
import EditPlaceForm from "./EditPlaceForm.tsx";

const PLACE: Place = {
  id: "d".repeat(64),
  name: "旧・山田商店",
  eraNote: "1998年閉店",
  location: { lat: 36.0, lng: 136.0 },
};

function storeDummyKey() {
  // 値はダミー（0x01..0x20 の hex）。署名の検証は keys.test.ts の責務。
  const hex = Array.from({ length: 32 }, (_, i) => (i + 1).toString(16).padStart(2, "0")).join("");
  window.localStorage.setItem("maboroshi:sk", hex);
}

describe("EditPlaceForm", () => {
  beforeEach(() => {
    window.localStorage.clear();
    publishMock.mockClear();
    fetchTaggedEventsMock.mockClear();
    fetchTaggedEventsMock.mockResolvedValue([]);
  });

  it("鍵が無い初回は鍵の用意フローを案内し、編集フォームは出さない", () => {
    render(<EditPlaceForm place={PLACE} />);
    expect(screen.getByRole("button", { name: "新しい鍵を作る" })).toBeInTheDocument();
    expect(screen.queryByLabelText("場所の名前")).not.toBeInTheDocument();
  });

  // スライス49のレビュー対応: 他のパネルで鍵が用意されたら、その場で
  // 判定し直してフォームが開ける（AddPlaceForm と同じ作法）。
  it("他のパネルで鍵が作られると、編集フォームもその場で開ける", () => {
    render(<EditPlaceForm place={PLACE} />);
    expect(screen.getByRole("button", { name: "新しい鍵を作る" })).toBeInTheDocument();
    act(() => {
      generateAndStoreSecretKey();
    });
    expect(screen.getByLabelText("場所の名前")).toBeInTheDocument();
  });

  it("場所の現在の値（名前・時代メモ・ピン）が初期値として出る", () => {
    storeDummyKey();
    render(<EditPlaceForm place={PLACE} />);
    expect(screen.getByLabelText("場所の名前")).toHaveValue("旧・山田商店");
    expect(screen.getByLabelText("時代メモ（任意）")).toHaveValue("1998年閉店");
    expect(screen.getByText("ピッカー: 36,136")).toBeInTheDocument();
  });

  it("編集して保存すると、編集イベントが公開され、編集後の場所が onEdited に渡る", async () => {
    storeDummyKey();
    const onEdited = vi.fn<(place: Place) => void>();
    render(<EditPlaceForm place={PLACE} onEdited={onEdited} />);
    fireEvent.change(screen.getByLabelText("場所の名前"), {
      target: { value: "山田商店（新）" },
    });
    fireEvent.change(screen.getByLabelText("時代メモ（任意）"), {
      target: { value: "2001年閉店" },
    });
    fireEvent.click(screen.getByRole("button", { name: "ピッカーでピンを置く" }));
    fireEvent.click(screen.getByRole("button", { name: "場所を編集する" }));

    await waitFor(() => {
      expect(onEdited).toHaveBeenCalledTimes(1);
    });
    expect(publishMock).toHaveBeenCalledTimes(1);
    const published = publishMock.mock.calls[0]?.[0] as NostrEvent;
    expect(published.kind).toBe(1);
    expect(published.tags).toContainEqual(["place-edit", PLACE.id]);
    expect(published.tags).toContainEqual(["place-name", "山田商店（新）"]);
    expect(published.tags).toContainEqual(["place-era", "2001年閉店"]);
    expect(published.tags).toContainEqual(["place-location", "35.5,136.5"]);
    const updated = onEdited.mock.calls[0]?.[0];
    expect(updated).toEqual({
      id: PLACE.id,
      name: "山田商店（新）",
      eraNote: "2001年閉店",
      location: { lat: 35.5, lng: 136.5 },
    });
    expect(screen.getByText("場所を編集しました。")).toBeInTheDocument();
  });

  it("ピンを外して保存すると、編集イベントに place-location は載らない", async () => {
    storeDummyKey();
    const onEdited = vi.fn<(place: Place) => void>();
    render(<EditPlaceForm place={PLACE} onEdited={onEdited} />);
    const removeButton = screen.getByRole("button", { name: "ピンを外す" });
    expect(removeButton).toHaveClass("post-text-button");
    fireEvent.click(removeButton);
    expect(screen.getByText("ピッカー: ピンなし")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "場所を編集する" }));
    await waitFor(() => {
      expect(publishMock).toHaveBeenCalledTimes(1);
    });
    const published = publishMock.mock.calls[0]?.[0] as NostrEvent;
    expect(published.tags.some((tag) => tag[0] === "place-location")).toBe(false);
    expect(onEdited.mock.calls[0]?.[0].location).toBeUndefined();
  });

  it("時代メモを空にして保存すると、place-era は載らず、編集後の時代メモは空になる", async () => {
    storeDummyKey();
    const onEdited = vi.fn<(place: Place) => void>();
    render(<EditPlaceForm place={PLACE} onEdited={onEdited} />);
    fireEvent.change(screen.getByLabelText("時代メモ（任意）"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "場所を編集する" }));
    await waitFor(() => {
      expect(publishMock).toHaveBeenCalledTimes(1);
    });
    const published = publishMock.mock.calls[0]?.[0] as NostrEvent;
    expect(published.tags.some((tag) => tag[0] === "place-era")).toBe(false);
    expect(onEdited.mock.calls[0]?.[0].eraNote).toBe("");
  });

  it("名前が空のまま保存するとエラーが出て、公開されない", async () => {
    storeDummyKey();
    render(<EditPlaceForm place={PLACE} />);
    fireEvent.change(screen.getByLabelText("場所の名前"), { target: { value: "  " } });
    fireEvent.click(screen.getByRole("button", { name: "場所を編集する" }));
    expect(await screen.findByText("場所の名前が入力されていません")).toBeInTheDocument();
    expect(publishMock).not.toHaveBeenCalled();
  });

  it("定義にピンが無い場所では、投稿から導出されたピンが初期値になり、そのまま保存すると確定する", async () => {
    storeDummyKey();
    const pinless: Place = { id: PLACE.id, name: "旧・山田商店", eraNote: "" };
    fetchTaggedEventsMock.mockResolvedValue([
      {
        id: "p".repeat(64),
        pubkey: "f".repeat(64),
        created_at: 1766625000,
        kind: 1,
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place", PLACE.id],
          ["place-location", "36.55,136.65"],
        ],
        content: "https://example.com/a.jpg",
        sig: "sig",
      } satisfies NostrEvent,
    ]);
    const onEdited = vi.fn<(place: Place) => void>();
    render(<EditPlaceForm place={pinless} onEdited={onEdited} />);
    // 導出の解決を待ってピンが出る
    expect(await screen.findByText("ピッカー: 36.55,136.65")).toBeInTheDocument();
    expect(screen.getByText(/このピンは写真の投稿で付いたものです/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "場所を編集する" }));
    await waitFor(() => {
      expect(publishMock).toHaveBeenCalledTimes(1);
    });
    const published = publishMock.mock.calls[0]?.[0] as NostrEvent;
    expect(published.tags).toContainEqual(["place-location", "36.55,136.65"]);
    expect(onEdited.mock.calls[0]?.[0].location).toEqual({ lat: 36.55, lng: 136.65 });
  });

  it("導出ピンの取得に失敗すると保存できず、再試行で取得できると保存できる", async () => {
    storeDummyKey();
    const pinless: Place = { id: PLACE.id, name: "旧・山田商店", eraNote: "" };
    fetchTaggedEventsMock.mockRejectedValueOnce(new Error("network error")).mockResolvedValue([
      {
        id: "p".repeat(64),
        pubkey: "f".repeat(64),
        created_at: 1766625000,
        kind: 1,
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place", PLACE.id],
          ["place-location", "36.55,136.65"],
        ],
        content: "https://example.com/a.jpg",
        sig: "sig",
      } satisfies NostrEvent,
    ]);
    const onEdited = vi.fn<(place: Place) => void>();
    render(<EditPlaceForm place={pinless} onEdited={onEdited} />);
    // 取得に失敗したら、失敗表示と再試行ボタンが出て、保存はできない
    // （定義のピンだけで保存を解禁すると、導出ピンを意図せず消す
    // 編集になりうるため）。
    expect(
      await screen.findByText(/ピンを確認するための情報を読み込めませんでした/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "場所を編集する" })).toBeDisabled();
    expect(publishMock).not.toHaveBeenCalled();
    // 再試行で取得できれば、導出ピンが初期値になり、保存できる。
    fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
    expect(await screen.findByText("ピッカー: 36.55,136.65")).toBeInTheDocument();
    expect(
      screen.queryByText(/ピンを確認するための情報を読み込めませんでした/),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "場所を編集する" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "場所を編集する" }));
    await waitFor(() => {
      expect(publishMock).toHaveBeenCalledTimes(1);
    });
    const published = publishMock.mock.calls[0]?.[0] as NostrEvent;
    expect(published.tags).toContainEqual(["place-location", "36.55,136.65"]);
    expect(onEdited.mock.calls[0]?.[0].location).toEqual({ lat: 36.55, lng: 136.65 });
  });

  it("導出ピンの取得に再試行しても失敗すると、引き続き保存できない", async () => {
    storeDummyKey();
    const pinless: Place = { id: PLACE.id, name: "旧・山田商店", eraNote: "" };
    fetchTaggedEventsMock.mockRejectedValue(new Error("network error"));
    render(<EditPlaceForm place={pinless} />);
    expect(
      await screen.findByText(/ピンを確認するための情報を読み込めませんでした/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
    // 再試行しても失敗すれば、失敗表示が戻り、保存できないままになる。
    expect(
      await screen.findByText(/ピンを確認するための情報を読み込めませんでした/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "場所を編集する" })).toBeDisabled();
    expect(publishMock).not.toHaveBeenCalled();
  });
});

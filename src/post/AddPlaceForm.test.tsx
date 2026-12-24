// AddPlaceForm の振る舞い（鍵の用意ゲート／検証／定義イベントの公開／
// 面の編集／EXIF 初期位置）を検証する。公開層（nostr/client）と地図
// ピッカーはモックし、署名は実物の鍵（ダミー）で実際に行う。
const { publishMock } = vi.hoisted(() => ({
  publishMock: vi.fn((..._args: unknown[]) => Promise.resolve()),
}));

vi.mock("../nostr/client.ts", () => ({
  publishEvent: publishMock,
  fetchTaggedEvents: vi.fn(async () => []),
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

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Place } from "../data/places.ts";
import type { NostrEvent } from "../nostr/types.ts";
import AddPlaceForm from "./AddPlaceForm.tsx";

function storeDummyKey() {
  // 値はダミー（0x01..0x20 の hex）。署名の検証は keys.test.ts の責務。
  const hex = Array.from({ length: 32 }, (_, i) => (i + 1).toString(16).padStart(2, "0")).join("");
  window.localStorage.setItem("maboroshi:sk", hex);
}

describe("AddPlaceForm", () => {
  beforeEach(() => {
    window.localStorage.clear();
    publishMock.mockClear();
  });

  it("鍵が無い初回は鍵の用意フローを案内し、追加フォームは出さない", () => {
    render(<AddPlaceForm />);
    expect(screen.getByRole("button", { name: "新しい鍵を作る" })).toBeInTheDocument();
    expect(screen.queryByLabelText("場所の名前")).not.toBeInTheDocument();
  });

  it("名前を入れて追加すると、定義イベントが公開され、解釈済みの場所が onAdded に渡る", async () => {
    storeDummyKey();
    const onAdded = vi.fn<(place: Place) => void>();
    render(<AddPlaceForm onAdded={onAdded} />);
    fireEvent.change(screen.getByLabelText("場所の名前"), {
      target: { value: "旧・山田商店" },
    });
    fireEvent.change(screen.getByLabelText("時代メモ（任意）"), {
      target: { value: "1998年閉店" },
    });
    fireEvent.click(screen.getByRole("button", { name: "場所を追加する" }));

    await waitFor(() => {
      expect(onAdded).toHaveBeenCalledTimes(1);
    });
    expect(publishMock).toHaveBeenCalledTimes(1);
    const published = publishMock.mock.calls[0]?.[0] as NostrEvent;
    expect(published.kind).toBe(1);
    expect(published.tags).toContainEqual(["place-name", "旧・山田商店"]);
    expect(published.tags).toContainEqual(["place-era", "1998年閉店"]);
    // 標準の面セットが初期値として載る
    expect(published.tags).toContainEqual(["place-facet", "北面"]);
    expect(published.tags).toContainEqual(["place-facet", "内部"]);
    // 場所 ID は署名済みイベントの id で、onAdded の場所と一致する
    const added = onAdded.mock.calls[0]?.[0];
    expect(added?.id).toBe(published.id);
    expect(added?.name).toBe("旧・山田商店");
    expect(added?.facets.map((facet) => facet.id)).toEqual([
      "facet-1",
      "facet-2",
      "facet-3",
      "facet-4",
      "facet-5",
      "facet-6",
      "facet-7",
    ]);
    // 完了表示には投稿画面と場所ページへの導線が出る
    expect(screen.getByText("場所を追加しました。")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "この場所に写真を投稿する" })).toHaveAttribute(
      "href",
      `/post/?place=${published.id}`,
    );
    expect(screen.getByRole("link", { name: "旧・山田商店のページを見る" })).toHaveAttribute(
      "href",
      `/place/?id=${published.id}`,
    );
  });

  it("名前が空のまま追加するとエラーが出て、公開されない", async () => {
    storeDummyKey();
    render(<AddPlaceForm />);
    fireEvent.click(screen.getByRole("button", { name: "場所を追加する" }));
    expect(await screen.findByText("場所の名前が入力されていません")).toBeInTheDocument();
    expect(publishMock).not.toHaveBeenCalled();
  });

  it("面は追加・削除・編集でき、最後の1つは削除できない", async () => {
    storeDummyKey();
    render(<AddPlaceForm />);
    // 初期値は標準の面セット（7件）
    expect(screen.getAllByLabelText(/面 \d+ の名前/)).toHaveLength(7);
    fireEvent.click(screen.getByRole("button", { name: "面を追加する" }));
    expect(screen.getAllByLabelText(/面 \d+ の名前/)).toHaveLength(8);
    fireEvent.change(screen.getByLabelText("面 8 の名前"), { target: { value: "屋上" } });
    fireEvent.click(screen.getByRole("button", { name: "面 1 を削除" }));
    expect(screen.getAllByLabelText(/面 \d+ の名前/)).toHaveLength(7);
    expect(screen.getByLabelText("面 7 の名前")).toHaveValue("屋上");
    // 1つになるまで削除すると、最後の削除ボタンは無効になる
    for (let i = 0; i < 6; i++) {
      fireEvent.click(screen.getByRole("button", { name: "面 1 を削除" }));
    }
    expect(screen.getAllByLabelText(/面 \d+ の名前/)).toHaveLength(1);
    expect(screen.getByRole("button", { name: "面 1 を削除" })).toBeDisabled();
  });

  it("ピッカーで置いたピンは定義イベントに place-location として載る", async () => {
    storeDummyKey();
    render(<AddPlaceForm />);
    fireEvent.change(screen.getByLabelText("場所の名前"), {
      target: { value: "旧・山田商店" },
    });
    fireEvent.click(screen.getByRole("button", { name: "ピッカーでピンを置く" }));
    expect(screen.getByText("ピッカー: 35.5,136.5")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "場所を追加する" }));
    await waitFor(() => {
      expect(publishMock).toHaveBeenCalledTimes(1);
    });
    const published = publishMock.mock.calls[0]?.[0] as NostrEvent;
    expect(published.tags).toContainEqual(["place-location", "35.5,136.5"]);
  });

  it("initialPin があるとピンの初期位置になり、地図で調整できる旨が出る", async () => {
    storeDummyKey();
    render(<AddPlaceForm initialPin={{ lat: 35.0, lng: 135.0 }} />);
    expect(screen.getByText("ピッカー: 35,135")).toBeInTheDocument();
    expect(
      screen.getByText(/写真の位置情報をピンの初期位置にしています/),
    ).toBeInTheDocument();
    // 利用者がピンを動かしたら、初期位置の注記は消える
    fireEvent.click(screen.getByRole("button", { name: "ピッカーでピンを置く" }));
    expect(screen.queryByText(/写真の位置情報をピンの初期位置にしています/)).not.toBeInTheDocument();
    expect(screen.getByText("ピッカー: 35.5,136.5")).toBeInTheDocument();
  });

  it("ピンを外すと、定義イベントに place-location は載らない", async () => {
    storeDummyKey();
    render(<AddPlaceForm initialPin={{ lat: 35.0, lng: 135.0 }} />);
    fireEvent.click(screen.getByRole("button", { name: "ピンを外す" }));
    expect(screen.getByText("ピッカー: ピンなし")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("場所の名前"), {
      target: { value: "旧・山田商店" },
    });
    fireEvent.click(screen.getByRole("button", { name: "場所を追加する" }));
    await waitFor(() => {
      expect(publishMock).toHaveBeenCalledTimes(1);
    });
    const published = publishMock.mock.calls[0]?.[0] as NostrEvent;
    expect(published.tags.some((tag) => tag[0] === "place-location")).toBe(false);
  });
});

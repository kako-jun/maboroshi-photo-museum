// AddPlaceForm の振る舞い（鍵の用意ゲート／検証／定義イベントの公開／
// EXIF 初期位置）を検証する。公開層（nostr/client）と地図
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

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Place } from "../data/places.ts";
import type { NostrEvent } from "../nostr/types.ts";
import { generateAndStoreSecretKey } from "../nostr/keys.ts";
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

  // スライス49のレビュー対応: 他のパネルで鍵が用意されたら、その場で
  // 判定し直してフォームが開ける（鍵同期は PostComposer と同じ作法）。
  it("他のパネルで鍵が作られると、追加フォームもその場で開ける", () => {
    render(<AddPlaceForm />);
    expect(screen.getByRole("button", { name: "新しい鍵を作る" })).toBeInTheDocument();
    act(() => {
      generateAndStoreSecretKey();
    });
    expect(screen.getByLabelText("場所の名前")).toBeInTheDocument();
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
    // 定義が持つのは名前・時代メモ・ピンだけ（面のタグは付けない）
    expect(published.tags.some((tag) => tag[0] === "place-facet")).toBe(false);
    // 場所 ID は署名済みイベントの id で、onAdded の場所と一致する
    const added = onAdded.mock.calls[0]?.[0];
    expect(added?.id).toBe(published.id);
    expect(added?.name).toBe("旧・山田商店");
    expect(added?.eraNote).toBe("1998年閉店");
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

  it("フォームに面の入力は無い（入力は名前・時代メモ・ピンだけ）", () => {
    storeDummyKey();
    render(<AddPlaceForm />);
    expect(screen.queryByText("集める面")).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/面 \d+ の名前/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "面を追加する" })).not.toBeInTheDocument();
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
    // 「ピンを外す」は脇の操作なので、大きな副ボタンではなく小さな
    // テキストリンク風ボタンで出す（スライス31）
    const removeButton = screen.getByRole("button", { name: "ピンを外す" });
    expect(removeButton).toHaveClass("post-text-button");
    expect(removeButton).not.toHaveClass("post-secondary");
    fireEvent.click(removeButton);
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

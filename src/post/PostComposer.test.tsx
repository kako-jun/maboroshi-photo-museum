import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { publishEvent } from "../nostr/client.ts";
import { hasStoredKey } from "../nostr/keys.ts";
import { uploadImage } from "../nostr/upload.ts";
import type { NostrEvent } from "../nostr/types.ts";
import PostComposer from "./PostComposer.tsx";

vi.mock("../nostr/client.ts", () => ({
  publishEvent: vi.fn(async () => {}),
  fetchTaggedEvents: vi.fn(async () => []),
}));

vi.mock("../nostr/upload.ts", () => ({
  uploadImage: vi.fn(async () => ({
    url: "https://image.nostr.build/uploaded.jpg",
    mime: "image/jpeg",
  })),
}));

const publishMock = vi.mocked(publishEvent);
const uploadMock = vi.mocked(uploadImage);

function storeDummyKey() {
  // 値はダミー（0x01..0x20 の hex）。署名の検証は keys.test.ts の責務。
  const hex = Array.from({ length: 32 }, (_, i) => (i + 1).toString(16).padStart(2, "0")).join("");
  window.localStorage.setItem("maboroshi:sk", hex);
}

describe("PostComposer", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.history.replaceState(null, "", "/post/");
    publishMock.mockClear();
    uploadMock.mockClear();
    URL.createObjectURL = vi.fn(() => "blob:preview");
    URL.revokeObjectURL = vi.fn(() => {});
  });
  afterEach(() => {
    window.localStorage.clear();
    delete (window as unknown as { nostr?: unknown }).nostr;
  });

  it("鍵が無い初回は鍵の用意フローを案内し、投稿フォームは出さない", () => {
    render(<PostComposer />);
    expect(screen.getByRole("button", { name: "新しい鍵を作る" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "nsec を取り込む" })).toBeInTheDocument();
    expect(screen.queryByLabelText("場所")).not.toBeInTheDocument();
  });

  it("「新しい鍵を作る」で鍵が保存され、投稿フォームに進む", () => {
    render(<PostComposer />);
    fireEvent.click(screen.getByRole("button", { name: "新しい鍵を作る" }));
    expect(hasStoredKey()).toBe(true);
    expect(screen.getByLabelText("場所")).toBeInTheDocument();
    expect(screen.getByLabelText("写っている面")).toBeInTheDocument();
  });

  it("場所ページから引き継いだ ?place= が初期選択になる", () => {
    storeDummyKey();
    window.history.replaceState(null, "", "/post/?place=kosaka-station");
    render(<PostComposer />);
    expect((screen.getByLabelText("場所") as HTMLSelectElement).value).toBe("kosaka-station");
    // その場所の面が選べる。
    expect(screen.getByRole("option", { name: "駅舎" })).toBeInTheDocument();
  });

  it("定義に無い ?place= は先頭の場所に落ちる", () => {
    storeDummyKey();
    window.history.replaceState(null, "", "/post/?place=no-such-place");
    render(<PostComposer />);
    expect((screen.getByLabelText("場所") as HTMLSelectElement).value).toBe("daiei-kanazawa");
  });

  it("写真を選んで投稿すると、place/face/imeta 付きイベントが publish され、場所ページへのリンクが出る", async () => {
    storeDummyKey();
    render(<PostComposer />);

    fireEvent.change(screen.getByLabelText("写っている面"), { target: { value: "north" } });
    const file = new File([new Uint8Array([1, 2, 3])], "photo.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("写真を選ぶ", { selector: "input" }), {
      target: { files: [file] },
    });
    fireEvent.change(screen.getByLabelText(/一言/), { target: { value: "閉店の年" } });
    fireEvent.click(screen.getByRole("button", { name: "投稿する" }));

    await waitFor(() => {
      expect(screen.getByRole("link", { name: /のページを見る/ })).toBeInTheDocument();
    });
    expect(screen.getByRole("link", { name: /のページを見る/ })).toHaveAttribute(
      "href",
      "/place/daiei-kanazawa/",
    );

    expect(uploadMock).toHaveBeenCalledTimes(1);
    expect(publishMock).toHaveBeenCalledTimes(1);
    const published = publishMock.mock.calls[0]?.[0] as NostrEvent;
    expect(published.kind).toBe(1);
    expect(published.tags).toContainEqual(["t", "maboroshi-photo-museum"]);
    expect(published.tags).toContainEqual(["place", "daiei-kanazawa"]);
    expect(published.tags).toContainEqual(["face", "north"]);
    expect(published.tags).toContainEqual([
      "imeta",
      "url https://image.nostr.build/uploaded.jpg",
      "m image/jpeg",
    ]);
    expect(published.content).toBe("閉店の年\nhttps://image.nostr.build/uploaded.jpg");
    expect(published.pubkey).toMatch(/^[0-9a-f]{64}$/);
    expect(published.sig).toMatch(/^[0-9a-f]{128}$/);
  });

  it("NIP-07 拡張の注入が遅れても、拡張ボタンが後から出る", async () => {
    render(<PostComposer />);
    expect(
      screen.queryByRole("button", { name: "ブラウザ拡張（NIP-07）の鍵を使う" }),
    ).not.toBeInTheDocument();

    // 拡張が遅れて注入された状態を模す。
    (window as unknown as { nostr?: unknown }).nostr = {
      getPublicKey: async () => "a".repeat(64),
      signEvent: async (event: unknown) => event,
    };

    await waitFor(
      () => {
        expect(
          screen.getByRole("button", { name: "ブラウザ拡張（NIP-07）の鍵を使う" }),
        ).toBeInTheDocument();
      },
      { timeout: 3000 },
    );
  });

  it("投稿ボタンを連続で押しても publish は1回だけ（二重送信防止）", async () => {
    storeDummyKey();
    render(<PostComposer />);

    const file = new File([new Uint8Array([1])], "photo.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("写真を選ぶ", { selector: "input" }), {
      target: { files: [file] },
    });
    const submit = screen.getByRole("button", { name: "投稿する" });
    fireEvent.click(submit);
    fireEvent.click(submit);

    await waitFor(() => {
      expect(screen.getByRole("link", { name: /のページを見る/ })).toBeInTheDocument();
    });
    expect(uploadMock).toHaveBeenCalledTimes(1);
    expect(publishMock).toHaveBeenCalledTimes(1);
  });

  it("publish に失敗したらエラーを出し、フォームは残る", async () => {
    storeDummyKey();
    publishMock.mockRejectedValueOnce(new Error("リレーに届きませんでした"));
    render(<PostComposer />);

    const file = new File([new Uint8Array([1])], "photo.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("写真を選ぶ", { selector: "input" }), {
      target: { files: [file] },
    });
    fireEvent.click(screen.getByRole("button", { name: "投稿する" }));

    await waitFor(() => {
      expect(screen.getByText("リレーに届きませんでした")).toBeInTheDocument();
    });
    expect(screen.getByLabelText("場所")).toBeInTheDocument();
  });
});

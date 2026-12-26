import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { nip19 } from "nostr-tools";
import { getPublicKey } from "nostr-tools/pure";
import { CONTENT_CHANGED_EVENT } from "../browse/content-changed.ts";
import { shortPubkey } from "../browse/parse.ts";
import { invalidateMergedPlacesShared } from "../browse/place-definitions.ts";
import { PANEL_ACTIVATED_EVENT } from "../nav/tab-shell.ts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchTaggedEvents, publishEvent } from "../nostr/client.ts";
import { generateAndStoreSecretKey, hasStoredKey, importNsec } from "../nostr/keys.ts";
import { uploadImage } from "../nostr/upload.ts";
import type { NostrEvent } from "../nostr/types.ts";
import { probeImageFile } from "./apply-face-mask.ts";
import { readPhotoExif } from "./exif.ts";
import PostComposer from "./PostComposer.tsx";
import { preprocessImage, type PreprocessOptions } from "./preprocess.ts";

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

// 前処理フックは Canvas 適用を含むため、ここでは差し替える:
// fadeRecovery 指定時は「補正済み」、faceMaskRects 指定時は「マスク済み」を
// 模した別ファイルを返す。処理そのものの正しさは revive/*.test.ts と
// post/preprocess.test.ts の責務。
vi.mock("./preprocess.ts", () => ({
  preprocessImage: vi.fn(async (file: File, options?: PreprocessOptions) => {
    if (options?.faceMaskRects !== undefined && options.faceMaskRects.length > 0) {
      return new File([await file.arrayBuffer()], "masked.jpg", { type: "image/jpeg" });
    }
    if (options?.fadeRecovery === true) {
      return new File([await file.arrayBuffer()], "recovered.jpg", { type: "image/jpeg" });
    }
    return file;
  }),
}));

// 顔検出の probe も Canvas 適用を含むため差し替える。既定は
// 「検出は使えるが顔は無い」。検出そのものの正しさは
// post/detect-faces.test.ts の責務。
vi.mock("./apply-face-mask.ts", () => ({
  probeImageFile: vi.fn(async () => ({ width: 100, height: 80, faces: [] })),
  applyFaceMaskToFile: vi.fn(async (file: File) => file),
}));

// EXIF 読み取りも差し替える。既定は「EXIF なし」。読み取りそのものの
// 正しさは post/exif.test.ts の責務。
vi.mock("./exif.ts", () => ({
  readPhotoExif: vi.fn(async () => ({ takenDate: null, gps: null })),
}));

// 動画の長さ読み取りも差し替える。既定は 12 秒。読み取りそのものの
// 正しさはブラウザのメタデータ依存のため、ここでは材料の受け渡しだけを見る。
vi.mock("./video-duration.ts", () => ({
  readVideoDurationSec: vi.fn(async () => 12),
}));

// 地図ピッカー（Leaflet）も差し替える: ボタンで固定の座標を親へ渡すだけの
// 替え玉にする。Leaflet の操作そのものは扱わない（PlaceMap と同じく、
// 座標の検証・導出の正しさは nostr/place-location と browse/place-location
// の責務）。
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

const publishMock = vi.mocked(publishEvent);
const fetchTaggedMock = vi.mocked(fetchTaggedEvents);
const uploadMock = vi.mocked(uploadImage);
const preprocessMock = vi.mocked(preprocessImage);
const probeMock = vi.mocked(probeImageFile);
const exifMock = vi.mocked(readPhotoExif);

function storeDummyKey() {
  // 値はダミー（0x01..0x20 の hex）。署名の検証は keys.test.ts の責務。
  const hex = Array.from({ length: 32 }, (_, i) => (i + 1).toString(16).padStart(2, "0")).join("");
  window.localStorage.setItem("maboroshi:sk", hex);
}

/** 顔検出（probe）の完了を待つ（状態表示が検出中の文面から内訳に切り替わるまで）。 */
async function waitForDetectionDone() {
  expect(
    await screen.findByText(/自動検出 \d+件（有効 \d+件）・手動 \d+件（有効 \d+件）/),
  ).toBeInTheDocument();
}

describe("PostComposer", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.history.replaceState(null, "", "/post/");
    publishMock.mockClear();
    fetchTaggedMock.mockReset();
    fetchTaggedMock.mockResolvedValue([]);
    uploadMock.mockClear();
    preprocessMock.mockClear();
    probeMock.mockClear();
    probeMock.mockResolvedValue({ width: 100, height: 80, faces: [] });
    exifMock.mockClear();
    exifMock.mockResolvedValue({ takenDate: null, gps: null });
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

  // スライス49のレビュー指摘（must）: 他のパネル（マイページ等）で鍵が
  // 作られ・取り込まれても、投稿パネルの keyReady はマウント時の判定の
  // まま古い状態を表示し続けていた。鍵の変更通知で読み直すことを固定する。
  it("他のパネルで鍵が作られると、投稿パネルもその場で投稿フォームに進む", () => {
    render(<PostComposer />);
    expect(screen.getByRole("button", { name: "新しい鍵を作る" })).toBeInTheDocument();
    act(() => {
      generateAndStoreSecretKey();
    });
    expect(screen.getByLabelText("場所")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "新しい鍵を作る" })).not.toBeInTheDocument();
  });

  it("他のパネルで別の nsec が取り込まれると、投稿者の表示も切り替わる", async () => {
    storeDummyKey();
    render(<PostComposer />);
    const before = await screen.findByText(/投稿者:/);
    const otherSk = new Uint8Array(Array.from({ length: 32 }, (_, i) => i + 33));
    const otherNsec = nip19.nsecEncode(otherSk);
    const otherLabel = shortPubkey(getPublicKey(otherSk));
    expect(before.textContent).not.toContain(otherLabel);
    act(() => {
      importNsec(otherNsec);
    });
    expect(await screen.findByText(new RegExp(`投稿者: ${otherLabel}`))).toBeInTheDocument();
  });

  it("「新しい鍵を作る」で鍵が保存され、投稿フォームに進む", () => {
    render(<PostComposer />);
    fireEvent.click(screen.getByRole("button", { name: "新しい鍵を作る" }));
    expect(hasStoredKey()).toBe(true);
    expect(screen.getByLabelText("場所")).toBeInTheDocument();
    // 投稿は「場所＋写真」だけ。面の選択は無い（2026-12-24 に全廃）
    expect(screen.queryByLabelText("写っている面")).not.toBeInTheDocument();
  });

  it("場所ページから引き継いだ ?place= が初期選択になる", () => {
    storeDummyKey();
    window.history.replaceState(null, "", "/post/?place=kosaka-station");
    render(<PostComposer />);
    expect((screen.getByLabelText("場所") as HTMLSelectElement).value).toBe("kosaka-station");
  });

  it("定義に無い ?place= は先頭の場所に落ちる", () => {
    storeDummyKey();
    window.history.replaceState(null, "", "/post/?place=no-such-place");
    render(<PostComposer />);
    expect((screen.getByLabelText("場所") as HTMLSelectElement).value).toBe("daiei-kanazawa");
  });

  it("イベントIDの ?place= は統合一覧の取得まで保たれ、引けなければ先頭の場所に落ちる", async () => {
    storeDummyKey();
    window.history.replaceState(null, "", `/post/?place=${"f".repeat(64)}`);
    render(<PostComposer />);
    const select = screen.getByLabelText("場所") as HTMLSelectElement;
    // 取得が終わるまでは、指定されたイベントIDが選択されたままになる
    expect(select.value).toBe("f".repeat(64));
    // 取得（モックは空）で実在しないと分かれば、先頭の場所に落ちる
    await waitFor(() => {
      expect(select.value).toBe("daiei-kanazawa");
    });
  });

  it("「場所を追加する」を選ぶと登録フォームが開き、登録した場所が選択されて投稿に戻る", async () => {
    storeDummyKey();
    render(<PostComposer />);
    fireEvent.change(screen.getByLabelText("場所"), {
      target: { value: "__add_place__" },
    });
    // 登録フォームがその場で開く（場所の選択はまだ変わらない）
    const nameInput = await screen.findByLabelText("場所の名前");
    expect((screen.getByLabelText("場所") as HTMLSelectElement).value).toBe("daiei-kanazawa");
    fireEvent.change(nameInput, { target: { value: "旧・山田商店" } });
    fireEvent.click(screen.getByRole("button", { name: "場所を追加する" }));

    await waitFor(() => {
      expect(publishMock).toHaveBeenCalledTimes(1);
    });
    const published = publishMock.mock.calls[0]?.[0] as NostrEvent;
    expect(published.tags).toContainEqual(["place-name", "旧・山田商店"]);
    // 登録した場所が選択された状態で投稿フォームに戻る（フォームは閉じる）
    await waitFor(() => {
      expect((screen.getByLabelText("場所") as HTMLSelectElement).value).toBe(published.id);
    });
    expect(screen.queryByLabelText("場所の名前")).not.toBeInTheDocument();
    // 戻った投稿フォームにも面の選択は無い
    expect(screen.queryByLabelText("写っている面")).not.toBeInTheDocument();
  });

  it("写真を選んで投稿すると、place/imeta 付きイベントが publish され、場所ページへのリンクが出る", async () => {
    storeDummyKey();
    render(<PostComposer />);

    const file = new File([new Uint8Array([1, 2, 3])], "photo.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("写真を選ぶ", { selector: "input" }), {
      target: { files: [file] },
    });
    fireEvent.change(screen.getByLabelText(/一言/), { target: { value: "閉店の年" } });
    await waitForDetectionDone();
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
    // 写真ごとの属性タグ（face など）は付けない
    expect(published.tags.some((tag) => tag[0] === "face")).toBe(false);
    expect(published.tags).toContainEqual([
      "imeta",
      "url https://image.nostr.build/uploaded.jpg",
      "m image/jpeg",
    ]);
    expect(published.content).toBe("閉店の年\nhttps://image.nostr.build/uploaded.jpg");
    expect(published.pubkey).toMatch(/^[0-9a-f]{64}$/);
    expect(published.sig).toMatch(/^[0-9a-f]{128}$/);
  });

  it("写真を選ぶと退色復活トグル（既定 ON）と補正後プレビュー、区別の説明が出る", async () => {
    storeDummyKey();
    render(<PostComposer />);

    const file = new File([new Uint8Array([1])], "photo.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("写真を選ぶ", { selector: "input" }), {
      target: { files: [file] },
    });

    const toggle = screen.getByLabelText("写真 1 の退色復活") as HTMLInputElement;
    expect(toggle.checked).toBe(true);
    expect(screen.getByText(/AI が新しい色を足すものではありません/)).toBeInTheDocument();
    expect(screen.getByAltText("選択した写真 1（補正前）")).toBeInTheDocument();
    expect(await screen.findByAltText("選択した写真 1（退色復活の補正後）")).toBeInTheDocument();
  });

  it("退色復活 ON（既定）のまま投稿すると、補正済みファイルがアップロードされる", async () => {
    storeDummyKey();
    render(<PostComposer />);

    const file = new File([new Uint8Array([1])], "photo.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText("写真を選ぶ", { selector: "input" }), {
      target: { files: [file] },
    });
    await waitForDetectionDone();
    fireEvent.click(screen.getByRole("button", { name: "投稿する" }));

    await waitFor(() => {
      expect(screen.getByRole("link", { name: /のページを見る/ })).toBeInTheDocument();
    });
    expect(uploadMock).toHaveBeenCalledTimes(1);
    const uploaded = uploadMock.mock.calls[0]?.[0] as File;
    expect(uploaded).not.toBe(file);
    expect(uploaded.name).toBe("recovered.jpg");
    expect(uploaded.type).toBe("image/jpeg");
  });

  it("退色復活を OFF にすると補正後プレビューが消え、元のファイルがアップロードされる", async () => {
    storeDummyKey();
    render(<PostComposer />);

    const file = new File([new Uint8Array([1])], "photo.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText("写真を選ぶ", { selector: "input" }), {
      target: { files: [file] },
    });
    expect(await screen.findByAltText("選択した写真 1（退色復活の補正後）")).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("写真 1 の退色復活"));
    expect(screen.queryByAltText("選択した写真 1（退色復活の補正後）")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "投稿する" }));
    await waitFor(() => {
      expect(screen.getByRole("link", { name: /のページを見る/ })).toBeInTheDocument();
    });
    expect(uploadMock).toHaveBeenCalledTimes(1);
    expect(uploadMock.mock.calls[0]?.[0]).toBe(file);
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
    await waitForDetectionDone();
    const submit = screen.getByRole("button", { name: "投稿する" });
    fireEvent.click(submit);
    fireEvent.click(submit);

    await waitFor(() => {
      expect(screen.getByRole("link", { name: /のページを見る/ })).toBeInTheDocument();
    });
    expect(uploadMock).toHaveBeenCalledTimes(1);
    expect(publishMock).toHaveBeenCalledTimes(1);
  });

  it("補正後プレビューの生成中はプレースホルダが出て、補正後の画像はまだ出ない", async () => {
    storeDummyKey();
    // 生成が終わらない状態を模す。
    preprocessMock.mockImplementationOnce(() => new Promise<File>(() => {}));
    render(<PostComposer />);

    const file = new File([new Uint8Array([1])], "photo.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("写真を選ぶ", { selector: "input" }), {
      target: { files: [file] },
    });

    expect(await screen.findByText("補正後を生成中…")).toBeInTheDocument();
    expect(screen.queryByAltText("選択した写真 1（退色復活の補正後）")).not.toBeInTheDocument();
  });

  it("補正後プレビューの生成に失敗したら、控えめな失敗表示が出る", async () => {
    storeDummyKey();
    preprocessMock.mockRejectedValueOnce(new Error("デコード失敗"));
    render(<PostComposer />);

    const file = new File([new Uint8Array([1])], "photo.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("写真を選ぶ", { selector: "input" }), {
      target: { files: [file] },
    });

    expect(await screen.findByText("補正後プレビューを作れませんでした")).toBeInTheDocument();
    expect(screen.queryByAltText("選択した写真 1（退色復活の補正後）")).not.toBeInTheDocument();
  });

  it("補正後プレビューの生成は、生成中の写真に対して二重に走らない", async () => {
    storeDummyKey();
    // プレビュー URL を写真ごとに一意にする（既定のモックは全て同じ URL）。
    let urlCount = 0;
    (URL.createObjectURL as ReturnType<typeof vi.fn>).mockImplementation(
      () => `blob:preview-${(urlCount += 1)}`,
    );
    let calls = 0;
    const resolvers: Array<(f: File) => void> = [];
    preprocessMock.mockImplementation(() => {
      calls += 1;
      return new Promise<File>((resolve) => {
        resolvers.push(resolve);
      });
    });
    try {
      render(<PostComposer />);
      const input = screen.getByLabelText("写真を選ぶ", { selector: "input" });
      const file1 = new File([new Uint8Array([1])], "a.jpg", { type: "image/jpeg" });
      const file2 = new File([new Uint8Array([2])], "b.jpg", { type: "image/jpeg" });
      fireEvent.change(input, { target: { files: [file1] } });
      // 1枚目の生成が終わらないうちに2枚目を足す。photos が変わって effect が
      // 回り直しても、生成中の1枚目はガードで二重に走らない（2回で止まる）。
      fireEvent.change(input, { target: { files: [file2] } });
      expect(calls).toBe(2);

      for (const resolve of resolvers) {
        resolve(new File([new Uint8Array([9])], "recovered.jpg", { type: "image/jpeg" }));
      }
      expect(await screen.findByAltText("選択した写真 1（退色復活の補正後）")).toBeInTheDocument();
      expect(await screen.findByAltText("選択した写真 2（退色復活の補正後）")).toBeInTheDocument();
    } finally {
      // モック工場の既定実装に戻す（後続テストへの影響防止）。
      preprocessMock.mockImplementation(async (file: File, options?: PreprocessOptions) => {
        if (options?.faceMaskRects !== undefined && options.faceMaskRects.length > 0) {
          return new File([await file.arrayBuffer()], "masked.jpg", { type: "image/jpeg" });
        }
        if (options?.fadeRecovery === true) {
          return new File([await file.arrayBuffer()], "recovered.jpg", { type: "image/jpeg" });
        }
        return file;
      });
    }
  });

  it("検出された顔は枠と状態表示（検出数）が出て、最初はマスク有効", async () => {
    storeDummyKey();
    probeMock.mockResolvedValue({
      width: 100,
      height: 80,
      faces: [{ x: 10, y: 8, width: 20, height: 25 }],
    });
    render(<PostComposer />);

    const file = new File([new Uint8Array([1])], "photo.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("写真を選ぶ", { selector: "input" }), {
      target: { files: [file] },
    });

    expect(await screen.findByText(/自動検出 1件（有効 1件）・手動 0件（有効 0件）/)).toBeInTheDocument();
    expect(screen.getByText(/顔マスク: 有効（1件をマスク）/)).toBeInTheDocument();
    expect(screen.getByLabelText("写真 1 の顔マスク")).toBeChecked();
    expect(screen.getByLabelText("自動検出の顔 1 のマスク")).toBeChecked();
    expect(
      screen.getByRole("button", { name: "自動検出の顔 1 のマスクを外す" }),
    ).toBeInTheDocument();
  });

  it("投稿すると検出された顔の矩形でマスクが焼き込まれてアップロードされる", async () => {
    storeDummyKey();
    const rect = { x: 10, y: 8, width: 20, height: 25 };
    probeMock.mockResolvedValue({ width: 100, height: 80, faces: [rect] });
    render(<PostComposer />);

    const file = new File([new Uint8Array([1])], "photo.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("写真を選ぶ", { selector: "input" }), {
      target: { files: [file] },
    });
    expect(await screen.findByText(/自動検出 1件（有効 1件）・手動 0件（有効 0件）/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "投稿する" }));
    await waitFor(() => {
      expect(screen.getByRole("link", { name: /のページを見る/ })).toBeInTheDocument();
    });

    // 投稿経路で前処理フックに有効な矩形が必ず渡り、マスク済みが送られる。
    const maskCall = preprocessMock.mock.calls.find(
      ([, options]) => options?.faceMaskRects !== undefined && options.faceMaskRects.length > 0,
    );
    expect(maskCall).toBeDefined();
    expect(maskCall?.[1]?.faceMaskRects).toEqual([rect]);
    expect(uploadMock).toHaveBeenCalledTimes(1);
    expect((uploadMock.mock.calls[0]?.[0] as File).name).toBe("masked.jpg");
  });

  it("検出された顔のマスクを外すと、その写真はマスク無しでアップロードされる", async () => {
    storeDummyKey();
    probeMock.mockResolvedValue({
      width: 100,
      height: 80,
      faces: [{ x: 10, y: 8, width: 20, height: 25 }],
    });
    render(<PostComposer />);

    const file = new File([new Uint8Array([1])], "photo.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("写真を選ぶ", { selector: "input" }), {
      target: { files: [file] },
    });
    expect(await screen.findByText(/自動検出 1件（有効 1件）・手動 0件（有効 0件）/)).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("自動検出の顔 1 のマスク"));
    expect(screen.getByText(/顔マスク: 有効（0件をマスク）/)).toBeInTheDocument();
    // 内訳も「有効 0件」と出て、検出件数だけを見て効いているとは読めない。
    expect(
      screen.getByText(/自動検出 1件（有効 0件）・手動 0件（有効 0件）/),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "投稿する" }));
    await waitFor(() => {
      expect(screen.getByRole("link", { name: /のページを見る/ })).toBeInTheDocument();
    });
    expect(
      preprocessMock.mock.calls.some(
        ([, options]) => options?.faceMaskRects !== undefined && options.faceMaskRects.length > 0,
      ),
    ).toBe(false);
    // 退色復活は効いたまま（補正済みが送られる）。
    expect((uploadMock.mock.calls[0]?.[0] as File).name).toBe("recovered.jpg");
  });

  it("顔マスクのマスタを OFF にすると、枠があってもマスク無しでアップロードされる", async () => {
    storeDummyKey();
    probeMock.mockResolvedValue({
      width: 100,
      height: 80,
      faces: [{ x: 10, y: 8, width: 20, height: 25 }],
    });
    render(<PostComposer />);

    const file = new File([new Uint8Array([1])], "photo.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("写真を選ぶ", { selector: "input" }), {
      target: { files: [file] },
    });
    expect(await screen.findByText(/自動検出 1件（有効 1件）・手動 0件（有効 0件）/)).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("写真 1 の顔マスク"));
    expect(screen.getByText(/顔マスク: 無効/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "投稿する" }));
    await waitFor(() => {
      expect(screen.getByRole("link", { name: /のページを見る/ })).toBeInTheDocument();
    });
    expect(
      preprocessMock.mock.calls.some(
        ([, options]) => options?.faceMaskRects !== undefined && options.faceMaskRects.length > 0,
      ),
    ).toBe(false);
    expect((uploadMock.mock.calls[0]?.[0] as File).name).toBe("recovered.jpg");
  });

  /** マスク確認用プレビューの表示矩形を固定する（happy-dom は実寸を持たない）。 */
  function stubStageRect(img: HTMLElement) {
    img.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        width: 200,
        height: 160,
        right: 200,
        bottom: 160,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
  }

  it("自動検出が使えない環境ではその旨が出て、タップで手動の枠を足して消せる", async () => {
    storeDummyKey();
    probeMock.mockResolvedValue({ width: 100, height: 80, faces: null });
    render(<PostComposer />);

    const file = new File([new Uint8Array([1])], "photo.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("写真を選ぶ", { selector: "input" }), {
      target: { files: [file] },
    });

    expect(
      await screen.findByText(/自動検出はこのブラウザで使えません/),
    ).toBeInTheDocument();

    const stage = screen.getByAltText("選択した写真 1（顔マスクの確認）");
    stubStageRect(stage);
    // 中心（割合 0.5, 0.5）をタップ → 100x80 の画像で 22x28 の枠が中心に足される。
    fireEvent.click(stage, { clientX: 100, clientY: 80 });

    expect(await screen.findByText(/手動 1件/)).toBeInTheDocument();
    expect(screen.getByLabelText("手動のマスク 1 のマスク")).toBeChecked();

    fireEvent.click(screen.getByRole("button", { name: "手動のマスク 1 を削除" }));
    expect(screen.queryByLabelText("手動のマスク 1 のマスク")).not.toBeInTheDocument();
    expect(screen.getByText(/手動 0件/)).toBeInTheDocument();
  });

  it("手動で足した枠も投稿時に焼き込まれる", async () => {
    storeDummyKey();
    probeMock.mockResolvedValue({ width: 100, height: 80, faces: null });
    render(<PostComposer />);

    const file = new File([new Uint8Array([1])], "photo.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("写真を選ぶ", { selector: "input" }), {
      target: { files: [file] },
    });
    expect(
      await screen.findByText(/自動検出はこのブラウザで使えません/),
    ).toBeInTheDocument();

    const stage = screen.getByAltText("選択した写真 1（顔マスクの確認）");
    stubStageRect(stage);
    fireEvent.click(stage, { clientX: 100, clientY: 80 });
    expect(await screen.findByText(/手動 1件/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "投稿する" }));
    await waitFor(() => {
      expect(screen.getByRole("link", { name: /のページを見る/ })).toBeInTheDocument();
    });
    const maskCall = preprocessMock.mock.calls.find(
      ([, options]) => options?.faceMaskRects !== undefined && options.faceMaskRects.length > 0,
    );
    expect(maskCall?.[1]?.faceMaskRects).toEqual([{ x: 39, y: 26, width: 22, height: 28 }]);
    expect((uploadMock.mock.calls[0]?.[0] as File).name).toBe("masked.jpg");
  });

  it("顔の検出が終わっていない間は投稿できず、終われば投稿できる", async () => {
    storeDummyKey();
    // probe が終わらない状態を模す（解決はテスト側で制御する）。
    let resolveProbe: ((probe: { width: number; height: number; faces: [] }) => void) | undefined;
    probeMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveProbe = resolve;
        }),
    );
    render(<PostComposer />);

    const file = new File([new Uint8Array([1])], "photo.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("写真を選ぶ", { selector: "input" }), {
      target: { files: [file] },
    });

    // 検出中はその旨と投稿できない案内が出て、ボタンは無効。
    expect(await screen.findByText(/顔を検出しています…/)).toBeInTheDocument();
    expect(screen.getByText("顔の検出が終わるまで投稿できません。")).toBeInTheDocument();
    const submit = screen.getByRole("button", { name: "投稿する" });
    expect(submit).toBeDisabled();
    // 無効なボタンを押しても投稿処理は進まない。
    fireEvent.click(submit);
    expect(uploadMock).not.toHaveBeenCalled();
    expect(publishMock).not.toHaveBeenCalled();

    // 検出が終われば案内が消えてボタンが有効になり、投稿できる。
    resolveProbe?.({ width: 100, height: 80, faces: [] });
    await waitForDetectionDone();
    expect(screen.queryByText("顔の検出が終わるまで投稿できません。")).not.toBeInTheDocument();
    expect(submit).not.toBeDisabled();
    fireEvent.click(submit);
    await waitFor(() => {
      expect(screen.getByRole("link", { name: /のページを見る/ })).toBeInTheDocument();
    });
    expect(publishMock).toHaveBeenCalledTimes(1);
  });

  it("顔検出（probe）が失敗しても、手動追加の案内が出て投稿ボタンは有効で投稿が完了する", async () => {
    storeDummyKey();
    probeMock.mockRejectedValueOnce(new Error("検出に失敗"));
    render(<PostComposer />);

    const file = new File([new Uint8Array([1])], "photo.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("写真を選ぶ", { selector: "input" }), {
      target: { files: [file] },
    });

    // detectState が failed になり、検出失敗と手動でマスクを足せる旨の案内が出る。
    expect(await screen.findByText(/顔の検出に失敗しました/)).toBeInTheDocument();
    expect(screen.getByText(/手動でマスクを足せます/)).toBeInTheDocument();
    expect(screen.queryByText("顔の検出が終わるまで投稿できません。")).not.toBeInTheDocument();

    // 検出失敗では投稿は止まらず、ボタンは有効なまま投稿が完了する。
    const submit = screen.getByRole("button", { name: "投稿する" });
    expect(submit).not.toBeDisabled();
    fireEvent.click(submit);
    await waitFor(() => {
      expect(screen.getByRole("link", { name: /のページを見る/ })).toBeInTheDocument();
    });
    expect(uploadMock).toHaveBeenCalledTimes(1);
    expect(publishMock).toHaveBeenCalledTimes(1);
  });

  it("EXIF に日付があれば年だけを撮影年の初期値として採用され、投稿すると imeta の taken に年だけ載る", async () => {
    storeDummyKey();
    exifMock.mockResolvedValue({ takenDate: "1995-05-01", gps: null });
    render(<PostComposer />);

    const file = new File([new Uint8Array([1])], "photo.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("写真を選ぶ", { selector: "input" }), {
      target: { files: [file] },
    });

    const dateInput = screen.getByLabelText("写真 1 の撮影年") as HTMLInputElement;
    await waitFor(() => {
      expect(dateInput.value).toBe("1995");
    });
    expect(screen.getByText("EXIF の年を使っています。")).toBeInTheDocument();

    await waitForDetectionDone();
    fireEvent.click(screen.getByRole("button", { name: "投稿する" }));
    await waitFor(() => {
      expect(screen.getByRole("link", { name: /のページを見る/ })).toBeInTheDocument();
    });
    const published = publishMock.mock.calls[0]?.[0] as NostrEvent;
    expect(published.tags).toContainEqual([
      "imeta",
      "url https://image.nostr.build/uploaded.jpg",
      "m image/jpeg",
      "taken 1995",
    ]);
  });

  it("撮影年を手入力すると、その年で投稿される（EXIF が無くても付けられる）", async () => {
    storeDummyKey();
    render(<PostComposer />);

    const file = new File([new Uint8Array([1])], "photo.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("写真を選ぶ", { selector: "input" }), {
      target: { files: [file] },
    });

    const dateInput = screen.getByLabelText("写真 1 の撮影年") as HTMLInputElement;
    expect(dateInput.value).toBe("");
    fireEvent.change(dateInput, { target: { value: "1998" } });
    expect(dateInput.value).toBe("1998");

    await waitForDetectionDone();
    fireEvent.click(screen.getByRole("button", { name: "投稿する" }));
    await waitFor(() => {
      expect(screen.getByRole("link", { name: /のページを見る/ })).toBeInTheDocument();
    });
    const published = publishMock.mock.calls[0]?.[0] as NostrEvent;
    expect(published.tags).toContainEqual([
      "imeta",
      "url https://image.nostr.build/uploaded.jpg",
      "m image/jpeg",
      "taken 1998",
    ]);
  });

  it("撮影年を空にすると taken は付かない（必須ではない）", async () => {
    storeDummyKey();
    exifMock.mockResolvedValue({ takenDate: "1995-05-01", gps: null });
    render(<PostComposer />);

    const file = new File([new Uint8Array([1])], "photo.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("写真を選ぶ", { selector: "input" }), {
      target: { files: [file] },
    });

    const dateInput = screen.getByLabelText("写真 1 の撮影年") as HTMLInputElement;
    await waitFor(() => {
      expect(dateInput.value).toBe("1995");
    });
    fireEvent.change(dateInput, { target: { value: "" } });
    expect(dateInput.value).toBe("");

    await waitForDetectionDone();
    fireEvent.click(screen.getByRole("button", { name: "投稿する" }));
    await waitFor(() => {
      expect(screen.getByRole("link", { name: /のページを見る/ })).toBeInTheDocument();
    });
    const published = publishMock.mock.calls[0]?.[0] as NostrEvent;
    expect(published.tags).toContainEqual([
      "imeta",
      "url https://image.nostr.build/uploaded.jpg",
      "m image/jpeg",
    ]);
  });

  it("撮影年が4桁でない入力だと注意が出て、投稿は撮影年なしでそのまま進む", async () => {
    storeDummyKey();
    render(<PostComposer />);

    const file = new File([new Uint8Array([1])], "photo.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("写真を選ぶ", { selector: "input" }), {
      target: { files: [file] },
    });

    const dateInput = screen.getByLabelText("写真 1 の撮影年") as HTMLInputElement;
    expect(screen.queryByText(/年は4桁で入力してください/)).not.toBeInTheDocument();
    fireEvent.change(dateInput, { target: { value: "199" } });
    expect(screen.getByText(/年は4桁で入力してください/)).toBeInTheDocument();

    // 注意が出ても投稿自体は止まらず、taken 無しで投稿される。
    await waitForDetectionDone();
    fireEvent.click(screen.getByRole("button", { name: "投稿する" }));
    await waitFor(() => {
      expect(screen.getByRole("link", { name: /のページを見る/ })).toBeInTheDocument();
    });
    const published = publishMock.mock.calls[0]?.[0] as NostrEvent;
    expect(published.tags).toContainEqual([
      "imeta",
      "url https://image.nostr.build/uploaded.jpg",
      "m image/jpeg",
    ]);
  });

  it("EXIF の到着前に手入力したら上書きされず、ボタンで EXIF の年に切り替えられる", async () => {
    storeDummyKey();
    let resolveExif: ((exif: { takenDate: string | null; gps: null }) => void) | undefined;
    exifMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveExif = resolve;
        }),
    );
    render(<PostComposer />);

    const file = new File([new Uint8Array([1])], "photo.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("写真を選ぶ", { selector: "input" }), {
      target: { files: [file] },
    });

    const dateInput = screen.getByLabelText("写真 1 の撮影年") as HTMLInputElement;
    fireEvent.change(dateInput, { target: { value: "2000" } });
    expect(dateInput.value).toBe("2000");

    // EXIF が遅れて届いても、手入力した年は上書きされない。
    resolveExif?.({ takenDate: "1995-05-01", gps: null });
    const useExif = await screen.findByRole("button", {
      name: "EXIF の年（1995年）を使う",
    });
    expect(dateInput.value).toBe("2000");

    fireEvent.click(useExif);
    expect(dateInput.value).toBe("1995");
    expect(screen.getByText("EXIF の年を使っています。")).toBeInTheDocument();
  });

  it("生成（AI）を選ぶと、前処理なしでそのまま送られ、印付きで公開される", async () => {
    storeDummyKey();
    render(<PostComposer />);

    fireEvent.click(screen.getByRole("button", { name: "生成（AI）" }));
    expect(
      screen.getByText(/AIで生成した画像・動画は、場所のページで写真とは分け/),
    ).toBeInTheDocument();

    const file = new File([new Uint8Array([1])], "gen.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText("画像・動画を選ぶ", { selector: "input" }), {
      target: { files: [file] },
    });

    fireEvent.click(screen.getByRole("button", { name: "投稿する" }));
    await waitFor(() => {
      expect(screen.getByRole("link", { name: /のページを見る/ })).toBeInTheDocument();
    });
    // 写真向けの前処理・検出・EXIF は生成物には一切かからない
    expect(preprocessMock).not.toHaveBeenCalled();
    expect(probeMock).not.toHaveBeenCalled();
    expect(exifMock).not.toHaveBeenCalled();
    // アップロードは元のファイルのまま
    expect(uploadMock).toHaveBeenCalledWith(file);
    const published = publishMock.mock.calls[0]?.[0] as NostrEvent;
    expect(published.tags).toContainEqual(["generated", "ai"]);
    // 生成物には撮影年（taken）もピン（place-location）も付かない
    const imeta = published.tags.find((tag) => tag[0] === "imeta");
    expect(imeta?.some((part) => part.startsWith("taken "))).toBe(false);
    expect(published.tags.some((tag) => tag[0] === "place-location")).toBe(false);
  });

  it("生成の動画は imeta に duration が載り、MIME はアップロード結果を使う", async () => {
    storeDummyKey();
    uploadMock.mockResolvedValueOnce({
      url: "https://image.nostr.build/movie.mp4",
      mime: "video/mp4",
    });
    render(<PostComposer />);

    fireEvent.click(screen.getByRole("button", { name: "生成（AI）" }));
    const file = new File([new Uint8Array([1])], "movie.mp4", { type: "video/mp4" });
    fireEvent.change(screen.getByLabelText("画像・動画を選ぶ", { selector: "input" }), {
      target: { files: [file] },
    });

    fireEvent.click(screen.getByRole("button", { name: "投稿する" }));
    await waitFor(() => {
      expect(screen.getByRole("link", { name: /のページを見る/ })).toBeInTheDocument();
    });
    const published = publishMock.mock.calls[0]?.[0] as NostrEvent;
    expect(published.tags).toContainEqual(["generated", "ai"]);
    expect(published.tags).toContainEqual([
      "imeta",
      "url https://image.nostr.build/movie.mp4",
      "m video/mp4",
      "duration 12",
    ]);
  });

  it("publish に失敗したらエラーを出し、フォームは残る", async () => {
    storeDummyKey();
    publishMock.mockRejectedValueOnce(new Error("リレーに届きませんでした"));
    render(<PostComposer />);

    const file = new File([new Uint8Array([1])], "photo.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("写真を選ぶ", { selector: "input" }), {
      target: { files: [file] },
    });
    await waitForDetectionDone();
    fireEvent.click(screen.getByRole("button", { name: "投稿する" }));

    await waitFor(() => {
      expect(screen.getByText("リレーに届きませんでした")).toBeInTheDocument();
    });
    expect(screen.getByLabelText("場所")).toBeInTheDocument();
  });

  describe("場所のピン（スライス16）", () => {
    /** 座標の無い場所（犀川プール）を選ぶ。 */
    function selectPool() {
      fireEvent.change(screen.getByLabelText("場所"), { target: { value: "saigawa-pool" } });
    }

    function addPhoto() {
      const file = new File([new Uint8Array([1])], "photo.jpg", { type: "image/jpeg" });
      fireEvent.change(screen.getByLabelText("写真を選ぶ", { selector: "input" }), {
        target: { files: [file] },
      });
    }

    async function submitAndGetPublished(): Promise<NostrEvent> {
      await waitForDetectionDone();
      fireEvent.click(screen.getByRole("button", { name: "投稿する" }));
      await waitFor(() => {
        expect(screen.getByRole("link", { name: /のページを見る/ })).toBeInTheDocument();
      });
      expect(publishMock).toHaveBeenCalledTimes(1);
      return publishMock.mock.calls[0]?.[0] as NostrEvent;
    }

    it("定義に座標のある場所（ダイエー跡）ではピン設定の欄が出ない", async () => {
      storeDummyKey();
      exifMock.mockResolvedValue({ takenDate: null, gps: { lat: 36.55, lng: 136.65 } });
      render(<PostComposer />);
      addPhoto();
      // EXIF GPS があっても、既にピンがある場所では候補を提示しない。
      await waitForDetectionDone();
      expect(screen.queryByText("場所のピン（任意）")).not.toBeInTheDocument();
      expect(screen.queryByText(/写真の位置情報から候補があります/)).not.toBeInTheDocument();
      const published = await submitAndGetPublished();
      expect(published.tags.some((tag) => tag[0] === "place-location")).toBe(false);
    });

    it("座標の無い場所では、導出の確認が終わるとピン設定の欄が出る", async () => {
      storeDummyKey();
      render(<PostComposer />);
      selectPool();
      expect(await screen.findByText("場所のピン（任意）")).toBeInTheDocument();
      expect(screen.getByText(/にはまだピンがありません/)).toBeInTheDocument();
      expect(screen.getByText("ピッカー: ピンなし")).toBeInTheDocument();
    });

    it("導出の取得に失敗しても「ピンなし」としてピン設定の欄が出る", async () => {
      storeDummyKey();
      fetchTaggedMock.mockRejectedValue(new Error("リレーに接続できない"));
      render(<PostComposer />);
      selectPool();
      expect(await screen.findByText("場所のピン（任意）")).toBeInTheDocument();
      expect(screen.getByText(/にはまだピンがありません/)).toBeInTheDocument();
      expect(screen.getByText("ピッカー: ピンなし")).toBeInTheDocument();
    });

    it("投稿から導出されたピンが既にある場所では欄が出ない", async () => {
      storeDummyKey();
      fetchTaggedMock.mockResolvedValue([
        {
          id: "e".repeat(64),
          pubkey: "0".repeat(64),
          created_at: 1000,
          kind: 1,
          tags: [
            ["t", "maboroshi-photo-museum"],
            ["place", "saigawa-pool"],
            ["place-location", "36.55,136.65"],
          ],
          content: "https://example.com/pool.jpg",
          sig: "s".repeat(128),
        },
      ]);
      render(<PostComposer />);
      selectPool();
      await waitFor(() => {
        expect(fetchTaggedMock).toHaveBeenCalled();
      });
      // 導出の確認が終わっても欄は出ない（少し待ってから確認する）。
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(screen.queryByText("場所のピン（任意）")).not.toBeInTheDocument();
    });

    it("ピンを置かなければ place-location タグは付かない（今回は設定しない）", async () => {
      storeDummyKey();
      render(<PostComposer />);
      selectPool();
      expect(await screen.findByText("場所のピン（任意）")).toBeInTheDocument();
      addPhoto();
      const published = await submitAndGetPublished();
      expect(published.tags).toContainEqual(["place", "saigawa-pool"]);
      expect(published.tags.some((tag) => tag[0] === "place-location")).toBe(false);
    });

    it("ピッカーで置いたピンが place-location タグとして投稿に付く", async () => {
      storeDummyKey();
      render(<PostComposer />);
      selectPool();
      expect(await screen.findByText("場所のピン（任意）")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "ピッカーでピンを置く" }));
      expect(screen.getByText("ピッカー: 35.5,136.5")).toBeInTheDocument();
      expect(screen.getByText(/ピン（緯度,経度）: 35.5,136.5/)).toBeInTheDocument();
      addPhoto();
      const published = await submitAndGetPublished();
      expect(published.tags).toContainEqual(["place-location", "35.5,136.5"]);
    });

    it("ピンを外すと place-location タグは付かない", async () => {
      storeDummyKey();
      render(<PostComposer />);
      selectPool();
      expect(await screen.findByText("場所のピン（任意）")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "ピッカーでピンを置く" }));
      // 「ピンを外す」は脇の操作なので、大きな副ボタンではなく小さな
      // テキストリンク風ボタンで出す（スライス31）
      const removeButton = screen.getByRole("button", { name: "ピンを外す" });
      expect(removeButton).toHaveClass("post-text-button");
      expect(removeButton).not.toHaveClass("post-secondary");
      fireEvent.click(removeButton);
      expect(screen.getByText("ピッカー: ピンなし")).toBeInTheDocument();
      addPhoto();
      const published = await submitAndGetPublished();
      expect(published.tags.some((tag) => tag[0] === "place-location")).toBe(false);
    });

    it("EXIF GPS の候補を採用すると、その座標が place-location タグとして付く", async () => {
      storeDummyKey();
      exifMock.mockResolvedValue({ takenDate: null, gps: { lat: 36.55, lng: 136.65 } });
      render(<PostComposer />);
      selectPool();
      expect(await screen.findByText("場所のピン（任意）")).toBeInTheDocument();
      addPhoto();
      expect(await screen.findByText(/写真の位置情報から候補があります/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "この座標をピンにする" }));
      expect(screen.getByText("ピッカー: 36.55,136.65")).toBeInTheDocument();
      expect(screen.getByText(/写真の位置情報の候補をピンにしています/)).toBeInTheDocument();
      const published = await submitAndGetPublished();
      expect(published.tags).toContainEqual(["place-location", "36.55,136.65"]);
    });

    it("ピンを設定して投稿すると、続けての投稿では欄が出なくなる", async () => {
      storeDummyKey();
      render(<PostComposer />);
      selectPool();
      expect(await screen.findByText("場所のピン（任意）")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "ピッカーでピンを置く" }));
      addPhoto();
      await submitAndGetPublished();
      fireEvent.click(screen.getByRole("button", { name: "続けて投稿する" }));
      // 自分の投稿でピンが立ったので、同じ場所ではもう欄が出ない。
      expect(screen.queryByText("場所のピン（任意）")).not.toBeInTheDocument();
    });
  });

  // スライス49の再レビュー対応（should）: 他のパネル（場所・地図）で場所を
  // 追加しても、投稿パネルの選択肢はマウント時の一覧のままだった。
  // 表示時の再取得（browse/content-changed.ts）の配線と、読み直しが
  // 一覧だけを差し替えること（選択中・一言・追加フォームは保持）を固定する。
  describe("場所一覧の表示時再取得", () => {
    const ADDED_PLACE_EVENT: NostrEvent = {
      id: "a".repeat(64),
      pubkey: "0".repeat(64),
      created_at: 2000,
      kind: 1,
      tags: [
        ["t", "maboroshi-photo-museum"],
        ["place-name", "検証・新食堂"],
        ["place-era", "1990年閉店"],
      ],
      content: "",
      sig: "s".repeat(128),
    };
    const ADDED_PLACE_ID = "a".repeat(64);

    beforeEach(() => {
      // 統合一覧の共有取得はモジュールに残るため、この塊では毎回
      // まっさらにしてから始める（前のテストの取得結果を持ち込まない）。
      invalidateMergedPlacesShared();
    });

    function renderInPanel(ariaHidden: boolean) {
      const utils = render(
        <section data-tab-panel data-path="/post/" aria-hidden={ariaHidden}>
          <PostComposer />
        </section>,
      );
      const select = utils.container.querySelector("#post-place") as HTMLSelectElement;
      const panel = utils.container.querySelector(
        '[data-tab-panel][data-path="/post/"]',
      ) as HTMLElement;
      return { ...utils, select, panel };
    }

    function addedOption(select: HTMLSelectElement) {
      return select.querySelector(`option[value="${ADDED_PLACE_ID}"]`);
    }

    it("他のパネルで場所が追加されたら、次に投稿パネルが表示されたときに選択肢へ出る（選択中と一言は保持）", async () => {
      storeDummyKey();
      fetchTaggedMock.mockResolvedValue([]);
      const { container, select, panel } = renderInPanel(true);
      await waitFor(() => {
        expect(fetchTaggedMock).toHaveBeenCalled();
      });
      expect(addedOption(select)).toBeNull();
      fireEvent.change(select, { target: { value: "saigawa-pool" } });
      expect(select.value).toBe("saigawa-pool");
      const caption = container.querySelector("#post-caption") as HTMLTextAreaElement;
      fireEvent.change(caption, { target: { value: "思い出の味" } });
      fetchTaggedMock.mockResolvedValue([ADDED_PLACE_EVENT]);
      // 伏せられている間の変更では読み直さない。
      act(() => {
        window.dispatchEvent(new Event(CONTENT_CHANGED_EVENT));
      });
      expect(addedOption(select)).toBeNull();
      panel.setAttribute("aria-hidden", "false");
      act(() => {
        panel.dispatchEvent(new Event(PANEL_ACTIVATED_EVENT, { bubbles: true }));
      });
      await waitFor(() => {
        expect(addedOption(select)).not.toBeNull();
      });
      // 読み直しは一覧だけの差し替えで、選択中と一言はそのまま。
      expect(select.value).toBe("saigawa-pool");
      expect(caption.value).toBe("思い出の味");
    });

    it("投稿パネルが表示中の変更は、その場で選択肢を読み直す", async () => {
      storeDummyKey();
      fetchTaggedMock.mockResolvedValue([]);
      const { select } = renderInPanel(false);
      await waitFor(() => {
        expect(fetchTaggedMock).toHaveBeenCalled();
      });
      expect(addedOption(select)).toBeNull();
      fetchTaggedMock.mockResolvedValue([ADDED_PLACE_EVENT]);
      act(() => {
        window.dispatchEvent(new Event(CONTENT_CHANGED_EVENT));
      });
      await waitFor(() => {
        expect(addedOption(select)).not.toBeNull();
      });
    });

    it("選択中の場所が新しい一覧から消えたら、先頭の場所に落ちる", async () => {
      storeDummyKey();
      fetchTaggedMock.mockResolvedValue([ADDED_PLACE_EVENT]);
      const { select } = renderInPanel(false);
      await waitFor(() => {
        expect(addedOption(select)).not.toBeNull();
      });
      fireEvent.change(select, { target: { value: ADDED_PLACE_ID } });
      expect(select.value).toBe(ADDED_PLACE_ID);
      fetchTaggedMock.mockResolvedValue([]);
      act(() => {
        window.dispatchEvent(new Event(CONTENT_CHANGED_EVENT));
      });
      await waitFor(() => {
        expect(addedOption(select)).toBeNull();
      });
      await waitFor(() => {
        expect(select.value).toBe("daiei-kanazawa");
      });
    });

    it("読み直しても、開いている場所追加フォームの入力は保持される", async () => {
      storeDummyKey();
      fetchTaggedMock.mockResolvedValue([]);
      const { select } = renderInPanel(false);
      await waitFor(() => {
        expect(fetchTaggedMock).toHaveBeenCalled();
      });
      fireEvent.change(select, { target: { value: "__add_place__" } });
      const nameInput = (await screen.findByLabelText("場所の名前")) as HTMLInputElement;
      fireEvent.change(nameInput, { target: { value: "検証・新食堂" } });
      fetchTaggedMock.mockResolvedValue([ADDED_PLACE_EVENT]);
      act(() => {
        window.dispatchEvent(new Event(CONTENT_CHANGED_EVENT));
      });
      await waitFor(() => {
        expect(addedOption(select)).not.toBeNull();
      });
      // フォームは開いたままで、入力中の名前もそのまま。
      expect(screen.getByLabelText("場所の名前")).toBe(nameInput);
      expect(nameInput.value).toBe("検証・新食堂");
      expect(select.value).toBe("daiei-kanazawa");
    });
  });
});

// MyPage の鍵の状態表示・鍵の操作・表示名の編集・自分の投稿一覧を検証する。
// 取得層（browse/own-feed）と表示名まわり（browse/profiles）はモックし、
// 鍵は実 keys.ts（localStorage）を使う。
const {
  loadOwnPostsMock,
  loadOwnDisplayNameMock,
  saveDisplayNameMock,
  loadAuthorNamesMock,
  loadEngagementCountsMock,
} = vi.hoisted(() => ({
  loadOwnPostsMock: vi.fn(),
  loadOwnDisplayNameMock: vi.fn(),
  saveDisplayNameMock: vi.fn(),
  loadAuthorNamesMock: vi.fn(),
  loadEngagementCountsMock: vi.fn(),
}));

vi.mock("../browse/own-feed.ts", () => ({
  loadOwnPosts: loadOwnPostsMock,
}));

vi.mock("../browse/profiles.ts", () => ({
  loadOwnDisplayName: loadOwnDisplayNameMock,
  saveDisplayName: saveDisplayNameMock,
  loadAuthorNames: loadAuthorNamesMock,
}));

// 褒め数・コメント数の一括取得は差し替える（関与表示そのものは PostEngagement のテストで見る）。
vi.mock("../browse/engagement.ts", () => ({
  loadEngagementCounts: loadEngagementCountsMock,
}));

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { nip19 } from "nostr-tools";
import { getPublicKey } from "nostr-tools/pure";
import { bytesToHex } from "nostr-tools/utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PANEL_ACTIVATED_EVENT } from "../nav/tab-shell.ts";
import { CONTENT_CHANGED_EVENT } from "../browse/content-changed.ts";
import type { PhotoPost } from "../browse/parse.ts";
import {
  generateAndStoreSecretKey,
  getExistingPublicKeyHex,
  importNsec,
  setUseNip07,
} from "../nostr/keys.ts";
import MyPage from "./MyPage.tsx";

// 固定 sk = 0x01,0x02,...,0x20（32 bytes）。ダミー値（keys.test.ts と同じ）。
const FIXED_SK = new Uint8Array(Array.from({ length: 32 }, (_, i) => i + 1));
const FIXED_PUBKEY = getPublicKey(FIXED_SK);
const FIXED_NPUB = nip19.npubEncode(FIXED_PUBKEY);
const FIXED_NSEC = nip19.nsecEncode(FIXED_SK);

const EXT_PUBKEY = "ab".repeat(32);
const EXT_NPUB = nip19.npubEncode(EXT_PUBKEY);

// 取り込みで切り替える先の、もう一つのダミー鍵。
const OTHER_SK = new Uint8Array(Array.from({ length: 32 }, (_, i) => i + 33));
const OTHER_PUBKEY = getPublicKey(OTHER_SK);
const OTHER_NPUB = nip19.npubEncode(OTHER_PUBKEY);
const OTHER_NSEC = nip19.nsecEncode(OTHER_SK);

const POST: PhotoPost = {
  id: "id-1",
  pubkey: FIXED_PUBKEY,
  authorLabel: "01234567…cdef",
  createdAt: 1766625000,
  dateLabel: "2026年12月24日",
  caption: "閉店した駅前食堂",
  imageUrls: ["https://example.com/shop.jpg"],
  media: [
    {
      url: "https://example.com/shop.jpg",
      mime: "image/jpeg",
      isVideo: false,
      durationSec: null,
    },
  ],
  generated: false,
  takenDates: [null],
  takenLabel: null,
};

function storeLocalKey() {
  window.localStorage.setItem("maboroshi:sk", bytesToHex(FIXED_SK));
}

function stubNip07() {
  (window as unknown as { nostr?: unknown }).nostr = {
    getPublicKey: async () => EXT_PUBKEY,
    signEvent: async (event: unknown) => event,
  };
}

function clearNip07() {
  delete (window as unknown as { nostr?: unknown }).nostr;
}

describe("MyPage", () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearNip07();
    loadOwnPostsMock.mockReset();
    loadOwnPostsMock.mockResolvedValue([]);
    loadOwnDisplayNameMock.mockReset();
    loadOwnDisplayNameMock.mockResolvedValue(null);
    saveDisplayNameMock.mockReset();
    saveDisplayNameMock.mockResolvedValue(undefined);
    loadAuthorNamesMock.mockReset();
    loadAuthorNamesMock.mockResolvedValue(new Map());
    loadEngagementCountsMock.mockReset();
    loadEngagementCountsMock.mockResolvedValue(new Map());
  });

  afterEach(() => {
    window.localStorage.clear();
    clearNip07();
  });

  it("鍵が無い場合は鍵の用意を案内し、投稿一覧の代わりに案内を出す", async () => {
    render(<MyPage />);
    expect(await screen.findByText("はじめに、投稿用の鍵を用意します。")).toBeInTheDocument();
    expect(screen.getByText("鍵を用意すると、あなたの投稿がここに並びます。")).toBeInTheDocument();
    expect(loadOwnPostsMock).not.toHaveBeenCalled();
  });

  it("鍵の用意（新規作成）をすると、その場でローカル鍵の表示に切り替わる", async () => {
    render(<MyPage />);
    fireEvent.click(await screen.findByRole("button", { name: "新しい鍵を作る" }));
    expect(await screen.findByText(/このブラウザに保存されている鍵（ローカル鍵）で投稿します/)).toBeInTheDocument();
    expect(screen.getByLabelText("あなたの公開鍵（npub）")).toBeInTheDocument();
  });

  it("ローカル鍵があれば状態と npub と自分の投稿を出す", async () => {
    storeLocalKey();
    loadOwnPostsMock.mockResolvedValue([POST]);
    render(<MyPage />);
    expect(await screen.findByText(/このブラウザに保存されている鍵（ローカル鍵）で投稿します/)).toBeInTheDocument();
    expect(screen.getByLabelText("あなたの公開鍵（npub）")).toHaveValue(FIXED_NPUB);
    expect(loadOwnPostsMock).toHaveBeenCalledWith(FIXED_PUBKEY);
    const img = await screen.findByRole("img");
    expect(img).toHaveAttribute("src", "https://example.com/shop.jpg");
    expect(screen.getByText("閉店した駅前食堂")).toBeInTheDocument();
    expect(screen.getByText("2026年12月24日")).toBeInTheDocument();
  });

  it("kind:0 に自分の名前があれば、公開鍵と併せて表示名を出す", async () => {
    storeLocalKey();
    loadOwnDisplayNameMock.mockResolvedValue("まぼろし太郎");
    render(<MyPage />);
    expect(await screen.findByText("あなたの表示名")).toBeInTheDocument();
    expect(screen.getByText("まぼろし太郎")).toBeInTheDocument();
    expect(loadOwnDisplayNameMock).toHaveBeenCalledWith(FIXED_PUBKEY);
  });

  it("自分の名前が引けなければ表示名は出さない（公開鍵だけ出す）", async () => {
    storeLocalKey();
    render(<MyPage />);
    expect(await screen.findByLabelText("あなたの公開鍵（npub）")).toHaveValue(FIXED_NPUB);
    expect(screen.queryByText("あなたの表示名")).not.toBeInTheDocument();
  });

  it("表示名の編集欄の初期値は、現在の名前になる", async () => {
    storeLocalKey();
    loadOwnDisplayNameMock.mockResolvedValue("まぼろし太郎");
    render(<MyPage />);
    const input = await screen.findByLabelText("表示名を設定する");
    // 初期値は名前の取得が終わってから入るため、入るまで待ってから検証する
    // （待たずに検証すると、取得完了前の一瞬の空値を掴む競合になる）。
    await waitFor(() => {
      expect(input).toHaveValue("まぼろし太郎");
    });
  });

  // スライス39のレビュー指摘（nit）: 取得は EOSE 待ちで最長15秒かかるため、
  // その間に利用者が入力を始めると、遅れて届いた取得結果が編集中の下書きを
  // 消してしまう窓がある。下書きは守り、確定表示だけ取得結果で更新する。
  it("自分の名前の取得が遅れている間に入力を始めたら、届いた取得結果で下書きを上書きしない", async () => {
    storeLocalKey();
    let resolveName: (value: string | null) => void = () => {};
    loadOwnDisplayNameMock.mockImplementation(
      () =>
        new Promise<string | null>((resolve) => {
          resolveName = resolve;
        }),
    );
    render(<MyPage />);
    const input = await screen.findByLabelText("表示名を設定する");
    fireEvent.change(input, { target: { value: "書きかけの名前" } });
    await act(async () => {
      resolveName("まぼろし太郎");
    });
    // 下書きは利用者が書きかけたもののまま残る。
    expect(input).toHaveValue("書きかけの名前");
    // 確定表示の「あなたの表示名」は取得結果で更新される。
    expect(screen.getByText("あなたの表示名")).toBeInTheDocument();
    expect(screen.getByText("まぼろし太郎")).toBeInTheDocument();
  });

  it("入力を始めたあと下書きを空に戻しても、届いた取得結果で下書きを上書きしない", async () => {
    storeLocalKey();
    let resolveName: (value: string | null) => void = () => {};
    loadOwnDisplayNameMock.mockImplementation(
      () =>
        new Promise<string | null>((resolve) => {
          resolveName = resolve;
        }),
    );
    render(<MyPage />);
    const input = await screen.findByLabelText("表示名を設定する");
    fireEvent.change(input, { target: { value: "いったん書いた名前" } });
    fireEvent.change(input, { target: { value: "" } });
    await act(async () => {
      resolveName("まぼろし太郎");
    });
    // 一度でも入力を始めたら、値が初期状態（空）に戻っていても下書きは守る。
    expect(input).toHaveValue("");
  });

  it("入力を始めていなければ、遅れて届いた取得結果が下書きの初期値になる", async () => {
    storeLocalKey();
    let resolveName: (value: string | null) => void = () => {};
    loadOwnDisplayNameMock.mockImplementation(
      () =>
        new Promise<string | null>((resolve) => {
          resolveName = resolve;
        }),
    );
    render(<MyPage />);
    const input = await screen.findByLabelText("表示名を設定する");
    await act(async () => {
      resolveName("まぼろし太郎");
    });
    expect(input).toHaveValue("まぼろし太郎");
  });

  it("表示名を保存すると saveDisplayName が呼ばれ、成功表示とともに画面の表示名が更新される", async () => {
    storeLocalKey();
    loadOwnDisplayNameMock.mockResolvedValue("まぼろし太郎");
    render(<MyPage />);
    const input = await screen.findByLabelText("表示名を設定する");
    fireEvent.change(input, { target: { value: "まぼろし花子" } });
    fireEvent.click(screen.getByRole("button", { name: "表示名を保存する" }));
    expect(await screen.findByText("表示名を保存しました。")).toBeInTheDocument();
    expect(saveDisplayNameMock).toHaveBeenCalledWith(FIXED_PUBKEY, "まぼろし花子");
    // 表示側の「あなたの表示名」も新しい名前になる。
    expect(screen.getByText("あなたの表示名")).toBeInTheDocument();
    expect(screen.getByText("まぼろし花子")).toBeInTheDocument();
  });

  it("名前がまだ無い状態からでも、入力して保存できる", async () => {
    storeLocalKey();
    render(<MyPage />);
    const input = await screen.findByLabelText("表示名を設定する");
    expect(input).toHaveValue("");
    fireEvent.change(input, { target: { value: "はじめての名前" } });
    fireEvent.click(screen.getByRole("button", { name: "表示名を保存する" }));
    expect(await screen.findByText("表示名を保存しました。")).toBeInTheDocument();
    expect(saveDisplayNameMock).toHaveBeenCalledWith(FIXED_PUBKEY, "はじめての名前");
    expect(screen.getByText("はじめての名前")).toBeInTheDocument();
  });

  it("空の名前（空白だけも含む）では保存ボタンが無効で、その旨が出る", async () => {
    storeLocalKey();
    loadOwnDisplayNameMock.mockResolvedValue("まぼろし太郎");
    render(<MyPage />);
    const input = await screen.findByLabelText("表示名を設定する");
    fireEvent.change(input, { target: { value: "   " } });
    expect(screen.getByRole("button", { name: "表示名を保存する" })).toBeDisabled();
    expect(screen.getByText(/空では保存できません/)).toBeInTheDocument();
    expect(saveDisplayNameMock).not.toHaveBeenCalled();
  });

  it("表示名の保存に失敗したら、失敗の表示を出す", async () => {
    storeLocalKey();
    saveDisplayNameMock.mockRejectedValue(new Error("no relay reachable"));
    render(<MyPage />);
    const input = await screen.findByLabelText("表示名を設定する");
    fireEvent.change(input, { target: { value: "まぼろし太郎" } });
    fireEvent.click(screen.getByRole("button", { name: "表示名を保存する" }));
    expect(await screen.findByText("no relay reachable")).toBeInTheDocument();
    expect(screen.queryByText("表示名を保存しました。")).not.toBeInTheDocument();
  });

  it("投稿が0件なら「まだ投稿がありません」を出す", async () => {
    storeLocalKey();
    render(<MyPage />);
    expect(await screen.findByText(/まだ投稿がありません/)).toBeInTheDocument();
  });

  it("取得失敗なら失敗表示と再読み込みボタンを出し、再試行で成功する", async () => {
    storeLocalKey();
    loadOwnPostsMock
      .mockRejectedValueOnce(new Error("no relay reachable"))
      .mockResolvedValue([POST]);
    const { container } = render(<MyPage />);
    const button = await screen.findByRole("button", { name: "もう一度読み込む" });
    // 失敗は確定した状態なので予約（.feed-reserve）は付けず、失敗文＋
    // ボタンなりの高さにする（スライス28）
    expect(container.querySelector(".feed-reserve")).toBeNull();
    fireEvent.click(button);
    const img = await screen.findByRole("img");
    expect(img).toHaveAttribute("src", "https://example.com/shop.jpg");
    expect(loadOwnPostsMock).toHaveBeenCalledTimes(2);
  });

  it("公開鍵のコピーボタンで npub をクリップボードへ渡す", async () => {
    storeLocalKey();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    render(<MyPage />);
    fireEvent.click(await screen.findByRole("button", { name: "公開鍵をコピーする" }));
    expect(writeText).toHaveBeenCalledWith(FIXED_NPUB);
    expect(await screen.findByText("コピーしました。")).toBeInTheDocument();
  });

  it("nsec を取り込むと、その鍵の npub と投稿に切り替わる", async () => {
    render(<MyPage />);
    // 未鍵なのでまず KeySetup が出る。そこの取り込みフォームを使う。
    const textarea = await screen.findByLabelText("すでに鍵（nsec）を持っている場合");
    fireEvent.change(textarea, { target: { value: FIXED_NSEC } });
    fireEvent.click(screen.getByRole("button", { name: "nsec を取り込む" }));
    expect(await screen.findByText(/このブラウザに保存されている鍵（ローカル鍵）で投稿します/)).toBeInTheDocument();
    expect(screen.getByLabelText("あなたの公開鍵（npub）")).toHaveValue(FIXED_NPUB);
    expect(loadOwnPostsMock).toHaveBeenCalledWith(FIXED_PUBKEY);
  });

  // スライス39の回帰: 未鍵の状態で既存の nsec を取り込んだら、再読み込み
  // しなくても、その鍵の表示名が自動で表示と編集欄に反映される。
  it("未鍵の状態で nsec を取り込むと、その鍵の表示名が自動で反映される", async () => {
    loadOwnDisplayNameMock.mockImplementation(async (pubkey: string) =>
      pubkey === FIXED_PUBKEY ? "まぼろし太郎" : null,
    );
    render(<MyPage />);
    const textarea = await screen.findByLabelText("すでに鍵（nsec）を持っている場合");
    fireEvent.change(textarea, { target: { value: FIXED_NSEC } });
    fireEvent.click(screen.getByRole("button", { name: "nsec を取り込む" }));
    expect(await screen.findByText("あなたの表示名")).toBeInTheDocument();
    expect(screen.getByText("まぼろし太郎")).toBeInTheDocument();
    const input = screen.getByLabelText("表示名を設定する");
    await waitFor(() => {
      expect(input).toHaveValue("まぼろし太郎");
    });
    expect(loadOwnDisplayNameMock).toHaveBeenCalledWith(FIXED_PUBKEY);
  });

  // スライス49のレビュー対応（should）: 投稿パネルで投稿したあと、
  // マイページが次に表示されたときに自分の投稿を読み直す。
  it("他のパネルで投稿があれば、次にマイページが表示されたときに自分の投稿を読み直す", async () => {
    storeLocalKey();
    loadOwnPostsMock.mockResolvedValue([]);
    const { container } = render(
      <section data-tab-panel data-path="/me/" aria-hidden="true">
        <MyPage />
      </section>,
    );
    expect(await screen.findByText(/まだ投稿がありません/)).toBeInTheDocument();
    await vi.waitFor(() => {
      expect(loadOwnPostsMock).toHaveBeenCalledTimes(1);
    });
    loadOwnPostsMock.mockResolvedValue([POST]);
    // 変更の通知だけでは（パネルが伏せられている間は）読み直さない。
    act(() => {
      window.dispatchEvent(new Event(CONTENT_CHANGED_EVENT));
    });
    expect(loadOwnPostsMock).toHaveBeenCalledTimes(1);
    const panel = container.querySelector('[data-tab-panel][data-path="/me/"]');
    act(() => {
      panel?.dispatchEvent(new Event(PANEL_ACTIVATED_EVENT, { bubbles: true }));
    });
    expect(await screen.findByText("閉店した駅前食堂")).toBeInTheDocument();
    expect(loadOwnPostsMock).toHaveBeenCalledTimes(2);
  });

  // スライス49の再レビュー対応（nit）: 自分の投稿の読み直しでは、他の島と
  // 同じく再取得中は直前の表示を保つ（骨組みへ逆戻りさせない）。
  it("自分の投稿を読み直す間は、直前の投稿一覧を保ち骨組みに戻さない", async () => {
    storeLocalKey();
    loadOwnPostsMock.mockResolvedValue([POST]);
    const { container } = render(
      <section data-tab-panel data-path="/me/" aria-hidden="true">
        <MyPage />
      </section>,
    );
    expect(await screen.findByText("閉店した駅前食堂")).toBeInTheDocument();
    await vi.waitFor(() => {
      expect(loadOwnPostsMock).toHaveBeenCalledTimes(1);
    });
    // 次の取得はテスト側で止めて、読み直し中の表示を見る。
    let resolveFetch!: (posts: PhotoPost[]) => void;
    loadOwnPostsMock.mockImplementation(
      () =>
        new Promise<PhotoPost[]>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    act(() => {
      window.dispatchEvent(new Event(CONTENT_CHANGED_EVENT));
    });
    const panel = container.querySelector('[data-tab-panel][data-path="/me/"]');
    panel?.setAttribute("aria-hidden", "false");
    act(() => {
      panel?.dispatchEvent(new Event(PANEL_ACTIVATED_EVENT, { bubbles: true }));
    });
    await vi.waitFor(() => {
      expect(loadOwnPostsMock).toHaveBeenCalledTimes(2);
    });
    // 読み直し中も直前の投稿が見えていて、骨組みは出ていない。
    expect(screen.getByText("閉店した駅前食堂")).toBeInTheDocument();
    expect(container.querySelector(".skel")).toBeNull();
    await act(async () => {
      resolveFetch([{ ...POST, id: "id-2", caption: "新しい投稿" }]);
    });
    expect(await screen.findByText("新しい投稿")).toBeInTheDocument();
    expect(screen.queryByText("閉店した駅前食堂")).not.toBeInTheDocument();
  });

  it("鍵を作り直すと二段階確認のうえで npub が変わる", async () => {
    storeLocalKey();
    render(<MyPage />);
    expect(await screen.findByLabelText("あなたの公開鍵（npub）")).toHaveValue(FIXED_NPUB);
    fireEvent.click(screen.getByRole("button", { name: "新しい鍵を作り直す" }));
    // 確認前はまだ前の鍵のまま。
    expect(screen.getByLabelText("あなたの公開鍵（npub）")).toHaveValue(FIXED_NPUB);
    fireEvent.click(screen.getByRole("button", { name: "本当に新しい鍵を作る" }));
    await screen.findByText(/このブラウザに保存されている鍵（ローカル鍵）で投稿します/);
    const npub = (screen.getByLabelText("あなたの公開鍵（npub）") as HTMLTextAreaElement).value;
    expect(npub).not.toBe(FIXED_NPUB);
    expect(npub.startsWith("npub1")).toBe(true);
  });

  it("NIP-07 が有効なら拡張の鍵の状態と npub を出し、その pubkey で投稿を取る", async () => {
    stubNip07();
    setUseNip07(true);
    render(<MyPage />);
    expect(await screen.findByText(/ブラウザ拡張（NIP-07）の鍵で投稿します/)).toBeInTheDocument();
    expect(screen.getByLabelText("あなたの公開鍵（npub）")).toHaveValue(EXT_NPUB);
    expect(loadOwnPostsMock).toHaveBeenCalledWith(EXT_PUBKEY);
    // ローカル鍵の表示は出さない（秘密鍵は拡張の中）。
    expect(screen.queryByText("鍵（nsec）を表示する")).not.toBeInTheDocument();
  });

  it("NIP-07 を選んだのに拡張が無い場合は案内を出し、やめるとローカル鍵に切り替わる", async () => {
    storeLocalKey();
    setUseNip07(true);
    render(<MyPage />);
    expect(await screen.findByText(/ブラウザ拡張（NIP-07）の鍵を使う設定になっていますが、拡張が見つかりません/)).toBeInTheDocument();
    expect(loadOwnPostsMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "ブラウザ拡張の鍵を使うのをやめる" }));
    expect(await screen.findByText(/このブラウザに保存されている鍵（ローカル鍵）で投稿します/)).toBeInTheDocument();
    expect(screen.getByLabelText("あなたの公開鍵（npub）")).toHaveValue(FIXED_NPUB);
  });

  it("NIP-07 を選んだのに拡張が無く、ローカル鍵も無い場合は、未用意ではなく NIP-07 の案内を出す", async () => {
    setUseNip07(true);
    render(<MyPage />);
    // 単なる未用意（KeySetup）ではなく、NIP-07 を選んだが使えていない旨の説明が出る。
    expect(await screen.findByText(/ブラウザ拡張（NIP-07）の鍵を使う設定になっていますが、拡張が見つかりません/)).toBeInTheDocument();
    expect(screen.getByText(/やめると、新しい鍵の用意に進めます/)).toBeInTheDocument();
    expect(screen.queryByText("はじめに、投稿用の鍵を用意します。")).not.toBeInTheDocument();
    expect(loadOwnPostsMock).not.toHaveBeenCalled();
    // 復帰の案内: やめると鍵の用意に進める。
    fireEvent.click(screen.getByRole("button", { name: "ブラウザ拡張の鍵を使うのをやめる" }));
    expect(await screen.findByText("はじめに、投稿用の鍵を用意します。")).toBeInTheDocument();
  });

  it("既存のローカル鍵がある状態での nsec 取り込みは、確認を挟んでから切り替わる", async () => {
    storeLocalKey();
    render(<MyPage />);
    expect(await screen.findByLabelText("あなたの公開鍵（npub）")).toHaveValue(FIXED_NPUB);
    const textarea = screen.getByLabelText("すでに鍵（nsec）を持っている場合");
    fireEvent.change(textarea, { target: { value: OTHER_NSEC } });
    fireEvent.click(screen.getByRole("button", { name: "nsec を取り込む" }));
    // 確認が出て、まだ前の鍵のまま。
    expect(await screen.findByText(/取り込むと、投稿に使う鍵が取り込んだ鍵に切り替わります/)).toBeInTheDocument();
    expect(screen.getByText(/今の鍵（nsec）を保存していないと、前の鍵では二度と投稿できなくなります/)).toBeInTheDocument();
    expect(screen.getByLabelText("あなたの公開鍵（npub）")).toHaveValue(FIXED_NPUB);
    fireEvent.click(screen.getByRole("button", { name: "本当に取り込む" }));
    expect(await screen.findByText(/このブラウザに保存されている鍵（ローカル鍵）で投稿します/)).toBeInTheDocument();
    expect(screen.getByLabelText("あなたの公開鍵（npub）")).toHaveValue(OTHER_NPUB);
    // 投稿の読み直しは鍵の切り替わり後に走るので、呼び出しを待って固定する。
    await vi.waitFor(() => {
      expect(loadOwnPostsMock).toHaveBeenCalledWith(OTHER_PUBKEY);
    });
  });

  // スライス39の回帰: 既存の鍵がある状態で別の nsec を取り込んだら、
  // 再読み込みしなくても、表示名が取り込んだ鍵のものに切り替わる。
  it("既存の鍵がある状態で別の nsec を取り込むと、表示名も取り込んだ鍵のものに切り替わる", async () => {
    storeLocalKey();
    loadOwnDisplayNameMock.mockImplementation(async (pubkey: string) =>
      pubkey === OTHER_PUBKEY ? "まぼろし花子" : pubkey === FIXED_PUBKEY ? "まぼろし太郎" : null,
    );
    render(<MyPage />);
    // 取り込み前は前の鍵の名前が出ている。
    expect(await screen.findByText("まぼろし太郎")).toBeInTheDocument();
    const textarea = screen.getByLabelText("すでに鍵（nsec）を持っている場合");
    fireEvent.change(textarea, { target: { value: OTHER_NSEC } });
    fireEvent.click(screen.getByRole("button", { name: "nsec を取り込む" }));
    fireEvent.click(await screen.findByRole("button", { name: "本当に取り込む" }));
    // 取り込んだ鍵の名前が、その場で表示と編集欄に反映される。
    expect(await screen.findByText("まぼろし花子")).toBeInTheDocument();
    expect(screen.queryByText("まぼろし太郎")).not.toBeInTheDocument();
    const input = screen.getByLabelText("表示名を設定する");
    await waitFor(() => {
      expect(input).toHaveValue("まぼろし花子");
    });
    expect(loadOwnDisplayNameMock).toHaveBeenCalledWith(OTHER_PUBKEY);
  });

  it("nsec 取り込みの確認でやめると、鍵は切り替わらない", async () => {
    storeLocalKey();
    render(<MyPage />);
    expect(await screen.findByLabelText("あなたの公開鍵（npub）")).toHaveValue(FIXED_NPUB);
    const textarea = screen.getByLabelText("すでに鍵（nsec）を持っている場合");
    fireEvent.change(textarea, { target: { value: OTHER_NSEC } });
    fireEvent.click(screen.getByRole("button", { name: "nsec を取り込む" }));
    expect(await screen.findByText(/取り込むと、投稿に使う鍵が取り込んだ鍵に切り替わります/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "やめる" }));
    // 確認が閉じて取り込みボタンに戻り、鍵は前のまま。
    expect(screen.getByRole("button", { name: "nsec を取り込む" })).toBeInTheDocument();
    expect(screen.getByLabelText("あなたの公開鍵（npub）")).toHaveValue(FIXED_NPUB);
  });

  it("NIP-07 利用中の nsec 取り込みは、拡張側の鍵が残る旨の確認を挟んでから切り替わる", async () => {
    stubNip07();
    setUseNip07(true);
    render(<MyPage />);
    expect(await screen.findByText(/ブラウザ拡張（NIP-07）の鍵で投稿します/)).toBeInTheDocument();
    const textarea = screen.getByLabelText("すでに鍵（nsec）を持っている場合");
    fireEvent.change(textarea, { target: { value: OTHER_NSEC } });
    fireEvent.click(screen.getByRole("button", { name: "nsec を取り込む" }));
    expect(await screen.findByText(/取り込むと、投稿に使う鍵が取り込んだ鍵に切り替わります/)).toBeInTheDocument();
    expect(screen.getByText(/拡張側の鍵は拡張の中に残るので/)).toBeInTheDocument();
    expect(screen.queryByText(/二度と投稿できなくなります/)).not.toBeInTheDocument();
    // 確認前はまだ拡張の鍵のまま。
    expect(screen.getByLabelText("あなたの公開鍵（npub）")).toHaveValue(EXT_NPUB);
    fireEvent.click(screen.getByRole("button", { name: "本当に取り込む" }));
    expect(await screen.findByText(/このブラウザに保存されている鍵（ローカル鍵）で投稿します/)).toBeInTheDocument();
    expect(screen.getByLabelText("あなたの公開鍵（npub）")).toHaveValue(OTHER_NPUB);
  });

  it("ローカル鍵での作り直しは、鍵を保存していないと前の鍵で投稿できなくなる旨を警告する", async () => {
    storeLocalKey();
    render(<MyPage />);
    expect(await screen.findByLabelText("あなたの公開鍵（npub）")).toHaveValue(FIXED_NPUB);
    fireEvent.click(screen.getByRole("button", { name: "新しい鍵を作り直す" }));
    expect(await screen.findByText(/今の鍵（nsec）を保存していないと、前の鍵では二度と投稿できなくなります/)).toBeInTheDocument();
  });

  it("NIP-07 利用中の作り直しは、拡張側の鍵が残り選び直せば戻れる旨を伝える", async () => {
    stubNip07();
    setUseNip07(true);
    render(<MyPage />);
    expect(await screen.findByText(/ブラウザ拡張（NIP-07）の鍵で投稿します/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "新しい鍵を作り直す" }));
    const note = await screen.findByText(/拡張側の鍵は拡張の中に残るので/);
    expect(note.textContent).toMatch(/「ブラウザ拡張（NIP-07）の鍵を使う」を選び直せば、前の鍵でも投稿できます/);
    expect(screen.queryByText(/二度と投稿できなくなります/)).not.toBeInTheDocument();
  });
  // スライス49のレビュー指摘（must）: パネルは生き続けるため、他のパネルで
  // 鍵が作られても、自身の操作が無いマイページは「鍵なし」のまま KeySetup を
  // 出し続け、そこで新しい鍵を作ると保存済みの鍵を上書きする危険があった。
  // 鍵の変更通知で、その場で状態を判定し直すことを固定する。
  it("他のパネルで鍵が作られると、マイページもその場で鍵ありの表示に切り替わる", async () => {
    render(<MyPage />);
    expect(await screen.findByText("はじめに、投稿用の鍵を用意します。")).toBeInTheDocument();
    // 投稿パネルで鍵を作ったのと同じ出来事（keys.ts の変更と通知）。
    act(() => {
      generateAndStoreSecretKey();
    });
    expect(await screen.findByText(/このブラウザに保存されている鍵（ローカル鍵）で投稿します/)).toBeInTheDocument();
    // KeySetup は消え、作られた鍵の npub と投稿が出る。
    expect(screen.queryByText("はじめに、投稿用の鍵を用意します。")).not.toBeInTheDocument();
    const pubkey = getExistingPublicKeyHex();
    expect(pubkey).toBeDefined();
    await vi.waitFor(() => {
      expect(loadOwnPostsMock).toHaveBeenCalledWith(pubkey);
    });
  });

  it("他のパネルで nsec が取り込まれると、マイページも取り込んだ鍵の表示に切り替わる", async () => {
    render(<MyPage />);
    expect(await screen.findByText("はじめに、投稿用の鍵を用意します。")).toBeInTheDocument();
    act(() => {
      importNsec(FIXED_NSEC);
    });
    expect(await screen.findByText(/このブラウザに保存されている鍵（ローカル鍵）で投稿します/)).toBeInTheDocument();
    expect(screen.getByLabelText("あなたの公開鍵（npub）")).toHaveValue(FIXED_NPUB);
    await vi.waitFor(() => {
      expect(loadOwnPostsMock).toHaveBeenCalledWith(FIXED_PUBKEY);
    });
  });
});


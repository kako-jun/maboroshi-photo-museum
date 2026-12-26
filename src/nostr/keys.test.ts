import { finalizeEvent, getPublicKey } from "nostr-tools/pure";
import { bytesToHex } from "nostr-tools/utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  KEY_CHANGED_EVENT,
  exportNsec,
  generateAndStoreSecretKey,
  getExistingPublicKeyHex,
  getOrCreateSecretKey,
  getPublicKeyHex,
  getStoredSecretKey,
  hasStoredKey,
  importNsec,
  isNip07Enabled,
  setUseNip07,
  signTemplate,
} from "./keys.ts";
import type { EventTemplate } from "./types.ts";

// 固定 sk = 0x01,0x02,...,0x20（32 bytes）。決定性の検証に使うダミー値。
const FIXED_SK = new Uint8Array(Array.from({ length: 32 }, (_, i) => i + 1));
const SK_KEY = "maboroshi:sk";
const USE_NIP07_KEY = "maboroshi:useNip07";

const TEMPLATE: EventTemplate = {
  kind: 1,
  created_at: 1700000000,
  tags: [["t", "maboroshi-photo-museum"]],
  content: "テスト",
};

function stubNip07(pubkey: string): void {
  (window as unknown as { nostr?: unknown }).nostr = {
    getPublicKey: async () => pubkey,
    signEvent: async (event: EventTemplate) => ({
      ...event,
      id: "f".repeat(64),
      pubkey,
      sig: "e".repeat(128),
    }),
  };
}

function clearNip07(): void {
  delete (window as unknown as { nostr?: unknown }).nostr;
}

describe("keys: 決定性（nostr-tools 配線の実証）", () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearNip07();
  });
  afterEach(() => {
    window.localStorage.clear();
    clearNip07();
  });

  it("固定 sk＋固定テンプレートで finalizeEvent の id が決定的", () => {
    const ev1 = finalizeEvent(TEMPLATE, FIXED_SK);
    const ev2 = finalizeEvent(TEMPLATE, FIXED_SK);
    expect(ev1.id).toBe(ev2.id);
    expect(ev1.pubkey).toBe(getPublicKey(FIXED_SK));
  });

  it("保存鍵で signTemplate すると保存鍵の pubkey で署名される", async () => {
    window.localStorage.setItem(SK_KEY, bytesToHex(FIXED_SK));
    const signed = await signTemplate(TEMPLATE);
    expect(signed.pubkey).toBe(getPublicKey(FIXED_SK));
    expect(signed.id).toBe(finalizeEvent(TEMPLATE, FIXED_SK).id);
  });
});

describe("keys: ローカル鍵の保存（専用キーへの隔離）", () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearNip07();
  });
  afterEach(() => {
    window.localStorage.clear();
    clearNip07();
  });

  it("鍵が無ければ hasStoredKey は false、getStoredSecretKey は null", () => {
    expect(hasStoredKey()).toBe(false);
    expect(getStoredSecretKey()).toBeNull();
    expect(getExistingPublicKeyHex()).toBeUndefined();
  });

  it("generateAndStoreSecretKey は maboroshi:sk に hex で保存する", () => {
    const sk = generateAndStoreSecretKey();
    expect(window.localStorage.getItem(SK_KEY)).toBe(bytesToHex(sk));
    expect(getStoredSecretKey()).not.toBeNull();
    expect(bytesToHex(getStoredSecretKey() as Uint8Array)).toBe(bytesToHex(sk));
  });

  it("他アプリのキー（hanoba:sk）があっても読みに行かない（キー名前空間の隔離）", () => {
    window.localStorage.setItem("hanoba:sk", bytesToHex(FIXED_SK));
    expect(hasStoredKey()).toBe(false);
    expect(getStoredSecretKey()).toBeNull();
  });

  it("getOrCreateSecretKey は一度作った鍵を返し続ける", () => {
    const first = getOrCreateSecretKey();
    const second = getOrCreateSecretKey();
    expect(bytesToHex(second)).toBe(bytesToHex(first));
  });

  it("壊れた hex が保存されていても例外を投げず null を返す", () => {
    window.localStorage.setItem(SK_KEY, "not-a-hex-value");
    expect(() => getStoredSecretKey()).not.toThrow();
    expect(getStoredSecretKey()).toBeNull();
    expect(hasStoredKey()).toBe(false);
  });
});

describe("keys: nsec ラウンドトリップ", () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearNip07();
  });
  afterEach(() => {
    window.localStorage.clear();
    clearNip07();
  });

  it("exportNsec → importNsec で sk が一致する", () => {
    window.localStorage.setItem(SK_KEY, bytesToHex(FIXED_SK));
    const nsec = exportNsec();
    expect(nsec.startsWith("nsec1")).toBe(true);

    window.localStorage.setItem(SK_KEY, "00".repeat(32));
    importNsec(nsec);

    const restored = getStoredSecretKey();
    expect(restored).not.toBeNull();
    expect(bytesToHex(restored as Uint8Array)).toBe(bytesToHex(FIXED_SK));
  });

  it("nsec でない文字列を importNsec すると throw する", () => {
    expect(() => importNsec("npub1invalidvalue")).toThrow();
    expect(() => importNsec("")).toThrow();
  });
});

describe("keys: NIP-07（フラグの隔離＝アカウント分岐事故の防止）", () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearNip07();
  });
  afterEach(() => {
    window.localStorage.clear();
    clearNip07();
  });

  it("setUseNip07(true) は専用キー maboroshi:useNip07 にだけ書く", () => {
    stubNip07("a".repeat(64));
    setUseNip07(true);
    expect(window.localStorage.getItem(USE_NIP07_KEY)).toBe("1");
    expect(window.localStorage.getItem("hanoba:useNip07")).toBeNull();
    expect(isNip07Enabled()).toBe(true);
  });

  it("フラグは他のキーが消えても保たれる（集約データのリセットに巻き込まれない）", () => {
    stubNip07("a".repeat(64));
    setUseNip07(true);
    // 集約側の状態や sk が消える事態を模す: 専用キー以外を全て消す。
    window.localStorage.removeItem(SK_KEY);
    window.localStorage.setItem("some:ui-state", "{}");
    window.localStorage.removeItem("some:ui-state");
    expect(isNip07Enabled()).toBe(true);
  });

  it("拡張が無ければフラグが立っていても有効にならない", () => {
    window.localStorage.setItem(USE_NIP07_KEY, "1");
    expect(isNip07Enabled()).toBe(false);
  });

  it("setUseNip07(false) でフラグが消える", () => {
    stubNip07("a".repeat(64));
    setUseNip07(true);
    setUseNip07(false);
    expect(window.localStorage.getItem(USE_NIP07_KEY)).toBeNull();
    expect(isNip07Enabled()).toBe(false);
  });

  it("NIP-07 有効時は署名と公開鍵取得を拡張へ委譲する（ローカル鍵を作らない）", async () => {
    const extPubkey = "b".repeat(64);
    stubNip07(extPubkey);
    setUseNip07(true);
    const signed = await signTemplate(TEMPLATE);
    expect(signed.pubkey).toBe(extPubkey);
    await expect(getPublicKeyHex()).resolves.toBe(extPubkey);
    // 委譲経路ではローカル鍵をサイレント生成しない。
    expect(window.localStorage.getItem(SK_KEY)).toBeNull();
  });

  it("フラグが立っているのに拡張が無いと signTemplate は throw し、ローカル鍵を作らない", async () => {
    // 拡張が注入されていない状態でフラグだけ立てる。
    window.localStorage.setItem(USE_NIP07_KEY, "1");
    expect(isNip07Enabled()).toBe(false);
    await expect(signTemplate(TEMPLATE)).rejects.toThrow(/拡張/);
    // 黙ってローカル鍵に落ちていないこと（アカウント分岐事故の防止）。
    expect(window.localStorage.getItem(SK_KEY)).toBeNull();
  });

  it("フラグが立っているのに拡張が無いと getPublicKeyHex は throw し、ローカル鍵を作らない", async () => {
    window.localStorage.setItem(USE_NIP07_KEY, "1");
    await expect(getPublicKeyHex()).rejects.toThrow(/拡張/);
    expect(window.localStorage.getItem(SK_KEY)).toBeNull();
  });

  it("generateAndStoreSecretKey は NIP-07 フラグを解除する（いま用意した鍵を使う状態に揃える）", () => {
    stubNip07("a".repeat(64));
    setUseNip07(true);
    expect(isNip07Enabled()).toBe(true);
    generateAndStoreSecretKey();
    expect(window.localStorage.getItem(USE_NIP07_KEY)).toBeNull();
    expect(isNip07Enabled()).toBe(false);
    expect(hasStoredKey()).toBe(true);
  });

  it("importNsec は NIP-07 フラグを解除する（いま取り込んだ鍵を使う状態に揃える）", () => {
    stubNip07("a".repeat(64));
    setUseNip07(true);
    window.localStorage.setItem(SK_KEY, bytesToHex(FIXED_SK));
    const nsec = exportNsec();
    importNsec(nsec);
    expect(window.localStorage.getItem(USE_NIP07_KEY)).toBeNull();
    expect(isNip07Enabled()).toBe(false);
    expect(bytesToHex(getStoredSecretKey() as Uint8Array)).toBe(bytesToHex(FIXED_SK));
  });
});

describe("keys: 鍵変更の通知（KEY_CHANGED_EVENT、スライス49のレビュー対応）", () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearNip07();
  });
  afterEach(() => {
    window.localStorage.clear();
    clearNip07();
  });

  it("鍵の作成・取り込み・NIP-07 切替のたびに通知が飛ぶ", () => {
    const listener = vi.fn();
    window.addEventListener(KEY_CHANGED_EVENT, listener);
    try {
      generateAndStoreSecretKey();
      expect(listener).toHaveBeenCalled();

      listener.mockClear();
      window.localStorage.setItem(SK_KEY, bytesToHex(FIXED_SK));
      importNsec(exportNsec());
      expect(listener).toHaveBeenCalled();

      listener.mockClear();
      setUseNip07(true);
      expect(listener).toHaveBeenCalled();

      listener.mockClear();
      setUseNip07(false);
      expect(listener).toHaveBeenCalled();
    } finally {
      window.removeEventListener(KEY_CHANGED_EVENT, listener);
    }
  });

  it("読み取りだけでは通知は飛ばない", () => {
    const listener = vi.fn();
    window.addEventListener(KEY_CHANGED_EVENT, listener);
    try {
      window.localStorage.setItem(SK_KEY, bytesToHex(FIXED_SK));
      expect(hasStoredKey()).toBe(true);
      expect(getStoredSecretKey()).not.toBeNull();
      expect(isNip07Enabled()).toBe(false);
      expect(listener).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(KEY_CHANGED_EVENT, listener);
    }
  });
});

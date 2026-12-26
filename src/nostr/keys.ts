// 鍵管理と署名。localStorage 保存（MVP は平文）＋ NIP-07 拡張対応（hanoba の keys.ts が手本）。
//
// SSR 安全: localStorage / window はトップレベルで触らず、必ず関数内で参照する
// （Astro の静的ビルドでこのモジュールが評価されても落ちないように）。

import { nip19 } from "nostr-tools";
import { finalizeEvent, generateSecretKey, getPublicKey } from "nostr-tools/pure";
import { bytesToHex, hexToBytes } from "nostr-tools/utils";
import type { EventTemplate, NostrEvent } from "./types.ts";

// NIP-07 拡張が注入する window.nostr の薄い型宣言。
// nostr-tools は WindowNostr 型を export するが global 宣言はしないため、ここで宣言する。
declare global {
  interface Window {
    nostr?: {
      getPublicKey: () => Promise<string>;
      signEvent: (event: unknown) => Promise<unknown>;
    };
  }
}

// 秘密鍵は専用キー `maboroshi:sk` で別管理する（hanoba の #558 と同じ隔離の作法）。
// 書き込み頻度の高い UI 状態と同じ JSON に同居させると、UI 更新のたびに鍵の再直列化・
// 破損リスクに晒すため、集約ストレージには載せない。
const SK_KEY = "maboroshi:sk";

/**
 * 鍵の状態が変わったときに window へ送る通知。タブシェル（スライス49）では
 * 鍵を扱う画面（投稿・マイページ・場所追加・場所編集）が別パネルに同居し、
 * パネルは生き続けるため、片方のパネルでの作成・取り込み・作り直し・
 * NIP-07 切替を、他のパネルがその場で知って状態を読み直せるようにする
 * （読み直しは冪等なので、通知が複数回飛んでも問題ない）。
 */
export const KEY_CHANGED_EVENT = "maboroshi:key-changed";

/** 鍵の変更を通知する。SSR 評価時は何もしない。 */
function notifyKeyChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(KEY_CHANGED_EVENT));
}

// NIP-07 有効フラグも sk と同じく identity-critical なので専用キー `maboroshi:useNip07` で隔離する。
// 集約側のデータが一括リセット等で消えてもフラグが保たれるようにするためで、フラグが
// 消えて isNip07Enabled() が false に落ちると、投稿経路が新規ローカル鍵をサイレント生成し、
// 別 pubkey で投稿してしまう（アカウント分岐事故）ので、それを防ぐ。
const USE_NIP07_KEY = "maboroshi:useNip07";

/** SSR 安全に localStorage を取得する（サーバ評価時は null）。秘密鍵の読み書きは全てこれ経由にする。 */
function getLS(): Storage | null {
  return typeof localStorage === "undefined" ? null : localStorage;
}

// ---- localStorage ベースの鍵管理 -------------------------------------------
//
// MVP は秘密鍵を localStorage に平文保存する。
// より安全には NIP-07 拡張（window.nostr）に署名を委譲するのが推奨。
// setUseNip07(true) で NIP-07 を優先できる。

/**
 * 新しい秘密鍵を生成し、hex 文字列で localStorage に保存して返す。
 * 「いま用意した鍵を使う」状態に揃えるため、NIP-07 フラグは解除する
 * （フラグが残っていると、以後の署名が拡張側の鍵に流れてアカウントが分岐する）。
 */
export function generateAndStoreSecretKey(): Uint8Array {
  const sk = generateSecretKey();
  getLS()?.setItem(SK_KEY, bytesToHex(sk));
  setUseNip07(false);
  notifyKeyChanged();
  return sk;
}

/** 保存済みの秘密鍵を返す。無ければ null。保存値が壊れた hex の場合も例外を投げず null を返す。 */
export function getStoredSecretKey(): Uint8Array | null {
  const hex = getLS()?.getItem(SK_KEY);
  if (hex === null || hex === undefined) return null;
  try {
    return hexToBytes(hex);
  } catch {
    return null;
  }
}

/** 秘密鍵が保存済みか。 */
export function hasStoredKey(): boolean {
  return getStoredSecretKey() !== null;
}

/** 保存済みの秘密鍵を返す。無ければ生成して保存する。 */
export function getOrCreateSecretKey(): Uint8Array {
  const existing = getStoredSecretKey();
  if (existing !== null) return existing;
  return generateAndStoreSecretKey();
}

// ---- NIP-07 ----------------------------------------------------------------

/** NIP-07 拡張（window.nostr）が利用可能か。 */
export function hasNip07(): boolean {
  return typeof window !== "undefined" && !!window.nostr;
}

/**
 * NIP-07 を使う設定（フラグ）だけを見る。拡張の有無は含めない。
 * UI 側の状態判定（「拡張を選んだが今は使えていない」の案内や、取り込み時の
 * 確認出し分け）でも使うため公開する。
 */
export function isNip07Selected(): boolean {
  return getLS()?.getItem(USE_NIP07_KEY) === "1";
}

/** NIP-07 を使う設定が有効か（拡張があり、かつユーザーが選択済み）。専用キーから直読みする。 */
export function isNip07Enabled(): boolean {
  return hasNip07() && isNip07Selected();
}

/**
 * NIP-07 を使う設定なのに拡張が使えない場合は throw する。
 * フラグが立っているのに拡張が無い状態で黙ってローカル鍵に落とすと、知らないうちに
 * 新規ローカル鍵が生成されて別 pubkey で投稿してしまう（アカウント分岐事故）。
 * 署名・公開鍵取得の入口では必ずこの検査を通し、ユーザーに知らせる。
 */
function assertNip07AvailableIfSelected(): void {
  if (isNip07Selected() && !hasNip07()) {
    throw new Error(
      "ブラウザ拡張の鍵を使う設定になっていますが、拡張（NIP-07）が見つかりません。拡張を有効にしてから、もう一度お試しください。",
    );
  }
}

/** NIP-07 を使うかどうかを設定する。sk と同じく identity-critical なので専用キーで隔離する。 */
export function setUseNip07(use: boolean): void {
  const ls = getLS();
  if (ls === null) return;
  if (use) {
    ls.setItem(USE_NIP07_KEY, "1");
  } else {
    ls.removeItem(USE_NIP07_KEY);
  }
  notifyKeyChanged();
}

// ---- 公開鍵・署名 -----------------------------------------------------------

/** 公開鍵（hex）を返す。NIP-07 有効ならそちら、無ければ保存鍵から導出。 */
export async function getPublicKeyHex(): Promise<string> {
  assertNip07AvailableIfSelected();
  if (isNip07Enabled() && window.nostr) {
    return window.nostr.getPublicKey();
  }
  return getPublicKey(getOrCreateSecretKey());
}

/**
 * 既に保存済みのローカル鍵から公開鍵を返す。鍵が無ければ undefined。
 * 鍵生成や NIP-07 権限要求を起こしたくない場所で使う。
 */
export function getExistingPublicKeyHex(): string | undefined {
  if (isNip07Enabled()) return undefined;
  const existing = getStoredSecretKey();
  return existing === null ? undefined : getPublicKey(existing);
}

/**
 * テンプレートに署名して署名済みイベントを返す。
 * NIP-07 有効なら拡張に委譲、無ければ保存鍵でローカル署名（finalizeEvent）。
 */
export async function signTemplate(template: EventTemplate): Promise<NostrEvent> {
  assertNip07AvailableIfSelected();
  if (isNip07Enabled() && window.nostr) {
    const signed = await window.nostr.signEvent(template);
    return signed as NostrEvent;
  }
  return finalizeEvent(template, getOrCreateSecretKey());
}

// ---- 秘密鍵の入出力（nsec） -------------------------------------------------

/**
 * 保存済み秘密鍵を nsec（bech32）でエクスポートする。鍵が無ければ生成する。
 * 注意: 鍵が無い状態で呼ぶと getOrCreateSecretKey 経由で新規鍵が生成され、
 * その際 NIP-07 フラグも解除される（generateAndStoreSecretKey の S2 仕様）。
 * つまり「フラグあり・拡張未検出」の状態で鍵（nsec）を表示すると、以後の投稿は
 * その新規ローカル鍵で行う状態に切り替わる。これは鍵管理 UI 上の明示操作として
 * 意図した挙動であり、事故ではない（レビュー nit 2026-12-24 の記録）。
 */
export function exportNsec(): string {
  return nip19.nsecEncode(getOrCreateSecretKey());
}

/**
 * nsec をインポートして hex で localStorage に保存する。nsec でなければ throw。
 * 「いま取り込んだ鍵を使う」状態に揃えるため、NIP-07 フラグは解除する
 * （generateAndStoreSecretKey と同じ理由。アカウント分岐の防止）。
 */
export function importNsec(nsec: string): void {
  const decoded = nip19.decode(nsec.trim());
  if (decoded.type !== "nsec") {
    throw new Error("nsec ではありません");
  }
  getLS()?.setItem(SK_KEY, bytesToHex(decoded.data));
  setUseNip07(false);
  notifyKeyChanged();
}

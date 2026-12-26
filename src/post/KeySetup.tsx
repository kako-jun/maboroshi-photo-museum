// 鍵まわりの共有 UI（投稿ページの PostComposer と、マイページの MyPage で共用）。
//
// - useNip07Available: NIP-07 拡張の遅延注入に追随する再検出フック。
// - useKeyChanged: 鍵の変更通知（nostr/keys.ts の KEY_CHANGED_EVENT）を受けて
//   状態を読み直すためのフック。タブシェルでは鍵を扱う画面が複数パネルに
//   同居するため、他のパネルでの作成・取り込み・切替をその場で反映する。
// - KeySetup: 未鍵の初回に出す、鍵の用意フロー（新規作成／NIP-07／nsec 取り込み）。
// - NsecImportForm: nsec 取り込みの入力部品（KeySetup と鍵の操作欄で共用）。
// - NsecBackup: ローカル鍵（nsec）そのものの表示。details 内の明示操作でのみ表示する。
//
// 鍵そのものの読み書き・署名は nostr/keys.ts の責務で、ここは表示と操作だけを持つ。
//
// 入力欄の id は実体ごとに一意にする。タブシェル（スライス49）では
// KeySetup が複数のパネル（投稿・マイページ・場所追加・場所編集）に同居
// しうるため、固定 id のままだと重複してラベルの結び付けが壊れる
// （AddPlaceForm の入力欄と同じ作法で useId を使う。呼び出し側が直接
// NsecImportForm を使う場合は、呼び出し側が一意な id を渡す）。

import { useEffect, useId, useRef, useState } from "react";
import {
  KEY_CHANGED_EVENT,
  exportNsec,
  generateAndStoreSecretKey,
  hasNip07,
  hasStoredKey,
  importNsec,
  isNip07Selected,
  setUseNip07,
} from "../nostr/keys.ts";

/**
 * NIP-07 拡張の有無。拡張の注入はページの読み込みより遅れることがあるため、
 * マウント後もしばらく（500ms 間隔で最大20回）再検出する。
 */
export function useNip07Available(): boolean {
  const [available, setAvailable] = useState<boolean>(() => hasNip07());
  useEffect(() => {
    if (available) return;
    let tries = 0;
    const id = window.setInterval(() => {
      tries += 1;
      if (hasNip07()) {
        setAvailable(true);
        window.clearInterval(id);
      } else if (tries >= 20) {
        window.clearInterval(id);
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [available]);
  return available;
}

/**
 * nsec 取り込みの入力（ラベル＋テキストエリア＋取り込みボタン）。取り込み成功で onImported を呼ぶ。
 * 既存の鍵（ローカル鍵／NIP-07 の選択）がある状態で取り込むと、投稿に使う鍵が
 * 別鍵に切り替わるので、作り直しと同じく二段階で確認してから実行する。
 * 既存の鍵が無い状態では従来どおり即時でよい。
 */
export function NsecImportForm({
  id,
  onImported,
}: {
  id: string;
  onImported: () => void;
}) {
  const [nsec, setNsec] = useState("");
  const [error, setError] = useState<string | null>(null);
  // 確認中かどうかと、確認を出した時点の鍵の状態（警告文の出し分けに使う）。
  const [confirming, setConfirming] = useState<{ replacingNip07: boolean } | null>(null);

  function doImport() {
    try {
      importNsec(nsec);
      setNsec("");
      setError(null);
      setConfirming(null);
      onImported();
    } catch {
      setConfirming(null);
      setError("nsec を読み取れませんでした。文字列を確認してください。");
    }
  }

  function handleImport() {
    // 既存の鍵がある場合は、まず警告を出して確認を挟む。
    const replacingNip07 = isNip07Selected();
    if (hasStoredKey() || replacingNip07) {
      setConfirming({ replacingNip07 });
      return;
    }
    doImport();
  }

  return (
    <>
      <label className="post-label" htmlFor={id}>
        すでに鍵（nsec）を持っている場合
      </label>
      <textarea
        id={id}
        className="post-textarea"
        value={nsec}
        onChange={(e) => {
          setNsec(e.target.value);
          // 入力を変えたら確認はやり直す（別鍵への警告として出し直す）。
          setConfirming(null);
        }}
        placeholder="nsec1…"
        rows={2}
        autoComplete="off"
      />
      {error !== null && <p className="post-error">{error}</p>}
      {confirming !== null ? (
        <>
          <p className="post-note">
            取り込むと、投稿に使う鍵が取り込んだ鍵に切り替わります。これまでの投稿は前の鍵のまま残ります。
            {confirming.replacingNip07
              ? "拡張側の鍵は拡張の中に残るので、あとから「ブラウザ拡張（NIP-07）の鍵を使う」を選び直せば、前の鍵でも投稿できます。"
              : "今の鍵（nsec）を保存していないと、前の鍵では二度と投稿できなくなります。"}
          </p>
          <button type="button" className="post-secondary" onClick={doImport}>
            本当に取り込む
          </button>
          <button
            type="button"
            className="post-secondary"
            onClick={() => setConfirming(null)}
          >
            やめる
          </button>
        </>
      ) : (
        <button
          type="button"
          className="post-secondary"
          onClick={handleImport}
          disabled={nsec.trim() === ""}
        >
          nsec を取り込む
        </button>
      )}
    </>
  );
}

/**
 * 鍵の変更通知を受けて handler を呼ぶフック。鍵の作成・取り込み・
 * 作り直し・NIP-07 切替は nostr/keys.ts の変更関数が通知するため、
 * どの画面（パネル）で操作しても、鍵を扱う全ての画面が読み直せる。
 */
export function useKeyChanged(handler: () => void): void {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;
  useEffect(() => {
    const listener = () => handlerRef.current();
    window.addEventListener(KEY_CHANGED_EVENT, listener);
    return () => window.removeEventListener(KEY_CHANGED_EVENT, listener);
  }, []);
}

/** 未鍵の初回に出す、鍵の用意フロー（新規作成／NIP-07／nsec 取り込み）。 */
export function KeySetup({
  onReady,
  nip07Available,
}: {
  onReady: () => void;
  nip07Available: boolean;
}) {
  // 取り込み欄の id は実体ごとに一意にする（複数パネルに同居するため）。
  const nsecFieldId = useId();

  function handleCreate() {
    generateAndStoreSecretKey();
    onReady();
  }

  function handleUseNip07() {
    setUseNip07(true);
    onReady();
  }

  return (
    <div className="post-card">
      <p className="post-done-title">はじめに、投稿用の鍵を用意します。</p>
      <p className="post-note">
        まぼろし写真館の投稿は Nostr の鍵で署名します。鍵はこのブラウザの中にだけ保存され、
        サーバには送られません。
      </p>

      <button type="button" className="post-submit" onClick={handleCreate}>
        新しい鍵を作る
      </button>

      {nip07Available && (
        <button type="button" className="post-secondary" onClick={handleUseNip07}>
          ブラウザ拡張（NIP-07）の鍵を使う
        </button>
      )}

      <NsecImportForm id={nsecFieldId} onImported={onReady} />
    </div>
  );
}

/** ローカル鍵（nsec）そのものの表示。無くすと投稿者として戻れなくなるため案内する。 */
export function NsecBackup() {
  const [nsec, setNsec] = useState<string | null>(null);
  return (
    <details className="post-backup">
      <summary>鍵（nsec）を表示する</summary>
      <p className="post-note">
        この鍵が投稿者としてのあなたの証明です。ブラウザのデータを消すと鍵も消えるので、
        大事な写真を投稿する前に保存しておいてください。他人には見せないでください。
      </p>
      {nsec === null ? (
        <button type="button" className="post-secondary" onClick={() => setNsec(exportNsec())}>
          nsec を表示する
        </button>
      ) : (
        <textarea className="post-textarea" value={nsec} readOnly rows={2} aria-label="秘密鍵（nsec）" />
      )}
    </details>
  );
}

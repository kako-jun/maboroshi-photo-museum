// 鍵まわりの共有 UI（投稿ページの PostComposer と、わたしページの MyPage で共用）。
//
// - useNip07Available: NIP-07 拡張の遅延注入に追随する再検出フック。
// - KeySetup: 未鍵の初回に出す、鍵の用意フロー（新規作成／NIP-07／nsec 取り込み）。
// - NsecImportForm: nsec 取り込みの入力部品（KeySetup と鍵の操作欄で共用）。
// - NsecBackup: ローカル鍵の控え（nsec エクスポート）。details 内の明示操作でのみ表示する。
//
// 鍵そのものの読み書き・署名は nostr/keys.ts の責務で、ここは表示と操作だけを持つ。

import { useEffect, useState } from "react";
import {
  exportNsec,
  generateAndStoreSecretKey,
  hasNip07,
  importNsec,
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

/** nsec 取り込みの入力（ラベル＋テキストエリア＋取り込みボタン）。取り込み成功で onImported を呼ぶ。 */
export function NsecImportForm({
  id,
  onImported,
}: {
  id: string;
  onImported: () => void;
}) {
  const [nsec, setNsec] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleImport() {
    try {
      importNsec(nsec);
      setNsec("");
      setError(null);
      onImported();
    } catch {
      setError("nsec を読み取れませんでした。文字列を確認してください。");
    }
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
        onChange={(e) => setNsec(e.target.value)}
        placeholder="nsec1…"
        rows={2}
        autoComplete="off"
      />
      {error !== null && <p className="post-error">{error}</p>}
      <button
        type="button"
        className="post-secondary"
        onClick={handleImport}
        disabled={nsec.trim() === ""}
      >
        nsec を取り込む
      </button>
    </>
  );
}

/** 未鍵の初回に出す、鍵の用意フロー（新規作成／NIP-07／nsec 取り込み）。 */
export function KeySetup({
  onReady,
  nip07Available,
}: {
  onReady: () => void;
  nip07Available: boolean;
}) {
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

      <NsecImportForm id="post-nsec" onImported={onReady} />
    </div>
  );
}

/** ローカル鍵の控え（nsec エクスポート）。無くすと投稿者として戻れなくなるため案内する。 */
export function NsecBackup() {
  const [nsec, setNsec] = useState<string | null>(null);
  return (
    <details className="post-backup">
      <summary>鍵の控え（nsec）を表示する</summary>
      <p className="post-note">
        この鍵が投稿者としてのあなたの証明です。ブラウザのデータを消すと鍵も消えるので、
        大事な写真を投稿する前に控えておいてください。他人には見せないでください。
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

// 投稿ページの投稿フォーム（React 島）。
//
// 流れ: 鍵の用意（未鍵の初回だけ）→ 場所を選ぶ → 面を選ぶ → 写真を選ぶ（複数可）→
// 一言（任意）→ 投稿する。投稿は「前処理フック（post/preprocess.ts）→ nostr.build へ
// アップロード → イベント構築（nostr/events.ts の純粋関数）→ 署名（nostr/keys.ts）→
// publish（nostr/client.ts）」の順で進み、成功したら場所ページへのリンクを出す。
// 写真は元の色のまま扱う（灰色化しない）。

import { useEffect, useRef, useState } from "react";
import { shortPubkey } from "../browse/parse.ts";
import { PLACES, findPlace } from "../data/places.ts";
import { publishEvent } from "../nostr/client.ts";
import { buildPhotoPostTemplate, type PostImage } from "../nostr/events.ts";
import {
  exportNsec,
  generateAndStoreSecretKey,
  getPublicKeyHex,
  hasNip07,
  hasStoredKey,
  importNsec,
  isNip07Enabled,
  setUseNip07,
  signTemplate,
} from "../nostr/keys.ts";
import { uploadImage } from "../nostr/upload.ts";
import { preprocessImage } from "./preprocess.ts";

interface SelectedPhoto {
  file: File;
  previewUrl: string;
}

type Phase =
  | { status: "idle" }
  | { status: "working"; label: string }
  | { status: "done" }
  | { status: "error"; message: string };

/**
 * NIP-07 拡張の有無。拡張の注入はページの読み込みより遅れることがあるため、
 * マウント後もしばらく（500ms 間隔で最大20回）再検出する。
 */
function useNip07Available(): boolean {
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

/** 場所ページの ?place= から初期選択を決める。定義に無い ID は先頭の場所に落とす。 */
function initialPlaceId(): string {
  const fallback = PLACES[0]?.id ?? "";
  if (typeof window === "undefined") return fallback;
  const requested = new URLSearchParams(window.location.search).get("place");
  return requested !== null && findPlace(requested) !== undefined ? requested : fallback;
}

export default function PostComposer() {
  const [keyReady, setKeyReady] = useState<boolean>(() => hasStoredKey() || isNip07Enabled());
  const [pubkey, setPubkey] = useState<string | null>(null);
  const [placeId, setPlaceId] = useState<string>(initialPlaceId);
  const [facetId, setFacetId] = useState<string>("");
  const [photos, setPhotos] = useState<SelectedPhoto[]>([]);
  const [caption, setCaption] = useState("");
  const [phase, setPhase] = useState<Phase>({ status: "idle" });
  const photosRef = useRef<SelectedPhoto[]>([]);
  photosRef.current = photos;
  // 二重送信防止の ref ガード。phase の state 反映は非同期なので、state だけでは
  // 連続クリックの2回目が反映前に素通りしうる。送信中は ref で即座に弾く。
  const submittingRef = useRef(false);
  const nip07Available = useNip07Available();

  const place = findPlace(placeId);
  const working = phase.status === "working";

  // 投稿に使う公開鍵の控え表示（短縮形）。鍵の用意ができたら読み直す。
  useEffect(() => {
    if (!keyReady) {
      setPubkey(null);
      return;
    }
    let cancelled = false;
    getPublicKeyHex()
      .then((hex) => {
        if (!cancelled) setPubkey(hex);
      })
      .catch(() => {
        if (!cancelled) setPubkey(null);
      });
    return () => {
      cancelled = true;
    };
  }, [keyReady]);

  // プレビュー URL の後片付け（アンマウント時）。
  useEffect(() => {
    return () => {
      for (const photo of photosRef.current) {
        URL.revokeObjectURL(photo.previewUrl);
      }
    };
  }, []);

  function handlePlaceChange(next: string) {
    setPlaceId(next);
    setFacetId("");
    setPhase({ status: "idle" });
  }

  function handleFilesSelected(list: FileList | null) {
    if (list === null) return;
    const added: SelectedPhoto[] = [...list].map((file) => ({
      file,
      previewUrl: URL.createObjectURL(file),
    }));
    if (added.length > 0) {
      setPhotos((prev) => [...prev, ...added]);
      setPhase({ status: "idle" });
    }
  }

  function handleRemovePhoto(index: number) {
    setPhotos((prev) => {
      const target = prev[index];
      if (target !== undefined) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((_, i) => i !== index);
    });
  }

  async function handleSubmit() {
    if (place === undefined || photos.length === 0 || working || submittingRef.current) return;
    submittingRef.current = true;
    try {
      const images: PostImage[] = [];
      for (let i = 0; i < photos.length; i++) {
        const photo = photos[i] as SelectedPhoto;
        setPhase({ status: "working", label: `写真を送っています（${i + 1}／${photos.length}枚）…` });
        const processed = await preprocessImage(photo.file);
        const uploaded = await uploadImage(processed);
        images.push({ url: uploaded.url, mime: uploaded.mime === "" ? undefined : uploaded.mime });
      }
      setPhase({ status: "working", label: "投稿を公開しています…" });
      const template = buildPhotoPostTemplate({
        placeId: place.id,
        facetId: facetId === "" ? null : facetId,
        caption,
        images,
      });
      const signed = await signTemplate(template);
      await publishEvent(signed);
      setPhase({ status: "done" });
    } catch (error) {
      setPhase({
        status: "error",
        message:
          error instanceof Error ? error.message : "投稿に失敗しました。もう一度お試しください。",
      });
    } finally {
      submittingRef.current = false;
    }
  }

  function handleReset() {
    for (const photo of photos) {
      URL.revokeObjectURL(photo.previewUrl);
    }
    setPhotos([]);
    setCaption("");
    setFacetId("");
    setPhase({ status: "idle" });
  }

  if (!keyReady) {
    return (
      <KeySetup
        onReady={() => setKeyReady(true)}
        nip07Available={nip07Available}
      />
    );
  }

  if (phase.status === "done" && place !== undefined) {
    return (
      <div className="post-card">
        <p className="post-done-title">投稿しました。</p>
        <p className="post-note">
          写真は Nostr に公開されました。反映には少し時間がかかることがあります。
        </p>
        <p>
          <a className="post-place-link" href={`/place/${place.id}/`}>
            {place.name}のページを見る
          </a>
        </p>
        <button type="button" className="post-secondary" onClick={handleReset}>
          続けて投稿する
        </button>
      </div>
    );
  }

  return (
    <div className="post-card">
      {pubkey !== null && (
        <p className="post-note">
          投稿者: {shortPubkey(pubkey)}
          {isNip07Enabled() ? "（ブラウザ拡張の鍵で署名します）" : ""}
        </p>
      )}

      <label className="post-label" htmlFor="post-place">
        場所
      </label>
      <select
        id="post-place"
        className="post-select"
        value={placeId}
        onChange={(e) => handlePlaceChange(e.target.value)}
        disabled={working}
      >
        {PLACES.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}（{p.eraNote}）
          </option>
        ))}
      </select>

      <label className="post-label" htmlFor="post-facet">
        写っている面
      </label>
      <select
        id="post-facet"
        className="post-select"
        value={facetId}
        onChange={(e) => setFacetId(e.target.value)}
        disabled={working}
      >
        <option value="">面を指定しない</option>
        {place?.facets.map((facet) => (
          <option key={facet.id} value={facet.id}>
            {facet.label}
          </option>
        ))}
      </select>

      <span className="post-label">写真</span>
      <label className="post-file-button">
        写真を選ぶ
        <input
          type="file"
          accept="image/*"
          multiple
          className="post-file-input"
          aria-label="写真を選ぶ"
          onChange={(e) => {
            handleFilesSelected(e.target.files);
            e.target.value = "";
          }}
          disabled={working}
        />
      </label>
      {photos.length > 0 && (
        <div className="post-previews">
          {photos.map((photo, index) => (
            <figure className="post-preview" key={photo.previewUrl}>
              <img src={photo.previewUrl} alt={`選択した写真 ${index + 1}`} />
              <button
                type="button"
                className="post-preview-remove"
                aria-label={`写真 ${index + 1} を取り消す`}
                onClick={() => handleRemovePhoto(index)}
                disabled={working}
              >
                ×
              </button>
            </figure>
          ))}
        </div>
      )}

      <label className="post-label" htmlFor="post-caption">
        一言（任意）
      </label>
      <textarea
        id="post-caption"
        className="post-textarea"
        value={caption}
        onChange={(e) => setCaption(e.target.value)}
        placeholder="いつの写真か、思い出など"
        rows={3}
        disabled={working}
      />

      {phase.status === "working" && <p className="post-note">{phase.label}</p>}
      {phase.status === "error" && <p className="post-error">{phase.message}</p>}

      <button
        type="button"
        className="post-submit"
        onClick={handleSubmit}
        disabled={working || photos.length === 0 || place === undefined}
      >
        投稿する
      </button>

      {!isNip07Enabled() && <NsecBackup />}
    </div>
  );
}

/** 未鍵の初回に出す、鍵の用意フロー（新規作成／NIP-07／nsec 取り込み）。 */
function KeySetup({
  onReady,
  nip07Available,
}: {
  onReady: () => void;
  nip07Available: boolean;
}) {
  const [nsec, setNsec] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleCreate() {
    generateAndStoreSecretKey();
    onReady();
  }

  function handleUseNip07() {
    setUseNip07(true);
    onReady();
  }

  function handleImport() {
    try {
      importNsec(nsec);
      onReady();
    } catch {
      setError("nsec を読み取れませんでした。文字列を確認してください。");
    }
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

      <label className="post-label" htmlFor="post-nsec">
        すでに鍵（nsec）を持っている場合
      </label>
      <textarea
        id="post-nsec"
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
    </div>
  );
}

/** ローカル鍵の控え（nsec エクスポート）。無くすと投稿者として戻れなくなるため案内する。 */
function NsecBackup() {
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

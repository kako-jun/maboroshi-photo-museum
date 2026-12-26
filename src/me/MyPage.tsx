// マイページ（React 島）。自分の鍵の状態と、自分の投稿を並べる場所。
//
// - 鍵の状態（ローカル鍵／NIP-07／未用意／NIP-07 を選んだのに拡張が無い）を
//   nostr/keys.ts の API で判定し、公開鍵（npub）の表示とコピー、鍵の操作
//   （nsec の表示・取り込み・NIP-07 切替・新規作成）を出す。鍵まわりの部品は
//   投稿ページと共有（post/KeySetup.tsx）。
// - 自分の表示名（kind:0）は表示に加えて編集もできる。取得は browse/profiles の
//   loadOwnDisplayName（EOSE 待ちの専用取得）、保存は saveDisplayName 経由で、
//   既存の kind:0 の name だけを差し替えて公開する。
// - 自分の投稿は browse/own-feed.ts で取得し、写真つきカードで新しい順に並べる。
//   読み込み中／0件／取得失敗の3状態を持つ。鍵が無い場合は投稿の代わりに
//   鍵の用意を案内する。
//
// 鍵の判定で getPublicKeyHex() を呼ぶのは、ローカル鍵があるか NIP-07 が
// 有効な場合だけに限る（鍵が無い状態で呼ぶと getOrCreateSecretKey 経由で
// 黙って鍵が作られてしまうため）。

import { useEffect, useRef, useState } from "react";
import { nip19 } from "nostr-tools";
import { usePanelContentRefresh } from "../browse/content-changed.ts";
import {
  loadEngagementCounts,
  type PostEngagementCounts,
} from "../browse/engagement.ts";
import MediaCard from "../browse/MediaCard.tsx";
import { loadOwnPosts } from "../browse/own-feed.ts";
import type { PhotoPost } from "../browse/parse.ts";
import { loadOwnDisplayName, saveDisplayName } from "../browse/profiles.ts";
import {
  generateAndStoreSecretKey,
  getPublicKeyHex,
  hasStoredKey,
  isNip07Enabled,
  isNip07Selected,
  setUseNip07,
} from "../nostr/keys.ts";
import {
  KeySetup,
  NsecBackup,
  NsecImportForm,
  useKeyChanged,
  useNip07Available,
} from "../post/KeySetup.tsx";

type KeyInfo =
  | { kind: "checking" }
  | { kind: "none" }
  | { kind: "local"; pubkey: string }
  | { kind: "nip07"; pubkey: string }
  // NIP-07 を使う設定なのに拡張が見つからない（署名が throw する状態）。
  | { kind: "nip07-unavailable" };

export default function MyPage() {
  const [keyInfo, setKeyInfo] = useState<KeyInfo>({ kind: "checking" });
  // 鍵の操作のたびに増やし、状態の判定と投稿の読み直しをやり直す。
  const [keyVersion, setKeyVersion] = useState(0);
  const nip07Available = useNip07Available();

  // 他のパネル（投稿等）で鍵が作られ・取り込まれ・切り替わったら、その場で
  // 状態を判定し直す（タブシェルではパネルが生き続けるため、自分の操作で
  // しか更新しないと、片方のパネルが古い鍵の状態を表示し続けてしまう）。
  useKeyChanged(() => setKeyVersion((n) => n + 1));
  // 他のパネルで投稿・場所追加があれば、次にこのパネルが表示されたときに
  // 自分の投稿を読み直す。
  usePanelContentRefresh("/me/", () => setKeyVersion((n) => n + 1));

  useEffect(() => {
    let cancelled = false;
    if (isNip07Enabled()) {
      getPublicKeyHex()
        .then((hex) => {
          if (!cancelled) setKeyInfo({ kind: "nip07", pubkey: hex });
        })
        .catch(() => {
          if (!cancelled) setKeyInfo({ kind: "nip07-unavailable" });
        });
    } else if (isNip07Selected()) {
      // フラグあり・拡張なし。署名は throw する状態なので、ローカル鍵の
      // 有無によらず「NIP-07 を選んだが今は使えていない」の案内を出す
      // （ローカル鍵が無い場合も、単なる未用意として扱わない）。
      setKeyInfo({ kind: "nip07-unavailable" });
    } else if (hasStoredKey()) {
      getPublicKeyHex()
        .then((hex) => {
          if (!cancelled) setKeyInfo({ kind: "local", pubkey: hex });
        })
        .catch(() => {
          if (!cancelled) setKeyInfo({ kind: "nip07-unavailable" });
        });
    } else {
      setKeyInfo({ kind: "none" });
    }
    return () => {
      cancelled = true;
    };
  }, [keyVersion, nip07Available]);

  const refresh = () => setKeyVersion((n) => n + 1);
  const pubkey =
    keyInfo.kind === "local" || keyInfo.kind === "nip07" ? keyInfo.pubkey : null;

  return (
    <>
      <KeySection
        keyInfo={keyInfo}
        nip07Available={nip07Available}
        onChanged={refresh}
      />
      <h2 className="me-posts-title">自分の投稿</h2>
      {pubkey !== null ? (
        <OwnPosts key={pubkey} pubkey={pubkey} reloadKey={keyVersion} />
      ) : keyInfo.kind === "none" ? (
        <p className="feed-status">
          鍵を用意すると、あなたの投稿がここに並びます。
        </p>
      ) : keyInfo.kind === "nip07-unavailable" ? (
        <p className="feed-status">
          ブラウザ拡張の鍵が使えるようになるか、拡張の鍵を使うのをやめると、あなたの投稿がここに並びます。
        </p>
      ) : (
        // 鍵の確認中は文言を出さず、最小高を確保した箱に骨組みだけを置く（スライス21）
        <div className="feed-status feed-reserve" aria-hidden="true">
          <span className="skel skel-feed-line" style={{ width: "82%" }} />
          <span className="skel skel-feed-line" style={{ width: "64%" }} />
          <span className="skel skel-feed-line" style={{ width: "71%" }} />
        </div>
      )}
    </>
  );
}

function KeySection({
  keyInfo,
  nip07Available,
  onChanged,
}: {
  keyInfo: KeyInfo;
  nip07Available: boolean;
  onChanged: () => void;
}) {
  if (keyInfo.kind === "checking") {
    // 確認中は文言を出さず、予約カードに骨組みだけを置く（スライス21）。
    // 骨組みは実表示の標準ケース（ローカル鍵あり・表示名は未設定・NIP-07
    // 拡張なし）の構造をなぞる: ラベルと注記、表示名の入力、npub、鍵の操作、
    // 鍵の表示、の並びと高さを実物に寄せ、確定時の伸びをほぼ無くす。
    // 高さの根拠は global.css の .key-checking のコメント参照。
    return (
      <div className="post-card key-checking" aria-hidden="true">
        <span className="post-label">
          <span className="skel" style={{ width: "30%", height: 13 }} />
        </span>
        <p className="post-note">
          <span className="skel" style={{ width: "88%", height: 13 }} />
          <br />
          <span className="skel" style={{ width: "62%", height: 13 }} />
        </p>
        <label className="post-label">
          <span className="skel" style={{ width: "34%", height: 13 }} />
        </label>
        <span className="skel skel-field" style={{ height: 50 }} />
        <p className="post-note">
          <span className="skel" style={{ width: "92%", height: 13 }} />
          <br />
          <span className="skel" style={{ width: "48%", height: 13 }} />
        </p>
        <span className="skel-button" />
        <span className="post-label">
          <span className="skel" style={{ width: "44%", height: 13 }} />
        </span>
        <span className="skel skel-field" style={{ height: 75 }} />
        <span className="skel-button" />
        <span className="post-label">
          <span className="skel" style={{ width: "26%", height: 13 }} />
        </span>
        <label className="post-label">
          <span className="skel" style={{ width: "58%", height: 13 }} />
        </label>
        <span className="skel skel-field" style={{ height: 75 }} />
        <span className="skel-button" />
        <span className="skel-button" />
        <div className="post-backup">
          <span className="skel" style={{ width: "52%", height: 13 }} />
        </div>
      </div>
    );
  }

  if (keyInfo.kind === "none") {
    return <KeySetup onReady={onChanged} nip07Available={nip07Available} />;
  }

  if (keyInfo.kind === "nip07-unavailable") {
    return (
      <div className="post-card">
        <span className="post-label">鍵の状態</span>
        <p className="post-note">
          ブラウザ拡張（NIP-07）の鍵を使う設定になっていますが、拡張が見つかりません。
          拡張を有効にするか、拡張の鍵を使うのをやめてください。
          {hasStoredKey()
            ? "やめると、このブラウザに保存されている鍵で投稿できるようになります。"
            : "やめると、新しい鍵の用意に進めます。"}
        </p>
        <button
          type="button"
          className="post-secondary"
          onClick={() => {
            setUseNip07(false);
            onChanged();
          }}
        >
          ブラウザ拡張の鍵を使うのをやめる
        </button>
      </div>
    );
  }

  const isNip07 = keyInfo.kind === "nip07";
  return (
    <div className="post-card">
      <span className="post-label">鍵の状態</span>
      <p className="post-note">
        {isNip07
          ? "ブラウザ拡張（NIP-07）の鍵で投稿します。秘密鍵は拡張の中にあり、このページでは扱いません。"
          : "このブラウザに保存されている鍵（ローカル鍵）で投稿します。"}
      </p>

      <NameEditor pubkey={keyInfo.pubkey} />

      <span className="post-label">あなたの公開鍵（npub）</span>
      <NpubDisplay pubkey={keyInfo.pubkey} />

      <span className="post-label">鍵の操作</span>
      {isNip07 ? (
        <button
          type="button"
          className="post-secondary"
          onClick={() => {
            setUseNip07(false);
            onChanged();
          }}
        >
          ブラウザ拡張の鍵を使うのをやめる
        </button>
      ) : (
        nip07Available && (
          <button
            type="button"
            className="post-secondary"
            onClick={() => {
              setUseNip07(true);
              onChanged();
            }}
          >
            ブラウザ拡張（NIP-07）の鍵を使う
          </button>
        )
      )}
      <NsecImportForm id="me-nsec" onImported={onChanged} />
      <RecreateKey isNip07={isNip07} onDone={onChanged} />
      {!isNip07 && <NsecBackup />}
    </div>
  );
}

type NameSavePhase =
  | { status: "idle" }
  | { status: "saving" }
  | { status: "done" }
  | { status: "error"; message: string };

/**
 * 自分の表示名の表示と編集（kind:0 の公開）。
 *
 * - 現在の名前（kind:0）が引ければ、公開鍵の上に併せて出す（引けなければ出さない）。
 *   取得は browse/profiles の loadOwnDisplayName（EOSE 待ちの専用取得）を使う。
 *   読み取り用の取得（部分結果でも前へ進む）だと応答の遅いリレーの kind:0 を
 *   取りこぼし、鍵を切り替えても名前が変わらないままになるため（スライス39）。
 * - 編集欄の初期値は現在の名前。ただし取得（EOSE 待ちで最長15秒）が終わる前に
 *   利用者が入力を始めた場合は、遅れて届いた取得結果で編集中の下書きを上書き
 *   しない（確定表示の名前は取得結果で更新する）。保存すると browse/profiles の
 *   saveDisplayName が最新 kind:0 を取得し、name だけを差し替えて公開する
 *   （他の項目は保持される）。
 * - 空の名前は保存不可（ボタンを無効化し、その旨を出す）。名前の削除は扱わない。
 * - 保存が成功したら画面の表示名もその場で更新する。失敗したら理由を出す。
 */
function NameEditor({ pubkey }: { pubkey: string }) {
  const [name, setName] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [phase, setPhase] = useState<NameSavePhase>({ status: "idle" });
  // 利用者がこの鍵の編集欄に入力を始めたかどうか。取得が遅れて届いたときに、
  // 編集中の下書きを守るための印（描画には使わないので ref で持つ）。
  const draftEditedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    draftEditedRef.current = false;
    setName(null);
    setDraft("");
    setPhase({ status: "idle" });
    loadOwnDisplayName(pubkey).then((current) => {
      if (cancelled) return;
      setName(current);
      // 入力を始めていたら下書きは利用者のものを残し、取得結果では
      // 上書きしない。入力が無ければ取得結果がそのまま初期値になる。
      if (!draftEditedRef.current) {
        setDraft(current ?? "");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [pubkey]);

  const trimmed = draft.trim();
  const canSave = trimmed !== "" && phase.status !== "saving";

  async function handleSave() {
    setPhase({ status: "saving" });
    try {
      await saveDisplayName(pubkey, trimmed);
      setName(trimmed);
      setPhase({ status: "done" });
    } catch (error) {
      setPhase({
        status: "error",
        message:
          error instanceof Error
            ? error.message
            : "表示名を保存できませんでした。もう一度お試しください。",
      });
    }
  }

  return (
    <>
      {name !== null && (
        <>
          <span className="post-label">あなたの表示名</span>
          <p className="post-note">{name}</p>
        </>
      )}
      <label className="post-label" htmlFor="me-display-name">
        表示名を設定する
      </label>
      <input
        id="me-display-name"
        className="post-textarea"
        type="text"
        value={draft}
        onChange={(event) => {
          draftEditedRef.current = true;
          setDraft(event.target.value);
          setPhase({ status: "idle" });
        }}
        placeholder="例: まぼろし太郎"
      />
      {trimmed === "" && (
        <p className="post-note">表示名を入力すると保存できます（空では保存できません）。</p>
      )}
      <button type="button" className="post-secondary" onClick={handleSave} disabled={!canSave}>
        {phase.status === "saving" ? "保存しています…" : "表示名を保存する"}
      </button>
      {phase.status === "done" && <p className="post-note">表示名を保存しました。</p>}
      {phase.status === "error" && <p className="post-error">{phase.message}</p>}
    </>
  );
}

/** 公開鍵（npub）の表示とコピー。npub は公開してよい鍵なので、そのまま見せる。 */
function NpubDisplay({ pubkey }: { pubkey: string }) {
  const [copied, setCopied] = useState(false);
  const npub = nip19.npubEncode(pubkey);

  useEffect(() => {
    setCopied(false);
  }, [pubkey]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(npub);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <>
      <textarea
        className="post-textarea"
        value={npub}
        readOnly
        rows={2}
        aria-label="あなたの公開鍵（npub）"
      />
      <button type="button" className="post-secondary" onClick={handleCopy}>
        公開鍵をコピーする
      </button>
      {copied && <p className="post-note">コピーしました。</p>}
    </>
  );
}

/**
 * 鍵の新規作成（作り直し）。投稿に使う鍵が切り替わるので、二段階で確認する。
 * 警告文は状態で出し分ける: ローカル鍵は鍵（nsec）を保存していないと前の鍵に戻れないが、
 * NIP-07 利用中は拡張側の鍵が残り、選び直せば戻れる（実態と違う警告を出さない）。
 */
function RecreateKey({ isNip07, onDone }: { isNip07: boolean; onDone: () => void }) {
  const [confirming, setConfirming] = useState(false);

  if (!confirming) {
    return (
      <button
        type="button"
        className="post-secondary"
        onClick={() => setConfirming(true)}
      >
        新しい鍵を作り直す
      </button>
    );
  }

  return (
    <>
      <p className="post-note">
        {isNip07
          ? "作り直すと、投稿に使う鍵が、このブラウザで新しく作る鍵に切り替わります。拡張側の鍵は拡張の中に残るので、あとから「ブラウザ拡張（NIP-07）の鍵を使う」を選び直せば、前の鍵でも投稿できます。"
          : "作り直すと、投稿に使う鍵が新しいものに切り替わります。これまでの投稿は前の鍵のまま残ります。今の鍵（nsec）を保存していないと、前の鍵では二度と投稿できなくなります。"}
      </p>
      <button
        type="button"
        className="post-secondary"
        onClick={() => {
          generateAndStoreSecretKey();
          setConfirming(false);
          onDone();
        }}
      >
        本当に新しい鍵を作る
      </button>
      <button
        type="button"
        className="post-secondary"
        onClick={() => setConfirming(false)}
      >
        やめる
      </button>
    </>
  );
}

type PostsState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; posts: PhotoPost[] };

/** 自分の投稿の一覧（読み込み中／0件／取得失敗の3状態）。 */
function OwnPosts({ pubkey, reloadKey }: { pubkey: string; reloadKey: number }) {
  const [state, setState] = useState<PostsState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  // 褒め数・コメント数（スライス51）。投稿が揃ったあとに一括で取得し、
  // カードへ初期値として渡す（カードごとに取得しない）。
  const [engagement, setEngagement] = useState<ReadonlyMap<string, PostEngagementCounts>>(
    new Map(),
  );

  useEffect(() => {
    let cancelled = false;
    // 読み直しの間は直前の表示を保つ（他の島と同じ作法。投稿済みの
    // 一覧を骨組みに戻して画面をちらつかせない）。骨組みにするのは
    // 初回と、失敗表示からの再試行だけ。
    setState((prev) => (prev.status === "ready" ? prev : { status: "loading" }));
    loadOwnPosts(pubkey)
      .then(async (posts) => {
        if (cancelled) return;
        setState({ status: "ready", posts });
        const counts = await loadEngagementCounts(posts.map((post) => post.id));
        if (!cancelled) setEngagement(counts);
      })
      .catch(() => {
        if (!cancelled) setState({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [pubkey, attempt, reloadKey]);

  if (state.status === "loading") {
    return (
      <div className="feed-status feed-reserve" aria-hidden="true">
        <span className="skel skel-feed-line" style={{ width: "82%" }} />
        <span className="skel skel-feed-line" style={{ width: "64%" }} />
        <span className="skel skel-feed-line" style={{ width: "71%" }} />
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="feed-status">
        <p>写真を読み込めませんでした。通信状態を確認して、もう一度お試しください。</p>
        <button type="button" className="feed-retry" onClick={() => setAttempt((n) => n + 1)}>
          もう一度読み込む
        </button>
      </div>
    );
  }

  if (state.posts.length === 0) {
    return (
      <p className="feed-status">
        まだ投稿がありません。もう行けない場所の写真を、<a href="/post/">投稿ページ</a>から送れます。
      </p>
    );
  }

  return (
    <div className="feed-grid">
      {state.posts.map((post) => (
        <MediaCard
          key={post.id}
          post={post}
          showAuthor={false}
          imageAlt="自分の投稿した写真"
          engagement={engagement.get(post.id)}
        />
      ))}
    </div>
  );
}

// 作品カードの「褒める」と「コメント」（スライス51・hanoba と同じ Nostr の仕組み）。
//
// - 褒める: NIP-25 の kind:7 リアクション。ボタンはトグルで、押すと送り、
//   もう一度押すと取り消す（kind:5）。件数と自分の状態は、操作のたびに
//   fetchReactionState で relay 由来の値に揃える（ローカルでの ±1 はしない。
//   hanoba の PostDetail と同じ作法）。
// - コメント: kind:1 の返信が作品の下にぶら下がる。開いたときに取得し、
//   古い順に並べる。自分のコメントは削除できる（確認つき）。
// - 件数の初期値は親グリッドの一括取得（browse/engagement.ts）から受け取る。
//   カードを操作した後は、そのカードの表示は自分の取得した値を正とし、
//   親の再取得では上書きしない（削除直後に relay の NIP-09 適用が遅れて
//   古い数が戻るのを防ぐ。他パネルのカードは親の再取得で新しくなる）。
// - 書き込みが成功したら notifyContentChanged で他のパネルへ知らせる
//   （既存の通知の作法に乗せる）。
// - 鍵が無い人は、投稿と同じく鍵の用意へ案内する（投稿ページの KeySetup）。
//   読み取りだけなら鍵は要らない（数は誰でも見える）。

import { useEffect, useRef, useState } from "react";
import {
  deleteComment,
  deleteReaction,
  fetchReactionState,
  fetchReplies,
  publishReaction,
  publishReply,
} from "../nostr/client.ts";
import {
  getExistingPublicKeyHex,
  getPublicKeyHex,
  hasStoredKey,
  isNip07Enabled,
} from "../nostr/keys.ts";
import { useKeyChanged } from "../post/KeySetup.tsx";
import { sortComments, toComments, type Comment } from "./comments.ts";
import { notifyContentChanged } from "./content-changed.ts";
import type { PostEngagementCounts } from "./engagement.ts";
import { formatDateTime, shortPubkey, type PhotoPost } from "./parse.ts";
import { loadAuthorNames } from "./profiles.ts";

function StarIcon({ filled }: { filled: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      aria-hidden="true"
      fill={filled ? "var(--gold)" : "none"}
      stroke={filled ? "var(--gold)" : "currentColor"}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26" />
    </svg>
  );
}

function CommentIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
    </svg>
  );
}

export default function PostEngagement({
  post,
  initial,
}: {
  post: PhotoPost;
  /** 親グリッドの一括取得による初期値。未取得の間は undefined（数は出さない）。 */
  initial?: PostEngagementCounts;
}) {
  const [reactionCount, setReactionCount] = useState<number | null>(
    initial?.reactionCount ?? null,
  );
  const [commentCount, setCommentCount] = useState<number | null>(initial?.commentCount ?? null);
  const [myReactionId, setMyReactionId] = useState<string | undefined>(initial?.myReactionId);
  // このカードを自分が操作したら、以後は自分の取得した値を正とする。
  const operatedRef = useRef(false);

  const [praising, setPraising] = useState(false);
  const [praiseError, setPraiseError] = useState<string | null>(null);
  const [showKeyGuide, setShowKeyGuide] = useState(false);

  const [open, setOpen] = useState(false);
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
  const [draft, setDraft] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [commentError, setCommentError] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);

  // 鍵の状態（他のパネルで鍵が用意・変更されたら読み直す）。
  const [keyVersion, setKeyVersion] = useState(0);
  useKeyChanged(() => setKeyVersion((n) => n + 1));
  const keyReady = hasStoredKey() || isNip07Enabled();

  // 自分の公開鍵（自分のコメントに削除ボタンを出すため）。鍵が無い・
  // 引けない場合は null（削除ボタンは出ない）。
  const [myPubkey, setMyPubkey] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    const existing = getExistingPublicKeyHex();
    if (existing !== undefined) {
      setMyPubkey(existing);
    } else if (isNip07Enabled()) {
      getPublicKeyHex()
        .then((pk) => {
          if (!cancelled) setMyPubkey(pk);
        })
        .catch(() => {
          /* 引けないだけ＝削除ボタンを出さない。 */
        });
    } else {
      setMyPubkey(null);
    }
    return () => {
      cancelled = true;
    };
  }, [keyVersion]);

  // 親の一括取得が届いたら初期値として取り込む（自分が操作した後は上書きしない）。
  useEffect(() => {
    if (initial === undefined || operatedRef.current) return;
    setReactionCount(initial.reactionCount);
    setCommentCount(initial.commentCount);
    setMyReactionId(initial.myReactionId);
  }, [initial]);

  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  async function loadComments(): Promise<void> {
    const events = await fetchReplies(post.id);
    const list = sortComments(toComments(events, post.id), "old");
    if (!aliveRef.current) return;
    setComments(list);
    setCommentCount(list.length);
    const resolved = await loadAuthorNames(list.map((c) => c.pubkey));
    if (aliveRef.current) setNames(resolved);
  }

  // コメント欄を初めて開いたときに取得する（閉じている間は取得しない）。
  useEffect(() => {
    if (open && comments === null) {
      void loadComments();
    }
    // loadComments は post.id だけに依存する（開閉のたびに走らせない）。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, comments === null, post.id]);

  async function togglePraise(): Promise<void> {
    if (praising) return;
    if (!keyReady) {
      setShowKeyGuide(true);
      return;
    }
    setPraising(true);
    setPraiseError(null);
    try {
      let deletedReactionId: string | undefined;
      if (myReactionId !== undefined) {
        // state 経由の myReactionId は次の setState で上書きされ得るため、削除対象 id を退避する。
        deletedReactionId = myReactionId;
        await deleteReaction(deletedReactionId);
      } else {
        await publishReaction(post.id, post.pubkey);
      }
      // 成否に関わらず relay 由来の値で揃える（ローカルでの ±1 演算はしない）。
      // 削除直後は relay の NIP-09 適用が非同期な場合があるため、削除確定
      // させた id を計算から除外する（hanoba と同じ）。
      const state = await fetchReactionState(
        post.id,
        deletedReactionId === undefined ? undefined : { excludeReactionId: deletedReactionId },
      );
      if (!aliveRef.current) return;
      operatedRef.current = true;
      setReactionCount(state.count);
      setMyReactionId(state.myReactionId);
      notifyContentChanged();
    } catch (error) {
      // 件数・状態は変更しない（失敗時に不正に減らした/増やしたままにしない）。
      if (aliveRef.current) {
        setPraiseError(
          error instanceof Error
            ? error.message
            : "うまくいきませんでした。通信状態を確認して、もう一度お試しください。",
        );
      }
    } finally {
      if (aliveRef.current) setPraising(false);
    }
  }

  async function submitComment(): Promise<void> {
    if (submitting || draft.trim() === "") return;
    if (!keyReady) {
      setShowKeyGuide(true);
      return;
    }
    setSubmitting(true);
    setCommentError(null);
    try {
      await publishReply({ content: draft, parentId: post.id });
      operatedRef.current = true;
      setDraft("");
      // 投稿できたら取り直して並べ直す（最も単純で正しい。hanoba と同じ）。
      await loadComments();
      notifyContentChanged();
    } catch (error) {
      if (aliveRef.current) {
        setCommentError(
          error instanceof Error
            ? error.message
            : "コメントを送れませんでした。通信状態を確認して、もう一度お試しください。",
        );
      }
    } finally {
      if (aliveRef.current) setSubmitting(false);
    }
  }

  async function removeComment(id: string): Promise<void> {
    setConfirmId(null);
    setRemovingId(id);
    setCommentError(null);
    try {
      await deleteComment(id);
      operatedRef.current = true;
      // relay から消えるまで間があるため、ローカル一覧から落とす（hanoba と同じ）。
      if (aliveRef.current) {
        setComments((prev) => (prev === null ? prev : prev.filter((c) => c.id !== id)));
        setCommentCount((prev) => (prev === null ? prev : Math.max(0, prev - 1)));
      }
      notifyContentChanged();
    } catch {
      if (aliveRef.current) {
        setCommentError("コメントを削除できませんでした。もう一度お試しください。");
      }
    } finally {
      if (aliveRef.current) setRemovingId(null);
    }
  }

  return (
    <div className="engage">
      <div className="engage-row">
        <button
          type="button"
          className={`engage-btn${myReactionId !== undefined ? " is-on" : ""}`}
          onClick={() => void togglePraise()}
          disabled={praising}
          aria-pressed={myReactionId !== undefined}
        >
          <StarIcon filled={myReactionId !== undefined} />
          <span>褒める</span>
          {reactionCount !== null && reactionCount > 0 && (
            <span className="engage-count">{reactionCount}</span>
          )}
        </button>
        <button
          type="button"
          className="engage-btn"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
        >
          <CommentIcon />
          <span>コメント</span>
          {commentCount !== null && commentCount > 0 && (
            <span className="engage-count">{commentCount}</span>
          )}
        </button>
      </div>

      <div aria-live="polite">
        {praiseError !== null && <p className="engage-error">{praiseError}</p>}
        {showKeyGuide && !keyReady && (
          <p className="engage-note">
            褒めたりコメントしたりするには鍵の用意が必要です。
            <a href="/post/">投稿ページ</a>で用意できます。
          </p>
        )}
      </div>

      {open && (
        <div className="comment-section">
          {comments === null ? (
            <div className="comment-status" aria-hidden="true">
              <span className="skel skel-feed-line" style={{ width: "82%" }} />
              <span className="skel skel-feed-line" style={{ width: "64%" }} />
            </div>
          ) : comments.length === 0 ? (
            <p className="comment-status">まだコメントはありません。</p>
          ) : (
            <ul className="comment-list">
              {comments.map((c) => {
                const isMine = myPubkey !== null && c.pubkey === myPubkey;
                return (
                  <li key={c.id} className="comment-item">
                    <p className="comment-meta">
                      <span className="comment-author">
                        {names.get(c.pubkey) ?? shortPubkey(c.pubkey)}
                      </span>
                      {" ／ "}
                      {formatDateTime(c.createdAt)}
                      {isMine && confirmId !== c.id && (
                        <button
                          type="button"
                          className="comment-delete"
                          onClick={() => setConfirmId(c.id)}
                        >
                          削除
                        </button>
                      )}
                    </p>
                    <p className="comment-body">{c.content}</p>
                    {isMine && confirmId === c.id && (
                      <div className="comment-confirm">
                        <span>このコメントを削除しますか？</span>
                        <button type="button" onClick={() => void removeComment(c.id)}>
                          削除する
                        </button>
                        <button type="button" onClick={() => setConfirmId(null)}>
                          やめる
                        </button>
                      </div>
                    )}
                    {removingId === c.id && (
                      <p className="comment-status">削除しています…</p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {commentError !== null && <p className="engage-error">{commentError}</p>}

          {keyReady ? (
            <div className="comment-form">
              <textarea
                className="post-textarea comment-input"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="コメントを書く"
                aria-label="コメントを書く"
                rows={2}
              />
              <div className="comment-form-row">
                <button
                  type="button"
                  className="comment-submit"
                  onClick={() => void submitComment()}
                  disabled={submitting || draft.trim() === ""}
                >
                  {submitting ? "送っています…" : "コメントする"}
                </button>
              </div>
            </div>
          ) : (
            <p className="engage-note">
              コメントするには鍵の用意が必要です。
              <a href="/post/">投稿ページ</a>で用意できます。
            </p>
          )}
        </div>
      )}
    </div>
  );
}

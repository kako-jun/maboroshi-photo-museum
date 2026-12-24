// トップページの実フィード欄（React 島）。ブラウザ側で Nostr リレーから
// タグ付き投稿を取得して並べる。読み込み中／0件／取得失敗の3状態を持つ。
// 写真は元の色のまま出す（灰色化しない）。意匠は global.css の .feed-* を使う。

import { useEffect, useState } from "react";
import { loadFeedPosts } from "./feed.ts";
import type { PhotoPost } from "./parse.ts";

type FeedState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; posts: PhotoPost[] };

export default function PhotoFeed() {
  const [state, setState] = useState<FeedState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    loadFeedPosts()
      .then((posts) => {
        if (!cancelled) setState({ status: "ready", posts });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  if (state.status === "loading") {
    return <p className="feed-status">写真を集めています…</p>;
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
        まだ写真が集まっていません。閉店した店、取り壊された建物、なくなった駅――もう行けない場所の写真が投稿されると、ここに並びます。最初の一枚をお待ちしています。
      </p>
    );
  }

  return (
    <div className="feed-grid">
      {state.posts.map((post) => (
        <article className="feed-card" key={post.id}>
          {post.imageUrls.map((url) => (
            <img key={url} src={url} alt={post.caption || "集まった写真"} loading="lazy" />
          ))}
          {post.caption !== "" && <p className="feed-caption">{post.caption}</p>}
          <p className="feed-meta">
            {post.authorLabel} ／ {post.dateLabel}
            {post.takenLabel !== null && <> ／ {post.takenLabel}</>}
          </p>
        </article>
      ))}
    </div>
  );
}

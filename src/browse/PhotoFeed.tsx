// トップページの実フィード欄（React 島）。ブラウザ側で Nostr リレーから
// タグ付き投稿を取得して並べる。読み込み中／0件／取得失敗の3状態を持つ。
// 読み込み中は文言を出さず、最小高（.feed-reserve）を確保した箱に骨組み
// だけを置き、差し替えても下が動かないようにする（スライス21）。
// 予約は読み込み中だけのもので、状態が確定したら（0件・取得失敗）箱は
// 中身なりの高さに縮む（スライス28）。
// 写真は元の色のまま出す（灰色化しない）。意匠は global.css の .feed-* を使う。

import { useEffect, useState } from "react";
import { usePanelContentRefresh } from "./content-changed.ts";
import { loadEngagementCounts, type PostEngagementCounts } from "./engagement.ts";
import { loadFeedPosts } from "./feed.ts";
import type { PhotoPost } from "./parse.ts";
import PostEngagement from "./PostEngagement.tsx";

type FeedState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; posts: PhotoPost[] };

export default function PhotoFeed() {
  const [state, setState] = useState<FeedState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  // 褒め数・コメント数（スライス51）。投稿が揃ったあとに一括で取得し、
  // カードへ初期値として渡す（カードごとに取得しない）。
  const [engagement, setEngagement] = useState<ReadonlyMap<string, PostEngagementCounts>>(
    new Map(),
  );

  // 他のパネルで投稿があれば、次にこのパネルが表示されたときに読み直す。
  usePanelContentRefresh("/", () => setAttempt((n) => n + 1));

  useEffect(() => {
    let cancelled = false;
    // 表示済みのデータを読み直す間は、前の表示を保つ（PlaceCards と同じ作法）。
    setState((prev) => (prev.status === "ready" ? prev : { status: "loading" }));
    loadFeedPosts()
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
  }, [attempt]);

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
            {post.takenLabel !== null && (
              <>
                <span className="feed-taken">{post.takenLabel}</span>
                {" ／ "}
              </>
            )}
            {post.authorLabel} ／ {post.dateLabel}
          </p>
          <PostEngagement post={post} initial={engagement.get(post.id)} />
        </article>
      ))}
    </div>
  );
}

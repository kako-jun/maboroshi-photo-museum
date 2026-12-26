// 投稿カード（写真・生成物）の共通描画。
//
// 場所ページ（PlaceDetail）とマイページ（MyPage の自分の投稿）で使う。
// メディアは元の色のまま出す（灰色化しない）。生成物のカードには
// 「AI生成」バッジを付け、動画はその場で再生できる <video> で出し、
// 長さが分かれば時間チップを重ねる（スライス50）。
//
// メタ行の作法（kako、2026-12-26）: 主役は撮影年。投稿日はどうでも
// いいので目立たせない（日付だけ・時刻なし・補助色のまま後ろに置く）。
// 生成物に撮影年は付かない。
// メタ行の下には「褒める／コメント」（PostEngagement、スライス51）を出す。

import type { PostEngagementCounts } from "./engagement.ts";
import { formatDurationSec, type PhotoPost } from "./parse.ts";
import PostEngagement from "./PostEngagement.tsx";

export default function MediaCard({
  post,
  showAuthor = true,
  imageAlt,
  engagement,
}: {
  post: PhotoPost;
  /** 著者名をメタ行に出すか（マイページの自分の投稿では出さない）。 */
  showAuthor?: boolean;
  /** 画像の alt の既定文言（一言が無い場合）。 */
  imageAlt: string;
  /**
   * 褒め数・コメント数の一括取得の初期値（スライス51）。グリッド側が
   * browse/engagement.ts で取得して渡す。未取得の間は undefined で、
   * ボタンは先に出て数だけ後から付く。
   */
  engagement?: PostEngagementCounts;
}) {
  return (
    <article className="feed-card">
      {post.media.map((item) => (
        <div className="feed-media" key={item.url}>
          {item.isVideo ? (
            <video src={item.url} controls preload="metadata" playsInline />
          ) : (
            <img src={item.url} alt={post.caption || imageAlt} loading="lazy" />
          )}
          {post.generated && <span className="feed-badge-generated">AI生成</span>}
          {item.isVideo && item.durationSec !== null && (
            <span className="feed-video-chip">▶ {formatDurationSec(item.durationSec)}</span>
          )}
        </div>
      ))}
      {post.caption !== "" && <p className="feed-caption">{post.caption}</p>}
      <p className="feed-meta">
        {post.takenLabel !== null && (
          <>
            <span className="feed-taken">{post.takenLabel}</span>
            {" ／ "}
          </>
        )}
        {showAuthor && <>{post.authorLabel} ／ </>}
        {post.dateLabel}
      </p>
      <PostEngagement post={post} initial={engagement} />
    </article>
  );
}

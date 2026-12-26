// 場所ページの実データ欄（React 島）。ブラウザ側で Nostr リレーから
// その場所の写真投稿を取得し、集まり具合（集まった写真の枚数・協力者数、
// 実投稿から算出）と写真一覧を出す。進み具合は写真の枚数で出す
// （面の充足で測る仕様は 2026-12-24 に全廃）。
// 生成物（AI 生成の画像・動画、スライス50）は写真とは分けて下の
// 「生成された姿」の区画に出し、集まり具合には数えない。生成が
// 0件の場所では区画自体を出さない。
// 読み込み中／0件／取得失敗の3状態は PhotoFeed と同じ流儀。
// 読み込み中は文言を出さず、実表示と同じ構造の骨組み（集まり具合＋写真領域の
// 予約箱）を出す。取得に失敗したら骨組みはやめ、失敗表示に切り替える
// （骨組みのままだと「まだ読み込み中」に見えるため。スライス25）。
// 高さの確保は読み込み中だけのもので、状態が確定したら（取得失敗・0件）
// 箱は中身なりの高さに縮む（スライス28）。
// 写真は元の色のまま出す（灰色化しない）。意匠は global.css の .place-* / .feed-* を使う。

import { useEffect, useState } from "react";
import type { Place } from "../data/places.ts";
import { loadEngagementCounts, type PostEngagementCounts } from "./engagement.ts";
import { summarizePlaceGathering } from "./gathering.ts";
import MediaCard from "./MediaCard.tsx";
import { loadPlacePosts, type PlacePosts } from "./place-feed.ts";
import PlaceMiniMap from "./PlaceMiniMap.tsx";

type PlaceState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; data: PlacePosts };

export default function PlaceDetail({ place }: { place: Place }) {
  const [state, setState] = useState<PlaceState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  // 褒め数・コメント数（スライス51）。投稿が揃ったあとに一括で取得し、
  // カードへ初期値として渡す（カードごとに取得しない）。
  const [engagement, setEngagement] = useState<ReadonlyMap<string, PostEngagementCounts>>(
    new Map(),
  );

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    loadPlacePosts(place.id)
      .then(async (data) => {
        if (cancelled) return;
        setState({ status: "ready", data });
        const counts = await loadEngagementCounts(
          [...data.posts, ...data.generatedPosts].map((post) => post.id),
        );
        if (!cancelled) setEngagement(counts);
      })
      .catch(() => {
        if (!cancelled) setState({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [attempt, place.id]);

  if (state.status === "loading") {
    return (
      <div>
        <PlaceDetailSkeleton place={place} />
        <div className="feed-status feed-reserve" aria-hidden="true">
          <span className="skel skel-feed-line" style={{ width: "82%" }} />
          <span className="skel skel-feed-line" style={{ width: "64%" }} />
          <span className="skel skel-feed-line" style={{ width: "71%" }} />
        </div>
      </div>
    );
  }

  if (state.status === "error") {
    // 取得に失敗したら骨組みはやめ、失敗表示に切り替える（スライス25）。
    // 高さは確保せず、失敗文＋再試行ボタンなりの高さにする（スライス28）。
    return (
      <div className="feed-status place-detail-error">
        <p>写真を読み込めませんでした。通信状態を確認して、もう一度お試しください。</p>
        <button type="button" className="feed-retry" onClick={() => setAttempt((n) => n + 1)}>
          もう一度読み込む
        </button>
      </div>
    );
  }

  const { posts, generatedPosts, location } = state.data;
  const gathering = summarizePlaceGathering(posts);

  return (
    <>
      {location !== undefined && (
        <section className="place-pin" aria-label="場所のピン">
          <h2 className="place-section-title">場所のピン</h2>
          <PlaceMiniMap lat={location.lat} lng={location.lng} name={place.name} />
          <p className="feed-meta">
            緯度 {location.lat}、経度 {location.lng}（<a href="/map/">地図で見る</a>）
          </p>
        </section>
      )}

      <section className="place-gathering" aria-label="集まり具合">
        <div className="place-gathering-head">
          <span>
            集まった写真 <b>{gathering.photoCount}枚</b>
          </span>
        </div>
        <div className="coop place-coop">
          {gathering.contributorCount > 0 ? (
            <span>
              <b>{gathering.contributorCount}人</b>が協力中
            </span>
          ) : (
            <span>写真を募集中</span>
          )}
          {gathering.latestPost !== null && (
            <span>{gathering.latestPost.authorLabel}さんが写真を寄せました</span>
          )}
        </div>
      </section>

      <h2 className="place-section-title">集まった写真</h2>
      <p className="place-section-note">投稿された本物の写真です。この場所の記録になります。</p>

      {posts.length === 0 ? (
        <p className="feed-status">
          この場所の写真はまだ集まっていません。残っている写真をお持ちの方は、最初の一枚をお待ちしています。
        </p>
      ) : (
        <div className="feed-grid">
          {posts.map((post) => (
            <MediaCard
              key={post.id}
              post={post}
              imageAlt="集まった写真"
              engagement={engagement.get(post.id)}
            />
          ))}
        </div>
      )}

      {generatedPosts.length > 0 && (
        <>
          <h2 className="place-section-title">生成された姿</h2>
          <p className="place-section-note">
            集まった写真をもとに、みんながAIで生成した画像・動画です。写真とは分けて並び、1点ごとに「AI生成」の印が付きます。
          </p>
          <div className="feed-grid">
            {generatedPosts.map((post) => (
              <MediaCard
                key={post.id}
                post={post}
                imageAlt="生成された姿"
                engagement={engagement.get(post.id)}
              />
            ))}
          </div>
        </>
      )}
    </>
  );
}

/**
 * 集まり具合の欄の骨組み（スライス21）。実表示と同じ箱・同じ行で作り、
 * 数値だけを骨組みに置き換える。汎用場所ページ（DynamicPlacePage）でも、
 * 定義が引ける前の骨組みとして使う。
 */
export function GatheringSkeleton() {
  return (
    <section className="place-gathering" aria-hidden="true">
      <div className="place-gathering-head">
        <span className="skel skel-gathering-head" />
      </div>
      <div className="coop place-coop">
        <span className="skel skel-coop" />
      </div>
    </section>
  );
}

/**
 * 場所ページの実データ欄の骨組み一式（スライス21）。定義でピンが判明している
 * 場所はピンの欄（地図の箱）も先に確保し、集まり具合と「集まった写真」の
 * 見出しまでを実表示と同じ並びで置く。写真領域そのものは呼び出し側が
 * .feed-reserve の箱で確保する。
 */
function PlaceDetailSkeleton({ place }: { place: Place }) {
  return (
    <>
      {place.location !== undefined && (
        <section className="place-pin" aria-hidden="true">
          <h2 className="place-section-title">場所のピン</h2>
          <div className="place-pin-map" />
          <p className="feed-meta">
            <span className="skel" style={{ width: "55%", height: 11 }} />
          </p>
        </section>
      )}
      <GatheringSkeleton />
      <h2 className="place-section-title">集まった写真</h2>
    </>
  );
}

// 場所ページの実データ欄（React 島）。ブラウザ側で Nostr リレーから
// その場所の写真投稿を取得し、復元ゲージ（実投稿から算出）と写真一覧を出す。
// 読み込み中／0件／取得失敗の3状態は PhotoFeed と同じ流儀。
// 写真は元の色のまま出す（灰色化しない）。意匠は global.css の .place-* / .feed-* を使う。

import { useEffect, useState } from "react";
import type { Place } from "../data/places.ts";
import { computeGauge } from "../state/gauge.ts";
import { summarizePlaceGathering } from "./gathering.ts";
import { loadPlacePosts, type PlacePosts } from "./place-feed.ts";
import PlaceMiniMap from "./PlaceMiniMap.tsx";

type PlaceState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; data: PlacePosts };

export default function PlaceDetail({ place }: { place: Place }) {
  const [state, setState] = useState<PlaceState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    loadPlacePosts(place.id)
      .then((data) => {
        if (!cancelled) setState({ status: "ready", data });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [attempt, place.id]);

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

  const { posts, metas, location } = state.data;
  const gauge = computeGauge(place, metas);
  const gathering = summarizePlaceGathering(posts);
  const filled = new Set(gauge.filledFacetIds);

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

      <section className="place-gauge" aria-label="復元ゲージ">
        <div className="place-gauge-head">
          <span>復元ゲージ {gauge.percent}%</span>
          <span>{gauge.isUnlocked ? "幻想モード解放済み" : `あと${gauge.remainingCount}面`}</span>
        </div>
        <div className="place-bar">
          <i style={{ width: `${gauge.percent}%` }} />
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
        <ul className="place-facets">
          {place.facets.map((facet) => {
            const isFilled = filled.has(facet.id);
            return (
              <li
                key={facet.id}
                className={isFilled ? "is-filled" : undefined}
                aria-label={`${facet.label}：${isFilled ? "集まっています" : "まだ集まっていません"}`}
              >
                <span className="place-facet-mark" aria-hidden="true">
                  {isFilled ? "✓" : "✗"}
                </span>
                {facet.label}
              </li>
            );
          })}
        </ul>
      </section>

      <h2 className="place-section-title">この場所の写真</h2>

      {posts.length === 0 ? (
        <p className="feed-status">
          この場所の写真はまだ集まっていません。残っている写真をお持ちの方は、最初の一枚をお待ちしています。
        </p>
      ) : (
        <div className="feed-grid">
          {posts.map((post) => (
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
      )}
    </>
  );
}

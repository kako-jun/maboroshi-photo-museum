// 場所ページの実データ欄（React 島）。ブラウザ側で Nostr リレーから
// その場所の写真投稿を取得し、復元ゲージ（実投稿から算出）と写真一覧を出す。
// 読み込み中／0件／取得失敗の3状態は PhotoFeed と同じ流儀。
// 読み込み中は文言を出さず、実表示と同じ構造の骨組み（ゲージ＋写真領域の
// 予約箱）を出す。取得失敗時も骨組みを残し、失敗は写真領域の予約箱の中で
// 伝え、状態が切り替わっても高さが変わらないようにする（スライス21）。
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
    return (
      <>
        <PlaceDetailSkeleton place={place} />
        <div className="feed-status feed-reserve" aria-hidden="true">
          <span className="skel skel-feed-line" style={{ width: "82%" }} />
          <span className="skel skel-feed-line" style={{ width: "64%" }} />
          <span className="skel skel-feed-line" style={{ width: "71%" }} />
        </div>
      </>
    );
  }

  if (state.status === "error") {
    return (
      <>
        <PlaceDetailSkeleton place={place} />
        <div className="feed-status feed-reserve">
          <p>写真を読み込めませんでした。通信状態を確認して、もう一度お試しください。</p>
          <button type="button" className="feed-retry" onClick={() => setAttempt((n) => n + 1)}>
            もう一度読み込む
          </button>
        </div>
      </>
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
        <p className="feed-status feed-reserve">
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

/**
 * ゲージ欄の骨組み（スライス21）。実表示と同じ箱・同じ行で作り、数値と
 * 充足の印だけを骨組みに置き換える。面のラベルは定義にある実データなので
 * そのまま見せる。汎用場所ページ（DynamicPlacePage）でも、定義が引ける前の
 * 骨組みとして facets なしで使う。
 */
export function GaugeSkeleton({ facets }: { facets?: Place["facets"] }) {
  return (
    <section className="place-gauge" aria-hidden="true">
      <div className="place-gauge-head">
        <span className="skel skel-gauge-head" />
        <span className="skel skel-gauge-head" />
      </div>
      <div className="place-bar" />
      <div className="coop place-coop">
        <span className="skel skel-coop" />
      </div>
      {facets !== undefined && (
        <ul className="place-facets">
          {facets.map((facet) => (
            <li key={facet.id}>
              <span className="skel skel-facet-mark" />
              {facet.label}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * 場所ページの実データ欄の骨組み一式（スライス21）。定義でピンが判明している
 * 場所はピンの欄（地図の箱）も先に確保し、ゲージと「この場所の写真」の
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
      <GaugeSkeleton facets={place.facets} />
      <h2 className="place-section-title">この場所の写真</h2>
    </>
  );
}

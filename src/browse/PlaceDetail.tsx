// 場所ページの実データ欄（React 島）。ブラウザ側で Nostr リレーから
// その場所の写真投稿を取得し、集まり具合（集まった写真の枚数・協力者数、
// 実投稿から算出）と写真一覧を出す。進み具合は写真の枚数で出す
// （面の充足で測る仕様は 2026-12-24 に全廃）。
// 読み込み中／0件／取得失敗の3状態は PhotoFeed と同じ流儀。
// 読み込み中は文言を出さず、実表示と同じ構造の骨組み（集まり具合＋写真領域の
// 予約箱）を出す。取得に失敗したら骨組みはやめ、骨組み一式と同じ高さを
// 確保した箱の中で失敗を伝える（骨組みのままだと「まだ読み込み中」に
// 見えるため。スライス25）。状態が切り替わっても高さが変わらないように
// する（スライス21）。
// 写真は元の色のまま出す（灰色化しない）。意匠は global.css の .place-* / .feed-* を使う。

import { useEffect, useRef, useState } from "react";
import type { Place } from "../data/places.ts";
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
  // 失敗表示の箱に確保する高さ。読み込み中の骨組み一式の実高さを測っておき、
  // 失敗に切り替わっても下が動かないようにする（スライス25）。骨組みは
  // 折り返しで高さが変わりうるため、固定値でなく実測を使う。
  const [reservedHeight, setReservedHeight] = useState<number | null>(null);
  const skeletonRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (state.status !== "loading") return;
    const measure = () => {
      if (skeletonRef.current !== null) {
        setReservedHeight(skeletonRef.current.offsetHeight);
      }
    };
    measure();
    // 骨組みには実テキスト（場所の名前など）が含まれ、Webフォントの
    // 読み込みが終わると折り返しが変わって高さも変わりうる。マウント直後の
    // 実測だけだとフォント確定前の高さで固定してしまうため、フォントの
    // 読み込み完了後にも測り直す（読み込み中のみ）。
    let cancelled = false;
    document.fonts?.ready.then(
      () => {
        if (!cancelled) measure();
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [state.status]);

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
      <div ref={skeletonRef}>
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
    // 取得に失敗したら骨組みはやめ、骨組み一式と同じ高さの箱で失敗を
    // 伝える（スライス25）。
    return (
      <div
        className="feed-status place-detail-error"
        style={reservedHeight !== null ? { minHeight: reservedHeight } : undefined}
      >
        <p>写真を読み込めませんでした。通信状態を確認して、もう一度お試しください。</p>
        <button type="button" className="feed-retry" onClick={() => setAttempt((n) => n + 1)}>
          もう一度読み込む
        </button>
      </div>
    );
  }

  const { posts, location } = state.data;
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
 * 場所はピンの欄（地図の箱）も先に確保し、集まり具合と「この場所の写真」の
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
      <h2 className="place-section-title">この場所の写真</h2>
    </>
  );
}

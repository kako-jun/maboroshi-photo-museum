// トップページの場所一覧（React 島）。ブラウザ側で Nostr リレーから
// 全場所ぶんの写真投稿をまとめて取得し、場所ごとの復元ゲージ（実投稿から算出）を
// カードで出す。読み込み中はカードの骨組み、取得失敗時は数値を出さず短い注記に倒す。
// 場所の定義は data/places.ts が正本で、ここでは props で受け取るだけ。
// 意匠は global.css の .card 系（従来トップにあったカードの体裁そのまま）を使う。

import { useEffect, useState } from "react";
import type { Place } from "../data/places.ts";
import { computeGauge, type GaugeStatus } from "../state/gauge.ts";
import { loadAllPlacePosts, type PlacePosts } from "./place-feed.ts";

/** サムネイル色ブロックのクラス（実写真が無い間の仮置き）。場所の並び順で割り当てる。 */
const THUMB_CLASSES = ["t1", "t2", "t3", "t4"] as const;

const EMPTY_POSTS: PlacePosts = { posts: [], metas: [] };

type CardsState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; byPlace: ReadonlyMap<string, PlacePosts> };

interface PlaceCardData {
  place: Place;
  thumbClass: string;
  photoCount: number;
  gauge: GaugeStatus;
}

export default function PlaceCards({ places }: { places: readonly Place[] }) {
  const [state, setState] = useState<CardsState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    loadAllPlacePosts()
      .then((byPlace) => {
        if (!cancelled) setState({ status: "ready", byPlace });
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
      <>
        <h2 className="place-list-title">最近集まっている場所</h2>
        {places.map((place, i) => (
          <div className="card" key={place.id} aria-hidden="true">
            <div className={`thumb ${(THUMB_CLASSES[i % THUMB_CLASSES.length] ?? "t1")} is-skeleton`} />
            <div className="info">
              <div className="name">{place.name}</div>
              <div className="sub">
                {place.eraNote} ／ 写真 <span className="skel skel-count" />
              </div>
              <div className="bar" />
              <div className="meta">
                <span className="skel skel-meta" />
                <span className="skel skel-meta" />
              </div>
            </div>
          </div>
        ))}
      </>
    );
  }

  if (state.status === "error") {
    return (
      <div className="feed-status place-list-error">
        <p>場所の集まり具合を読み込めませんでした。通信状態を確認して、もう一度お試しください。</p>
        <button type="button" className="feed-retry" onClick={() => setAttempt((n) => n + 1)}>
          もう一度読み込む
        </button>
      </div>
    );
  }

  const cards: PlaceCardData[] = places.map((place, i) => {
    const entry = state.byPlace.get(place.id) ?? EMPTY_POSTS;
    return {
      place,
      thumbClass: (THUMB_CLASSES[i % THUMB_CLASSES.length] ?? "t1"),
      photoCount: entry.posts.length,
      gauge: computeGauge(place, entry.metas),
    };
  });
  const gathering = cards.filter((c) => !c.gauge.isUnlocked);
  const revived = cards.filter((c) => c.gauge.isUnlocked);

  return (
    <>
      {gathering.length > 0 && (
        <>
          <h2 className="place-list-title">最近集まっている場所</h2>
          {gathering.map((card) => (
            <PlaceCard key={card.place.id} card={card} />
          ))}
        </>
      )}
      {revived.length > 0 && (
        <>
          <h2 className="place-list-title">蘇った場所</h2>
          {revived.map((card) => (
            <PlaceCard key={card.place.id} card={card} />
          ))}
        </>
      )}
    </>
  );
}

function PlaceCard({ card }: { card: PlaceCardData }) {
  const { place, thumbClass, photoCount, gauge } = card;
  return (
    <a className="card" href={`/place/${place.id}/`}>
      <div className={`thumb ${thumbClass}`} />
      <div className="info">
        <div className="name">{place.name}</div>
        <div className="sub">
          {gauge.isUnlocked ? "幻想モード解放済み" : place.eraNote} ／ 写真 {photoCount}枚
        </div>
        <div className="bar">
          <i style={{ width: `${gauge.percent}%` }} />
        </div>
        <div className="meta">
          <span>復元ゲージ {gauge.percent}%</span>
          <span>{gauge.isUnlocked ? "往時を見られる" : `あと${gauge.remainingCount}面`}</span>
        </div>
      </div>
    </a>
  );
}

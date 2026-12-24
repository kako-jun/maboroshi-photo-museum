// トップページの場所一覧（React 島）。ブラウザ側で Nostr リレーから
// 全場所ぶんの写真投稿をまとめて取得し、場所ごとの復元ゲージ（実投稿から算出）と
// 協力の様子（みんなで集めた面・協力者数・最新の寄せ手）をカードで出す。
// 読み込み中は実カードと同じ構造の骨組み（協力の行・末尾の追加導線まで含む）を
// 出し、取得失敗時は骨組みを残したまま末尾の箱で失敗を伝える。どの状態でも
// 全体の高さが変わらず、下の要素が動かないようにする（スライス21）。
// 場所の一覧は「組み込み定義＋定義イベント」の統合（place-feed の
// loadAllPlaceDataShared が同じ取得から返す）で、利用者が追加した場所も
// カードに出る。一覧の末尾には場所の追加導線（AddPlaceForm）を置く。
// 取得はトップの他の島（協力ストリップ・活動ログ）と共有し、集計は
// browse/gathering.ts の純粋関数に寄せる。
// 意匠は global.css の .card 系（ドラクエ風テーマのウィンドウ）を使う。

import { useEffect, useState } from "react";
import type { Place } from "../data/places.ts";
import AddPlaceForm from "../post/AddPlaceForm.tsx";
import { computeGauge, type GaugeStatus } from "../state/gauge.ts";
import { summarizePlaceGathering, type PlaceGathering } from "./gathering.ts";
import { loadAllPlaceDataShared, type AllPlaceData, type PlacePosts } from "./place-feed.ts";
import { placePageHref } from "./place-definitions.ts";

const EMPTY_POSTS: PlacePosts = { posts: [], metas: [] };

type CardsState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; data: AllPlaceData };

interface PlaceCardData {
  place: Place;
  gauge: GaugeStatus;
  gathering: PlaceGathering;
}

export default function PlaceCards({ places }: { places: readonly Place[] }) {
  const [state, setState] = useState<CardsState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [showAddForm, setShowAddForm] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    loadAllPlaceDataShared()
      .then((data) => {
        if (!cancelled) setState({ status: "ready", data });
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
        {places.map((place) => (
          <SkeletonPlaceCard key={place.id} place={place} named />
        ))}
        <div className="win add-place-entry" aria-hidden="true">
          <p className="add-place-lead">
            <span className="skel" style={{ width: "68%", height: 13 }} />
          </p>
          <span className="skel-button" />
        </div>
      </>
    );
  }

  if (state.status === "error") {
    return (
      <>
        <h2 className="place-list-title">最近集まっている場所</h2>
        {places.map((place) => (
          <SkeletonPlaceCard key={place.id} />
        ))}
        <div className="win place-list-error-box">
          <p>場所の集まり具合を読み込めませんでした。通信状態を確認して、もう一度お試しください。</p>
          <button type="button" className="feed-retry" onClick={() => setAttempt((n) => n + 1)}>
            もう一度読み込む
          </button>
        </div>
      </>
    );
  }

  const cards: PlaceCardData[] = state.data.places.map((place) => {
    const entry = state.data.byPlace.get(place.id) ?? EMPTY_POSTS;
    return {
      place,
      gauge: computeGauge(place, entry.metas),
      gathering: summarizePlaceGathering(entry.posts),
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
      <div className="win add-place-entry">
        {showAddForm ? (
          <AddPlaceForm onCancel={() => setShowAddForm(false)} />
        ) : (
          <>
            <p className="add-place-lead">集めたい場所は、どなたでも追加できます。</p>
            <button type="button" className="post-secondary" onClick={() => setShowAddForm(true)}>
              場所を追加する
            </button>
          </>
        )}
      </div>
    </>
  );
}

/**
 * 実カードと同じ構造の骨組み（スライス21）。名前・時代メモ・ゲージの溝・
 * 数値の行・協力の行まで実カードと同じ箱で作り、差し替えても高さが変わらない
 * ようにする。named のときは定義にある名前と時代メモ（実データ）を見せ、
 * そうでないとき（取得失敗時）は名前も棒だけにする。
 */
function SkeletonPlaceCard({ place, named = false }: { place?: Place; named?: boolean }) {
  return (
    <div className="card" aria-hidden="true">
      <div className="info">
        <div className="name">
          {named && place !== undefined ? place.name : <span className="skel skel-name" />}
        </div>
        <div className="sub">
          {named && place !== undefined ? place.eraNote : <span className="skel skel-sub" />}
        </div>
        <div className="bar" />
        <div className="meta">
          <span className="skel skel-meta" />
          <span className="skel skel-meta" />
        </div>
        <div className="coop">
          <span className="skel skel-coop" />
          <span className="skel skel-coop" />
        </div>
      </div>
    </div>
  );
}

function PlaceCard({ card }: { card: PlaceCardData }) {
  const { place, gauge, gathering } = card;
  return (
    <a className="card" href={placePageHref(place)}>
      <div className="info">
        <div className="name">{place.name}</div>
        <div className="sub">{gauge.isUnlocked ? "幻想モード解放済み" : place.eraNote}</div>
        <div className="bar">
          <i style={{ width: `${gauge.percent}%` }} />
        </div>
        <div className="meta">
          <span>
            みんなで集めた <b>{gauge.filledCount}面</b>
          </span>
          <span>
            {gauge.isUnlocked ? (
              "全部の面が集まりました！"
            ) : (
              <>
                あと <b>{gauge.remainingCount}面</b> で蘇る！
              </>
            )}
          </span>
        </div>
        <div className="coop">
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
      </div>
    </a>
  );
}

// トップページの場所一覧（React 島）。ブラウザ側で Nostr リレーから
// 全場所ぶんの写真投稿をまとめて取得し、場所ごとの集まり具合（集まった
// 写真の枚数・協力者数・最新の寄せ手）をカードで出す。進み具合は写真の
// 枚数で出す（面の充足で測る仕様は 2026-12-24 に全廃）。
// 読み込み中は実カードと同じ構造の骨組み（協力の行・末尾の追加導線まで含む）を
// 出し、高さを確保して下の要素が動かないようにする（スライス21）。
// 取得に失敗したら骨組みはやめ、失敗表示に切り替える（骨組みのままだと
// 「まだ読み込み中」に見えるため。スライス25）。高さの確保は読み込み中
// だけのもので、失敗表示は失敗文＋再試行ボタンなりの高さにする
// （失敗文の下に広い空白を残さない。スライス28）。
// 場所の一覧は「組み込み定義＋定義イベント」の統合（place-feed の
// loadAllPlaceDataShared が同じ取得から返す）で、利用者が追加した場所も
// カードに出る。一覧の末尾には場所の追加導線（AddPlaceForm）を置く。
// 導線（案内文＋ボタン）はカード状に囲まず素の並びにし、開いた追加
// フォームだけ窓枠（.win）で囲む（スライス40）。
// 取得はトップの他の島（活動ログ）と共有し、集計は
// browse/gathering.ts の純粋関数に寄せる。
// 意匠は global.css の .card 系（ドラクエ風テーマのウィンドウ）を使う。

import { useEffect, useState } from "react";
import type { Place } from "../data/places.ts";
import AddPlaceForm from "../post/AddPlaceForm.tsx";
import { usePanelContentRefresh } from "./content-changed.ts";
import { summarizePlaceGathering, type PlaceGathering } from "./gathering.ts";
import {
  invalidateAllPlaceDataShared,
  loadAllPlaceDataShared,
  type AllPlaceData,
  type PlacePosts,
} from "./place-feed.ts";
import { placePageHref } from "./place-definitions.ts";

const EMPTY_POSTS: PlacePosts = { posts: [], generatedPosts: [] };

type CardsState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; data: AllPlaceData };

interface PlaceCardData {
  place: Place;
  gathering: PlaceGathering;
}

export default function PlaceCards({ places }: { places: readonly Place[] }) {
  const [state, setState] = useState<CardsState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [showAddForm, setShowAddForm] = useState(false);

  // 他のパネルで投稿・場所追加・場所編集があれば、次にこのパネルが
  // 表示されたときに共有取得を無効化して読み直す（content-changed.ts）。
  usePanelContentRefresh("/", () => {
    invalidateAllPlaceDataShared();
    setAttempt((n) => n + 1);
  });

  useEffect(() => {
    let cancelled = false;
    // 表示済みのデータを読み直す間は、前の表示を保つ（骨組みに戻して
    // 下の要素を動かさない。初回と失敗からの再試行だけ骨組み・失敗表示へ）。
    setState((prev) => (prev.status === "ready" ? prev : { status: "loading" }));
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
          <SkeletonPlaceCard key={place.id} place={place} />
        ))}
        <div className="add-place-entry" aria-hidden="true">
          <p className="add-place-lead">
            <span className="skel" style={{ width: "68%", height: 13 }} />
          </p>
          <span className="skel-button" />
        </div>
      </>
    );
  }

  if (state.status === "error") {
    // 取得に失敗したら骨組みはやめ、失敗表示に切り替える（スライス25）。
    // 高さは確保せず、失敗文＋再試行ボタンなりの高さにする（スライス28）。
    return (
      <>
        <h2 className="place-list-title">最近集まっている場所</h2>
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
      gathering: summarizePlaceGathering(entry.posts),
    };
  });

  return (
    <>
      <h2 className="place-list-title">最近集まっている場所</h2>
      {cards.map((card) => (
        <PlaceCard key={card.place.id} card={card} />
      ))}
      <div className={showAddForm ? "win add-place-entry" : "add-place-entry"}>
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
 * 実カードと同じ構造の骨組み（スライス21）。名前・時代メモ・数値の行・
 * 協力の行まで実カードと同じ箱で作り、差し替えても高さが変わらない
 * ようにする。名前と時代メモは定義にある実データなのでそのまま見せ、
 * 数値の代わりだけを棒にする。骨組みは読み込み中だけに出す（取得失敗時は
 * 失敗表示に切り替える。スライス25）。
 */
function SkeletonPlaceCard({ place }: { place: Place }) {
  return (
    <div className="card" aria-hidden="true">
      <div className="info">
        <div className="name">{place.name}</div>
        <div className="sub">{place.eraNote}</div>
        <div className="meta">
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
  const { place, gathering } = card;
  return (
    <a className="card" href={placePageHref(place)}>
      <div className="info">
        <div className="name">{place.name}</div>
        <div className="sub">{place.eraNote}</div>
        <div className="meta">
          <span>
            みんなで集めた写真 <b>{gathering.photoCount}枚</b>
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

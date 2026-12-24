// 定義イベントで追加された場所の場所ページ（React 島）。
//
// 組み込みの場所は静的ページ（/place/<場所ID>/）を持つが、利用者が
// 定義イベントで追加した場所は静的生成できない。そこで汎用の場所ページ
// （/place/?id=<場所ID>）が、ブラウザ側で場所の定義を引き直して描く。
// 組み込みの ID が指定された場合も、定義（places.ts）からそのまま描く。
// 定義が引けた後の実データ欄は、静的ページと同じ PlaceDetail 島を使う。
// 読み込み中は文言を出さず、見出し・投稿ボタン・集まり具合・写真領域の骨組みを
// 予約箱（.place-page-reserve）に置く（スライス21）。予約は読み込み中
// だけのもので、取得失敗時は付けず、失敗表示は中身なりの高さにする
// （スライス28）。
// 意匠は global.css の .place-head / .post-cta / .feed-* を使う。

import { useEffect, useState } from "react";
import { findPlace, type Place } from "../data/places.ts";
import { loadMergedPlaces } from "./place-definitions.ts";
import PlaceDetail, { GatheringSkeleton } from "./PlaceDetail.tsx";

type PageState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "notfound" }
  | { status: "ready"; place: Place };

export default function DynamicPlacePage() {
  const [state, setState] = useState<PageState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("id") ?? "";
    if (id === "") {
      setState({ status: "notfound" });
      return;
    }
    const builtIn = findPlace(id);
    if (builtIn !== undefined) {
      setState({ status: "ready", place: builtIn });
      document.title = `${builtIn.name} | まぼろし写真館`;
      return;
    }
    let cancelled = false;
    setState({ status: "loading" });
    loadMergedPlaces()
      .then((places) => {
        if (cancelled) return;
        const place = places.find((candidate) => candidate.id === id);
        if (place === undefined) {
          setState({ status: "notfound" });
        } else {
          setState({ status: "ready", place });
          document.title = `${place.name} | まぼろし写真館`;
        }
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
      <div className="place-page-reserve" aria-hidden="true">
        <header className="place-head">
          <span className="back">← 場所の一覧へ</span>
          <h1>
            <span className="skel skel-title" />
          </h1>
          <p className="era">
            <span className="skel skel-era" />
          </p>
        </header>
        <div className="post-cta skel-cta" />
        <GatheringSkeleton />
        <h2 className="place-section-title">この場所の写真</h2>
        <div className="feed-status feed-reserve">
          <span className="skel skel-feed-line" style={{ width: "82%" }} />
          <span className="skel skel-feed-line" style={{ width: "64%" }} />
          <span className="skel skel-feed-line" style={{ width: "71%" }} />
        </div>
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div>
        <div className="feed-status">
          <p>場所を読み込めませんでした。通信状態を確認して、もう一度お試しください。</p>
          <button type="button" className="feed-retry" onClick={() => setAttempt((n) => n + 1)}>
            もう一度読み込む
          </button>
        </div>
      </div>
    );
  }

  if (state.status === "notfound") {
    return (
      <div className="feed-status">
        <p>場所が見つかりませんでした。場所の一覧から探してください。</p>
        <p>
          <a className="post-place-link" href="/">
            場所の一覧へ
          </a>
        </p>
      </div>
    );
  }

  const { place } = state;
  return (
    <>
      <header className="place-head">
        <a className="back" href="/">
          ← 場所の一覧へ
        </a>
        <h1>{place.name}</h1>
        {place.eraNote !== "" && <p className="era">{place.eraNote}</p>}
      </header>

      <a className="post-cta" href={`/post/?place=${place.id}`}>
        <svg width="25" height="18" viewBox="0 0 30 22" fill="none" aria-hidden="true"><rect x="1.5" y="5" width="27" height="15.5" rx="3.5" stroke="#3a2703" stroke-width="2.4"/><path d="M10 5L12.2 1.5H17.8L20 5" stroke="#3a2703" stroke-width="2.4" stroke-linejoin="round"/><circle cx="15" cy="12.8" r="4.4" stroke="#3a2703" stroke-width="2.4"/></svg>
        この場所に写真を投稿する
      </a>

      <PlaceDetail place={place} />
    </>
  );
}

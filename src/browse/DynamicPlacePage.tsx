// 定義イベントで追加された場所の場所ページ（React 島）。
//
// 組み込みの場所は静的ページ（/place/<場所ID>/）を持つが、利用者が
// 定義イベントで追加した場所は静的生成できない。そこで汎用の場所ページ
// （/place/?id=<場所ID>）が、ブラウザ側で場所の定義を引き直して描く。
// 組み込みの ID が指定された場合も、定義（places.ts）からそのまま描く。
// スライス52以降、場所の詳細はタブシェルの場所パネルの内側の層に
// 同居し、この画面（PlaceDetailScreen）は層の中の島
// （ShellPlaceDetail）から場所 ID を渡されて描くのが本線になった。
// このファイルの default export（URL の ?id= から引く形）は、
// 単体テストと、層の外で描く場合の互換のために残す。
// 定義が引けた後の実データ欄は、静的ページと同じ PlaceDetail 島を使う。
// 読み込み中は文言を出さず、見出し・投稿ボタン・集まり具合・写真領域の骨組みを
// 予約箱（.place-page-reserve）に置く（スライス21）。予約は読み込み中
// だけのもので、取得失敗時は付けず、失敗表示は中身なりの高さにする
// （スライス28）。
// 利用者が追加した場所（定義イベントの場所）には「場所を編集する」の
// 入口を置く（スライス35）。編集は誰でもでき、成功したら見出しと
// 実データ欄をその場で差し替える。組み込みの場所はアプリ内編集の
// 対象外（コードが正）で、入口は出さない。
// 意匠は global.css の .place-head / .post-cta / .feed-* を使う。

import { useEffect, useState } from "react";
import { findPlace, type Place } from "../data/places.ts";
import EditPlaceForm from "../post/EditPlaceForm.tsx";
import { loadMergedPlaces } from "./place-definitions.ts";
import PlaceDetail, { GatheringSkeleton } from "./PlaceDetail.tsx";

type PageState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "notfound" }
  | { status: "ready"; place: Place };

/**
 * 場所の詳細の画面本体。場所 ID を受け取って定義を引き、見出し・
 * 投稿導線・編集入口・実データ欄を描く。
 * placeId が null の間は「ID 未定」として読み込み中の骨組みを出す
 * （汎用ページが URL から ID を読むまでの間）。空文字は
 * 「見つからない」表示にする。
 */
export function PlaceDetailScreen({ placeId }: { placeId: string | null }) {
  // 組み込みの場所は定義（places.ts）が手元にあるため、初期状態から
  // 描ける。こうすると SSR の静的 HTML に見出し・時代メモ・投稿導線
  // まで載る（JS が効かない環境でも場所名が見える。スライス52の
  // レビュー指摘）。層の中で開き直すときは ShellPlaceDetail が key を
  // 替えて作り直すため、この初期化が開くたびに効く。
  const [state, setState] = useState<PageState>(() => {
    if (placeId !== null && placeId !== "") {
      const builtIn = findPlace(placeId);
      if (builtIn !== undefined) return { status: "ready", place: builtIn };
    }
    return { status: "loading" };
  });
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState(false);
  // 編集成功時に実データ欄（ピン・集まり具合）を取り直すための世代。
  const [detailKey, setDetailKey] = useState(0);

  useEffect(() => {
    if (placeId === null) {
      setState({ status: "loading" });
      return;
    }
    if (placeId === "") {
      setState({ status: "notfound" });
      return;
    }
    const builtIn = findPlace(placeId);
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
        const place = places.find((candidate) => candidate.id === placeId);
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
  }, [attempt, placeId]);

  if (state.status === "loading") {
    return (
      <div className="place-page-reserve" aria-hidden="true">
        <header className="place-head">
          <span className="back">
            <svg className="back-arrow" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M20.5 12H4.5M10.5 5.5L4 12l6.5 6.5" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            場所の一覧へ
          </span>
          <h1>
            <span className="skel skel-title" />
          </h1>
          <p className="era">
            <span className="skel skel-era" />
          </p>
        </header>
        <div className="post-cta skel-cta" />
        <GatheringSkeleton />
        <h2 className="place-section-title">集まった写真</h2>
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
          <a className="post-place-link" href="/" data-place-back>
            場所の一覧へ
          </a>
        </p>
      </div>
    );
  }

  const { place } = state;
  const editable = findPlace(place.id) === undefined;
  return (
    <>
      <header className="place-head">
        <a className="back" href="/" data-place-back>
          <svg className="back-arrow" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M20.5 12H4.5M10.5 5.5L4 12l6.5 6.5" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          場所の一覧へ
        </a>
        <h1>{place.name}</h1>
        {place.eraNote !== "" && <p className="era">{place.eraNote}</p>}
      </header>

      <a className="post-cta" href={`/post/?place=${place.id}`}>
        <svg width="25" height="18" viewBox="0 0 30 22" fill="none" aria-hidden="true"><rect x="1.5" y="5" width="27" height="15.5" rx="3.5" stroke="#3a2703" stroke-width="2.4"/><path d="M10 5L12.2 1.5H17.8L20 5" stroke="#3a2703" stroke-width="2.4" stroke-linejoin="round"/><circle cx="15" cy="12.8" r="4.4" stroke="#3a2703" stroke-width="2.4"/></svg>
        この場所に投稿する
      </a>

      {editable &&
        (editing ? (
          <section className="place-edit" aria-label="場所の編集">
            <h2 className="place-section-title">場所を編集する</h2>
            <EditPlaceForm
              place={place}
              onEdited={(updated) => {
                setState({ status: "ready", place: updated });
                document.title = `${updated.name} | まぼろし写真館`;
                setDetailKey((n) => n + 1);
              }}
              onCancel={() => setEditing(false)}
            />
          </section>
        ) : (
          <div className="place-edit">
            <button type="button" className="post-secondary" onClick={() => setEditing(true)}>
              場所を編集する
            </button>
          </div>
        ))}

      <PlaceDetail key={detailKey} place={place} />
    </>
  );
}

/**
 * 汎用場所ページ（/place/?id=<場所ID>）の島としての入口。
 * URL のクエリから場所 ID を読んで PlaceDetailScreen に渡す。
 * シェルの層の中では ShellPlaceDetail が同じ画面を ID 指定で描く。
 */
export default function DynamicPlacePage() {
  const [placeId, setPlaceId] = useState<string | null>(null);
  useEffect(() => {
    setPlaceId(new URLSearchParams(window.location.search).get("id") ?? "");
  }, []);
  return <PlaceDetailScreen placeId={placeId} />;
}

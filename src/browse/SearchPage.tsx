// 探すページ（React 島）。ひとつの検索欄で、場所は名前（と時代メモ）から
// 定義データをその場で絞り込み、投稿は本文を NIP-50 検索リレーで探す。
// 場所の絞り込み対象は「組み込み定義＋定義イベント」の統合一覧で、
// 起動時に組み込み定義で即座に探せ、統合一覧が届いたら差し替える
// （取得に失敗したら組み込み定義のまま）。他のパネルで場所が追加・
// 編集されたら、次にこのパネルが表示されたときに読み直す
// （content-changed.ts）。検索は入力の確定（ボタン or
// Enter）で実行する。検索中は文言を出さず、最小高（.feed-reserve）を
// 確保した箱に骨組みだけを置く（スライス21）。予約は検索中だけのもので、
// 取得失敗時は付けず、失敗表示は中身なりの高さにする（スライス28）。
// 写真は元の色のまま出す。
// 検索結果のカードにも、他の面と同じく「褒める／コメント」
// （PostEngagement、スライス51）を出す。褒め数・コメント数は投稿が
// 揃ったあとにグリッド一括取得（browse/engagement.ts）で初期値を渡す
// （PhotoFeed と同じ作法。カードごとの取得はしない）。
// 意匠は global.css の .search-* と .feed-* を使う。

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { PLACES, type Place } from "../data/places.ts";
import { usePanelContentRefresh } from "./content-changed.ts";
import { loadEngagementCounts, type PostEngagementCounts } from "./engagement.ts";
import type { PhotoPost } from "./parse.ts";
import PostEngagement from "./PostEngagement.tsx";
import {
  invalidateMergedPlacesShared,
  loadMergedPlacesShared,
  placePageHref,
} from "./place-definitions.ts";
import { matchPlaces, normalizeQuery } from "./search.ts";
import { loadSearchPosts } from "./search-feed.ts";

type SearchState =
  | { status: "idle" }
  | { status: "searching"; query: string; places: Place[] }
  | { status: "ready"; query: string; places: Place[]; posts: PhotoPost[] }
  | { status: "error"; query: string; places: Place[] };

export default function SearchPage() {
  const [input, setInput] = useState("");
  const [state, setState] = useState<SearchState>({ status: "idle" });
  // 場所の絞り込み対象（統合一覧）。初期値は組み込み定義で、起動時の
  // 取得が成功したら統合一覧に差し替える。
  const [allPlaces, setAllPlaces] = useState<readonly Place[]>(PLACES);
  const [placesAttempt, setPlacesAttempt] = useState(0);
  // 褒め数・コメント数（スライス51）。検索結果の投稿が揃ったあとに
  // 一括で取得し、カードへ初期値として渡す（カードごとに取得しない）。
  const [engagement, setEngagement] = useState<ReadonlyMap<string, PostEngagementCounts>>(
    new Map(),
  );
  // 検索が重なったとき、古い検索の結果が新しい結果を上書きしないための連番。
  const runIdRef = useRef(0);

  // 他のパネル（場所・地図・投稿）で場所が追加・編集されたら、この
  // パネルが次に表示されたときに共有取得を無効化して絞り込み対象を
  // 読み直す（content-changed.ts）。読み直しは対象一覧の差し替えだけで、
  // 入力中の言葉や表示中の検索結果には触れない（次に探すときに新しい
  // 一覧で絞り込む）。
  usePanelContentRefresh("/search/", () => {
    invalidateMergedPlacesShared();
    setPlacesAttempt((n) => n + 1);
  });

  useEffect(() => {
    let cancelled = false;
    loadMergedPlacesShared()
      .then((merged) => {
        if (!cancelled) setAllPlaces(merged);
      })
      .catch(() => {
        // 統合一覧が引けなければ組み込み定義のまま探す。
      });
    return () => {
      cancelled = true;
    };
  }, [placesAttempt]);

  const runSearch = (raw: string) => {
    const query = normalizeQuery(raw);
    if (query === "") {
      runIdRef.current += 1;
      setState({ status: "idle" });
      return;
    }
    const places = matchPlaces(query, allPlaces);
    const runId = ++runIdRef.current;
    setState({ status: "searching", query, places });
    loadSearchPosts(query)
      .then((posts) => {
        if (runIdRef.current !== runId) return;
        setState({ status: "ready", query, places, posts });
        // 褒め数・コメント数は結果が揃ったあとに一括で取得する。取得が
        // 失敗しても検索結果はそのまま出す（カードは数を出さないだけ）。
        // 古い検索ぶんの取得が遅れて返っても、新しい結果には割り込ませない。
        void loadEngagementCounts(posts.map((post) => post.id))
          .then((counts) => {
            if (runIdRef.current === runId) setEngagement(counts);
          })
          .catch(() => {
            // 件数が引けなければ数は出ないだけ（検索結果は保つ）。
          });
      })
      .catch(() => {
        if (runIdRef.current === runId) setState({ status: "error", query, places });
      });
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    runSearch(input);
  };

  return (
    <div>
      <form className="search-form" onSubmit={handleSubmit}>
        <input
          className="search-input"
          type="search"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="場所の名前や、投稿の言葉"
          aria-label="検索する言葉"
        />
        <button type="submit" className="search-button">
          探す
        </button>
      </form>

      {state.status === "idle" && (
        <p className="feed-status">
          場所の名前や、投稿に書かれた言葉で探せます。探したい言葉を入れて「探す」を押してください。
        </p>
      )}

      {state.status !== "idle" && (
        <>
          <h2 className="search-section-title">場所</h2>
          {state.places.length === 0 ? (
            <p className="feed-status">「{state.query}」に合う場所は見つかりませんでした。</p>
          ) : (
            state.places.map((place) => (
              <a className="search-place" href={placePageHref(place)} key={place.id}>
                <span className="search-place-name">{place.name}</span>
                <span className="search-place-era">{place.eraNote}</span>
              </a>
            ))
          )}

          <h2 className="search-section-title">投稿</h2>
          {state.status === "searching" && (
            <div className="feed-status feed-reserve" aria-hidden="true">
              <span className="skel skel-feed-line" style={{ width: "82%" }} />
              <span className="skel skel-feed-line" style={{ width: "64%" }} />
              <span className="skel skel-feed-line" style={{ width: "71%" }} />
            </div>
          )}
          {state.status === "error" && (
            <div className="feed-status">
              <p>投稿を読み込めませんでした。通信状態を確認して、もう一度お試しください。</p>
              <button
                type="button"
                className="feed-retry"
                onClick={() => runSearch(state.query)}
              >
                もう一度探す
              </button>
            </div>
          )}
          {state.status === "ready" &&
            (state.posts.length === 0 ? (
              <p className="feed-status">
                「{state.query}」を含む投稿は見つかりませんでした。
              </p>
            ) : (
              <div className="feed-grid">
                {state.posts.map((post) => (
                  <article className="feed-card" key={post.id}>
                    {post.imageUrls.map((url) => (
                      <img
                        key={url}
                        src={url}
                        alt={post.caption || "集まった写真"}
                        loading="lazy"
                      />
                    ))}
                    {post.caption !== "" && <p className="feed-caption">{post.caption}</p>}
                    <p className="feed-meta">
                      {post.takenLabel !== null && (
                        <>
                          <span className="feed-taken">{post.takenLabel}</span>
                          {" ／ "}
                        </>
                      )}
                      {post.authorLabel} ／ {post.dateLabel}
                    </p>
                    <PostEngagement post={post} initial={engagement.get(post.id)} />
                  </article>
                ))}
              </div>
            ))}
        </>
      )}
    </div>
  );
}

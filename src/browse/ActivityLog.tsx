// トップの活動ログ（React 島）。メッセージウィンドウの体裁で、最近の投稿を
// 「▶ ○○さんが 〈場所名〉 に写真を ○枚 寄せました」の形で新しい順に最大5件出す。
// 導出は browse/gathering.ts の buildActivityLog、取得は場所カードと共有の
// loadAllPlacePostsShared を使う。投稿が無いときは誘いの1行を出す。
// 取得失敗時は静かに出さない（場所カード側が失敗表示を持つ）。

import { useEffect, useState } from "react";
import type { Place } from "../data/places.ts";
import { buildActivityLog, type ActivityEntry } from "./gathering.ts";
import { loadAllPlacePostsShared } from "./place-feed.ts";

type LogState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; entries: ActivityEntry[] };

export default function ActivityLog({ places }: { places: readonly Place[] }) {
  const [state, setState] = useState<LogState>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    loadAllPlacePostsShared()
      .then((byPlace) => {
        if (!cancelled) setState({ status: "ready", entries: buildActivityLog(byPlace, places) });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [places]);

  if (state.status === "error") return null;

  return (
    <section className="win activity" aria-label="最近の活動">
      <div className="log">
        {state.status === "loading" && <div className="row">みんなの活動を読み込んでいます…</div>}
        {state.status === "ready" && state.entries.length === 0 && (
          <div className="row">まだ投稿がありません。最初の写真を寄せてみませんか。</div>
        )}
        {state.status === "ready" &&
          state.entries.map((entry) => (
            <div className="row" key={entry.postId}>
              {`${entry.authorLabel}さんが `}
              <b>{entry.placeName}</b>
              {` に写真を ${entry.photoCount}枚 寄せました`}
            </div>
          ))}
        {state.status === "ready" && state.entries.length > 0 && (
          <div className="more" aria-hidden="true">
            ▼
          </div>
        )}
      </div>
    </section>
  );
}

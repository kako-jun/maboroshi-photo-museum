// トップの活動ログ（React 島）。メッセージウィンドウの体裁で、最近の投稿を
// 「▶ ○○さんが 〈場所名〉 に写真を ○枚 寄せました」の形で新しい順に最大5件出す。
// 導出は browse/gathering.ts の buildActivityLog、取得は場所カードと共有の
// loadAllPlaceDataShared を使う（場所名は統合した場所一覧から引くため、
// 定義イベントで追加された場所の投稿もログに出る）。投稿が無いときは
// 誘いの1行を出す。読み込み中は文言を出さず骨組みの行だけを置き、取得失敗時も
// 窓を残す（.log の min-height で最大表示と同じ高さを確保し、状態が切り替わっても
// 下の要素が動かないようにする。スライス21）。

import { useEffect, useState } from "react";
import { buildActivityLog, type ActivityEntry } from "./gathering.ts";
import { loadAllPlaceDataShared } from "./place-feed.ts";

type LogState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; entries: ActivityEntry[] };

export default function ActivityLog() {
  const [state, setState] = useState<LogState>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    loadAllPlaceDataShared()
      .then((data) => {
        if (!cancelled) {
          setState({ status: "ready", entries: buildActivityLog(data.byPlace, data.places) });
        }
      })
      .catch(() => {
        if (!cancelled) setState({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (state.status === "error" || state.status === "loading") {
    // 読み込み中も取得失敗時も、最大表示（5行＋▼）と同じ高さの窓に
    // 骨組みの行だけを置く（失敗を文言で伝えるのは場所カード側の役割）。
    return (
      <section className="win activity" aria-label="最近の活動">
        <div className="log" aria-hidden="true">
          {[76, 62, 84, 55, 70].map((width, i) => (
            <div className="row" key={i}>
              <span className="skel" style={{ width: `${width}%`, height: 13 }} />
            </div>
          ))}
          <div className="more">
            <span className="skel" style={{ width: 14, height: 10 }} />
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="win activity" aria-label="最近の活動">
      <div className="log">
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

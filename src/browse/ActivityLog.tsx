// トップの活動ログ（React 島）。メッセージウィンドウの体裁で、冒頭の要約行に
// 協力の総数（協力者数 distinct と、みんなで集めた写真の総数＋顔バッジ）を出し、
// その下に最近の投稿を「○○さんが 〈場所名〉 に写真を ○枚 寄せました」の形で
// 新しい順に最大5件出す（総数＋最近の動き、でひとつの窓）。
// 協力の総数は以前ヒーロー内の協力ストリップに出していたが、「トップ絵の下に
// 可変の読み込み情報を出すのがおかしい」という kako の指摘でこちらへ移した
// （スライス24）。ヒーローは静的コンテンツだけで完結させる。
// 行頭の ▶ と末尾の ▼ は「押すと展開する」操作部品に見えるため付けない
// （スライス23）。
// 導出は browse/gathering.ts の buildActivityLog / summarizeAllGathering /
// contributorBadges、取得は場所カードと共有の loadAllPlaceDataShared を使う
// （場所名は統合した場所一覧から引くため、定義イベントで追加された場所の
// 投稿もログに出る）。投稿が無いときは要約行で正直に 0 と出し、誘いの文を
// 添える。読み込み中は文言を出さず骨組みだけを置く。取得に失敗したら
// 骨組みはやめ、窓の中で失敗表示（文＋再試行ボタン）に切り替える
// （骨組みのままだと「まだ読み込み中」に見えるため。スライス25）。
// 高さの予約（.log-reserve の min-height）は読み込み中だけのもので、
// 読み込み中と活動の行がある実表示では最大表示と同じ高さを確保するが、
// 状態が確定した取得失敗と活動0件では付けず、窓は中身なりの高さに
// 縮む（スライス21・28）。

import { useEffect, useState } from "react";
import {
  BADGE_COLORS,
  buildActivityLog,
  contributorBadges,
  summarizeAllGathering,
  type ActivityEntry,
  type ContributorBadge,
  type GatheringTotals,
} from "./gathering.ts";
import { loadAllPlaceDataShared } from "./place-feed.ts";

type LogState =
  | { status: "loading" }
  | { status: "error" }
  | {
      status: "ready";
      totals: GatheringTotals;
      badges: ContributorBadge[];
      entries: ActivityEntry[];
    };

export default function ActivityLog() {
  const [state, setState] = useState<LogState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    loadAllPlaceDataShared()
      .then((data) => {
        if (!cancelled) {
          setState({
            status: "ready",
            totals: summarizeAllGathering(data.byPlace),
            badges: contributorBadges(data.byPlace),
            entries: buildActivityLog(data.byPlace, data.places),
          });
        }
      })
      .catch(() => {
        if (!cancelled) setState({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  if (state.status === "error") {
    // 取得に失敗したら骨組みはやめ、窓の中で失敗を伝える（スライス25）。
    // 高さの予約は付けず、窓は失敗文＋再試行ボタンなりの高さになる
    // （スライス28）。
    return (
      <section className="win activity" aria-label="最近の活動">
        <div className="log">
          <p className="log-note">
            最近の活動を読み込めませんでした。通信状態を確認して、もう一度お試しください。
          </p>
          <button type="button" className="feed-retry" onClick={() => setAttempt((n) => n + 1)}>
            もう一度読み込む
          </button>
        </div>
      </section>
    );
  }

  if (state.status === "loading") {
    // 読み込み中は、最大表示（要約行＋5行）と同じ高さの窓（.log-reserve）に
    // 骨組みだけを置く。
    return (
      <section className="win activity" aria-label="最近の活動">
        <div className="log log-reserve" aria-hidden="true">
          <div className="log-summary">
            <div className="faces">
              {[0, 1, 2, 3].map((i) => (
                <span key={i} className="skel-face" />
              ))}
            </div>
            <p>
              <span className="skel" style={{ width: 148, height: 12 }} />
              <br />
              <span className="skel" style={{ width: 96, height: 12 }} />
            </p>
          </div>
          {[76, 62, 84, 55, 70].map((width, i) => (
            <div className="row" key={i}>
              <span className="skel" style={{ width: `${width}%`, height: 13 }} />
            </div>
          ))}
        </div>
      </section>
    );
  }

  const { totals, badges, entries } = state;
  // 活動の行がある実表示は読み込み中と同じ高さを保つ。活動が0件なら
  // 予約は付けず、窓は要約行なりの高さに縮む（スライス28）。
  return (
    <section className="win activity" aria-label="最近の活動">
      <div className={entries.length > 0 ? "log log-reserve" : "log"}>
        <div className="log-summary">
          {badges.length > 0 && (
            <div className="faces" aria-hidden="true">
              {badges.map((badge, i) => (
                <span
                  key={i}
                  style={{ background: BADGE_COLORS[badge.colorIndex] ?? BADGE_COLORS[0] }}
                >
                  {badge.initial}
                </span>
              ))}
            </div>
          )}
          <p>
            <b>{totals.contributorCount}人</b>が協力中 ／ みんなで集めた写真{" "}
            <b>{totals.photoCount}枚</b>
            {totals.photoCount === 0 && (
              <>
                <br />
                まだ写真は集まっていません。最初の一枚をお待ちしています。
              </>
            )}
          </p>
        </div>
        {entries.map((entry) => (
          <div className="row" key={entry.postId}>
            {`${entry.authorLabel}さんが `}
            <b>{entry.placeName}</b>
            {` に写真を ${entry.photoCount}枚 寄せました`}
          </div>
        ))}
      </div>
    </section>
  );
}

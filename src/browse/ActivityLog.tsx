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
// 投稿もログに出る）。活動が0件のときは見せる中身が無いので、箱ごと
// 出さない（写真0件の案内は写真フィード側の「まだ写真が集まっていません。」
// 1回だけにする。同じことを2回言わない。スライス41）。読み込み中は
// 文言を出さず骨組みだけを置く。取得に失敗したら骨組みはやめ、窓の中で
// 失敗表示（文＋再試行ボタン）に切り替える（骨組みのままだと
// 「まだ読み込み中」に見えるため。スライス25）。
// 高さの予約（.log-reserve の min-height）は読み込み中だけのもので、
// 読み込み中と活動の行がある実表示では最大表示と同じ高さを確保するが、
// 状態が確定した取得失敗では付けず、窓は中身なりの高さに縮む
// （スライス21・28）。

import { useEffect, useState } from "react";
import { usePanelContentRefresh } from "./content-changed.ts";
import {
  BADGE_COLORS,
  buildActivityLog,
  contributorBadges,
  summarizeAllGathering,
  type ActivityEntry,
  type ContributorBadge,
  type GatheringTotals,
} from "./gathering.ts";
import { invalidateAllPlaceDataShared, loadAllPlaceDataShared } from "./place-feed.ts";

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

  // 場所カードと同じく、内容が変わったらパネル表示時に読み直す
  // （共有取得の無効化は場所カード側と合わせても冪等で、取得は共有される）。
  usePanelContentRefresh("/", () => {
    invalidateAllPlaceDataShared();
    setAttempt((n) => n + 1);
  });

  useEffect(() => {
    let cancelled = false;
    // 表示済みのデータを読み直す間は、前の表示を保つ（PlaceCards と同じ作法）。
    setState((prev) => (prev.status === "ready" ? prev : { status: "loading" }));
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
  // 活動が0件なら見せる中身が無いので、要約行・区切りごと箱を出さない
  // （写真0件の案内は写真フィード側だけ。スライス41）。
  if (entries.length === 0) {
    return null;
  }
  // 活動の行がある実表示は読み込み中と同じ高さを保つ（スライス28）。
  return (
    <section className="win activity" aria-label="最近の活動">
      <div className="log log-reserve">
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

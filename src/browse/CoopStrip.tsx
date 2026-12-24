// トップのヒーロー内に出す協力ストリップ（React 島）。
// 全場所ぶんの投稿から「協力者数（distinct）と、みんなで集めた写真の総数」を
// 実データで出す。集計は browse/gathering.ts の純粋関数、取得は場所カードと
// 共有の loadAllPlacePostsShared を使う。0件のときも正直に 0 と出し、
// 誘いの文を添える。読み込み中は文言を出さず骨組みだけを置き、取得失敗時も
// 箱を残す（.party の min-height で高さを固定し、状態が切り替わっても
// ヒーローの高さが変わらないようにする。スライス21）。

import { useEffect, useState } from "react";
import {
  BADGE_COLORS,
  contributorBadges,
  summarizeAllGathering,
  type ContributorBadge,
  type GatheringTotals,
} from "./gathering.ts";
import { loadAllPlacePostsShared } from "./place-feed.ts";

type StripState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; totals: GatheringTotals; badges: ContributorBadge[] };

export default function CoopStrip() {
  const [state, setState] = useState<StripState>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    loadAllPlacePostsShared()
      .then((byPlace) => {
        if (cancelled) return;
        setState({
          status: "ready",
          totals: summarizeAllGathering(byPlace),
          badges: contributorBadges(byPlace),
        });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (state.status === "error" || state.status === "loading") {
    // 読み込み中も取得失敗時も、同じ高さの箱に骨組みだけを置く
    // （失敗を文言で伝えるのは下の場所カード側の役割）。
    return (
      <div className="party" aria-hidden="true">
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
    );
  }

  const { totals, badges } = state;
  return (
    <div className="party">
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
  );
}

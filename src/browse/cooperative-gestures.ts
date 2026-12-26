// 地図の協調ジェスチャ（スライス32、Issue #80）。
// kako の指摘: 「地図のページで下にスクロールしたいのにスワイプが、
// 地図に吸われて移動できない」。
//
// Leaflet はドラッグ有効だとコンテナに touch-action: none（ドラッグ＋
// タッチズーム時）を付け、1本指のスワイプを全部パンに使うため、地図の
// 上ではページがスクロールできなくなる。Google マップと同じ作法にする:
// - 1本指のドラッグはページのスクロールに譲る。前提として、global.css が
//   コンテナの touch-action を常に pan-y に固定している（ブラウザは
//   ジェスチャ開始時点の touch-action でスクロール可否を確定させるため、
//   開始後に付け替えても間に合わない）。縦はブラウザのスクロールへ、
//   横はタブシェル（スライス49、src/nav/tab-shell.ts）が
//   受け取る。そのうえで、タッチ開始の時点で
//   Leaflet のドラッグを無効化し、Leaflet 自身が1本指の動きをパンや
//   preventDefault で横取りしないようにする。シェル（スライス49）では
//   「ページスクロール」はそのタブのパネルのスクロールを指す。
// - 2本指はドラッグを有効化して地図側に渡す（パン＋ピンチズーム）。
// - 1本指で地図を動かそうとした（しきい値以上動いた）ら、
//   「2本指で地図を動かせます」のヒントを一時的に出す。
// - 指が全部離れたら、ドラッグの有効/無効をその地図の既定に戻す
//   （マウス操作はタッチイベントを受けないので、デスクトップの
//   ドラッグ・ホイールは常に従来どおり効く）。
//
// タッチ開始のリスナは capture で付ける。Leaflet の Draggable は
// コンテナへの bubble 側リスナでドラッグを始めるため、capture 側が
// 先に走り、無効化がそのジェスチャの開始判定に間に合う。

/** ドラッグの有効/無効を切り替える口（Leaflet の map.dragging が満たす形）。 */
export interface DraggingSwitch {
  enable(): void;
  disable(): void;
}

export interface CooperativeGesturesOptions {
  /**
   * タッチが全部離れたときにドラッグを戻す先。
   * 地図ページの地図は true（普段はドラッグ可＝マウス操作が従来どおり）。
   * 場所ページの小地図は false（閲覧専用で、普段はドラッグ不可のまま）。
   */
  draggingByDefault: boolean;
  /** ヒントを出してから自動で隠すまでの時間（ミリ秒）。 */
  hintDurationMs?: number;
}

/** 1本指の動きがこの距離（px）を超えたら「地図を動かそうとした」とみなす。 */
export const HINT_MOVE_THRESHOLD_PX = 10;
export const DEFAULT_HINT_DURATION_MS = 1600;

/**
 * 協調ジェスチャを地図に取り付ける。戻り値は取り外し関数
 * （地図の破棄時に呼ぶ）。
 */
export function attachCooperativeGestures(
  dragging: DraggingSwitch,
  container: HTMLElement,
  hint: HTMLElement,
  options: CooperativeGesturesOptions,
): () => void {
  const hintDurationMs = options.hintDurationMs ?? DEFAULT_HINT_DURATION_MS;
  let oneFingerStart: { x: number; y: number } | null = null;
  let hintTimer: number | undefined;

  const hideHint = () => {
    hint.classList.remove("is-visible");
  };
  const showHint = () => {
    hint.classList.add("is-visible");
    window.clearTimeout(hintTimer);
    hintTimer = window.setTimeout(hideHint, hintDurationMs);
  };

  const onTouchStart = (e: TouchEvent) => {
    const first = e.touches[0];
    if (e.touches.length === 1 && first !== undefined) {
      // 1本指: このジェスチャはページスクロールに譲る。
      dragging.disable();
      oneFingerStart = { x: first.clientX, y: first.clientY };
    } else if (e.touches.length >= 2) {
      // 2本指: 地図側に渡す（パン・ピンチズーム）。
      dragging.enable();
      oneFingerStart = null;
      hideHint();
    }
  };

  const onTouchMove = (e: TouchEvent) => {
    const first = e.touches[0];
    if (oneFingerStart === null || e.touches.length !== 1 || first === undefined)
      return;
    const dx = first.clientX - oneFingerStart.x;
    const dy = first.clientY - oneFingerStart.y;
    if (Math.hypot(dx, dy) > HINT_MOVE_THRESHOLD_PX) {
      showHint();
    }
  };

  const onTouchEnd = (e: TouchEvent) => {
    if (e.touches.length === 0) {
      oneFingerStart = null;
      if (options.draggingByDefault) {
        dragging.enable();
      } else {
        dragging.disable();
      }
    } else if (e.touches.length === 1) {
      // 2本指から1本に戻った残りの指ではパンを始めない
      // （Leaflet のドラッグはタッチ開始でしか始まらないため、
      // ここで無効に戻しておくと状態が一貫する）。
      const first = e.touches[0];
      dragging.disable();
      oneFingerStart =
        first === undefined ? null : { x: first.clientX, y: first.clientY };
    }
  };

  container.addEventListener("touchstart", onTouchStart, {
    capture: true,
    passive: true,
  });
  container.addEventListener("touchmove", onTouchMove, { passive: true });
  container.addEventListener("touchend", onTouchEnd, { passive: true });
  container.addEventListener("touchcancel", onTouchEnd, { passive: true });

  return () => {
    container.removeEventListener("touchstart", onTouchStart, {
      capture: true,
    });
    container.removeEventListener("touchmove", onTouchMove);
    container.removeEventListener("touchend", onTouchEnd);
    container.removeEventListener("touchcancel", onTouchEnd);
    window.clearTimeout(hintTimer);
    hideHint();
  };
}

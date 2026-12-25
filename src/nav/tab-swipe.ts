// 下部タブの左右スワイプ切り替え（スライス45）。
//
// 画面を左右にスワイプしたら、下部タブの並び順（場所／地図／探す／
// 投稿する／マイページ）に隣の画面へ滑らかに切り替える。通常のページ
// 遷移（MPA）の範囲で実現し、Astro の ClientRouter のような大きな
// 構造変更はしない:
//
//   - 送り出し: スワイプが確定したら、現画面（body と下部タブ）を
//     進む方向へ WAAPI で滑らせてから通常遷移する。
//   - 入り: 遷移の方向は sessionStorage で引き継ぎ、遷移先では
//     head のインラインスクリプト（components/TabSwipeHead.astro）が
//     <html data-tab-enter> を立てて CSS で初期位置（画面外）を先に
//     決め、このモジュールが WAAPI で滑り込ませる。
//   - 動きを減らす設定（prefers-reduced-motion）では送り出し・入り
//     とも滑らせず即遷移し、引き継ぎは書かない。引き継ぎは必ず
//     消費・掃除するのが作法で、残っていた保存値は遷移先の head
//     スクリプトが（この設定のときも）消す。
//   - 下部タブ（nav）は body の中にあると、body の transform に
//     引っ張られて固定位置が文書基準に化ける（transform が固定要素の
//     基準箱になるため）。そのため初期化時に nav を <html> 直下へ
//     移し、ビューポート基準のまま body とは独立に滑らせる。
//     nav のスタイルは要素セレクタ（nav / nav a）だけなので、親を
//     移しても見た目は変わらない。
//
// 発火条件は「横が明らかに勝るジェスチャ」だけ: 横移動 64px 以上、
// かつ横移動が縦移動の 1.5 倍超。縦スクロールには一切干渉しない
// （preventDefault はしない）。次の上では発火させない:
//   - Leaflet の操作面（.leaflet-container: 地図・小地図・ピンピッカー）
//   - 入力欄・テキストエリア・セレクト・編集可能要素
//   - 横スクロールできる要素（横にスクロール余地があるもの）

export const TAB_PATHS = ["/", "/map/", "/search/", "/post/", "/me/"] as const;

export const SWIPE_MIN_X_PX = 64;
export const SWIPE_DOMINANCE_RATIO = 1.5;

export const ENTER_STORAGE_KEY = "maboroshi:tab-swipe-enter";
export const ENTER_MAX_AGE_MS = 10_000;

const EXIT_DURATION_MS = 220;
const ENTER_DURATION_MS = 300;
const EXIT_EASING = "cubic-bezier(0.3, 0.7, 0.4, 1)";
const ENTER_EASING = "cubic-bezier(0.22, 0.8, 0.26, 1)";

export type SwipeDirection = "next" | "prev";

/** パス名から下部タブの位置（0始まり）を返す。タブ外は -1。
 *  場所ページ（/place/... と /place 本体）は「場所」タブの位置。 */
export function tabIndexForPath(pathname: string): number {
  if (pathname === "/" || pathname === "/place" || pathname.startsWith("/place/")) return 0;
  if (pathname === "/map" || pathname.startsWith("/map/")) return 1;
  if (pathname === "/search" || pathname.startsWith("/search/")) return 2;
  if (pathname === "/post" || pathname.startsWith("/post/")) return 3;
  if (pathname === "/me" || pathname.startsWith("/me/")) return 4;
  return -1;
}

/** スワイプの移動量から進む方向を決める。閾値に届かなければ null。 */
export function swipeDirection(dx: number, dy: number): SwipeDirection | null {
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (absX < SWIPE_MIN_X_PX) return null;
  if (absX <= absY * SWIPE_DOMINANCE_RATIO) return null;
  // 左スワイプ（指が左へ）で右隣のタブへ、右スワイプで左隣のタブへ。
  return dx < 0 ? "next" : "prev";
}

/** 現在のパスと方向から遷移先のパスを返す。端では回り込まず null。 */
export function targetPathForSwipe(pathname: string, dir: SwipeDirection): string | null {
  const index = tabIndexForPath(pathname);
  if (index < 0) return null;
  const next = dir === "next" ? index + 1 : index - 1;
  if (next < 0 || next >= TAB_PATHS.length) return null;
  return TAB_PATHS[next] ?? null;
}

/** sessionStorage に残した入り方向の引き継ぎを解釈する。
 *  壊れた値・古い値は null（引き継ぎなし）。 */
export function parseEnterHandoff(raw: string | null, now: number): SwipeDirection | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as { dir?: unknown; t?: unknown };
    if (data.dir !== "next" && data.dir !== "prev") return null;
    if (typeof data.t !== "number" || now - data.t > ENTER_MAX_AGE_MS) return null;
    return data.dir;
  } catch {
    return null;
  }
}

/** この要素の上から始まったスワイプでは発火させない、という判定。 */
export function isSwipeExcludedTarget(target: EventTarget | null): boolean {
  if (typeof document === "undefined" || !(target instanceof Element)) return false;
  if (target.closest(".leaflet-container")) return true;
  if (target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) {
    return true;
  }
  // 横スクロールできる要素の上では、その要素の横スクロールを優先する。
  let el: Element | null = target;
  while (el && el !== document.body && el !== document.documentElement) {
    const style = getComputedStyle(el);
    if (
      (style.overflowX === "auto" || style.overflowX === "scroll") &&
      el.scrollWidth > el.clientWidth + 1
    ) {
      return true;
    }
    el = el.parentElement;
  }
  return false;
}

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function slide(el: HTMLElement, from: string, to: string, duration: number, easing: string) {
  if (typeof el.animate !== "function") return null;
  try {
    return el.animate([{ transform: from }, { transform: to }], { duration, easing });
  } catch {
    return null;
  }
}

function readStoredEnterDirection(): SwipeDirection | null {
  try {
    return parseEnterHandoff(sessionStorage.getItem(ENTER_STORAGE_KEY), Date.now());
  } catch {
    return null;
  }
}

function clearStoredEnterDirection(): void {
  try {
    sessionStorage.removeItem(ENTER_STORAGE_KEY);
  } catch {
    // 保存領域が使えなくても遷移そのものは続ける。
  }
}

/** 遷移先での入りアニメーション。<html data-tab-enter>（head の
 *  インラインスクリプトが立てた印）と保存値が一致したときだけ滑らせる。
 *  印はここで下ろすので、通常表示への復帰は WAAPI の開始と同じ
 *  同期処理の中で行われ、素の画面が一瞬見えることはない。 */
function playEnterAnimation(): void {
  const root = document.documentElement;
  const attr = root.dataset.tabEnter;
  if (attr !== "next" && attr !== "prev") return;
  delete root.dataset.tabEnter;
  const dir = readStoredEnterDirection();
  clearStoredEnterDirection();
  if (dir !== attr || prefersReducedMotion()) return;
  const fromX = dir === "next" ? "100vw" : "-100vw";
  slide(document.body, `translateX(${fromX})`, "translateX(0px)", ENTER_DURATION_MS, ENTER_EASING);
  const nav = document.querySelector<HTMLElement>("nav");
  if (nav) {
    slide(
      nav,
      `translateX(-50%) translateX(${fromX})`,
      "translateX(-50%)",
      ENTER_DURATION_MS,
      ENTER_EASING,
    );
  }
}

let navigating = false;
let suppressClickUntil = 0;

function navigateWithSlide(dir: SwipeDirection, targetPath: string): void {
  navigating = true;
  // スワイプの終端がリンクの上だと、touchend の直後に click が飛んで
  // リンク先へも遷移しかねない。送り出し中に出る click は1回だけ止める。
  suppressClickUntil = Date.now() + 1000;
  const go = () => {
    try {
      window.location.href = targetPath;
    } catch {
      // 遷移できない環境では何もしない。
    }
  };
  if (prefersReducedMotion()) {
    // 動きを減らす設定では滑らせず即遷移する。引き継ぎは書かない
    // （遷移先では入りアニメーションをしないため消費されずに残る。
    // 引き継ぎは必ず消費・掃除するのが作法で、遷移先の head スクリプト
    // も掃除はするが、書かないのが本筋）。
    go();
    return;
  }
  try {
    sessionStorage.setItem(ENTER_STORAGE_KEY, JSON.stringify({ dir, t: Date.now() }));
  } catch {
    // 保存できなくても遷移はする（入りアニメーションが付かないだけ）。
  }
  const toX = dir === "next" ? "-100vw" : "100vw";
  const bodyAnim = slide(document.body, "translateX(0px)", `translateX(${toX})`, EXIT_DURATION_MS, EXIT_EASING);
  const nav = document.querySelector<HTMLElement>("nav");
  if (nav) {
    slide(nav, "translateX(-50%)", `translateX(-50%) translateX(${toX})`, EXIT_DURATION_MS, EXIT_EASING);
  }
  if (!bodyAnim) {
    go();
    return;
  }
  let done = false;
  const goOnce = () => {
    if (done) return;
    done = true;
    go();
  };
  bodyAnim.finished.then(goOnce, goOnce);
  // アニメーションの完了通知が来なくても遷移が止まらないように。
  window.setTimeout(goOnce, EXIT_DURATION_MS + 150);
}

function installSwipeListeners(): void {
  let tracking = false;
  let startX = 0;
  let startY = 0;

  document.addEventListener(
    "touchstart",
    (event) => {
      if (navigating || event.touches.length !== 1) {
        tracking = false;
        return;
      }
      const touch = event.touches[0];
      if (!touch) {
        tracking = false;
        return;
      }
      startX = touch.clientX;
      startY = touch.clientY;
      tracking = !isSwipeExcludedTarget(event.target);
    },
    { passive: true },
  );

  document.addEventListener(
    "touchmove",
    (event) => {
      if (event.touches.length !== 1) tracking = false;
    },
    { passive: true },
  );

  document.addEventListener(
    "touchcancel",
    () => {
      tracking = false;
    },
    { passive: true },
  );

  document.addEventListener(
    "touchend",
    (event) => {
      if (!tracking || navigating) return;
      tracking = false;
      const touch = event.changedTouches[0];
      if (!touch) return;
      const dir = swipeDirection(touch.clientX - startX, touch.clientY - startY);
      if (!dir) return;
      const targetPath = targetPathForSwipe(window.location.pathname, dir);
      if (!targetPath) return;
      navigateWithSlide(dir, targetPath);
    },
    { passive: true },
  );

  document.addEventListener(
    "click",
    (event) => {
      if (Date.now() < suppressClickUntil) {
        suppressClickUntil = 0;
        event.preventDefault();
        event.stopPropagation();
      }
    },
    true,
  );
}

/** 全タブ画面（＋場所ページ）で共通の初期化。components/TabSwipe.astro
 *  のモジュールスクリプトから呼ぶ。 */
export function initTabSwipe(): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  // 下部タブを body の外（<html> 直下）へ移す。理由は冒頭のコメント参照。
  const nav = document.querySelector("nav");
  if (nav && nav.parentElement !== document.documentElement) {
    document.documentElement.appendChild(nav);
  }
  playEnterAnimation();
  installSwipeListeners();
}

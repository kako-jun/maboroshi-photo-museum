// 下部タブの左右スワイプ切り替え（スライス46でページャー式に作り直し、
// スライス47でスワイプ中の見え方を修正）。
//
// 画面を左右にスワイプしたら、下部タブの並び順（場所／地図／探す／
// 投稿する／マイページ）に隣の画面へ切り替える。スライス45は
// 「ジェスチャが終わってから送り出し・入りのアニメーションを再生する」
// 方式で、kako の実機で (1) 地図の上で効かない (2) スワイプ中に隣が
// 見えない、と不評だった。スライス46はページャー式にする:
//
//   - 指の横移動に追随して現画面が動き、進む方向の隣タブの内容が
//     横から見え始める。離した位置が閾値を超えていればそのまま
//     滑り切って通常遷移し、超えていなければ両方戻る。
//   - 隣の内容は、事前取得（アイドル時／タッチ開始時）した隣タブ画面の
//     HTML からスクリプトを除き、島（astro-island）も無力化した静的
//     プレビュー。プレビューは操作できなくてよい（切り替えが確定
//     したら通常遷移で本物を開く）。
//     遷移先では入りのアニメーションを再生しない＝プレビューの最終
//     位置と地続きに見える。スライス45の入り引き継ぎ（sessionStorage）
//     は廃止した。
//   - 地図（PlaceMap）・小地図（PlaceMiniMap）の上でも発火する。
//     touch-action はページ側を pan-y 基本にする（global.css）:
//     縦はブラウザがスクロールし（横取りしない）、横は JS が受ける。
//     地図の協調ジェスチャ（スライス32: 1本指はページ側、2本指で
//     地図をパン・ピンチ、ヒント表示）はそのまま効く。2本目の指が
//     触れたらページャーは追随を取り消して両方戻す。
//   - 発火除外は編集面だけ: ピンピッカー（.post-pin-map）、入力欄・
//     テキストエリア・セレクト・編集可能要素、横スクロールできる要素。
//   - 動きを減らす設定（prefers-reduced-motion）では追随も滑りも
//     せず、離した位置の判定だけで即遷移する。
//
// スライス47の修正（kako の実機: 「5ボタンのフッタ部分まで毎回消えてる
// し、動かし始めた途端いまの画面が消えている」）:
//
//   - 下部タブ（nav）はスワイプ中も固定する。nav には付け替えも
//     transform も一切しない。滑らせるのは body の子要素のうち nav と
//     スクリプト類を除いたコンテンツ要素だけ。body 自体を動かさない
//     ので、position: fixed の nav と body::before の夜空は通常どおり
//     ビューポートに残る。
//   - 「動かし始めた途端に現画面が消える」の原因はプレビューレイヤー
//     だった: レイヤーが不透明な夜空背景を持ち z-index 80 で body
//     （z-index 0）と nav（同 50）の上に描かれるため、ドラッグ開始時に
//     レイヤーが出た瞬間、ビューポート全体がその背景で覆われていた
//     （現画面は下で正しく動いていても見えない）。レイヤーは背景を
//     持たない透明な受け皿にし、地の夜空はプレビュー画面
//     （.tab-pager-screen）自身が持つ。スロットは下部タブの高さぶん
//     下を空け、プレビューが nav の領域に描かれることもない。
//     プレビュー側の HTML からも nav は取り除く（本物のフッタが
//     常に見えているので二重にもならない）。
//
// スライス48の修正（kako の実機: 「スワイプ中にときどき下バーが
// 高さが変わったり下にずれたりしている」）:
//
//   - 切り分けの結果、アプリ側に nav を動かす経路は無い: nav は
//     position: fixed; bottom: 0; height: 64px で、ドラッグ中は
//     transform も付け替えもされない。検証環境で nav の boundingBox を
//     rAF ごとに連続測定しても（開始位置・スクロール位置・斜め方向・
//     地図の上・フリック・ドラッグ中のビューポート高変更＝アドレスバー
//     の出入りの模擬を含む10条件）、位置・高さの変動はゼロで、
//     ビューポート高が変わっても nav は下端に張り付いたままだった。
//   - 実機で残る唯一の外乱は、ロック前のわずかなスクロールである。
//     横ロック（12px）までの間は touch-action: pan-y でブラウザが
//     縦スクロールを握っており、実機ではコンポジッタ側が先に数px
//     スクロールしうる。その数pxでモバイルブラウザのアドレスバーが
//     比例して引っ込み始め、レイアウトビューポートの高さがアニメー
//     ションしながら変わる。fixed の下部タブはその間、ブラウザ側の
//     都合で下にずれたり細く見えたりする（出たり出なかったりするのは、
//     斜めの角度や開始時点のスクロール可否でロック前スクロールの
//     有無が変わるため）。検証環境の Chromium ではロックと
//     preventDefault が先に効いてロック前スクロール自体が起きず、
//     このブラウザ固有のアニメーションまでは再現できない。
//   - 対策: ロックした瞬間に、ジェスチャ開始時点のスクロール位置へ
//     戻す。ロック後は touchmove を preventDefault してページは
//     スクロールしないため、ドラッグの間ずっとスクロール位置は
//     開始時点のままになり、アドレスバーが動く理由が消える。
//     フリック（move がほとんど届かず touchend で見た目を出す経路）
//     でも、見た目を出す前に同じく戻す。

export const TAB_PATHS = ["/", "/map/", "/search/", "/post/", "/me/"] as const;

/** 離した位置がこの横移動（px）を超えていれば切り替えを確定する。 */
export const SWIPE_MIN_X_PX = 64;
/** 確定判定で、横移動が縦移動のこの倍数を超えていることも求める。 */
export const SWIPE_DOMINANCE_RATIO = 1.5;
/** 追随を始める横移動（px）。横の優位が確定するまでは横取りしない。 */
export const DRAG_LOCK_MIN_PX = 12;

const COMMIT_BASE_DURATION_MS = 240;
const CANCEL_DURATION_MS = 180;
const SLIDE_EASING = "cubic-bezier(0.3, 0.7, 0.4, 1)";
/** 端で隣が無い方向へ引いたときの抵抗（指の動きに対する倍率）。 */
const EDGE_RESISTANCE = 0.35;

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

/** スワイプの移動量から進む方向を決める。閾値に届かなければ null。
 *  ページャーでは「離した位置」の確定判定に使う。 */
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

/** 現在のパスの両隣（事前取得とプレビューの対象）。端は null。 */
export function neighborPathsFor(pathname: string): {
  prev: string | null;
  next: string | null;
} {
  return {
    prev: targetPathForSwipe(pathname, "prev"),
    next: targetPathForSwipe(pathname, "next"),
  };
}

/** この要素の上から始まったスワイプでは発火させない、という判定。
 *  除外は編集面だけ: ピンピッカー（投稿・場所追加・場所編集の地図）、
 *  入力欄まわり、横スクロールする要素。閲覧用の地図・小地図
 *  （PlaceMap / PlaceMiniMap）は除外しない（スライス46）。 */
export function isSwipeExcludedTarget(target: EventTarget | null): boolean {
  if (typeof document === "undefined" || !(target instanceof Element)) return false;
  if (target.closest(".post-pin-map")) return true;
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

/** 取得した画面の HTML から、静的プレビューの画面（.tab-pager-screen）
 *  を組み立てる。スクリプトは全て除き、島（astro-island）も無力化する
 *  （プレビューは操作不可の見た目だけ）。解釈できなければ null。 */
export function buildPreviewScreen(html: string): HTMLElement | null {
  if (typeof DOMParser === "undefined") return null;
  let parsed: Document;
  try {
    parsed = new DOMParser().parseFromString(html, "text/html");
  } catch {
    return null;
  }
  const sourceBody = parsed.body;
  if (!sourceBody) return null;
  const screen = document.createElement("div");
  screen.className = "tab-pager-screen";
  screen.setAttribute("aria-hidden", "true");
  for (const node of Array.from(sourceBody.childNodes)) {
    if (node instanceof Element && node.tagName === "SCRIPT") continue;
    screen.appendChild(document.importNode(node, true));
  }
  // 入れ子になったスクリプト（島の断片など）も残さない。
  for (const script of Array.from(screen.querySelectorAll("script"))) {
    script.remove();
  }
  // 下部タブ（nav）は取り除く。本物のフッタはスワイプ中も固定で
  // 常に見えているので、プレビュー側に写しは要らない（スライス47）。
  for (const nav of Array.from(screen.querySelectorAll("nav"))) {
    nav.remove();
  }
  // 島（astro-island）も無力化する。astro-island は表示中ページで
  // カスタム要素として登録済みのため、そのまま実 DOM に差し込むと
  // ハイドレーションして実際に動き出す（ドラッグ開始のたびに両隣の
  // 全島が起動し、地図プレビューでは Leaflet まで初期化される）。
  // SSR 済みの子要素だけを残し、通常のコンテナに置き換える。
  for (const island of Array.from(screen.querySelectorAll("astro-island"))) {
    const container = document.createElement("div");
    for (const attr of ["class", "style"] as const) {
      const value = island.getAttribute(attr);
      if (value) container.setAttribute(attr, value);
    }
    while (island.firstChild) container.appendChild(island.firstChild);
    island.replaceWith(container);
  }
  return screen;
}

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function animateTransform(
  el: HTMLElement,
  from: string,
  to: string,
  duration: number,
): Animation | null {
  if (typeof el.animate !== "function") return null;
  try {
    return el.animate([{ transform: from }, { transform: to }], {
      duration,
      easing: SLIDE_EASING,
      fill: "forwards",
    });
  } catch {
    return null;
  }
}

// ---- 隣画面の事前取得 ------------------------------------------------------

const previewCache = new Map<string, HTMLElement>();
const prefetchInFlight = new Set<string>();
let prefetchScheduled = false;

function prefetchNeighbors(): void {
  if (typeof fetch !== "function") return;
  const { prev, next } = neighborPathsFor(window.location.pathname);
  for (const path of [prev, next]) {
    if (!path || previewCache.has(path) || prefetchInFlight.has(path)) continue;
    prefetchInFlight.add(path);
    fetch(path, { credentials: "same-origin" })
      .then((res) => (res.ok ? res.text() : null))
      .then((html) => {
        if (!html) return;
        const screen = buildPreviewScreen(html);
        if (screen) previewCache.set(path, screen);
      })
      .catch(() => {
        // 取得できなければプレビューなしで滑る（背景だけが見える）。
      })
      .finally(() => {
        prefetchInFlight.delete(path);
      });
  }
}

function schedulePrefetch(): void {
  if (prefetchScheduled) return;
  prefetchScheduled = true;
  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(() => prefetchNeighbors(), { timeout: 2500 });
  } else {
    window.setTimeout(() => prefetchNeighbors(), 800);
  }
}

// ---- ページャーの見た目 ----------------------------------------------------

let layer: HTMLElement | null = null;
let prevSlot: HTMLElement | null = null;
let nextSlot: HTMLElement | null = null;
/** 追随中、画面に実際に効いている横移動（端の抵抗を反映した値）。 */
let dragDx = 0;

function ensureLayer(): HTMLElement {
  if (layer && layer.isConnected) return layer;
  layer = document.createElement("div");
  layer.className = "tab-pager-layer";
  layer.setAttribute("aria-hidden", "true");
  prevSlot = document.createElement("div");
  prevSlot.className = "tab-pager-slot";
  nextSlot = document.createElement("div");
  nextSlot.className = "tab-pager-slot";
  layer.append(prevSlot, nextSlot);
  document.documentElement.appendChild(layer);
  return layer;
}

/** 滑らせる対象: body の子要素のうち、下部タブ（nav）とスクリプト類を
 *  除いたコンテンツ要素。body 自体は動かさない（動かすと固定要素の
 *  基準箱が body に化け、下部タブや夜空背景まで一緒に流れてしまう。
 *  スライス46までは body と nav を一緒に滑らせていて、フッタまで
 *  消える動きになっていた。スライス47）。
 *  島（astro-island）は display: contents で箱を持たないため、
 *  transform を付けても中身は動かない。その場合は子要素に降りて、
 *  箱のある要素を対象にする。 */
let slideEls: HTMLElement[] = [];

function collectSlideTargets(): HTMLElement[] {
  const targets: HTMLElement[] = [];
  const walk = (el: Element): void => {
    if (!(el instanceof HTMLElement)) return;
    if (el.tagName === "NAV" || el.tagName === "SCRIPT" || el.tagName === "STYLE") return;
    if (getComputedStyle(el).display === "contents") {
      for (const child of Array.from(el.children)) walk(child);
      return;
    }
    targets.push(el);
  };
  for (const child of Array.from(document.body.children)) walk(child);
  return targets;
}

function slideTransform(dx: number): string {
  return `translateX(${dx}px)`;
}

/** スロットに隣画面のプレビューを差し込む。キャッシュに無ければ
 *  空のまま（地の背景だけが見える）。 */
function fillSlot(slot: HTMLElement, path: string | null): void {
  slot.replaceChildren();
  if (!path) return;
  const cached = previewCache.get(path);
  if (!cached) return;
  const clone = cached.cloneNode(true) as HTMLElement;
  (clone as { inert?: boolean }).inert = true;
  slot.appendChild(clone);
}

function startDragVisuals(): void {
  const layerEl = ensureLayer();
  slideEls = collectSlideTargets();
  const { prev, next } = neighborPathsFor(window.location.pathname);
  if (nextSlot) fillSlot(nextSlot, next);
  if (prevSlot) fillSlot(prevSlot, prev);
  layerEl.classList.add("is-active");
  document.documentElement.classList.add("tab-pager-dragging");
  dragDx = 0;
}

function applyDrag(dx: number): void {
  const vw = window.innerWidth;
  const { prev, next } = neighborPathsFor(window.location.pathname);
  // 端で隣が無い方向は抵抗を付けて少しだけ動かす。
  let effective = dx;
  if ((dx < 0 && !next) || (dx > 0 && !prev)) effective = dx * EDGE_RESISTANCE;
  dragDx = effective;
  for (const el of slideEls) el.style.transform = slideTransform(effective);
  if (nextSlot) {
    const show = dx < 0 && next !== null;
    nextSlot.style.visibility = show ? "visible" : "hidden";
    if (show) nextSlot.style.transform = `translateX(${effective + vw}px)`;
  }
  if (prevSlot) {
    const show = dx > 0 && prev !== null;
    prevSlot.style.visibility = show ? "visible" : "hidden";
    if (show) prevSlot.style.transform = `translateX(${effective - vw}px)`;
  }
}

/** ドラッグ・滑走で付けた WAAPI アニメーションを全て取り消す。
 *  送り出しのアニメーションは fill: "forwards" で付いており、イン
 *  ラインスタイルより優先されるため、見た目を素に戻すにはスタイルを
 *  消すだけでは足りず、アニメーション自体の取り消しが要る。 */
function cancelDragAnimations(): void {
  for (const el of [...slideEls, nextSlot, prevSlot]) {
    if (!el || typeof el.getAnimations !== "function") continue;
    for (const anim of el.getAnimations()) anim.cancel();
  }
}

function clearDragVisuals(): void {
  if (layer) layer.classList.remove("is-active");
  document.documentElement.classList.remove("tab-pager-dragging");
  for (const el of slideEls) el.style.transform = "";
  slideEls = [];
  for (const slot of [nextSlot, prevSlot]) {
    if (!slot) continue;
    slot.style.transform = "";
    slot.style.visibility = "";
    slot.replaceChildren();
  }
  dragDx = 0;
}

// ---- 遷移 ------------------------------------------------------------------

let navigating = false;
let suppressClickUntil = 0;

function suppressNextClick(): void {
  suppressClickUntil = Date.now() + 1000;
}

function goTo(path: string): void {
  try {
    window.location.href = path;
  } catch {
    // 遷移できない環境では何もしない。
  }
}

/** 追随を確定し、滑り切ってから通常遷移する。 */
function commitDrag(dir: SwipeDirection, targetPath: string): void {
  navigating = true;
  // スワイプの終端がリンクの上だと、touchend の直後に click が飛んで
  // リンク先へも遷移しかねない。遷移中に出る click は1回だけ止める。
  suppressNextClick();
  const vw = window.innerWidth;
  const from = dragDx;
  const endX = dir === "next" ? -vw : vw;
  const slot = dir === "next" ? nextSlot : prevSlot;
  const remaining = Math.max(vw - Math.abs(from), 0);
  const duration = Math.max(90, Math.round((remaining / vw) * COMMIT_BASE_DURATION_MS));
  let firstAnim: Animation | null = null;
  for (const el of slideEls) {
    const anim = animateTransform(el, slideTransform(from), slideTransform(endX), duration);
    if (!firstAnim) firstAnim = anim;
  }
  if (slot) {
    const slotFrom = dir === "next" ? from + vw : from - vw;
    animateTransform(slot, `translateX(${slotFrom}px)`, "translateX(0px)", duration);
  }
  if (!firstAnim) {
    goTo(targetPath);
    return;
  }
  let done = false;
  const goOnce = () => {
    if (done) return;
    done = true;
    goTo(targetPath);
  };
  firstAnim.finished.then(goOnce, goOnce);
  // アニメーションの完了通知が来なくても遷移が止まらないように。
  window.setTimeout(goOnce, duration + 150);
}

/** 追随を取り消し、現画面とプレビューを元の位置に戻す。 */
function cancelDrag(): void {
  const from = dragDx;
  const vw = window.innerWidth;
  // ドラッグだったので、終端の click は1回だけ止める。
  suppressNextClick();
  let firstAnim: Animation | null = null;
  for (const el of slideEls) {
    const anim = animateTransform(el, slideTransform(from), slideTransform(0), CANCEL_DURATION_MS);
    if (!firstAnim) firstAnim = anim;
  }
  for (const [slot, slotFrom] of [
    [nextSlot, from + vw],
    [prevSlot, from - vw],
  ] as const) {
    if (slot && slot.style.visibility === "visible") {
      animateTransform(slot, `translateX(${slotFrom}px)`, `translateX(${slotFrom - from}px)`, CANCEL_DURATION_MS);
    }
  }
  if (!firstAnim) {
    clearDragVisuals();
    return;
  }
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    cancelDragAnimations();
    clearDragVisuals();
  };
  firstAnim.finished.then(finish, finish);
  window.setTimeout(finish, CANCEL_DURATION_MS + 150);
}

/** 動きを減らす設定のとき: 追随せず、離した位置の判定だけで即遷移。 */
function navigateImmediately(targetPath: string): void {
  navigating = true;
  suppressNextClick();
  goTo(targetPath);
}

// ---- ジェスチャの受付 ------------------------------------------------------

type GestureState = "idle" | "pending" | "locked" | "dead";

function installSwipeListeners(): void {
  let state: GestureState = "idle";
  let startX = 0;
  let startY = 0;
  let startScrollX = 0;
  let startScrollY = 0;
  let reducedMotion = false;

  /** ロック前にブラウザが縦スクロールしてしまった分を、ジェスチャ
   *  開始時点のスクロール位置に戻す（スライス48。理由は冒頭の
   *  コメント参照）。ずれていなければ何もしない。 */
  function restoreStartScroll(): void {
    if (window.scrollX === startScrollX && window.scrollY === startScrollY) return;
    try {
      window.scrollTo(startScrollX, startScrollY);
    } catch {
      // スクロール位置を戻せない環境では何もしない。
    }
  }

  document.addEventListener(
    "touchstart",
    (event) => {
      if (navigating) {
        state = "dead";
        return;
      }
      if (event.touches.length !== 1) {
        // 2本目の指が触れたら追随を取り消す（地図の2本指操作など、
        // 他の作法に譲る）。
        if (state === "locked") cancelDrag();
        state = "dead";
        return;
      }
      const touch = event.touches[0];
      if (!touch) {
        state = "dead";
        return;
      }
      // 隣の事前取得がまだなら、タッチ開始の時点でも促す。
      prefetchNeighbors();
      if (isSwipeExcludedTarget(event.target)) {
        state = "dead";
        return;
      }
      startX = touch.clientX;
      startY = touch.clientY;
      startScrollX = window.scrollX;
      startScrollY = window.scrollY;
      reducedMotion = prefersReducedMotion();
      state = "pending";
    },
    { passive: true },
  );

  document.addEventListener(
    "touchmove",
    (event) => {
      if (state !== "pending" && state !== "locked") return;
      if (event.touches.length !== 1) {
        if (state === "locked") cancelDrag();
        state = "dead";
        return;
      }
      const touch = event.touches[0];
      if (!touch) return;
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;
      if (state === "pending") {
        if (reducedMotion) return; // 追随しない。離した位置で判定する。
        // 縦の優位が先に確定したら、このジェスチャはスクロールに譲る
        // （touch-action: pan-y のため、ブラウザ側でも縦はスクロール
        // として処理され、こちらには touchcancel が届くことが多い）。
        if (Math.abs(dy) >= DRAG_LOCK_MIN_PX && Math.abs(dy) > Math.abs(dx)) {
          state = "dead";
          return;
        }
        // 横の優位が確定するまでは横取りしない。
        if (Math.abs(dx) < DRAG_LOCK_MIN_PX || Math.abs(dx) <= Math.abs(dy)) return;
        state = "locked";
        // ロック前にずれたスクロール位置を開始時点に戻してから
        // 追随を始める（スライス48）。
        restoreStartScroll();
        startDragVisuals();
      }
      applyDrag(dx);
      // 追随中はページがスクロールや引っ張りに行かないよう止める。
      event.preventDefault();
    },
    { passive: false },
  );

  document.addEventListener(
    "touchend",
    (event) => {
      const touch = event.changedTouches[0];
      if (state === "locked") {
        state = "idle";
        if (!touch) {
          cancelDrag();
          return;
        }
        const dx = touch.clientX - startX;
        const dy = touch.clientY - startY;
        applyDrag(dx);
        const dir = swipeDirection(dx, dy);
        const targetPath = dir ? targetPathForSwipe(window.location.pathname, dir) : null;
        if (dir && targetPath) {
          commitDrag(dir, targetPath);
        } else {
          cancelDrag();
        }
        return;
      }
      if (state === "pending") {
        state = "idle";
        if (!touch || navigating) return;
        // 追随が始まらなかった場合（動きを減らす設定、または move が
        // ほとんど届かない速いフリック）も、離した位置の判定で決める。
        const dir = swipeDirection(touch.clientX - startX, touch.clientY - startY);
        if (!dir) return;
        const targetPath = targetPathForSwipe(window.location.pathname, dir);
        if (!targetPath) return;
        if (reducedMotion) {
          navigateImmediately(targetPath);
          return;
        }
        // ロック経路と同じく、見た目を出す前にスクロール位置を
        // 開始時点に戻す（スライス48）。
        restoreStartScroll();
        startDragVisuals();
        applyDrag(touch.clientX - startX);
        commitDrag(dir, targetPath);
        return;
      }
      state = "idle";
    },
    { passive: true },
  );

  document.addEventListener(
    "touchcancel",
    () => {
      // ブラウザがスクロール等でジェスチャを取り上げたら、追随中でも
      // 両方戻して終わる。
      if (state === "locked") cancelDrag();
      state = "idle";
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
  // 下部タブ（nav）には一切触らない。付け替えも transform もしない
  // （スワイプ中も固定で残す。スライス47。理由は冒頭のコメント参照）。
  schedulePrefetch();
  installSwipeListeners();
  // スワイプで遷移した直後にブラウザバックで戻ると（bfcache 復元）、
  // 滑り途中の見た目が残ることがある。復元時は見た目を素に戻す。
  // 送り出しのアニメーションは fill: "forwards" でインラインスタイル
  // より優先されるため、取り消し側も cancelDrag と同じ後始末
  // （アニメーションの cancel ＋ スタイル消去）に揃える。
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) {
      navigating = false;
      cancelDragAnimations();
      clearDragVisuals();
    }
  });
}

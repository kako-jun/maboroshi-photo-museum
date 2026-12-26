// タブシェル（スライス49）: 5つのタブ画面を1つの画面の中の5パネル
// として持ち、パネルが横に滑って切り替わる方式。
//
// スライス45〜48は「ページ遷移の上にスワイプの見せかけを継ぎ足す」
// 方式で、kako の実機で毎回別の「隠れる・消える・ずれる」が出た
// （プレビューレイヤーが現画面を覆う、フッタが一緒に流れる、
// アドレスバーの出入りに下部タブが引っ張られる等）。方式そのものが
// 原因なので、タブ間移動ではページ読み込み自体を発生させない形に
// 抜本的に作り直した:
//
//   - 5タブ（場所／地図／探す／投稿する／マイページ）は、シェル
//     （components/TabShell.astro）の中の5パネルとして全て実在する。
//     隣のパネルは静的な複製ではなく本物の画面そのもの（データも
//     地図も生きている）。パネルは transform で横にずらして並べる
//     ため、画面外にある間も実寸を持ち、Leaflet も本物の寸法で
//     初期化される（表示タイミングでは invalidateSize を呼んで
//     念のため合わせ直す。browse/PlaceMap.tsx が
//     PANEL_ACTIVATED_EVENT を受けて処理する）。
//   - 下部タブ（nav）はパネルの外（シェルの兄弟）に常駐する通常の
//     帯で、スワイプ中も構造的に動くことも覆われることもない。
//   - スクロールはパネルごと（各パネルが overflow-y: auto）。
//     ドキュメント全体はスクロールしないため、アドレスバーの
//     出入りに画面が引っ張られる要因自体が無い。
//   - 各タブ URL（/ /map/ /search/ /post/ /me/）は従来どおり開け、
//     そのタブが初期表示になる（初期位置は SSR で transform に
//     焼き込む）。タブ切り替えは history に積み、ブラウザの
//     戻る・進むでもタブが切り替わる。タブへのリンク（下部タブ、
//     ヒーローのボタン、各パネルの「場所の一覧へ」等）はクリックを
//     受けてパネル切り替えに変える。クエリ付きのリンク
//     （/post/?place=… 等）は意味を持つため従来どおりページ
//     読み込みにする。
//   - 場所ページもシェルの内側にある（スライス52）: 場所の詳細は
//     場所パネル（パネル0）の内側の層（.shell-place）として同居し、
//     場所へのリンク（場所カード・地図のピン・探すの結果・
//     マイページの投稿・活動ログ等）はクリックを受けてその層を
//     開く（文書遷移なし）。層はパネルの内側にあるため、詳細を
//     開いたまま横スワイプすればパネルごと滑って隣のタブへ移り、
//     下部タブのタップでも全タブへ移れる（階層によらずどこから
//     でもタブ移動できる）。場所ページの URL（/place/<場所ID>/ と
//     /place/?id=<場所ID>）へ直接アクセスした場合は、そのページ
//     自身がシェル＋詳細が開いた状態で描かれる。詳細の「戻る」は
//     層を閉じて場所タブの一覧へ戻り、ブラウザの戻る・進むにも
//     URL から追随する。
//   - パネルは生き続けるため、投稿パネルの入力状態や各パネルの
//     スクロール位置はタブを往復しても保持される。
//
// 技術スパイクの結論（スライス49、方式の決め手）:
//   パネルの中身の用意は (a) 各タブページに全パネルを SSR で
//   含める、(b) 隣パネルの HTML を取得して差し込み島を生かす、の
//   2案を実測して (a) に決めた。
//   - (b) は差し込んだ astro-island が実際にハイドレーションする
//     ことは確認できた（地図の Leaflet まで初期化された）。しかし
//     ページ固有のスコープ付きスタイルが差し込み先では一切効かない
//     （実測: /me/ に差し込んだトップのヒーローは h1 が本来の
//     30px・absolute ではなく 16px・static になり、帯の枠も消えた。
//     スタイルは元のページの head にあり、ホスト側のページには
//     出力されないため）。スタイルの移植とその寿命管理まで抱えると
//     また継ぎ足しの方式になる。
//   - (a) の重量は、5ページの body 中身の合計が約42KB（HTML 全体
//     でも約50KB）で、JS は Astro が島ごとに共通チャンクへ寄せる
//     ため増えない。ハイドレーションも通常の Astro の経路そのまま
//     で、ドラッグ中の差し込みタイミングのような競合が無い。
//
// 引き継ぐ作法:
//   - 指に追随して現パネルと隣パネルが一緒に動く。離した位置が
//     閾値（横 64px 以上かつ横が縦の1.5倍超）を超えていれば確定、
//     未満なら戻る。端では回り込まない（隣が無い方向は抵抗を付けて
//     少しだけ動く）。
//   - 地図の上でも発火する。地図の協調ジェスチャ（スライス32:
//     1本指はページ側、2本指で地図をパン・ピンチ、ヒント表示）は
//     そのまま: 2本目の指が触れたらシェルは追随を取り消して譲る。
//   - 発火除外は編集面だけ: ピンピッカー（.post-pin-map）、入力欄・
//     テキストエリア・セレクト・編集可能要素、横スクロールできる要素。
//   - 縦スクロールは妨げない（横の優位が確定するまでは横取り
//     しない。パネルの touch-action は pan-y + pinch-zoom で、
//     縦はブラウザがパネルをスクロールし、横は JS が受ける）。
//     横ロックした瞬間に、ロック前にブラウザがスクロールした分を
//     ジェスチャ開始時点のパネルスクロール位置に戻す（パネルは
//     自分たちのスクローラなので、復元は決定的に効く）。
//   - 動きを減らす設定（prefers-reduced-motion）では追随も滑りも
//     せず、タップ・スワイプとも即切り替えする。

export const TAB_PATHS = ["/", "/map/", "/search/", "/post/", "/me/"] as const;

/** 離した位置がこの横移動（px）を超えていれば切り替えを確定する。 */
export const SWIPE_MIN_X_PX = 64;
/** 確定判定で、横移動が縦移動のこの倍数を超えていることも求める。 */
export const SWIPE_DOMINANCE_RATIO = 1.5;
/** 追随を始める横移動（px）。横の優位が確定するまでは横取りしない。 */
export const DRAG_LOCK_MIN_PX = 12;

/** パネルが表示側に切り替わったときに、そのパネル要素へ送る通知。
 *  Leaflet の再描画（invalidateSize）など、表示タイミングで合わせ
 *  直したい処理が受ける。 */
export const PANEL_ACTIVATED_EVENT = "maboroshi:panel-activated";

/** 場所の詳細の層を開くときに window へ送る通知（スライス52）。
 *  detail は { placeId }。層の中の島（browse/ShellPlaceDetail）が
 *  受けて、その場所の詳細を描き直す。 */
export const PLACE_OPEN_EVENT = "maboroshi:place-open";

const TRANSITION_MS = 280;
const SLIDE_EASING = "cubic-bezier(0.3, 0.7, 0.4, 1)";
/** 端で隣が無い方向へ引いたときの抵抗（指の動きに対する倍率）。 */
const EDGE_RESISTANCE = 0.35;

export type SwipeDirection = "next" | "prev";

/** パス名から下部タブの位置（0始まり）を返す。タブ外は -1。
 *  シェルがタブとして扱うのは5タブのパスだけ（場所ページは
 *  placeIdForUrl が別に扱う）。 */
export function tabIndexForPath(pathname: string): number {
  const normalized =
    pathname === "/" ? "/" : `${pathname.replace(/\/+$/, "")}/`;
  return (TAB_PATHS as readonly string[]).indexOf(normalized);
}

/** URL が場所ページなら場所 ID を返す（スライス52）。タブページ
 *  等の場所ページでない URL は null。
 *  - 組み込みの場所: /place/<場所ID>/（末尾スラッシュなしも可）
 *  - 定義イベントの場所: /place/?id=<場所ID>
 *  - /place/ 自体（id なし）は、汎用ページの「見つからない」表示に
 *    対応するため空文字を返す（呼び出し側は null でなければ場所の
 *    層として扱う）。 */
export function placeIdForUrl(url: URL): string | null {
  const segment = /^\/place\/([^/]+)\/?$/.exec(url.pathname);
  if (segment?.[1] !== undefined) {
    try {
      return decodeURIComponent(segment[1]);
    } catch {
      return segment[1];
    }
  }
  if (url.pathname === "/place/" || url.pathname === "/place") {
    return url.searchParams.get("id") ?? "";
  }
  return null;
}

/** スワイプの移動量から進む方向を決める。閾値に届かなければ null。
 *  「離した位置」の確定判定に使う。 */
export function swipeDirection(dx: number, dy: number): SwipeDirection | null {
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (absX < SWIPE_MIN_X_PX) return null;
  if (absX <= absY * SWIPE_DOMINANCE_RATIO) return null;
  // 左スワイプ（指が左へ）で右隣のタブへ、右スワイプで左隣のタブへ。
  return dx < 0 ? "next" : "prev";
}

/** 現在のタブ位置と方向から切り替え先の位置を返す。端では null。 */
export function targetIndexForSwipe(
  index: number,
  dir: SwipeDirection,
): number | null {
  const next = dir === "next" ? index + 1 : index - 1;
  if (next < 0 || next >= TAB_PATHS.length) return null;
  return next;
}

/** この要素の上から始まったスワイプでは発火させない、という判定。
 *  除外は編集面だけ: ピンピッカー（投稿・場所追加・場所編集の地図）、
 *  入力欄まわり、横スクロールする要素。閲覧用の地図・小地図は
 *  除外しない。 */
export function isSwipeExcludedTarget(target: EventTarget | null): boolean {
  if (typeof document === "undefined" || !(target instanceof Element)) {
    return false;
  }
  if (target.closest(".post-pin-map")) return true;
  if (
    target.closest(
      'input, textarea, select, [contenteditable=""], [contenteditable="true"]',
    )
  ) {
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

type GestureState = "idle" | "pending" | "locked" | "dead";

/** タブシェルの初期化。components/TabShell.astro のモジュール
 *  スクリプトから呼ぶ。シェルの無い画面では何もしない。
 *  場所の詳細の層（[data-place-layer]）が無いシェルでは、場所の
 *  受け替えは行わない（従来どおりのタブだけのシェルとして動く）。
 *  戻り値は後始末関数（付けたリスナを全て外す。テスト用）。 */
export function initTabShell(): () => void {
  const noop = () => {};
  if (typeof window === "undefined" || typeof document === "undefined") {
    return noop;
  }
  const shell = document.querySelector<HTMLElement>(".shell");
  if (!shell || shell.dataset.tabShellReady === "1") return noop;
  const track = shell.querySelector<HTMLElement>(".shell-track");
  const panels = Array.from(
    shell.querySelectorAll<HTMLElement>("[data-tab-panel]"),
  );
  if (!track || panels.length !== TAB_PATHS.length) return noop;
  shell.dataset.tabShellReady = "1";

  const nav = document.querySelector("nav");
  const navLinks = nav
    ? Array.from(nav.querySelectorAll<HTMLAnchorElement>("a"))
    : [];

  const fromPath = tabIndexForPath(window.location.pathname);
  const fromAttr = Number.parseInt(shell.dataset.initialIndex ?? "", 10);
  let current =
    fromPath >= 0
      ? fromPath
      : Number.isInteger(fromAttr) && fromAttr >= 0 && fromAttr < TAB_PATHS.length
        ? fromAttr
        : 0;

  // 場所の詳細の層（スライス52）。場所パネル（パネル0）の内側に
  // あり、SSR の時点で開いている（場所ページへの直接アクセス）か
  // 閉じている（タブページ）かは hidden 属性が正。層が開いている
  // 間は current は必ず 0（詳細は場所タブの内側という不変条件）。
  const placeLayer =
    panels[0]?.querySelector<HTMLElement>("[data-place-layer]") ?? null;
  let placeOpen = placeLayer !== null && !placeLayer.hidden;
  // 開いている場所の ID（開いていない間は null）。placeOpen と対で
  // 保ち、URL と表示が一致している復元では島を作り直さない判定に使う。
  let openPlaceId: string | null = placeOpen
    ? placeIdForUrl(new URL(window.location.href))
    : null;

  // 組み込み場所の ID → 場所名（TabShell.astro が data-place-names に
  // 埋める）。詳細を開いた時点で題を場所名に立てるために使う。
  // 引けない場所（利用者追加の場所）は汎用の題に倒し、詳細側が
  // 読み終えた時点で場所名に書き直す。
  const placeNames = new Map<string, string>();
  try {
    const parsed: unknown = JSON.parse(shell.dataset.placeNames ?? "{}");
    if (parsed !== null && typeof parsed === "object") {
      for (const [id, name] of Object.entries(
        parsed as Record<string, unknown>,
      )) {
        if (typeof name === "string") placeNames.set(id, name);
      }
    }
  } catch {
    // 埋め込みが読めなければ全て汎用の題に倒す。
  }

  /** 場所の詳細を開いた時点の題。組み込み場所は場所名、それ以外は
   *  汎用の場所ページの題（詳細側が読み終えれば場所名に替わる）。 */
  function placeTitle(placeId: string): string {
    const name = placeNames.get(placeId);
    return name ? `${name} | まぼろし写真館` : "場所 | まぼろし写真館";
  }

  const viewportWidth = () => shell.clientWidth || window.innerWidth;

  function setTrack(offsetPx: number, animate: boolean): void {
    if (!track) return;
    track.style.transition =
      animate && !prefersReducedMotion()
        ? `transform ${TRANSITION_MS}ms ${SLIDE_EASING}`
        : "none";
    track.style.transform = `translateX(${offsetPx}px)`;
  }

  function restOffset(): number {
    return -current * viewportWidth();
  }

  /** 下部タブの選択中表示・パネルの aria / inert・題を現在位置に合わせる。 */
  function syncChrome(): void {
    panels.forEach((panel, i) => {
      const active = i === current;
      panel.setAttribute("aria-hidden", String(!active));
      (panel as HTMLElement & { inert?: boolean }).inert = !active;
    });
    navLinks.forEach((link, i) => {
      link.classList.toggle("active", i === current);
      if (i === current) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
    // 場所の詳細が開いている間、題は詳細側（場所名）が正。
    // パネルの題で上書きしない（閉じたときにここで戻る）。
    if (!placeOpen) {
      const title = panels[current]?.dataset.title;
      if (title) document.title = title;
    }
  }

  /** 場所の詳細の層を閉じる（見た目だけ。履歴は触らない）。
   *  題は syncChrome でパネルのものへ戻る。 */
  function hidePlaceLayer(): void {
    placeOpen = false;
    openPlaceId = null;
    if (placeLayer) placeLayer.hidden = true;
  }

  /** タブを切り替える。履歴への積み方とアニメーションの有無を選べる。 */
  function activate(
    index: number,
    options: { push?: boolean; animate?: boolean } = {},
  ): void {
    const push = options.push ?? true;
    const animate = options.animate ?? true;
    if (placeOpen && index !== 0) {
      // 詳細は場所タブの内側。他タブへ移るときは層を閉じる
      // （履歴は切り替え先のタブ URL がこの後で積まれる）。
      hidePlaceLayer();
    }
    if (index !== current) {
      current = index;
      setTrack(restOffset(), animate);
      syncChrome();
      panels[current]?.dispatchEvent(
        new CustomEvent(PANEL_ACTIVATED_EVENT, { bubbles: true }),
      );
    } else {
      setTrack(restOffset(), animate);
    }
    if (push) {
      try {
        history.pushState({ tabShellIndex: index }, "", TAB_PATHS[index]);
      } catch {
        // 履歴に積めない環境では切り替えだけ行う。
      }
    }
  }

  /** 場所の詳細の層を開く。場所タブ（パネル0）へ移ってから層を
   *  見せ、層の中の島へ通知する。履歴への積み方は選べる。 */
  function showPlace(
    placeId: string,
    options: { push?: boolean; href?: string } = {},
  ): void {
    if (!placeLayer) return;
    if (current !== 0) {
      activate(0, { push: false });
    }
    // 既に同じ場所が開いている場合（bfcache 復元で URL と表示が
    // 一致している場合）は、島を作り直さない。タブ側が「位置が
    // 違うときだけ合わせ直す」作りと揃える。題も島が既に場所名に
    // 立てているため触らない。
    const alreadyOpen = placeOpen && openPlaceId === placeId;
    placeOpen = true;
    openPlaceId = placeId;
    placeLayer.hidden = false;
    if (!alreadyOpen) {
      placeLayer.scrollTop = 0;
      // 題は開いた時点で追随させる。詳細側が読み終えて場所名に
      // 書き直すまでの間、前のパネルの題を残さない（取得に失敗
      // しても場所ページらしい題のままになる）。
      document.title = placeTitle(placeId);
      window.dispatchEvent(
        new CustomEvent(PLACE_OPEN_EVENT, { detail: { placeId } }),
      );
    }
    if (options.push && options.href) {
      try {
        history.pushState({ tabShellIndex: 0, placeId }, "", options.href);
      } catch {
        // 履歴に積めない環境では開くだけ行う。
      }
    }
  }

  /** 場所の詳細の層を閉じて場所タブの一覧へ戻る。 */
  function closePlace(options: { push?: boolean } = {}): void {
    if (!placeLayer || !placeOpen) return;
    hidePlaceLayer();
    syncChrome();
    if (options.push) {
      try {
        history.pushState({ tabShellIndex: 0 }, "", TAB_PATHS[0]);
      } catch {
        // 履歴に積めない環境では閉じるだけ行う。
      }
    }
  }

  /** 現在の URL に表示状態を合わせる（戻る・進む／bfcache 復元用）。
   *  場所ページの URL なら詳細を開き、タブ URL なら詳細を閉じて
   *  そのタブにする。履歴には積まない。 */
  function syncFromLocation(): void {
    const placeId = placeLayer
      ? placeIdForUrl(new URL(window.location.href))
      : null;
    if (placeId !== null) {
      showPlace(placeId, { push: false });
      return;
    }
    if (placeOpen) closePlace({ push: false });
    const index = tabIndexForPath(window.location.pathname);
    if (index >= 0 && index !== current) {
      activate(index, { push: false });
    } else if (index >= 0) {
      syncChrome();
    }
  }

  syncChrome();
  setTrack(restOffset(), false);

  // ---- クリックの受け替え（タブへのリンクはパネル切り替えにする） ----
  const onClick = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    const target = event.target;
    if (!(target instanceof Element)) return;
    const anchor = target.closest("a");
    if (!anchor) return;
    if (anchor.target && anchor.target !== "_self") return;
    if (anchor.hasAttribute("download")) return;
    const href = anchor.getAttribute("href");
    if (!href) return;
    let url: URL;
    try {
      url = new URL(href, window.location.href);
    } catch {
      return;
    }
    if (url.origin !== window.location.origin) return;
    // 場所の詳細の中の「戻る」（data-place-back）は、詳細を閉じて
    // 場所タブの一覧へ戻す（スライス52）。href は "/" だが、詳細が
    // 開いている間はタブ切り替えではなく層を閉じる操作になる。
    if (
      placeLayer &&
      placeOpen &&
      anchor.hasAttribute("data-place-back") &&
      anchor.closest("[data-place-layer]") !== null
    ) {
      event.preventDefault();
      closePlace({ push: true });
      return;
    }
    // 場所ページへのリンクは、シェルの中では文書遷移にせず詳細の
    // 層を開く（スライス52）。定義イベントの場所の URL は
    // クエリ（?id=）を持つため、クエリの判定より先に見る。
    const placeId = placeLayer ? placeIdForUrl(url) : null;
    if (placeId !== null) {
      event.preventDefault();
      showPlace(placeId, {
        push: true,
        href: `${url.pathname}${url.search}`,
      });
      return;
    }
    // クエリ付き（/post/?place=… のような意味のある指定）は従来どおり
    // ページ読み込みにする。シェル内のタブリンクにクエリは無い。
    if (url.search) return;
    const index = tabIndexForPath(url.pathname);
    if (index < 0) return;
    event.preventDefault();
    if (index === current) {
      // 詳細が開いているときの表示中タブのタップは、詳細を閉じて
      // 一覧へ戻る（あわせてパネルを先頭へ戻す）。
      if (placeOpen) closePlace({ push: true });
      // 表示中のタブのタップは、その パネルを先頭へ戻す
      // （従来の再読み込みで先頭に戻っていた感覚の代替）。
      panels[current]?.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    activate(index);
  };
  document.addEventListener("click", onClick);

  // ---- 戻る・進む ------------------------------------------------------
  const onPopstate = () => {
    syncFromLocation();
  };
  window.addEventListener("popstate", onPopstate);

  // ---- スワイプ（指に追随するパネル移動） ------------------------------
  let state: GestureState = "idle";
  let startX = 0;
  let startY = 0;
  let startScrollTop = 0;

  const activePanel = () => panels[current] ?? null;

  function cancelDrag(animate: boolean): void {
    setTrack(restOffset(), animate);
  }

  const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) {
        // 2本目の指が触れたら追随を取り消す（地図の2本指操作など、
        // 他の作法に譲る）。
        if (state === "locked") cancelDrag(true);
        state = "dead";
        return;
      }
      const touch = event.touches[0];
      if (!touch) {
        state = "dead";
        return;
      }
      if (isSwipeExcludedTarget(event.target)) {
        state = "dead";
        return;
      }
      startX = touch.clientX;
      startY = touch.clientY;
      startScrollTop = activePanel()?.scrollTop ?? 0;
      state = "pending";
  };
  shell.addEventListener("touchstart", onTouchStart, { passive: true });

  const onTouchMove = (event: TouchEvent) => {
      if (state !== "pending" && state !== "locked") return;
      if (event.touches.length !== 1) {
        if (state === "locked") cancelDrag(true);
        state = "dead";
        return;
      }
      const touch = event.touches[0];
      if (!touch) return;
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;
      if (state === "pending") {
        if (prefersReducedMotion()) return; // 追随しない。離した位置で判定する。
        // 縦の優位が先に確定したら、このジェスチャはパネルの
        // スクロールに譲る。
        if (Math.abs(dy) >= DRAG_LOCK_MIN_PX && Math.abs(dy) > Math.abs(dx)) {
          state = "dead";
          return;
        }
        // 横の優位が確定するまでは横取りしない。
        if (Math.abs(dx) < DRAG_LOCK_MIN_PX || Math.abs(dx) <= Math.abs(dy)) {
          return;
        }
        state = "locked";
        // ロック前にブラウザがスクロールした分を、開始時点のパネル
        // スクロール位置に戻してから追随を始める。
        const panel = activePanel();
        if (panel && panel.scrollTop !== startScrollTop) {
          panel.scrollTop = startScrollTop;
        }
        if (track) track.style.transition = "none";
      }
      // 端で隣が無い方向は抵抗を付けて少しだけ動かす。
      let effective = dx;
      if (
        (dx < 0 && targetIndexForSwipe(current, "next") === null) ||
        (dx > 0 && targetIndexForSwipe(current, "prev") === null)
      ) {
        effective = dx * EDGE_RESISTANCE;
      }
      if (track) {
        track.style.transform = `translateX(${restOffset() + effective}px)`;
      }
      // 追随中はパネルがスクロールしないよう止め、位置も保つ。
      const panel = activePanel();
      if (panel && panel.scrollTop !== startScrollTop) {
        panel.scrollTop = startScrollTop;
      }
      event.preventDefault();
  };
  shell.addEventListener("touchmove", onTouchMove, { passive: false });

  const onTouchEnd = (event: TouchEvent) => {
      const touch = event.changedTouches[0];
      if (state === "locked") {
        state = "idle";
        if (!touch) {
          cancelDrag(true);
          return;
        }
        const dx = touch.clientX - startX;
        const dy = touch.clientY - startY;
        const dir = swipeDirection(dx, dy);
        const target = dir ? targetIndexForSwipe(current, dir) : null;
        if (dir && target !== null) {
          activate(target);
        } else {
          cancelDrag(true);
        }
        return;
      }
      if (state === "pending") {
        state = "idle";
        if (!touch) return;
        // 追随が始まらなかった場合（動きを減らす設定、または move が
        // ほとんど届かない速いフリック）も、離した位置の判定で決める。
        const dir = swipeDirection(
          touch.clientX - startX,
          touch.clientY - startY,
        );
        if (!dir) return;
        const target = targetIndexForSwipe(current, dir);
        if (target === null) return;
        activate(target, { animate: !prefersReducedMotion() });
        return;
      }
      if (event.touches.length === 0) state = "idle";
  };
  shell.addEventListener("touchend", onTouchEnd, { passive: true });

  const onTouchCancel = () => {
    // ブラウザがスクロール等でジェスチャを取り上げたら、追随中でも
    // 元の位置に戻して終わる。
    if (state === "locked") cancelDrag(true);
    state = "idle";
  };
  shell.addEventListener("touchcancel", onTouchCancel, { passive: true });

  // ---- 後始末 ----------------------------------------------------------
  const onResize = () => {
    if (state !== "locked") setTrack(restOffset(), false);
  };
  window.addEventListener("resize", onResize);

  const onPageshow = (event: PageTransitionEvent) => {
    if (!event.persisted) return;
    // bfcache 復元時は、ドラッグ途中の見た目が残らないよう現在位置に
    // 揃え直し、URL と表示状態（タブ・場所の詳細）のずれも直す。
    state = "idle";
    syncFromLocation();
    setTrack(restOffset(), false);
  };
  window.addEventListener("pageshow", onPageshow);

  // 後始末（付けたリスナを全て外す。実運用では呼ばれない。テスト用）。
  return () => {
    document.removeEventListener("click", onClick);
    window.removeEventListener("popstate", onPopstate);
    window.removeEventListener("resize", onResize);
    window.removeEventListener("pageshow", onPageshow);
    shell.removeEventListener("touchstart", onTouchStart);
    shell.removeEventListener("touchmove", onTouchMove);
    shell.removeEventListener("touchend", onTouchEnd);
    shell.removeEventListener("touchcancel", onTouchCancel);
    delete shell.dataset.tabShellReady;
  };
}

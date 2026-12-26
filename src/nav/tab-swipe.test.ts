import { describe, expect, it } from "vitest";
import {
  buildPreviewScreen,
  isSwipeExcludedTarget,
  neighborPathsFor,
  swipeDirection,
  tabIndexForPath,
  targetPathForSwipe,
} from "./tab-swipe.ts";

describe("tabIndexForPath", () => {
  it("各タブのパスを並び順の位置に割り当てる", () => {
    expect(tabIndexForPath("/")).toBe(0);
    expect(tabIndexForPath("/map/")).toBe(1);
    expect(tabIndexForPath("/search/")).toBe(2);
    expect(tabIndexForPath("/post/")).toBe(3);
    expect(tabIndexForPath("/me/")).toBe(4);
  });

  it("場所ページは「場所」タブの位置として扱う", () => {
    expect(tabIndexForPath("/place/")).toBe(0);
    expect(tabIndexForPath("/place/kanazawa-daiei/")).toBe(0);
    expect(tabIndexForPath("/place")).toBe(0);
  });

  it("末尾スラッシュなしや下位パスでも割り当てる", () => {
    expect(tabIndexForPath("/map")).toBe(1);
    expect(tabIndexForPath("/search")).toBe(2);
  });

  it("タブ外のパスは -1", () => {
    expect(tabIndexForPath("/about/")).toBe(-1);
  });
});

describe("swipeDirection", () => {
  it("左スワイプ（指が左へ）で next、右スワイプで prev", () => {
    expect(swipeDirection(-120, 10)).toBe("next");
    expect(swipeDirection(120, 10)).toBe("prev");
  });

  it("横移動が 64px 未満なら発火しない", () => {
    expect(swipeDirection(-63, 0)).toBeNull();
    expect(swipeDirection(-64, 0)).toBe("next");
    expect(swipeDirection(63, 0)).toBeNull();
  });

  it("横が縦の1.5倍を超えないと発火しない（縦スクロールを妨げない）", () => {
    expect(swipeDirection(-96, 64)).toBeNull();
    expect(swipeDirection(-97, 64)).toBe("next");
    expect(swipeDirection(0, 120)).toBeNull();
    expect(swipeDirection(-30, 200)).toBeNull();
  });
});

describe("targetPathForSwipe", () => {
  it("隣のタブのパスを返す", () => {
    expect(targetPathForSwipe("/", "next")).toBe("/map/");
    expect(targetPathForSwipe("/map/", "next")).toBe("/search/");
    expect(targetPathForSwipe("/map/", "prev")).toBe("/");
    expect(targetPathForSwipe("/me/", "prev")).toBe("/post/");
  });

  it("場所ページからは「場所」タブの隣へ進む", () => {
    expect(targetPathForSwipe("/place/kanazawa-daiei/", "next")).toBe("/map/");
  });

  it("端では回り込まない", () => {
    expect(targetPathForSwipe("/", "prev")).toBeNull();
    expect(targetPathForSwipe("/place/kanazawa-daiei/", "prev")).toBeNull();
    expect(targetPathForSwipe("/me/", "next")).toBeNull();
  });

  it("タブ外のパスでは遷移しない", () => {
    expect(targetPathForSwipe("/about/", "next")).toBeNull();
  });
});

describe("neighborPathsFor", () => {
  it("両隣のパスを返す", () => {
    expect(neighborPathsFor("/search/")).toEqual({ prev: "/map/", next: "/post/" });
  });

  it("端では無い側が null になる", () => {
    expect(neighborPathsFor("/")).toEqual({ prev: null, next: "/map/" });
    expect(neighborPathsFor("/me/")).toEqual({ prev: "/post/", next: null });
  });

  it("場所ページは「場所」タブの両隣", () => {
    expect(neighborPathsFor("/place/kanazawa-daiei/")).toEqual({
      prev: null,
      next: "/map/",
    });
  });
});

describe("isSwipeExcludedTarget", () => {
  function build(html: string): Element {
    document.body.innerHTML = html;
    return document.body.querySelector("[data-target]")!;
  }

  it("通常の要素では発火可", () => {
    const el = build(`<div><p data-target>本文</p></div>`);
    expect(isSwipeExcludedTarget(el)).toBe(false);
  });

  it("閲覧用の地図・小地図（Leaflet）の上でも発火する（スライス46）", () => {
    const el = build(
      `<div class="map-holder"><div class="map-canvas leaflet-container"><div class="leaflet-pane" data-target></div></div></div>`,
    );
    expect(isSwipeExcludedTarget(el)).toBe(false);
    const mini = build(
      `<div class="place-pin-holder"><div class="place-pin-map leaflet-container"><div class="leaflet-pane" data-target></div></div></div>`,
    );
    expect(isSwipeExcludedTarget(mini)).toBe(false);
  });

  it("ピンピッカー（編集用の地図）の上では発火させない", () => {
    const el = build(
      `<div class="post-pin-map leaflet-container"><div class="leaflet-pane" data-target></div></div>`,
    );
    expect(isSwipeExcludedTarget(el)).toBe(true);
  });

  it("入力欄・テキストエリア・セレクトの上では発火させない", () => {
    expect(isSwipeExcludedTarget(build(`<input data-target type="text" />`))).toBe(true);
    expect(isSwipeExcludedTarget(build(`<textarea data-target></textarea>`))).toBe(true);
    expect(isSwipeExcludedTarget(build(`<select data-target></select>`))).toBe(true);
    expect(
      isSwipeExcludedTarget(build(`<div contenteditable="true"><span data-target></span></div>`)),
    ).toBe(true);
  });

  it("横スクロールできる要素の上では発火させない", () => {
    const el = build(
      `<div class="hscroll" style="overflow-x: auto"><div data-target></div></div>`,
    );
    const scroller = el.parentElement!;
    Object.defineProperty(scroller, "scrollWidth", { value: 480, configurable: true });
    Object.defineProperty(scroller, "clientWidth", { value: 200, configurable: true });
    expect(isSwipeExcludedTarget(el)).toBe(true);
  });

  it("横スクロール余地のない要素は対象外にしない", () => {
    const el = build(
      `<div class="hscroll" style="overflow-x: auto"><div data-target></div></div>`,
    );
    const scroller = el.parentElement!;
    Object.defineProperty(scroller, "scrollWidth", { value: 200, configurable: true });
    Object.defineProperty(scroller, "clientWidth", { value: 200, configurable: true });
    expect(isSwipeExcludedTarget(el)).toBe(false);
  });

  it("対象が要素でなければ発火可として扱う", () => {
    expect(isSwipeExcludedTarget(null)).toBe(false);
  });
});

describe("buildPreviewScreen", () => {
  const html = `<!doctype html><html><head><title>地図から探す</title></head>
    <body>
      <header><h1>地図から探す</h1></header>
      <main><p>本文</p><script type="module">console.log("island")</script></main>
      <nav><a href="/">場所</a><a href="/map/">地図</a></nav>
      <script>console.log("tail")</script>
    </body></html>`;

  it("body の中身（見出し・本文）を写す", () => {
    const screen = buildPreviewScreen(html)!;
    expect(screen).not.toBeNull();
    expect(screen.classList.contains("tab-pager-screen")).toBe(true);
    expect(screen.querySelector("h1")?.textContent).toBe("地図から探す");
    expect(screen.querySelector("main")?.textContent).toContain("本文");
  });

  it("下部タブ（nav）は取り除く（本物のフッタが常に見えているため。スライス47）", () => {
    const screen = buildPreviewScreen(html)!;
    expect(screen.querySelector("nav")).toBeNull();
  });

  it("スクリプトは全て除く（プレビューは静的にする）", () => {
    const screen = buildPreviewScreen(html)!;
    expect(screen.querySelectorAll("script")).toHaveLength(0);
  });

  it("head の中身は取り込まない", () => {
    const screen = buildPreviewScreen(html)!;
    expect(screen.querySelector("title")).toBeNull();
  });

  it("島（astro-island）は無力化し、SSR 済みの子要素だけを残す", () => {
    const withIsland = `<!doctype html><html><head><title>地図から探す</title></head>
    <body>
      <main>
        <astro-island uid="abc" component-url="/_astro/PlaceMap.js" component-export="default" props="{}" ssr client="load">
          <div class="map-holder"><p>地図の見た目</p></div>
        </astro-island>
        <p>島の外の本文</p>
      </main>
    </body></html>`;
    const screen = buildPreviewScreen(withIsland)!;
    // 島の要素そのものは残らない（実 DOM に差し込んでも
    // ハイドレーションして動き出すことがない）。
    expect(screen.querySelector("astro-island")).toBeNull();
    // SSR 済みの見た目と、島の外の内容はそのまま残る。
    expect(screen.querySelector(".map-holder")?.textContent).toContain("地図の見た目");
    expect(screen.textContent).toContain("島の外の本文");
    // 置き換え先は通常のコンテナ（div）。
    expect(screen.querySelector(".map-holder")?.parentElement?.tagName).toBe("DIV");
  });

  it("入れ子の島も無力化する", () => {
    const nested = `<!doctype html><html><head><title>場所</title></head>
    <body>
      <div>
        <astro-island uid="outer" component-url="/_astro/Outer.js" props="{}" ssr client="load">
          <section>
            <astro-island uid="inner" component-url="/_astro/Inner.js" props="{}" ssr client="load">
              <span>内側の見た目</span>
            </astro-island>
          </section>
        </astro-island>
      </div>
    </body></html>`;
    const screen = buildPreviewScreen(nested)!;
    expect(screen.querySelector("astro-island")).toBeNull();
    expect(screen.textContent).toContain("内側の見た目");
  });
});

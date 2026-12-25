import { describe, expect, it } from "vitest";
import {
  isSwipeExcludedTarget,
  parseEnterHandoff,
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

describe("parseEnterHandoff", () => {
  const now = 1_700_000_000_000;

  it("新しい引き継ぎは方向として読む", () => {
    expect(parseEnterHandoff(JSON.stringify({ dir: "next", t: now - 500 }), now)).toBe("next");
    expect(parseEnterHandoff(JSON.stringify({ dir: "prev", t: now }), now)).toBe("prev");
  });

  it("古い引き継ぎ・壊れた値は無効", () => {
    expect(parseEnterHandoff(JSON.stringify({ dir: "next", t: now - 20_000 }), now)).toBeNull();
    expect(parseEnterHandoff(JSON.stringify({ dir: "up", t: now }), now)).toBeNull();
    expect(parseEnterHandoff(JSON.stringify({ dir: "next" }), now)).toBeNull();
    expect(parseEnterHandoff("not-json", now)).toBeNull();
    expect(parseEnterHandoff(null, now)).toBeNull();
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

  it("Leaflet の操作面の上では発火させない", () => {
    const el = build(
      `<div class="leaflet-container"><div class="leaflet-pane" data-target></div></div>`,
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

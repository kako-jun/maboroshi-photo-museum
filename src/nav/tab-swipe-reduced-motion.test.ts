import { beforeEach, describe, expect, it } from "vitest";
import { initTabSwipe } from "./tab-swipe.ts";

// スライス46: 動きを減らす設定（prefers-reduced-motion）のときの作法を
// 固定する。追随も滑りもせず、離した位置の判定だけで即遷移する。
// 入りの引き継ぎ（スライス45の sessionStorage）は廃止済みで、この
// 設定でも何も書かない。
// 遷移が始まると以降のスワイプ受付が止まる（モジュール内状態）ため、
// 発火する確認はこのファイルに分け、1回だけ行う。

function touchEvent(type: string, x: number, y: number): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const touches = [{ clientX: x, clientY: y }];
  Object.defineProperty(event, "touches", { value: type === "touchend" ? [] : touches });
  Object.defineProperty(event, "changedTouches", { value: touches });
  return event;
}

function stubReducedMotion(): void {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches: true,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

describe("initTabSwipe（prefers-reduced-motion）", () => {
  beforeEach(() => {
    document.body.innerHTML = `<main><p data-content>本文</p></main><nav><a href="/">場所</a></nav>`;
    sessionStorage.clear();
    stubReducedMotion();
  });

  it("追随せず、離した位置の判定だけで即遷移する", () => {
    initTabSwipe();
    const content = document.querySelector("[data-content]")!;
    const main = document.querySelector("main")!;
    content.dispatchEvent(touchEvent("touchstart", 280, 120));
    content.dispatchEvent(touchEvent("touchmove", 160, 124));
    // 追随しない: 現画面のコンテンツは動かない。
    expect(main.style.transform).toBe("");
    content.dispatchEvent(touchEvent("touchend", 120, 118));
    // 何も保存しない。
    expect(sessionStorage.length).toBe(0);
    // 遷移は実際に始まっている: 終端の click 抑止が効く
    // （抑止されると cancelable な click の dispatchEvent が false を返す）。
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    const notSuppressed = content.dispatchEvent(click);
    expect(notSuppressed).toBe(false);
  });
});

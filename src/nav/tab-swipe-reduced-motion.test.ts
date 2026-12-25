import { beforeEach, describe, expect, it } from "vitest";
import { ENTER_STORAGE_KEY, initTabSwipe } from "./tab-swipe.ts";

// スライス45: 動きを減らす設定（prefers-reduced-motion）のときの
// 送り出し側の作法を固定する。滑らせず即遷移し、入りの引き継ぎは
// 書かない（遷移先では入りアニメーションをしないため消費されずに
// 残ってしまう。引き継ぎは必ず消費・掃除するのが作法）。
// 遷移が始まると以降のスワイプ受付が止まる（モジュール内状態）ため、
// 発火する確認はこのファイルに分け、1回だけ行う。

function touchEvent(type: string, x: number, y: number): Event {
  const event = new Event(type, { bubbles: true });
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
    document.documentElement.removeAttribute("data-tab-enter");
    sessionStorage.clear();
    stubReducedMotion();
  });

  it("左スワイプで即遷移し、引き継ぎは書かない", () => {
    initTabSwipe();
    const content = document.querySelector("[data-content]")!;
    content.dispatchEvent(touchEvent("touchstart", 280, 120));
    content.dispatchEvent(touchEvent("touchend", 120, 110));
    // 引き継ぎは残らない。
    expect(sessionStorage.getItem(ENTER_STORAGE_KEY)).toBeNull();
    // 遷移は実際に始まっている: 送り出し中の click 抑止が効く
    // （抑止されると cancelable な click の dispatchEvent が false を返す）。
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    const notSuppressed = content.dispatchEvent(click);
    expect(notSuppressed).toBe(false);
  });
});

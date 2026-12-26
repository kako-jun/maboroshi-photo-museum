import { beforeEach, describe, expect, it, vi } from "vitest";
import { initTabSwipe } from "./tab-swipe.ts";

function touchEvent(type: string, x: number, y: number): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const touches = [{ clientX: x, clientY: y }];
  Object.defineProperty(event, "touches", { value: type === "touchend" ? [] : touches });
  Object.defineProperty(event, "changedTouches", { value: touches });
  return event;
}

// スライス48: ロック前にブラウザが縦スクロールしてしまった分を、
// ロックした瞬間にジェスチャ開始時点のスクロール位置へ戻すことの確認。
// 実機ではその数pxのスクロールがアドレスバーのアニメーションを
// 引き起こし、fixed の下部タブがずれて見える（tab-swipe.ts 冒頭）。
describe("initTabSwipe（スライス48: ロック時のスクロール復元）", () => {
  let scrollToMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    document.body.innerHTML = `<main><p data-content>本文</p></main><nav><a href="/">場所</a></nav>`;
    scrollToMock = vi.fn();
    Object.defineProperty(window, "scrollTo", { value: scrollToMock, configurable: true });
    Object.defineProperty(window, "scrollX", { value: 0, configurable: true, writable: true });
    Object.defineProperty(window, "scrollY", { value: 0, configurable: true, writable: true });
  });

  function setScrollY(value: number): void {
    Object.defineProperty(window, "scrollY", { value, configurable: true, writable: true });
  }

  it("ロックした瞬間、ロック前にずれたスクロール位置が開始時点に戻される", () => {
    setScrollY(100);
    initTabSwipe();
    const content = document.querySelector("[data-content]")!;
    content.dispatchEvent(touchEvent("touchstart", 280, 120));
    // ロック前にブラウザが 8px スクロールしてしまった状態を再現する。
    setScrollY(108);
    content.dispatchEvent(touchEvent("touchmove", 200, 126));
    expect(scrollToMock).toHaveBeenCalledWith(0, 100);
    // 追随も始まっている。
    expect(document.querySelector("main")!.style.transform).toBe("translateX(-80px)");
    // 後始末: 閾値未満で離して取り消す。
    content.dispatchEvent(touchEvent("touchend", 278, 121));
  });

  it("ロック前にずれていなければ scrollTo は呼ばれない", () => {
    setScrollY(100);
    initTabSwipe();
    const content = document.querySelector("[data-content]")!;
    content.dispatchEvent(touchEvent("touchstart", 280, 120));
    content.dispatchEvent(touchEvent("touchmove", 200, 126));
    expect(scrollToMock).not.toHaveBeenCalled();
    content.dispatchEvent(touchEvent("touchend", 278, 121));
  });

  it("縦ジェスチャ（スクロールに譲った場合）では復元しない", () => {
    setScrollY(100);
    initTabSwipe();
    const content = document.querySelector("[data-content]")!;
    content.dispatchEvent(touchEvent("touchstart", 200, 100));
    setScrollY(160);
    content.dispatchEvent(touchEvent("touchmove", 196, 220));
    content.dispatchEvent(touchEvent("touchend", 190, 320));
    expect(scrollToMock).not.toHaveBeenCalled();
  });

  // フリック経路は切り替え（遷移）が始まるため、最後に置く
  // （initTabSwipe の作法: 遷移が始まると以降のスワイプ受付が止まる）。
  it("フリック経路（touchend で見た目を出す）でも、見た目を出す前に復元される", () => {
    setScrollY(50);
    initTabSwipe();
    const content = document.querySelector("[data-content]")!;
    content.dispatchEvent(touchEvent("touchstart", 280, 120));
    // ロックには届かない小さな move の間に 7px ずれた状態を再現する。
    setScrollY(57);
    content.dispatchEvent(touchEvent("touchmove", 250, 124));
    content.dispatchEvent(touchEvent("touchend", 120, 118));
    expect(scrollToMock).toHaveBeenCalledWith(0, 50);
  });
});

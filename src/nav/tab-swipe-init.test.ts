import { beforeEach, describe, expect, it } from "vitest";
import { ENTER_STORAGE_KEY, initTabSwipe } from "./tab-swipe.ts";

function touchEvent(type: string, x: number, y: number): Event {
  const event = new Event(type, { bubbles: true });
  const touches = [{ clientX: x, clientY: y }];
  Object.defineProperty(event, "touches", { value: type === "touchend" ? [] : touches });
  Object.defineProperty(event, "changedTouches", { value: touches });
  return event;
}

describe("initTabSwipe", () => {
  beforeEach(() => {
    document.body.innerHTML = `<main><p data-content>本文</p></main><nav><a href="/">場所</a></nav>`;
    document.documentElement.removeAttribute("data-tab-enter");
    sessionStorage.clear();
  });

  it("下部タブを body の外（<html> 直下）へ移す", () => {
    initTabSwipe();
    const nav = document.querySelector("nav")!;
    expect(nav.parentElement).toBe(document.documentElement);
  });

  it("入りの引き継ぎがあれば印と保存値を下ろす", () => {
    sessionStorage.setItem(
      ENTER_STORAGE_KEY,
      JSON.stringify({ dir: "next", t: Date.now() }),
    );
    document.documentElement.dataset.tabEnter = "next";
    initTabSwipe();
    expect(document.documentElement.dataset.tabEnter).toBeUndefined();
    expect(sessionStorage.getItem(ENTER_STORAGE_KEY)).toBeNull();
  });

  it("引き継ぎが無ければ印は付かないまま通常表示になる", () => {
    initTabSwipe();
    expect(document.documentElement.dataset.tabEnter).toBeUndefined();
  });

  it("縦方向の動きでは引き継ぎは残らない（縦スクロールを妨げない）", () => {
    const content = document.querySelector("[data-content]")!;
    content.dispatchEvent(touchEvent("touchstart", 200, 100));
    content.dispatchEvent(touchEvent("touchend", 190, 320));
    expect(sessionStorage.getItem(ENTER_STORAGE_KEY)).toBeNull();
  });

  // 遷移が始まると以降のスワイプ受付が止まるため、発火する確認は最後に置く。
  it("左スワイプで右隣のタブへの引き継ぎが残る", () => {
    initTabSwipe();
    const content = document.querySelector("[data-content]")!;
    content.dispatchEvent(touchEvent("touchstart", 280, 120));
    content.dispatchEvent(touchEvent("touchend", 120, 110));
    const raw = sessionStorage.getItem(ENTER_STORAGE_KEY);
    expect(raw).not.toBeNull();
    expect(JSON.parse(raw!).dir).toBe("next");
  });
});

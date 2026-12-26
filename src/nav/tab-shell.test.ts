import { describe, expect, it } from "vitest";
import {
  DRAG_LOCK_MIN_PX,
  SWIPE_MIN_X_PX,
  isSwipeExcludedTarget,
  swipeDirection,
  tabIndexForPath,
  targetIndexForSwipe,
} from "./tab-shell.ts";

describe("tabIndexForPath", () => {
  it("5タブのパスを位置に引く（末尾スラッシュの有無を吸収する）", () => {
    expect(tabIndexForPath("/")).toBe(0);
    expect(tabIndexForPath("/map/")).toBe(1);
    expect(tabIndexForPath("/map")).toBe(1);
    expect(tabIndexForPath("/search/")).toBe(2);
    expect(tabIndexForPath("/post/")).toBe(3);
    expect(tabIndexForPath("/me/")).toBe(4);
    expect(tabIndexForPath("/me")).toBe(4);
  });

  it("タブ外のパスは -1（場所ページ等はシェルの扱いではない）", () => {
    expect(tabIndexForPath("/place/")).toBe(-1);
    expect(tabIndexForPath("/place/daiei-kanazawa/")).toBe(-1);
    expect(tabIndexForPath("/unknown/")).toBe(-1);
  });
});

describe("swipeDirection", () => {
  it("左スワイプで next、右スワイプで prev", () => {
    expect(swipeDirection(-SWIPE_MIN_X_PX, 0)).toBe("next");
    expect(swipeDirection(SWIPE_MIN_X_PX, 0)).toBe("prev");
  });

  it("閾値未満は null", () => {
    expect(swipeDirection(-(SWIPE_MIN_X_PX - 1), 0)).toBeNull();
    expect(swipeDirection(0, 0)).toBeNull();
  });

  it("横が縦の1.5倍を超えていなければ null（境界は null 側）", () => {
    expect(swipeDirection(-96, 64)).toBeNull();
    expect(swipeDirection(-97, 64)).toBe("next");
    expect(swipeDirection(97, -64)).toBe("prev");
  });
});

describe("targetIndexForSwipe", () => {
  it("隣を返し、端では回り込まず null", () => {
    expect(targetIndexForSwipe(0, "next")).toBe(1);
    expect(targetIndexForSwipe(0, "prev")).toBeNull();
    expect(targetIndexForSwipe(4, "next")).toBeNull();
    expect(targetIndexForSwipe(4, "prev")).toBe(3);
    expect(targetIndexForSwipe(2, "next")).toBe(3);
  });
});

describe("isSwipeExcludedTarget", () => {
  it("ピンピッカー・入力欄は除外する", () => {
    document.body.innerHTML = `
      <div class="post-pin-map"><span data-pin>ピン</span></div>
      <input data-input type="text" />
      <div data-plain>本文</div>`;
    expect(isSwipeExcludedTarget(document.querySelector("[data-pin]"))).toBe(true);
    expect(isSwipeExcludedTarget(document.querySelector("[data-input]"))).toBe(true);
    expect(isSwipeExcludedTarget(document.querySelector("[data-plain]"))).toBe(false);
  });

  it("ロック開始の移動量は正の値", () => {
    expect(DRAG_LOCK_MIN_PX).toBeGreaterThan(0);
  });
});

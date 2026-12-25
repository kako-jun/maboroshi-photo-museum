import { beforeEach, describe, expect, it } from "vitest";
import { initTabSwipe } from "./tab-swipe.ts";

function touchEvent(type: string, x: number, y: number): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const touches = [{ clientX: x, clientY: y }];
  Object.defineProperty(event, "touches", { value: type === "touchend" ? [] : touches });
  Object.defineProperty(event, "changedTouches", { value: touches });
  return event;
}

describe("initTabSwipe（ページャー）", () => {
  beforeEach(() => {
    document.body.innerHTML = `<main><p data-content>本文</p></main><nav><a href="/">場所</a></nav>`;
    document.body.style.transform = "";
    sessionStorage.clear();
  });

  it("下部タブを body の外（<html> 直下）へ移す", () => {
    initTabSwipe();
    const nav = document.querySelector("nav")!;
    expect(nav.parentElement).toBe(document.documentElement);
  });

  it("横移動に追随して現画面が動き、離すと戻る（閾値未満）", () => {
    initTabSwipe();
    const content = document.querySelector("[data-content]")!;
    content.dispatchEvent(touchEvent("touchstart", 280, 120));
    content.dispatchEvent(touchEvent("touchmove", 200, 126));
    // 指に追随: 現画面（body）が -80px、下部タブも同じだけ動く。
    expect(document.body.style.transform).toBe("translateX(-80px)");
    const nav = document.querySelector("nav")!;
    expect(nav.style.transform).toBe("translateX(-50%) translateX(-80px)");
    // 隣のプレビューの受け皿（レイヤー）が出ている。
    const layer = document.querySelector(".tab-pager-layer")!;
    expect(layer.classList.contains("is-active")).toBe(true);
    const slots = layer.querySelectorAll(".tab-pager-slot");
    const vw = window.innerWidth;
    // 右隣（next）のスロットは指の先に付いてくる。
    expect((slots[1] as HTMLElement).style.transform).toBe(`translateX(${-80 + vw}px)`);
    // 指を戻すと画面も付いてくる。
    content.dispatchEvent(touchEvent("touchmove", 245, 124));
    expect(document.body.style.transform).toBe("translateX(-35px)");
    // 閾値未満で離すと両方戻る（この環境ではアニメーション無しで即座）。
    content.dispatchEvent(touchEvent("touchend", 245, 124));
    expect(document.body.style.transform).toBe("");
    expect(layer.classList.contains("is-active")).toBe(false);
  });

  it("縦の動きでは追随しない（縦スクロールを妨げない）", () => {
    initTabSwipe();
    const content = document.querySelector("[data-content]")!;
    content.dispatchEvent(touchEvent("touchstart", 200, 100));
    content.dispatchEvent(touchEvent("touchmove", 196, 220));
    content.dispatchEvent(touchEvent("touchend", 190, 320));
    expect(document.body.style.transform).toBe("");
    expect(document.querySelector(".tab-pager-layer.is-active")).toBeNull();
  });

  it("ピンピッカーの上では追随しない", () => {
    document.body.innerHTML = `<div class="post-pin-map leaflet-container"><div data-content>ピン</div></div><nav><a href="/">場所</a></nav>`;
    initTabSwipe();
    const content = document.querySelector("[data-content]")!;
    content.dispatchEvent(touchEvent("touchstart", 280, 120));
    content.dispatchEvent(touchEvent("touchmove", 160, 124));
    expect(document.body.style.transform).toBe("");
  });

  it("bfcache 復元（pageshow persisted）では滑走アニメーションも取り消して素に戻す", () => {
    initTabSwipe();
    const content = document.querySelector("[data-content]")!;
    // ドラッグを開始してレイヤーとスロットを作り、画面がずれた状態にする。
    content.dispatchEvent(touchEvent("touchstart", 280, 120));
    content.dispatchEvent(touchEvent("touchmove", 200, 126));
    expect(document.body.style.transform).toBe("translateX(-80px)");
    // fill: "forwards" の送り出しアニメーションが付いている状態を再現
    // する（インラインスタイルを消すだけではアニメーションが優先
    // されて画面がずれたまま残るため、cancel まで含めて後始末する）。
    const cancelled: string[] = [];
    const stubAnimations = (el: HTMLElement, name: string) => {
      Object.defineProperty(el, "getAnimations", {
        value: () => [{ cancel: () => cancelled.push(name) }],
        configurable: true,
      });
    };
    stubAnimations(document.body, "body");
    stubAnimations(document.querySelector("nav")!, "nav");
    try {
      const pageshow = new Event("pageshow");
      Object.defineProperty(pageshow, "persisted", { value: true });
      window.dispatchEvent(pageshow);
      expect(cancelled).toContain("body");
      expect(cancelled).toContain("nav");
      expect(document.body.style.transform).toBe("");
      expect(document.querySelector(".tab-pager-layer.is-active")).toBeNull();
    } finally {
      Reflect.deleteProperty(document.body, "getAnimations");
      Reflect.deleteProperty(document.querySelector("nav")!, "getAnimations");
    }
  });

  it("通常の pageshow（persisted でない）では見た目に触らない", () => {
    initTabSwipe();
    const content = document.querySelector("[data-content]")!;
    content.dispatchEvent(touchEvent("touchstart", 280, 120));
    content.dispatchEvent(touchEvent("touchmove", 200, 126));
    expect(document.body.style.transform).toBe("translateX(-80px)");
    window.dispatchEvent(new Event("pageshow"));
    expect(document.body.style.transform).toBe("translateX(-80px)");
    // 後始末: 開始点の近くで離して追随を取り消し、素に戻す
    // （閾値を超える位置で離すと切り替えが始まってしまう）。
    content.dispatchEvent(touchEvent("touchend", 278, 121));
    expect(document.body.style.transform).toBe("");
  });

  // 遷移が始まると以降のスワイプ受付が止まるため、発火する確認は最後に置く。
  it("閾値を超えて離すと切り替えが始まり、入りの引き継ぎは残らない", () => {
    initTabSwipe();
    const content = document.querySelector("[data-content]")!;
    content.dispatchEvent(touchEvent("touchstart", 280, 120));
    content.dispatchEvent(touchEvent("touchmove", 160, 124));
    content.dispatchEvent(touchEvent("touchend", 120, 118));
    // スライス45の入り引き継ぎ（sessionStorage）は廃止され、何も残らない。
    expect(sessionStorage.length).toBe(0);
    // 遷移は実際に始まっている: 終端の click 抑止が効く
    // （抑止されると cancelable な click の dispatchEvent が false を返す）。
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    const notSuppressed = content.dispatchEvent(click);
    expect(notSuppressed).toBe(false);
  });
});

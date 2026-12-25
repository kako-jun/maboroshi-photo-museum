import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ENTER_STORAGE_KEY } from "../nav/tab-swipe.ts";
import headSrc from "./TabSwipeHead.astro?raw";

// スライス45: 遷移先の head インラインスクリプト（TabSwipeHead.astro）の
// 挙動を固定する。.astro の frontmatter は vitest で直接実行できないため、
// SiteFooter.test.ts と同じく ?raw でソースを読み、<script is:inline> の
// 中身を取り出して happy-dom 上で実際に評価する。
//
// 引き継ぎ（sessionStorage）は必ず消費・掃除するのが作法。特に
// prefers-reduced-motion のときは印を立てないが、残っていた保存値を
// 消すこと（消さないと、設定を切り替えた後の通常遷移で古い方向が
// 誤って効く）をここで固定する。

const scriptStart = headSrc.indexOf("<script is:inline>");
const scriptEnd = headSrc.indexOf("</script>", scriptStart);
const scriptBody = headSrc.slice(scriptStart + "<script is:inline>".length, scriptEnd);

function runHeadScript(): void {
  // スクリプトは window / document / sessionStorage を素の名前で参照する
  // （happy-dom のグローバルがそのまま解決される）。
  new Function(scriptBody)();
}

function stubReducedMotion(matches: boolean): void {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches,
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

function storeHandoff(dir: string, ageMs: number): void {
  sessionStorage.setItem(
    ENTER_STORAGE_KEY,
    JSON.stringify({ dir, t: Date.now() - ageMs }),
  );
}

describe("TabSwipeHead（スライス45）", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    sessionStorage.clear();
    document.documentElement.removeAttribute("data-tab-enter");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("スクリプト本体を取り出せる", () => {
    expect(scriptStart).toBeGreaterThanOrEqual(0);
    expect(scriptBody).toContain(ENTER_STORAGE_KEY);
  });

  it("reduced-motion: 残っていた引き継ぎを消し、印は立てない", () => {
    stubReducedMotion(true);
    storeHandoff("next", 500);
    runHeadScript();
    expect(sessionStorage.getItem(ENTER_STORAGE_KEY)).toBeNull();
    expect(document.documentElement.dataset.tabEnter).toBeUndefined();
  });

  it("reduced-motion: 古い引き継ぎ・壊れた値も消す", () => {
    stubReducedMotion(true);
    storeHandoff("prev", 60_000);
    runHeadScript();
    expect(sessionStorage.getItem(ENTER_STORAGE_KEY)).toBeNull();

    sessionStorage.setItem(ENTER_STORAGE_KEY, "not-json");
    runHeadScript();
    expect(sessionStorage.getItem(ENTER_STORAGE_KEY)).toBeNull();
    expect(document.documentElement.dataset.tabEnter).toBeUndefined();
  });

  it("reduced-motion: 引き継ぎが無ければ何もしない", () => {
    stubReducedMotion(true);
    runHeadScript();
    expect(sessionStorage.getItem(ENTER_STORAGE_KEY)).toBeNull();
    expect(document.documentElement.dataset.tabEnter).toBeUndefined();
  });

  it("通常時: 新しい引き継ぎは印に移す（保存値はモジュールが消費する）", () => {
    stubReducedMotion(false);
    storeHandoff("next", 500);
    runHeadScript();
    expect(document.documentElement.dataset.tabEnter).toBe("next");
    expect(sessionStorage.getItem(ENTER_STORAGE_KEY)).not.toBeNull();
  });

  it("通常時: 古い引き継ぎは消し、印は立てない", () => {
    stubReducedMotion(false);
    storeHandoff("next", 60_000);
    runHeadScript();
    expect(sessionStorage.getItem(ENTER_STORAGE_KEY)).toBeNull();
    expect(document.documentElement.dataset.tabEnter).toBeUndefined();
  });
});

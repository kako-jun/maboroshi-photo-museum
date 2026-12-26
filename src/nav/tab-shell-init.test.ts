import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  PANEL_ACTIVATED_EVENT,
  PLACE_OPEN_EVENT,
  initTabShell,
} from "./tab-shell.ts";

const TITLES = ["題0", "題1", "題2", "題3", "題4"];
const PATHS = ["/", "/map/", "/search/", "/post/", "/me/"];

function buildShell(initialIndex = 0): void {
  const panels = PATHS.map(
    (path, i) =>
      `<section data-tab-panel data-path="${path}" data-title="${TITLES[i]}"><p data-content="${i}">本文${i}</p></section>`,
  ).join("");
  const links = PATHS.map(
    (path, i) => `<a href="${path}">タブ${i}</a>`,
  ).join("");
  document.body.innerHTML = `
    <div class="shell" data-initial-index="${initialIndex}">
      <div class="shell-track">${panels}</div>
    </div>
    <nav>${links}</nav>`;
}

function touchEvent(
  type: string,
  points: { clientX: number; clientY: number }[],
): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "touches", {
    value: type === "touchend" || type === "touchcancel" ? [] : points,
  });
  Object.defineProperty(event, "changedTouches", { value: points });
  return event;
}

function track(): HTMLElement {
  return document.querySelector(".shell-track")!;
}
function panel(i: number): HTMLElement {
  return document.querySelectorAll("[data-tab-panel]")[i] as HTMLElement;
}
function content(i: number): Element {
  return document.querySelector(`[data-content="${i}"]`)!;
}

describe("initTabShell", () => {
  let destroy: (() => void) | undefined;
  const init = (): void => {
    destroy = initTabShell();
  };

  beforeEach(() => {
    buildShell(0);
    history.pushState({}, "", "/");
    document.title = "初期題";
  });

  afterEach(() => {
    // リスナは document / window に付くため、テスト間で残すと
    // 次のテストのシェルと干渉する（先に付いた側が preventDefault
    // して受け替えを止めてしまう）。必ず外す。
    destroy?.();
    destroy = undefined;
  });

  it("初期タブが選択中になり、他のパネルは inert + aria-hidden になる", () => {
    init();
    expect(panel(0).getAttribute("aria-hidden")).toBe("false");
    expect((panel(0) as HTMLElement & { inert?: boolean }).inert).toBe(false);
    expect(panel(1).getAttribute("aria-hidden")).toBe("true");
    expect((panel(1) as HTMLElement & { inert?: boolean }).inert).toBe(true);
    const links = document.querySelectorAll("nav a");
    expect(links[0]?.classList.contains("active")).toBe(true);
    expect(links[0]?.getAttribute("aria-current")).toBe("page");
    expect(links[1]?.classList.contains("active")).toBe(false);
    expect(document.title).toBe(TITLES[0]);
    // track は現在位置（0）に静止している。
    expect(track().style.transform).toBe("translateX(0px)");
  });

  it("下部タブのタップでパネルが切り替わり、履歴に積まれ、通知が飛ぶ", () => {
    init();
    const activated: number[] = [];
    panel(1).addEventListener(PANEL_ACTIVATED_EVENT, () => activated.push(1));
    const link = document.querySelectorAll("nav a")[1]!;
    const notPrevented = link.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    // クリックは受け替えられ、ページ遷移にはならない。
    expect(notPrevented).toBe(false);
    const vw = window.innerWidth;
    expect(track().style.transform).toBe(`translateX(${-vw}px)`);
    expect(document.title).toBe(TITLES[1]);
    expect(window.location.pathname).toBe("/map/");
    expect(activated).toEqual([1]);
    expect(panel(1).getAttribute("aria-hidden")).toBe("false");
    expect(panel(0).getAttribute("aria-hidden")).toBe("true");
  });

  it("戻る・進む（popstate）では履歴に積まずに切り替わる", () => {
    init();
    document
      .querySelectorAll("nav a")[2]!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(window.location.pathname).toBe("/search/");
    // ブラウザが戻った状態を再現する: URL を戻して popstate を送る。
    history.pushState({}, "", "/");
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(track().style.transform).toBe("translateX(0px)");
    expect(document.title).toBe(TITLES[0]);
  });

  it("横移動に追随して track が動き、閾値未満で離すと戻る", () => {
    init();
    content(0).dispatchEvent(touchEvent("touchstart", [{ clientX: 280, clientY: 120 }]));
    content(0).dispatchEvent(touchEvent("touchmove", [{ clientX: 200, clientY: 126 }]));
    expect(track().style.transform).toBe("translateX(-80px)");
    content(0).dispatchEvent(touchEvent("touchmove", [{ clientX: 245, clientY: 124 }]));
    expect(track().style.transform).toBe("translateX(-35px)");
    content(0).dispatchEvent(touchEvent("touchend", [{ clientX: 245, clientY: 124 }]));
    // 元のタブ位置へ戻る。
    expect(track().style.transform).toBe("translateX(0px)");
    expect(window.location.pathname).toBe("/");
  });

  it("閾値を超えて離すと隣タブへ切り替わる", () => {
    init();
    content(0).dispatchEvent(touchEvent("touchstart", [{ clientX: 280, clientY: 120 }]));
    content(0).dispatchEvent(touchEvent("touchmove", [{ clientX: 160, clientY: 124 }]));
    content(0).dispatchEvent(touchEvent("touchend", [{ clientX: 120, clientY: 118 }]));
    const vw = window.innerWidth;
    expect(track().style.transform).toBe(`translateX(${-vw}px)`);
    expect(window.location.pathname).toBe("/map/");
    expect(document.title).toBe(TITLES[1]);
  });

  it("縦の動きでは追随しない（パネルのスクロールに譲る）", () => {
    init();
    content(0).dispatchEvent(touchEvent("touchstart", [{ clientX: 200, clientY: 100 }]));
    content(0).dispatchEvent(touchEvent("touchmove", [{ clientX: 196, clientY: 220 }]));
    content(0).dispatchEvent(touchEvent("touchend", [{ clientX: 190, clientY: 320 }]));
    expect(track().style.transform).toBe("translateX(0px)");
  });

  it("端では回り込まない（左端で右スワイプしても切り替わらない）", () => {
    init();
    content(0).dispatchEvent(touchEvent("touchstart", [{ clientX: 100, clientY: 120 }]));
    content(0).dispatchEvent(touchEvent("touchmove", [{ clientX: 260, clientY: 124 }]));
    content(0).dispatchEvent(touchEvent("touchend", [{ clientX: 300, clientY: 122 }]));
    expect(track().style.transform).toBe("translateX(0px)");
    expect(window.location.pathname).toBe("/");
  });

  it("ロック前にずれたパネルのスクロール位置は、ロック時に開始時点へ戻る", () => {
    init();
    const p = panel(0);
    content(0).dispatchEvent(touchEvent("touchstart", [{ clientX: 280, clientY: 120 }]));
    // ブラウザ（コンポジッタ）がロック前に縦スクロールした状態を模擬する。
    p.scrollTop = 30;
    content(0).dispatchEvent(touchEvent("touchmove", [{ clientX: 200, clientY: 126 }]));
    expect(track().style.transform).toBe("translateX(-80px)");
    expect(p.scrollTop).toBe(0);
    content(0).dispatchEvent(touchEvent("touchend", [{ clientX: 278, clientY: 121 }]));
  });

  it("2本目の指が触れたら追随を取り消して戻る", () => {
    init();
    content(0).dispatchEvent(touchEvent("touchstart", [{ clientX: 280, clientY: 120 }]));
    content(0).dispatchEvent(touchEvent("touchmove", [{ clientX: 200, clientY: 126 }]));
    expect(track().style.transform).toBe("translateX(-80px)");
    content(0).dispatchEvent(
      touchEvent("touchstart", [
        { clientX: 200, clientY: 126 },
        { clientX: 120, clientY: 300 },
      ]),
    );
    expect(track().style.transform).toBe("translateX(0px)");
  });

  it("ピンピッカーの上では追随しない", () => {
    document.body.innerHTML = `
      <div class="shell" data-initial-index="3">
        <div class="shell-track">
          ${PATHS.map(
            (path, i) =>
              `<section data-tab-panel data-path="${path}" data-title="${TITLES[i]}">${
                i === 3
                  ? `<div class="post-pin-map"><span data-pin>ピン</span></div>`
                  : `<p>本文${i}</p>`
              }</section>`,
          ).join("")}
        </div>
      </div>
      <nav>${PATHS.map((path, i) => `<a href="${path}">タブ${i}</a>`).join("")}</nav>`;
    history.pushState({}, "", "/post/");
    init();
    const pin = document.querySelector("[data-pin]")!;
    pin.dispatchEvent(touchEvent("touchstart", [{ clientX: 280, clientY: 120 }]));
    pin.dispatchEvent(touchEvent("touchmove", [{ clientX: 160, clientY: 124 }]));
    const vw = window.innerWidth;
    // 投稿パネル（3）の静止位置のまま動かない。
    expect(track().style.transform).toBe(`translateX(${-3 * vw}px)`);
  });

  it("クエリ付きのタブリンクは受け替えない（従来どおりページ読み込み）", () => {
    init();
    const anchor = document.createElement("a");
    anchor.href = "/post/?place=abc";
    anchor.textContent = "この場所に写真を投稿する";
    panel(0).appendChild(anchor);
    const notPrevented = anchor.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    // 受け替えず、ブラウザの既定の遷移に委ねる（この環境では
    // 合成クリックでも実際に URL が遷移先へ変わる）。
    expect(notPrevented).toBe(true);
    expect(window.location.pathname).toBe("/post/");
    expect(window.location.search).toBe("?place=abc");
    expect(document.title).toBe(TITLES[0]);
  });

  it("タブ外へのリンク（場所ページ）は受け替えない", () => {
    init();
    const anchor = document.createElement("a");
    anchor.href = "/place/daiei-kanazawa/";
    anchor.textContent = "金沢・ダイエー跡";
    panel(0).appendChild(anchor);
    const notPrevented = anchor.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    expect(notPrevented).toBe(true);
    expect(window.location.pathname).toBe("/place/daiei-kanazawa/");
    expect(document.title).toBe(TITLES[0]);
  });

  it("bfcache 復元（pageshow persisted）ではドラッグ途中の見た目が残らない", () => {
    init();
    content(0).dispatchEvent(touchEvent("touchstart", [{ clientX: 280, clientY: 120 }]));
    content(0).dispatchEvent(touchEvent("touchmove", [{ clientX: 200, clientY: 126 }]));
    expect(track().style.transform).toBe("translateX(-80px)");
    const pageshow = new Event("pageshow");
    Object.defineProperty(pageshow, "persisted", { value: true });
    window.dispatchEvent(pageshow);
    expect(track().style.transform).toBe("translateX(0px)");
  });

  it("シェルの無い画面では何もしない", () => {
    document.body.innerHTML = `<main><p>場所ページ</p></main>`;
    expect(() => initTabShell()).not.toThrow();
  });
});

describe("initTabShell（場所の詳細の層、スライス52）", () => {
  let destroy: (() => void) | undefined;
  const init = (): void => {
    destroy = initTabShell();
  };

  /** パネル0の内側に場所の詳細の層を持つシェルを組む。 */
  function buildShellWithLayer(
    initialIndex = 0,
    layerOpen = false,
    placeNames?: Record<string, string>,
  ): void {
    const panels = PATHS.map((path, i) => {
      const layer =
        i === 0
          ? `<div data-place-layer${layerOpen ? "" : " hidden"}>
               <a href="/" data-place-back>場所の一覧へ</a>
               <p data-layer-content>詳細の本文</p>
             </div>`
          : "";
      return `<section data-tab-panel data-path="${path}" data-title="${TITLES[i]}"><p data-content="${i}">本文${i}</p>${layer}</section>`;
    }).join("");
    const links = PATHS.map(
      (path, i) => `<a href="${path}">タブ${i}</a>`,
    ).join("");
    const namesAttr =
      placeNames !== undefined
        ? ` data-place-names='${JSON.stringify(placeNames)}'`
        : "";
    document.body.innerHTML = `
      <div class="shell" data-initial-index="${initialIndex}"${namesAttr}>
        <div class="shell-track">${panels}</div>
      </div>
      <nav>${links}</nav>`;
  }

  function layer(): HTMLElement {
    return document.querySelector("[data-place-layer]")!;
  }
  function layerContent(): Element {
    return document.querySelector("[data-layer-content]")!;
  }
  function click(el: Element): boolean {
    return el.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
  }
  function placeLink(href: string, host: Element): HTMLAnchorElement {
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.textContent = "場所へのリンク";
    host.appendChild(anchor);
    return anchor;
  }

  beforeEach(() => {
    history.pushState({}, "", "/");
    document.title = "初期題";
  });

  afterEach(() => {
    destroy?.();
    destroy = undefined;
  });

  it("場所へのリンク（組み込み）は文書遷移せず層を開き、通知と履歴が積まれる", () => {
    buildShellWithLayer(0);
    init();
    const opened: string[] = [];
    window.addEventListener(PLACE_OPEN_EVENT, (event) => {
      opened.push((event as CustomEvent<{ placeId: string }>).detail.placeId);
    });
    const anchor = placeLink("/place/daiei-kanazawa/", content(0));
    const notPrevented = click(anchor);
    expect(notPrevented).toBe(false);
    expect(layer().hidden).toBe(false);
    expect(opened).toEqual(["daiei-kanazawa"]);
    expect(window.location.pathname).toBe("/place/daiei-kanazawa/");
  });

  it("場所へのリンク（定義イベントの場所、?id=）も層で開く", () => {
    buildShellWithLayer(0);
    init();
    const id = "b".repeat(64);
    const anchor = placeLink(`/place/?id=${id}`, content(0));
    expect(click(anchor)).toBe(false);
    expect(layer().hidden).toBe(false);
    expect(window.location.pathname).toBe("/place/");
    expect(window.location.search).toBe(`?id=${id}`);
  });

  it("他タブから場所へのリンクを開くと、場所タブへ移ってから層が開く", () => {
    buildShellWithLayer(2);
    history.pushState({}, "", "/search/");
    init();
    const anchor = placeLink("/place/daiei-kanazawa/", content(2));
    expect(click(anchor)).toBe(false);
    const vw = window.innerWidth;
    expect(track().style.transform).toBe("translateX(0px)");
    expect(vw).toBeGreaterThan(0);
    expect(layer().hidden).toBe(false);
    expect(window.location.pathname).toBe("/place/daiei-kanazawa/");
    // 題は開いた時点で場所ページのものに追随する（前のパネルの
    // 題や場所タブの題のまま残らない）。名前が引けないシェルでは
    // 汎用の場所ページの題になる。
    expect(document.title).toBe("場所 | まぼろし写真館");
  });

  it("組み込み場所を開くと、題は開いた時点で場所名になる", () => {
    buildShellWithLayer(0, false, { "daiei-kanazawa": "金沢・ダイエー跡" });
    init();
    click(placeLink("/place/daiei-kanazawa/", content(0)));
    expect(document.title).toBe("金沢・ダイエー跡 | まぼろし写真館");
  });

  it("同じ場所が開いたままの bfcache 復元では、島への通知を送り直さない", () => {
    buildShellWithLayer(0);
    init();
    const opened: string[] = [];
    window.addEventListener(PLACE_OPEN_EVENT, (event) => {
      opened.push((event as CustomEvent<{ placeId: string }>).detail.placeId);
    });
    click(placeLink("/place/daiei-kanazawa/", content(0)));
    expect(opened).toEqual(["daiei-kanazawa"]);
    // 同じ場所の URL のまま bfcache から復元される。
    const pageshow = new Event("pageshow");
    Object.defineProperty(pageshow, "persisted", { value: true });
    window.dispatchEvent(pageshow);
    expect(layer().hidden).toBe(false);
    expect(opened).toEqual(["daiei-kanazawa"]);
    // 別の場所の URL への popstate では通知し直す。
    history.pushState({}, "", "/place/saigawa-pool/");
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(opened).toEqual(["daiei-kanazawa", "saigawa-pool"]);
  });

  it("詳細の「戻る」で層が閉じて場所タブの一覧（/）に戻る", () => {
    buildShellWithLayer(0);
    init();
    click(placeLink("/place/daiei-kanazawa/", content(0)));
    expect(layer().hidden).toBe(false);
    const back = layer().querySelector("[data-place-back]")!;
    expect(click(back)).toBe(false);
    expect(layer().hidden).toBe(true);
    expect(window.location.pathname).toBe("/");
  });

  it("詳細を開いたまま下部タブを押すと、層が閉じてそのタブへ移る", () => {
    buildShellWithLayer(0);
    init();
    click(placeLink("/place/daiei-kanazawa/", content(0)));
    expect(layer().hidden).toBe(false);
    const mapLink = document.querySelectorAll("nav a")[1]!;
    expect(click(mapLink)).toBe(false);
    expect(layer().hidden).toBe(true);
    expect(window.location.pathname).toBe("/map/");
    expect(document.title).toBe(TITLES[1]);
  });

  it("詳細を開いたまま場所タブを押すと、層が閉じて一覧に戻る", () => {
    buildShellWithLayer(0);
    init();
    click(placeLink("/place/daiei-kanazawa/", content(0)));
    const homeLink = document.querySelectorAll("nav a")[0]!;
    expect(click(homeLink)).toBe(false);
    expect(layer().hidden).toBe(true);
    expect(window.location.pathname).toBe("/");
  });

  it("戻る・進む（popstate）で層の開閉が URL に追随する", () => {
    buildShellWithLayer(0);
    init();
    click(placeLink("/place/daiei-kanazawa/", content(0)));
    expect(layer().hidden).toBe(false);
    // ブラウザが戻った状態: URL が / に戻って popstate が来る。
    history.pushState({}, "", "/");
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(layer().hidden).toBe(true);
    // 進む: 場所ページの URL で popstate が来ると層が開く。
    history.pushState({}, "", "/place/daiei-kanazawa/");
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(layer().hidden).toBe(false);
    expect(track().style.transform).toBe("translateX(0px)");
  });

  it("詳細の層の上からでも横スワイプで隣タブへ切り替わり、層は閉じる", () => {
    buildShellWithLayer(0);
    init();
    click(placeLink("/place/daiei-kanazawa/", content(0)));
    expect(layer().hidden).toBe(false);
    layerContent().dispatchEvent(
      touchEvent("touchstart", [{ clientX: 280, clientY: 120 }]),
    );
    layerContent().dispatchEvent(
      touchEvent("touchmove", [{ clientX: 200, clientY: 126 }]),
    );
    // 追随中は層ごと（パネル0ごと）滑る。
    expect(track().style.transform).toBe("translateX(-80px)");
    layerContent().dispatchEvent(
      touchEvent("touchend", [{ clientX: 120, clientY: 118 }]),
    );
    const vw = window.innerWidth;
    expect(track().style.transform).toBe(`translateX(${-vw}px)`);
    expect(window.location.pathname).toBe("/map/");
    expect(layer().hidden).toBe(true);
  });

  it("場所ページへの直接アクセス（層が開いた SSR）では題をパネルの題で上書きしない", () => {
    buildShellWithLayer(0, true);
    history.pushState({}, "", "/place/daiei-kanazawa/");
    document.title = "金沢・ダイエー跡 | まぼろし写真館";
    init();
    expect(layer().hidden).toBe(false);
    expect(document.title).toBe("金沢・ダイエー跡 | まぼろし写真館");
    expect(track().style.transform).toBe("translateX(0px)");
    // ここからスワイプで地図へ移れる（層は閉じる）。
    layerContent().dispatchEvent(
      touchEvent("touchstart", [{ clientX: 280, clientY: 120 }]),
    );
    layerContent().dispatchEvent(
      touchEvent("touchmove", [{ clientX: 160, clientY: 124 }]),
    );
    layerContent().dispatchEvent(
      touchEvent("touchend", [{ clientX: 120, clientY: 118 }]),
    );
    expect(window.location.pathname).toBe("/map/");
    expect(layer().hidden).toBe(true);
    expect(document.title).toBe(TITLES[1]);
  });

  it("層の無いシェルでは場所へのリンクを受け替えない（従来どおり）", () => {
    buildShell(0);
    init();
    const anchor = placeLink("/place/daiei-kanazawa/", content(0));
    expect(click(anchor)).toBe(true);
    expect(window.location.pathname).toBe("/place/daiei-kanazawa/");
  });
});

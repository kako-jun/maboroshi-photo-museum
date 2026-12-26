// content-changed の通知と usePanelContentRefresh の意味論を検証する
// （スライス49のレビュー対応、should: 投稿・場所追加が他パネルの表示に
// 反映されない問題への対策）。
//
// 意味論:
// - 自分のパネルが伏せられている間の変更は印だけ付け、次にパネルが
//   表示された（PANEL_ACTIVATED_EVENT）ときに1回だけ読み直す。
// - 自分のパネルが表示中の変更は、その場で読み直す。
// - 変更が無いのに表示されても読み直さない（無駄な再取得をしない）。
// - 他のパネルの表示では読み直さない。
import { act, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PANEL_ACTIVATED_EVENT } from "../nav/tab-shell.ts";
import {
  CONTENT_CHANGED_EVENT,
  notifyContentChanged,
  usePanelContentRefresh,
} from "./content-changed.ts";

function Probe({ path, refresh }: { path: string; refresh: () => void }) {
  usePanelContentRefresh(path, refresh);
  return null;
}

function renderInPanel(path: string, ariaHidden: boolean, refresh: () => void) {
  const utils = render(
    <section data-tab-panel data-path={path} aria-hidden={ariaHidden}>
      <Probe path={path} refresh={refresh} />
    </section>,
  );
  const panel = utils.container.querySelector("[data-tab-panel]") as HTMLElement;
  return { ...utils, panel };
}

function dispatchActivated(panel: HTMLElement) {
  act(() => {
    panel.dispatchEvent(new Event(PANEL_ACTIVATED_EVENT, { bubbles: true }));
  });
}

function dispatchContentChanged() {
  act(() => {
    window.dispatchEvent(new Event(CONTENT_CHANGED_EVENT));
  });
}

describe("usePanelContentRefresh", () => {
  it("伏せられている間の変更は、次に表示されたときに1回だけ読み直す", () => {
    const refresh = vi.fn();
    const { panel } = renderInPanel("/", true, refresh);
    dispatchContentChanged();
    expect(refresh).not.toHaveBeenCalled();
    dispatchActivated(panel);
    expect(refresh).toHaveBeenCalledTimes(1);
    // 印は消えているので、もう一度表示されても読み直さない。
    dispatchActivated(panel);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("表示中の変更は、その場で読み直す", () => {
    const refresh = vi.fn();
    renderInPanel("/", false, refresh);
    dispatchContentChanged();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("変更が無ければ、表示されても読み直さない", () => {
    const refresh = vi.fn();
    const { panel } = renderInPanel("/", true, refresh);
    dispatchActivated(panel);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("他のパネルの表示では読み直さない", () => {
    const refresh = vi.fn();
    const { container } = render(
      <>
        <section data-tab-panel data-path="/" aria-hidden="true">
          <Probe path="/" refresh={refresh} />
        </section>
        <section data-tab-panel data-path="/map/" aria-hidden="true" />
      </>,
    );
    dispatchContentChanged();
    const mapPanel = container.querySelector(
      '[data-path="/map/"]',
    ) as HTMLElement;
    dispatchActivated(mapPanel);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("notifyContentChanged は CONTENT_CHANGED_EVENT を飛ばす", () => {
    const refresh = vi.fn();
    renderInPanel("/", false, refresh);
    act(() => {
      notifyContentChanged();
    });
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

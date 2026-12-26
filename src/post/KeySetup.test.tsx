// KeySetup の id 一意化と、鍵変更通知のフック（useKeyChanged）を検証する。
//
// スライス49のレビュー指摘（must）: タブシェルでは KeySetup が複数の
// パネル（投稿・マイページ・場所追加・場所編集）に同居しうるが、
// nsec 取り込み欄の id が固定（post-nsec）だったため重複し、ラベルの
// 結び付けが壊れていた。実体ごとに一意な id になることを固定する。
import { act, render, screen } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { KEY_CHANGED_EVENT } from "../nostr/keys.ts";
import { KeySetup, useKeyChanged } from "./KeySetup.tsx";

describe("KeySetup の nsec 欄の id", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("2つの KeySetup が同居しても id が重複せず、ラベルがそれぞれ自分の欄に結び付く", () => {
    const { container } = render(
      <>
        <KeySetup onReady={() => {}} nip07Available={false} />
        <KeySetup onReady={() => {}} nip07Available={false} />
      </>,
    );
    // ラベルから引ける欄が2つあり（結び付けが壊れていない）、id は相異なる。
    const areas = screen.getAllByLabelText("すでに鍵（nsec）を持っている場合");
    expect(areas).toHaveLength(2);
    const ids = areas.map((el) => el.id);
    expect(new Set(ids).size).toBe(2);
    expect(ids).not.toContain("post-nsec");
    // 画面内の全ての id が一意である。
    const allIds = Array.from(container.querySelectorAll("[id]")).map((el) => el.id);
    expect(new Set(allIds).size).toBe(allIds.length);
    // 各ラベルの for は、対応する欄の id を指す。
    const labels = Array.from(container.querySelectorAll("label"));
    const labelFors = labels
      .map((label) => label.getAttribute("for"))
      .filter((value) => value !== null);
    for (const id of ids) {
      expect(labelFors).toContain(id);
    }
  });
});

describe("useKeyChanged", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("KEY_CHANGED_EVENT が飛ぶたびにハンドラが呼ばれ、アンマウントで外れる", () => {
    function Probe() {
      const [count, setCount] = useState(0);
      useKeyChanged(() => setCount((n) => n + 1));
      return <span>{count}</span>;
    }
    const { container, unmount } = render(<Probe />);
    act(() => {
      window.dispatchEvent(new Event(KEY_CHANGED_EVENT));
    });
    expect(container.textContent).toBe("1");
    act(() => {
      window.dispatchEvent(new Event(KEY_CHANGED_EVENT));
    });
    expect(container.textContent).toBe("2");
    unmount();
    act(() => {
      window.dispatchEvent(new Event(KEY_CHANGED_EVENT));
    });
    // アンマウント後は呼ばれない（例外も出ない）。
    expect(container.textContent).toBe("");
  });
});

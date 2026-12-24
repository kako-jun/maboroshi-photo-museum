// 協調ジェスチャ（スライス32、Issue #80）の作法を固定する:
// 1本指はページスクロールに譲る（ドラッグ無効化＋ヒント）、
// 2本指は地図に渡す（ドラッグ有効化）、指が離れたら既定に戻す。
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  attachCooperativeGestures,
  HINT_MOVE_THRESHOLD_PX,
  type DraggingSwitch,
} from "./cooperative-gestures.ts";

function fakeDragging(): DraggingSwitch & {
  enable: ReturnType<typeof vi.fn>;
  disable: ReturnType<typeof vi.fn>;
} {
  return { enable: vi.fn(), disable: vi.fn() };
}

function setup(options: { draggingByDefault: boolean; hintDurationMs?: number }) {
  const container = document.createElement("div");
  const hint = document.createElement("div");
  document.body.append(container, hint);
  const dragging = fakeDragging();
  const detach = attachCooperativeGestures(dragging, container, hint, options);
  return { container, hint, dragging, detach };
}

/** touches を載せたタッチイベントを作る（happy-dom には Touch が無いため）。 */
function touchEvent(
  type: string,
  points: readonly { x: number; y: number }[],
): Event {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(e, "touches", {
    value: points.map((p) => ({ clientX: p.x, clientY: p.y })),
  });
  return e;
}

const ONE = [{ x: 100, y: 100 }] as const;
const TWO = [
  { x: 100, y: 100 },
  { x: 160, y: 100 },
] as const;

afterEach(() => {
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("attachCooperativeGestures", () => {
  it("1本指のタッチ開始でドラッグを無効化する（スクロールに譲る）", () => {
    const { container, dragging } = setup({ draggingByDefault: true });
    container.dispatchEvent(touchEvent("touchstart", ONE));
    expect(dragging.disable).toHaveBeenCalledTimes(1);
    expect(dragging.enable).not.toHaveBeenCalled();
  });

  it("2本指のタッチ開始でドラッグを有効化する（パン・ピンチを地図に渡す）", () => {
    const { container, dragging } = setup({ draggingByDefault: false });
    container.dispatchEvent(touchEvent("touchstart", ONE));
    container.dispatchEvent(touchEvent("touchstart", TWO));
    expect(dragging.enable).toHaveBeenCalledTimes(1);
  });

  it("1本指でしきい値を超えて動かすとヒントが出る", () => {
    const { container, hint } = setup({ draggingByDefault: true });
    container.dispatchEvent(touchEvent("touchstart", ONE));
    container.dispatchEvent(
      touchEvent("touchmove", [
        { x: 100, y: 100 + HINT_MOVE_THRESHOLD_PX + 20 },
      ]),
    );
    expect(hint.classList.contains("is-visible")).toBe(true);
  });

  it("1本指でもしきい値以下の動きではヒントは出ない（タップの誤爆防止）", () => {
    const { container, hint } = setup({ draggingByDefault: true });
    container.dispatchEvent(touchEvent("touchstart", ONE));
    container.dispatchEvent(touchEvent("touchmove", [{ x: 102, y: 103 }]));
    expect(hint.classList.contains("is-visible")).toBe(false);
  });

  it("ヒントは一定時間で自動的に消える", () => {
    vi.useFakeTimers();
    const { container, hint } = setup({
      draggingByDefault: true,
      hintDurationMs: 1000,
    });
    container.dispatchEvent(touchEvent("touchstart", ONE));
    container.dispatchEvent(touchEvent("touchmove", [{ x: 100, y: 160 }]));
    expect(hint.classList.contains("is-visible")).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(hint.classList.contains("is-visible")).toBe(false);
  });

  it("2本指に切り替わるとヒントは消える", () => {
    const { container, hint } = setup({ draggingByDefault: true });
    container.dispatchEvent(touchEvent("touchstart", ONE));
    container.dispatchEvent(touchEvent("touchmove", [{ x: 100, y: 160 }]));
    expect(hint.classList.contains("is-visible")).toBe(true);
    container.dispatchEvent(touchEvent("touchstart", TWO));
    expect(hint.classList.contains("is-visible")).toBe(false);
  });

  it("指が全部離れたら、既定が有効の地図ではドラッグを有効に戻す", () => {
    const { container, dragging } = setup({ draggingByDefault: true });
    container.dispatchEvent(touchEvent("touchstart", ONE));
    container.dispatchEvent(touchEvent("touchend", []));
    expect(dragging.enable).toHaveBeenCalledTimes(1);
  });

  it("指が全部離れたら、既定が無効の小地図ではドラッグを無効に戻す", () => {
    const { container, dragging } = setup({ draggingByDefault: false });
    container.dispatchEvent(touchEvent("touchstart", ONE));
    container.dispatchEvent(touchEvent("touchstart", TWO));
    container.dispatchEvent(touchEvent("touchend", []));
    // 2本指で有効化 → 終了時に無効へ戻す
    expect(dragging.enable).toHaveBeenCalledTimes(1);
    expect(dragging.disable).toHaveBeenCalledTimes(2);
  });

  it("2本指から1本に戻った残りの指ではパンを始めない（無効に戻す）", () => {
    const { container, dragging } = setup({ draggingByDefault: true });
    container.dispatchEvent(touchEvent("touchstart", ONE));
    container.dispatchEvent(touchEvent("touchstart", TWO));
    dragging.disable.mockClear();
    dragging.enable.mockClear();
    container.dispatchEvent(touchEvent("touchend", ONE));
    expect(dragging.disable).toHaveBeenCalledTimes(1);
    expect(dragging.enable).not.toHaveBeenCalled();
  });

  it("touchcancel でも指が離れた扱いで既定に戻す", () => {
    const { container, dragging } = setup({ draggingByDefault: true });
    container.dispatchEvent(touchEvent("touchstart", ONE));
    container.dispatchEvent(touchEvent("touchcancel", []));
    expect(dragging.enable).toHaveBeenCalledTimes(1);
  });

  it("取り外すとイベントに反応しなくなり、ヒントも消える", () => {
    const { container, hint, dragging, detach } = setup({
      draggingByDefault: true,
    });
    container.dispatchEvent(touchEvent("touchstart", ONE));
    container.dispatchEvent(touchEvent("touchmove", [{ x: 100, y: 160 }]));
    expect(hint.classList.contains("is-visible")).toBe(true);
    detach();
    expect(hint.classList.contains("is-visible")).toBe(false);
    dragging.disable.mockClear();
    container.dispatchEvent(touchEvent("touchstart", ONE));
    expect(dragging.disable).not.toHaveBeenCalled();
  });
});

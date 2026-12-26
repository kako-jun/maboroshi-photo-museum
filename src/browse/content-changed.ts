// 投稿・場所追加・場所編集の完了を、他のパネルへ伝えるための通知と、
// パネル表示時の再取得をまとめる小モジュール（スライス49のレビュー対応）。
//
// タブシェルでは各パネルが生き続けるため、投稿パネルで写真を投稿しても、
// 場所パネルのフィードや地図パネルの一覧は初期表示時の取得のまま古く
// 残る。そこで:
//   - 書き込みが完了したら notifyContentChanged で通知する。
//   - 読み取り側の島は usePanelContentRefresh で受け、自分のパネルが
//     表示中であればその場で、伏せられていれば印だけ付けて、次に
//     パネルが表示されたタイミング（PANEL_ACTIVATED_EVENT）で再取得する。
// 再取得は島ごとに1回で、共有取得（place-feed の loadAllPlaceDataShared
// 等）のキャッシュは島側が無効化してから読み直すため、同じパネルの
// 複数の島が同時に再取得しても取得そのものは共有される。

import { useEffect, useRef } from "react";
import { PANEL_ACTIVATED_EVENT } from "../nav/tab-shell.ts";

/** 投稿・場所追加・場所編集が完了したときに window へ送る通知。 */
export const CONTENT_CHANGED_EVENT = "maboroshi:content-changed";

/** 内容の変更を通知する。書き込みの完了直後に呼ぶ。SSR 評価時は何もしない。 */
export function notifyContentChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(CONTENT_CHANGED_EVENT));
}

/**
 * 自分のパネル（data-path が panelPath のパネル）が次に表示されたときに
 * refresh を呼ぶフック。内容の変更が、自分のパネルが表示中の出来事で
 * あれば、その場で refresh する（伏せられている間の変更は、表示される
 * まで印を付けて持ち越す）。変更が無ければ表示されても何もしない
 * （タブを行き来するたびの無駄な再取得はしない）。
 */
export function usePanelContentRefresh(panelPath: string, refresh: () => void): void {
  const dirtyRef = useRef(false);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useEffect(() => {
    const ownPanel = () =>
      document.querySelector(`[data-tab-panel][data-path="${panelPath}"]`);
    const onContentChanged = () => {
      // シェルの外（独立ページ）ではパネルが無いので、表示中とは扱わない。
      if (ownPanel()?.getAttribute("aria-hidden") === "false") {
        refreshRef.current();
      } else {
        dirtyRef.current = true;
      }
    };
    const onActivated = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.getAttribute("data-path") !== panelPath) return;
      if (!dirtyRef.current) return;
      dirtyRef.current = false;
      refreshRef.current();
    };
    window.addEventListener(CONTENT_CHANGED_EVENT, onContentChanged);
    document.addEventListener(PANEL_ACTIVATED_EVENT, onActivated);
    return () => {
      window.removeEventListener(CONTENT_CHANGED_EVENT, onContentChanged);
      document.removeEventListener(PANEL_ACTIVATED_EVENT, onActivated);
    };
  }, [panelPath]);
}

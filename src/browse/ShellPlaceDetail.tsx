// タブシェルの場所パネルの内側の層（.shell-place）に入る島
// （スライス52）。場所の詳細はこの島が描き、どの場所を開くかは
// シェル（nav/tab-shell.ts）が PLACE_OPEN_EVENT で知らせる。
// 開くたびに世代を進めて画面を作り直す（従来の文書遷移で場所
// ページを開き直すのと同じく、常に取り直した表示にする）。
// 閉じている間は最後に開いた場所の表示を層の中に残す（層自体が
// hidden で隠れるため見えず、開き直しも世代更新で作り直される）。
//
// 初期表示はページごとに決まる:
//   - 組み込み場所ページ（/place/<場所ID>/）: initialPlaceId が
//     SSR から渡り、その場所が開いた状態で始まる。
//   - 汎用場所ページ（/place/?id=<場所ID>）: fromQuery が立ち、
//     URL のクエリから ID を読んで開いた状態で始まる。
//   - タブページ: どちらも無く、閉じた状態（何も描かない）で始まる。

import { useEffect, useState } from "react";
import { PLACE_OPEN_EVENT } from "../nav/tab-shell.ts";
import { PlaceDetailScreen } from "./DynamicPlacePage.tsx";

interface Props {
  initialPlaceId?: string;
  fromQuery?: boolean;
}

export default function ShellPlaceDetail({ initialPlaceId, fromQuery }: Props) {
  const [target, setTarget] = useState<{ placeId: string; generation: number } | null>(
    () => (initialPlaceId !== undefined ? { placeId: initialPlaceId, generation: 0 } : null),
  );

  // 汎用場所ページでは、URL のクエリが開く場所の正本。
  useEffect(() => {
    if (!fromQuery) return;
    const id = new URLSearchParams(window.location.search).get("id") ?? "";
    setTarget((prev) =>
      prev?.placeId === id ? prev : { placeId: id, generation: (prev?.generation ?? 0) + 1 },
    );
  }, [fromQuery]);

  // シェルからの「開く」通知。開くたびに世代を進めて作り直す。
  useEffect(() => {
    const onOpen = (event: Event) => {
      const placeId = (event as CustomEvent<{ placeId?: unknown }>).detail?.placeId;
      if (typeof placeId !== "string") return;
      setTarget((prev) => ({ placeId, generation: (prev?.generation ?? 0) + 1 }));
    };
    window.addEventListener(PLACE_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(PLACE_OPEN_EVENT, onOpen);
  }, []);

  if (target === null) {
    // 汎用場所ページでは ID を読み終えるまで、読み込み中の骨組みを
    // 出す（従来の汎用ページの予約表示と同じ）。
    return fromQuery ? <PlaceDetailScreen placeId={null} /> : null;
  }
  return (
    <PlaceDetailScreen
      key={`${target.placeId}:${target.generation}`}
      placeId={target.placeId}
    />
  );
}

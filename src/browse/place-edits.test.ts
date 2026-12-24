// 場所の編集イベントの解釈・最新判定・定義への上書き適用を検証する。
import { describe, expect, it } from "vitest";
import { PLACES, type Place } from "../data/places.ts";
import type { NostrEvent } from "../nostr/types.ts";
import {
  applyLatestPlaceEdits,
  applyPlaceEdit,
  latestPlaceEdits,
  parsePlaceEditEvent,
  type PlaceEdit,
} from "./place-edits.ts";

const PUBKEY_A = "a".repeat(64);
const PUBKEY_B = "b".repeat(64);
const DEF_ID = "d".repeat(64);

function event(overrides: Partial<NostrEvent> = {}): NostrEvent {
  return {
    id: "event-id",
    pubkey: PUBKEY_A,
    created_at: 1766625000,
    kind: 1,
    tags: [["t", "maboroshi-photo-museum"]],
    content: "",
    sig: "sig",
    ...overrides,
  };
}

function editEvent(overrides: Partial<NostrEvent> = {}): NostrEvent {
  return event({
    id: "e".repeat(64),
    tags: [
      ["t", "maboroshi-photo-museum"],
      ["client", "maboroshi-photo-museum"],
      ["place-edit", DEF_ID],
      ["place-name", "山田商店（新）"],
      ["place-era", "2001年閉店"],
      ["place-location", "35.5,136.5"],
    ],
    ...overrides,
  });
}

describe("parsePlaceEditEvent", () => {
  it("編集イベントを PlaceEdit に解釈する", () => {
    const edit = parsePlaceEditEvent(editEvent());
    expect(edit).toEqual({
      placeId: DEF_ID,
      name: "山田商店（新）",
      eraNote: "2001年閉店",
      location: { lat: 35.5, lng: 136.5 },
      createdAt: 1766625000,
      eventId: "e".repeat(64),
    });
  });

  it("時代メモが無ければ空文字、ピンが無ければ location を持たない（ピンを外す編集）", () => {
    const edit = parsePlaceEditEvent(
      editEvent({
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place-edit", DEF_ID],
          ["place-name", "山田商店（新）"],
        ],
      }),
    );
    expect(edit?.eraNote).toBe("");
    expect(edit?.location).toBeUndefined();
  });

  it("不正なピンは location に載せない", () => {
    const edit = parsePlaceEditEvent(
      editEvent({
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place-edit", DEF_ID],
          ["place-name", "山田商店（新）"],
          ["place-location", "999,999"],
        ],
      }),
    );
    expect(edit).not.toBeNull();
    expect(edit?.location).toBeUndefined();
  });

  it("編集イベントでないものは null を返す", () => {
    // kind が違う
    expect(parsePlaceEditEvent(editEvent({ kind: 0 }))).toBeNull();
    // アプリタグが無い
    expect(
      parsePlaceEditEvent(
        editEvent({
          tags: [
            ["place-edit", DEF_ID],
            ["place-name", "山田商店（新）"],
          ],
        }),
      ),
    ).toBeNull();
    // place-edit が無い（定義イベントの形）
    expect(
      parsePlaceEditEvent(
        event({
          id: DEF_ID,
          tags: [
            ["t", "maboroshi-photo-museum"],
            ["place-name", "旧・山田商店"],
          ],
        }),
      ),
    ).toBeNull();
    // place-edit の値が空
    expect(
      parsePlaceEditEvent(
        editEvent({
          tags: [
            ["t", "maboroshi-photo-museum"],
            ["place-edit", ""],
            ["place-name", "山田商店（新）"],
          ],
        }),
      ),
    ).toBeNull();
    // place-name が無い・空
    expect(
      parsePlaceEditEvent(
        editEvent({
          tags: [
            ["t", "maboroshi-photo-museum"],
            ["place-edit", DEF_ID],
          ],
        }),
      ),
    ).toBeNull();
    expect(
      parsePlaceEditEvent(
        editEvent({
          tags: [
            ["t", "maboroshi-photo-museum"],
            ["place-edit", DEF_ID],
            ["place-name", "  "],
          ],
        }),
      ),
    ).toBeNull();
  });
});

describe("latestPlaceEdits", () => {
  it("場所ごとに created_at が最大の編集を採る（発行者の鍵は問わない）", () => {
    const older = editEvent({ id: "1".repeat(64), created_at: 100, pubkey: PUBKEY_A });
    const newer = editEvent({
      id: "2".repeat(64),
      created_at: 200,
      pubkey: PUBKEY_B,
      tags: [
        ["t", "maboroshi-photo-museum"],
        ["place-edit", DEF_ID],
        ["place-name", "別の人が直した名前"],
      ],
    });
    const latest = latestPlaceEdits([older, newer]);
    expect(latest.get(DEF_ID)?.name).toBe("別の人が直した名前");
    expect(latest.get(DEF_ID)?.eventId).toBe("2".repeat(64));
  });

  it("created_at が同点ならイベント id の辞書順で大きい方を採る（入力順に依らない）", () => {
    const small = editEvent({ id: "1".repeat(64), created_at: 100 });
    const large = editEvent({
      id: "9".repeat(64),
      created_at: 100,
      tags: [
        ["t", "maboroshi-photo-museum"],
        ["place-edit", DEF_ID],
        ["place-name", "id の大きい方"],
      ],
    });
    expect(latestPlaceEdits([small, large]).get(DEF_ID)?.name).toBe("id の大きい方");
    expect(latestPlaceEdits([large, small]).get(DEF_ID)?.name).toBe("id の大きい方");
  });

  it("編集イベントが無ければ空の Map を返す", () => {
    expect(latestPlaceEdits([])).toEqual(new Map());
    expect(latestPlaceEdits([event({ id: "x".repeat(64) })])).toEqual(new Map());
  });
});

describe("applyPlaceEdit", () => {
  const base: Place = {
    id: DEF_ID,
    name: "旧・山田商店",
    eraNote: "1998年閉店",
    location: { lat: 36.0, lng: 136.0 },
  };

  it("名前・時代メモ・ピンを編集の内容で置き換える", () => {
    const edit = parsePlaceEditEvent(editEvent());
    if (edit === null) throw new Error("編集イベントが解釈できない");
    expect(applyPlaceEdit(base, edit)).toEqual({
      id: DEF_ID,
      name: "山田商店（新）",
      eraNote: "2001年閉店",
      location: { lat: 35.5, lng: 136.5 },
    });
  });

  it("編集にピンが無ければピンは外れ、時代メモが無ければ空になる", () => {
    const edit: PlaceEdit = {
      placeId: DEF_ID,
      name: "山田商店（新）",
      eraNote: "",
      createdAt: 200,
      eventId: "e".repeat(64),
    };
    const applied = applyPlaceEdit(base, edit);
    expect(applied).toEqual({ id: DEF_ID, name: "山田商店（新）", eraNote: "" });
    expect(applied.location).toBeUndefined();
    // 元の Place は書き換えない
    expect(base.location).toEqual({ lat: 36.0, lng: 136.0 });
  });
});

describe("applyLatestPlaceEdits", () => {
  const added: Place = {
    id: DEF_ID,
    name: "旧・山田商店",
    eraNote: "1998年閉店",
  };

  it("定義イベントの場所へ最新の編集を適用する", () => {
    const result = applyLatestPlaceEdits([added], [editEvent()]);
    expect(result[0]).toEqual({
      id: DEF_ID,
      name: "山田商店（新）",
      eraNote: "2001年閉店",
      location: { lat: 35.5, lng: 136.5 },
    });
  });

  it("組み込みの場所には編集イベントがあっても適用しない", () => {
    const builtInEdit = editEvent({
      tags: [
        ["t", "maboroshi-photo-museum"],
        ["place-edit", "daiei-kanazawa"],
        ["place-name", "勝手に変えた名前"],
      ],
    });
    const result = applyLatestPlaceEdits([...PLACES], [builtInEdit]);
    expect(result.find((place) => place.id === "daiei-kanazawa")?.name).toBe("金沢・ダイエー跡");
    expect(result.find((place) => place.id === "daiei-kanazawa")?.location).toEqual({
      lat: 36.5713,
      lng: 136.6547,
    });
  });

  it("編集の無い場所はそのまま返す", () => {
    const result = applyLatestPlaceEdits([added, ...PLACES], []);
    expect(result[0]).toBe(added);
  });
});

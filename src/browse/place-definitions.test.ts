// 場所の定義イベントの解釈・統合・リンク先を検証する。
// 取得層（nostr/client）はモックし、純粋関数の解釈と統合規則だけを見る。
const { fetchTaggedEventsMock } = vi.hoisted(() => ({
  fetchTaggedEventsMock: vi.fn(),
}));

vi.mock("../nostr/client.ts", () => ({
  fetchTaggedEvents: fetchTaggedEventsMock,
}));

import { beforeEach, describe, expect, it, vi } from "vitest";
import { PLACES } from "../data/places.ts";
import type { NostrEvent } from "../nostr/types.ts";
import {
  findPlaceDefinition,
  mergePlaceDefinitions,
  parsePlaceDefinitionEvent,
  placePageHref,
} from "./place-definitions.ts";

const PUBKEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const DEF_ID = "d".repeat(64);

function event(overrides: Partial<NostrEvent> = {}): NostrEvent {
  return {
    id: "event-id",
    pubkey: PUBKEY,
    created_at: 1766625000,
    kind: 1,
    tags: [["t", "maboroshi-photo-museum"]],
    content: "",
    sig: "sig",
    ...overrides,
  };
}

function definitionEvent(overrides: Partial<NostrEvent> = {}): NostrEvent {
  return event({
    id: DEF_ID,
    tags: [
      ["t", "maboroshi-photo-museum"],
      ["client", "maboroshi-photo-museum"],
      ["place-name", "旧・山田商店"],
      ["place-era", "1998年閉店"],
    ],
    ...overrides,
  });
}

describe("parsePlaceDefinitionEvent", () => {
  it("定義イベントを Place に解釈する", () => {
    const place = parsePlaceDefinitionEvent(definitionEvent());
    expect(place).toEqual({
      id: DEF_ID,
      name: "旧・山田商店",
      eraNote: "1998年閉店",
    });
  });

  it("全廃前の place-facet タグが残っていても、無視して定義として成立する", () => {
    const place = parsePlaceDefinitionEvent(
      definitionEvent({
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place-name", "旧・山田商店"],
          ["place-facet", "北面"],
          ["place-facet", "看板"],
        ],
      }),
    );
    expect(place).toEqual({ id: DEF_ID, name: "旧・山田商店", eraNote: "" });
  });

  it("時代メモが無ければ空文字にし、検証を通るピンは location に載せる", () => {
    const place = parsePlaceDefinitionEvent(
      definitionEvent({
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place-name", "旧・山田商店"],
          ["place-location", "36.5713,136.6547"],
        ],
      }),
    );
    expect(place?.eraNote).toBe("");
    expect(place?.location).toEqual({ lat: 36.5713, lng: 136.6547 });
  });

  it("不正なピンは location に載せない", () => {
    const place = parsePlaceDefinitionEvent(
      definitionEvent({
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place-name", "旧・山田商店"],
          ["place-location", "999,999"],
        ],
      }),
    );
    expect(place).not.toBeNull();
    expect(place?.location).toBeUndefined();
  });

  it("編集イベント（place-edit あり）は定義として解釈しない", () => {
    // 編集イベントは place-name も持つため、place-edit の有無で区別する
    const place = parsePlaceDefinitionEvent(
      event({
        id: "e".repeat(64),
        tags: [
          ["t", "maboroshi-photo-museum"],
          ["place-edit", DEF_ID],
          ["place-name", "山田商店（新）"],
        ],
      }),
    );
    expect(place).toBeNull();
  });

  it("定義イベントでないものは null を返す", () => {
    // kind が違う
    expect(parsePlaceDefinitionEvent(definitionEvent({ kind: 0 }))).toBeNull();
    // アプリタグが無い
    expect(
      parsePlaceDefinitionEvent(
        definitionEvent({
          tags: [["place-name", "旧・山田商店"]],
        }),
      ),
    ).toBeNull();
    // place-name が無い（写真投稿の形）
    expect(
      parsePlaceDefinitionEvent(
        event({
          tags: [
            ["t", "maboroshi-photo-museum"],
            ["place", "daiei-kanazawa"],
            ["imeta", "url https://example.com/a.jpg"],
          ],
          content: "https://example.com/a.jpg",
        }),
      ),
    ).toBeNull();
    // place-name の値が空
    expect(
      parsePlaceDefinitionEvent(
        definitionEvent({
          tags: [
            ["t", "maboroshi-photo-museum"],
            ["place-name", "  "],
          ],
        }),
      ),
    ).toBeNull();
  });
});

describe("mergePlaceDefinitions", () => {
  it("組み込み定義を先頭に、定義イベントの場所を作成の古い順に足す", () => {
    const older = definitionEvent({ id: "b".repeat(64), created_at: 100 });
    const newer = definitionEvent({ id: "a".repeat(64), created_at: 200 });
    const merged = mergePlaceDefinitions([newer, older]);
    expect(merged.map((place) => place.id)).toEqual([
      ...PLACES.map((place) => place.id),
      "b".repeat(64),
      "a".repeat(64),
    ]);
  });

  it("同じ ID の重複は最初のものを正とし、組み込みと衝突する定義イベントは足さない", () => {
    const first = definitionEvent({ created_at: 100 });
    const duplicate = definitionEvent({ created_at: 50 });
    const colliding = definitionEvent({ id: "daiei-kanazawa", created_at: 10 });
    const merged = mergePlaceDefinitions([duplicate, colliding, first]);
    const ids = merged.map((place) => place.id);
    expect(ids.filter((id) => id === DEF_ID)).toHaveLength(1);
    // 組み込みのダイエー跡は定義のまま（定義イベントの名前で化けない）
    expect(merged.find((place) => place.id === "daiei-kanazawa")?.name).toBe("金沢・ダイエー跡");
    expect(ids).toHaveLength(PLACES.length + 1);
  });

  it("定義イベントでないイベントは無視する", () => {
    const merged = mergePlaceDefinitions([event({ id: "x".repeat(64) })]);
    expect(merged.map((place) => place.id)).toEqual(PLACES.map((place) => place.id));
  });

  it("編集イベントは新しい場所として足さず、対象の場所へ最新の編集を上書きする", () => {
    const edit = event({
      id: "e".repeat(64),
      created_at: 300,
      tags: [
        ["t", "maboroshi-photo-museum"],
        ["place-edit", DEF_ID],
        ["place-name", "山田商店（新）"],
        ["place-location", "35.5,136.5"],
      ],
    });
    const merged = mergePlaceDefinitions([definitionEvent(), edit]);
    // 編集イベント自体は場所として増えない
    expect(merged.map((place) => place.id)).not.toContain("e".repeat(64));
    const place = merged.find((candidate) => candidate.id === DEF_ID);
    // 名前は編集後、時代メモは編集に無いので空、ピンは編集のもの
    expect(place?.name).toBe("山田商店（新）");
    expect(place?.eraNote).toBe("");
    expect(place?.location).toEqual({ lat: 35.5, lng: 136.5 });
  });

  it("ピンの無い編集が最新の場合は、定義イベントのピンは復活しない", () => {
    const withPin = definitionEvent({
      tags: [
        ["t", "maboroshi-photo-museum"],
        ["place-name", "旧・山田商店"],
        ["place-location", "36.5713,136.6547"],
      ],
    });
    const removePin = event({
      id: "e".repeat(64),
      created_at: 300,
      tags: [
        ["t", "maboroshi-photo-museum"],
        ["place-edit", DEF_ID],
        ["place-name", "旧・山田商店"],
      ],
    });
    const merged = mergePlaceDefinitions([withPin, removePin]);
    const place = merged.find((candidate) => candidate.id === DEF_ID);
    expect(place?.location).toBeUndefined();
  });
});

describe("findPlaceDefinition", () => {
  it("イベント ID が場所 ID と一致する定義イベントだけを解釈する", () => {
    const events = [definitionEvent(), definitionEvent({ id: "c".repeat(64) })];
    expect(findPlaceDefinition(events, DEF_ID)?.name).toBe("旧・山田商店");
    expect(findPlaceDefinition(events, "f".repeat(64))).toBeNull();
    expect(findPlaceDefinition([event({ id: DEF_ID })], DEF_ID)).toBeNull();
  });
});

describe("placePageHref", () => {
  it("組み込みの場所は静的ページ、定義イベントの場所は汎用ページへ送る", () => {
    const builtIn = PLACES[0];
    if (builtIn === undefined) throw new Error("PLACES が空");
    expect(placePageHref(builtIn)).toBe("/place/daiei-kanazawa/");
    const added = parsePlaceDefinitionEvent(definitionEvent());
    if (added === null) throw new Error("定義イベントが解釈できない");
    expect(placePageHref(added)).toBe(`/place/?id=${DEF_ID}`);
  });
});

describe("loadMergedPlacesShared", () => {
  // 共有のモジュール状態をテストごとに初期化するため、動的 import で読み直す
  // （place-feed.test.ts の loadAllPlacePostsShared と同じ作法）。
  let loadMergedPlacesShared: typeof import("./place-definitions.ts").loadMergedPlacesShared;

  beforeEach(async () => {
    fetchTaggedEventsMock.mockReset();
    vi.resetModules();
    ({ loadMergedPlacesShared } = await import("./place-definitions.ts"));
  });

  it("複数回呼んでも取得は1回だけで、同じ Promise を返す", async () => {
    fetchTaggedEventsMock.mockResolvedValue([definitionEvent()]);
    const first = loadMergedPlacesShared();
    const second = loadMergedPlacesShared();
    expect(second).toBe(first);
    const places = await first;
    expect(places.map((place) => place.id)).toContain(DEF_ID);
    expect(fetchTaggedEventsMock).toHaveBeenCalledTimes(1);
  });

  it("取得が失敗したら共有を破棄し、次回は取得し直す", async () => {
    fetchTaggedEventsMock.mockRejectedValueOnce(new Error("no relay reachable"));
    await expect(loadMergedPlacesShared()).rejects.toThrow("no relay reachable");
    fetchTaggedEventsMock.mockResolvedValue([]);
    const places = await loadMergedPlacesShared();
    expect(places.map((place) => place.id)).toEqual(PLACES.map((place) => place.id));
    expect(fetchTaggedEventsMock).toHaveBeenCalledTimes(2);
  });
});

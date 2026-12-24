// 場所のピンの導出（候補の取り出し・最も古い採用の優先・定義との解決）と、
// 取得の合成（loadDerivedPlaceLocations）を検証する。リレー取得はモックする。
const { fetchTaggedEventsMock } = vi.hoisted(() => ({
  fetchTaggedEventsMock: vi.fn(),
}));

vi.mock("../nostr/client.ts", () => ({
  fetchTaggedEvents: fetchTaggedEventsMock,
}));

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Place } from "../data/places.ts";
import type { NostrEvent } from "../nostr/types.ts";
import {
  derivePlaceLocations,
  eventPlaceLocation,
  loadDerivedPlaceLocations,
  resolvePlaceLocation,
} from "./place-location.ts";

function photoEvent(partial: Partial<NostrEvent> & { id: string }): NostrEvent {
  return {
    kind: 1,
    pubkey: "0".repeat(64),
    created_at: 1000,
    content: "https://example.com/photo.jpg",
    tags: [
      ["t", "maboroshi-photo-museum"],
      ["place", "saigawa-pool"],
    ],
    sig: "s".repeat(128),
    ...partial,
  };
}

function pinEvent(
  id: string,
  createdAt: number,
  value: string,
  placeId = "saigawa-pool",
): NostrEvent {
  return photoEvent({
    id,
    created_at: createdAt,
    tags: [
      ["t", "maboroshi-photo-museum"],
      ["place", placeId],
      ["place-location", value],
    ],
  });
}

describe("eventPlaceLocation", () => {
  it("place と place-location が揃った写真投稿から候補を取り出す", () => {
    const event = pinEvent("a".repeat(64), 1000, "36.55,136.65");
    expect(eventPlaceLocation(event)).toEqual({
      placeId: "saigawa-pool",
      location: { lat: 36.55, lng: 136.65 },
    });
  });

  it("place-location が無い投稿は候補にしない", () => {
    expect(eventPlaceLocation(photoEvent({ id: "a".repeat(64) }))).toBeNull();
  });

  it("place が無い投稿は候補にしない", () => {
    const event = photoEvent({
      id: "a".repeat(64),
      tags: [["place-location", "36.55,136.65"]],
    });
    expect(eventPlaceLocation(event)).toBeNull();
  });

  it("座標が不正な投稿は候補にしない", () => {
    expect(eventPlaceLocation(pinEvent("a".repeat(64), 1000, "abc,def"))).toBeNull();
    expect(eventPlaceLocation(pinEvent("a".repeat(64), 1000, "91,0"))).toBeNull();
    expect(eventPlaceLocation(pinEvent("a".repeat(64), 1000, ""))).toBeNull();
  });

  it("写真の無い投稿（文字だけ）は候補にしない", () => {
    const event = pinEvent("a".repeat(64), 1000, "36.55,136.65");
    event.content = "写真のない投稿";
    expect(eventPlaceLocation(event)).toBeNull();
  });

  it("同名タグが複数ある場合は最初のものを正とする", () => {
    const event = photoEvent({
      id: "a".repeat(64),
      tags: [
        ["place", "saigawa-pool"],
        ["place-location", "36.55,136.65"],
        ["place-location", "35.0,135.0"],
      ],
    });
    expect(eventPlaceLocation(event)?.location).toEqual({ lat: 36.55, lng: 136.65 });
  });
});

describe("derivePlaceLocations", () => {
  it("場所ごとに最も古くに採用された座標を採る", () => {
    const events = [
      pinEvent("b".repeat(64), 2000, "36.0,136.0"),
      pinEvent("a".repeat(64), 1000, "36.55,136.65"),
      pinEvent("c".repeat(64), 3000, "37.0,137.0"),
    ];
    const result = derivePlaceLocations(events);
    expect(result.get("saigawa-pool")).toEqual({ lat: 36.55, lng: 136.65 });
  });

  it("created_at が同点ならイベント id の辞書順で小さい方を採る（入力順に依らない）", () => {
    const older = pinEvent("a".repeat(64), 1000, "36.55,136.65");
    const other = pinEvent("b".repeat(64), 1000, "36.0,136.0");
    expect(derivePlaceLocations([older, other]).get("saigawa-pool")).toEqual({
      lat: 36.55,
      lng: 136.65,
    });
    expect(derivePlaceLocations([other, older]).get("saigawa-pool")).toEqual({
      lat: 36.55,
      lng: 136.65,
    });
  });

  it("場所ごとに独立に導出する", () => {
    const events = [
      pinEvent("a".repeat(64), 1000, "36.55,136.65", "saigawa-pool"),
      pinEvent("b".repeat(64), 500, "35.0,135.0", "kosaka-station"),
    ];
    const result = derivePlaceLocations(events);
    expect(result.get("saigawa-pool")).toEqual({ lat: 36.55, lng: 136.65 });
    expect(result.get("kosaka-station")).toEqual({ lat: 35.0, lng: 135.0 });
  });

  it("候補が無ければ空の Map を返す", () => {
    expect(derivePlaceLocations([])).toEqual(new Map());
    expect(derivePlaceLocations([photoEvent({ id: "a".repeat(64) })])).toEqual(new Map());
  });
});

describe("resolvePlaceLocation", () => {
  function place(partial: Partial<Place> & { id: string }): Place {
    return { name: partial.id, eraNote: "", facets: [], ...partial };
  }

  it("定義の座標があれば導出より優先する", () => {
    const p = place({ id: "a", location: { lat: 36.5713, lng: 136.6547 } });
    const derived = new Map([["a", { lat: 35.0, lng: 135.0 }]]);
    expect(resolvePlaceLocation(p, derived)).toEqual({ lat: 36.5713, lng: 136.6547 });
  });

  it("定義に無ければ導出された座標を使う", () => {
    const p = place({ id: "a" });
    const derived = new Map([["a", { lat: 35.0, lng: 135.0 }]]);
    expect(resolvePlaceLocation(p, derived)).toEqual({ lat: 35.0, lng: 135.0 });
  });

  it("どちらも無ければ undefined", () => {
    expect(resolvePlaceLocation(place({ id: "a" }), new Map())).toBeUndefined();
  });
});

describe("loadDerivedPlaceLocations", () => {
  beforeEach(() => {
    fetchTaggedEventsMock.mockReset();
  });

  it("取得した投稿から導出して返す", async () => {
    fetchTaggedEventsMock.mockResolvedValue([
      pinEvent("a".repeat(64), 1000, "36.55,136.65"),
    ]);
    const result = await loadDerivedPlaceLocations();
    expect(result.get("saigawa-pool")).toEqual({ lat: 36.55, lng: 136.65 });
    expect(fetchTaggedEventsMock).toHaveBeenCalledTimes(1);
  });

  it("取得に失敗したら throw する（握らない）", async () => {
    fetchTaggedEventsMock.mockRejectedValue(new Error("no relay reachable"));
    await expect(loadDerivedPlaceLocations()).rejects.toThrow("no relay reachable");
  });
});

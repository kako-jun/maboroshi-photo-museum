import { describe, expect, it } from "vitest";
import type { Place } from "../data/places.ts";
import { PLACES } from "../data/places.ts";
import { pinnablePlaces } from "./pinnable.ts";

function place(partial: Partial<Place> & { id: string }): Place {
  return {
    name: partial.id,
    eraNote: "",
    facets: [],
    ...partial,
  };
}

describe("pinnablePlaces", () => {
  it("座標を持つ場所だけを、定義の並び順のまま返す", () => {
    const places = [
      place({ id: "a" }),
      place({ id: "b", location: { lat: 35.0, lng: 135.0 } }),
      place({ id: "c" }),
      place({ id: "d", location: { lat: 36.5, lng: 136.5 } }),
    ];
    const result = pinnablePlaces(places);
    expect(result.map((r) => r.place.id)).toEqual(["b", "d"]);
    expect(result[0]).toMatchObject({ lat: 35.0, lng: 135.0 });
    expect(result[1]).toMatchObject({ lat: 36.5, lng: 136.5 });
  });

  it("座標を持つ場所が無ければ空配列を返す", () => {
    expect(pinnablePlaces([place({ id: "a" }), place({ id: "b" })])).toEqual([]);
    expect(pinnablePlaces([])).toEqual([]);
  });

  it("現在の場所定義でピンになるのは金沢・ダイエー跡だけ", () => {
    // 座標は確認できた場所だけに足す（推測で入れない）。実在が確認できた
    // ダイエー跡だけが座標を持ち、架空の3件（犀川プール・小坂駅・
    // 北陸駅前食堂）には座標が無いのでピンは立たない。
    const result = pinnablePlaces(PLACES);
    expect(result.map((r) => r.place.id)).toEqual(["daiei-kanazawa"]);
    expect(result[0]).toMatchObject({ lat: 36.5713, lng: 136.6547 });
  });

  it("入力の配列を変更しない", () => {
    const places = [place({ id: "a", location: { lat: 35.0, lng: 135.0 } })];
    pinnablePlaces(places);
    expect(places).toHaveLength(1);
    expect(places[0]?.location).toEqual({ lat: 35.0, lng: 135.0 });
  });

  it("定義に座標が無い場所でも、導出された座標があればピンになる", () => {
    const places = [place({ id: "a" }), place({ id: "b" })];
    const derived = new Map([["a", { lat: 36.55, lng: 136.65 }]]);
    const result = pinnablePlaces(places, derived);
    expect(result.map((r) => r.place.id)).toEqual(["a"]);
    expect(result[0]).toMatchObject({ lat: 36.55, lng: 136.65 });
  });

  it("定義の座標と導出された座標が両方あれば定義を優先する", () => {
    const places = [place({ id: "a", location: { lat: 36.5713, lng: 136.6547 } })];
    const derived = new Map([["a", { lat: 35.0, lng: 135.0 }]]);
    const result = pinnablePlaces(places, derived);
    expect(result[0]).toMatchObject({ lat: 36.5713, lng: 136.6547 });
  });

  it("現在の場所定義と導出なしでは、ピンになるのは金沢・ダイエー跡だけ", () => {
    const result = pinnablePlaces(PLACES, new Map());
    expect(result.map((r) => r.place.id)).toEqual(["daiei-kanazawa"]);
  });
});

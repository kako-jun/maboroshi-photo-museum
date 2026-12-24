// 地図の初期中心が、最初の実座標である金沢・ダイエー跡に寄っていることを固定する。
// 座標の正本は data/places.ts の daiei-kanazawa の location で、PlaceMap の
// INITIAL_CENTER はその値を引いて決まる（Issue #48）。
import { describe, expect, it } from "vitest";
import { findPlace } from "../data/places.ts";
import { INITIAL_CENTER } from "./PlaceMap.tsx";

describe("PlaceMap の初期中心", () => {
  it("金沢・ダイエー跡の座標と一致する", () => {
    const daiei = findPlace("daiei-kanazawa");
    expect(daiei?.location).toEqual({ lat: 36.5713, lng: 136.6547 });
    expect(INITIAL_CENTER).toEqual([36.5713, 136.6547]);
    expect(INITIAL_CENTER).toEqual([daiei?.location?.lat, daiei?.location?.lng]);
  });
});

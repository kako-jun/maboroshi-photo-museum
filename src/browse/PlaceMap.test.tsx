// PlaceMap のピンの読み直し（スライス49の再レビュー対応・nit）を検証する。
// Leaflet 本体は替え玉にし、統合一覧の取得（place-definitions）と導出
// ピンの取得（place-location）もモックして、内容変更の通知に対する
// ピンの読み直しだけを見る。地図そのものの描画・操作は実ブラウザ検証の
// 責務（検証資産は .watch/tab-swipe-verify/）。
const mocks = vi.hoisted(() => {
  const state = {
    clearLayersCalls: 0,
    addedMarkers: [] as { lat: number; lng: number }[],
  };

  interface FakeMarker {
    latlng: [number, number];
    bindPopup: () => FakeMarker;
  }
  const createMarker = (latlng: [number, number]): FakeMarker => {
    const marker: FakeMarker = { latlng, bindPopup: () => marker };
    return marker;
  };

  interface FakeLayerGroup {
    addTo: () => FakeLayerGroup;
    clearLayers: () => void;
    addLayer: (marker: FakeMarker) => void;
  }
  const markerLayer: FakeLayerGroup = {
    addTo: () => markerLayer,
    clearLayers: () => {
      state.clearLayersCalls += 1;
    },
    addLayer: (marker) => {
      state.addedMarkers.push({ lat: marker.latlng[0], lng: marker.latlng[1] });
    },
  };

  interface FakeMap {
    dragging: { enable: () => void; disable: () => void };
    setView: () => FakeMap;
    invalidateSize: () => void;
    remove: () => void;
  }
  const createMap = (): FakeMap => {
    const map: FakeMap = {
      dragging: { enable: () => {}, disable: () => {} },
      setView: () => map,
      invalidateSize: () => {},
      remove: () => {},
    };
    return map;
  };

  const leaflet = {
    map: () => createMap(),
    layerGroup: () => markerLayer,
    tileLayer: () => ({ addTo: () => ({}) }),
    divIcon: (options: unknown) => ({ options }),
    marker: (latlng: [number, number]) => createMarker(latlng),
  };

  return {
    state,
    leaflet,
    loadMergedPlacesMock: vi.fn(),
    loadDerivedLocationsMock: vi.fn(),
  };
});

vi.mock("leaflet", () => mocks.leaflet);

vi.mock("./place-definitions.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./place-definitions.ts")>();
  return { ...actual, loadMergedPlacesShared: mocks.loadMergedPlacesMock };
});

vi.mock("./place-location.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./place-location.ts")>();
  return { ...actual, loadDerivedPlaceLocations: mocks.loadDerivedLocationsMock };
});

import { act, render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PLACES, type Place } from "../data/places.ts";
import { PANEL_ACTIVATED_EVENT } from "../nav/tab-shell.ts";
import { CONTENT_CHANGED_EVENT } from "./content-changed.ts";
import PlaceMap from "./PlaceMap.tsx";

const ADDED_PLACE: Place = {
  id: "d".repeat(64),
  name: "検証・新食堂",
  eraNote: "1990年閉店",
  location: { lat: 36.6, lng: 136.7 },
};

describe("PlaceMap のピンの読み直し", () => {
  beforeEach(() => {
    mocks.loadMergedPlacesMock.mockReset();
    mocks.loadMergedPlacesMock.mockResolvedValue(PLACES);
    mocks.loadDerivedLocationsMock.mockReset();
    mocks.loadDerivedLocationsMock.mockResolvedValue(new Map());
    mocks.state.clearLayersCalls = 0;
    mocks.state.addedMarkers = [];
  });

  function renderInPanel(ariaHidden: boolean) {
    const utils = render(
      <section data-tab-panel data-path="/map/" aria-hidden={ariaHidden}>
        <PlaceMap places={PLACES} />
      </section>,
    );
    const panel = utils.container.querySelector(
      '[data-tab-panel][data-path="/map/"]',
    ) as HTMLElement;
    return { ...utils, panel };
  }

  it("初期表示で、座標のある場所にピンが立つ", async () => {
    renderInPanel(false);
    await vi.waitFor(() => {
      expect(mocks.loadMergedPlacesMock).toHaveBeenCalledTimes(1);
    });
    await vi.waitFor(() => {
      // 組み込みで座標があるのは金沢・ダイエー跡だけ。
      expect(mocks.state.addedMarkers).toEqual([{ lat: 36.5713, lng: 136.6547 }]);
    });
  });

  it("地図パネルが表示中の変更は、その場でピンを読み直す", async () => {
    renderInPanel(false);
    await vi.waitFor(() => {
      expect(mocks.state.addedMarkers).toHaveLength(1);
    });
    mocks.loadMergedPlacesMock.mockResolvedValue([...PLACES, ADDED_PLACE]);
    act(() => {
      window.dispatchEvent(new Event(CONTENT_CHANGED_EVENT));
    });
    await vi.waitFor(() => {
      expect(mocks.loadMergedPlacesMock).toHaveBeenCalledTimes(2);
    });
    // ピンは専用レイヤーを丸ごと差し替えて建て直される。
    await vi.waitFor(() => {
      expect(mocks.state.addedMarkers).toHaveLength(3);
    });
    expect(mocks.state.clearLayersCalls).toBeGreaterThanOrEqual(2);
    expect(mocks.state.addedMarkers[2]).toEqual({ lat: 36.6, lng: 136.7 });
  });

  it("伏せられている間の変更は、次に表示されたときにピンを読み直す", async () => {
    const { panel } = renderInPanel(true);
    await vi.waitFor(() => {
      expect(mocks.state.addedMarkers).toHaveLength(1);
    });
    mocks.loadMergedPlacesMock.mockResolvedValue([...PLACES, ADDED_PLACE]);
    act(() => {
      window.dispatchEvent(new Event(CONTENT_CHANGED_EVENT));
    });
    expect(mocks.loadMergedPlacesMock).toHaveBeenCalledTimes(1);
    panel.setAttribute("aria-hidden", "false");
    act(() => {
      panel.dispatchEvent(new Event(PANEL_ACTIVATED_EVENT, { bubbles: true }));
    });
    await vi.waitFor(() => {
      expect(mocks.loadMergedPlacesMock).toHaveBeenCalledTimes(2);
    });
    await vi.waitFor(() => {
      expect(mocks.state.addedMarkers).toHaveLength(3);
    });
    expect(mocks.state.addedMarkers[2]).toEqual({ lat: 36.6, lng: 136.7 });
  });
});

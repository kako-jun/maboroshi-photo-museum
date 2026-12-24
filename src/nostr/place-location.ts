// 場所のピン（座標）の正本形式と検証の純粋関数。
//
// 決定事項（kako、2026-12-24）: 座標は場所に付く（1場所1ピン）。
// 写真ごとには付けない。場所のピンは画面から立て・動かせるもので、
// 採用された座標は、その投稿に ["place-location", "<緯度>,<経度>"] タグ
// として残す（規約の正本は docs/architecture.md の「場所のピン」）。
// 読み取り側は「定義の座標があればそれ、無ければ投稿で最も古くに
// 採用された座標」をその場所のピンとして導出する（browse/place-location.ts）。
//
// 検証・形式は nostr 層に置き、イベント構築（nostr/events.ts）と
// 読み取り側（browse/place-location.ts）が共用する（photo-date.ts と同じ流儀）。

/** 場所の座標（地図のピン用）。data/places.ts の PlaceLocation と同じ形。 */
export interface LatLng {
  lat: number;
  lng: number;
}

/**
 * 緯度経度として妥当か。有限の数値で、緯度は -90〜90、経度は -180〜180。
 * 文字列や NaN・Infinity は不可。
 */
export function isValidPlaceLocation(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/** 小数第7位までに丸める（GPS の精度として十分で、タグの値を安定させる）。 */
function roundCoordinate(value: number): number {
  return Math.round(value * 1e7) / 1e7;
}

/**
 * place-location タグの値（"<緯度>,<経度>"）を作る。
 * 呼び出し側は isValidPlaceLocation を通った値だけを渡す前提。
 * 末尾の 0 は String 化で自然に落ちる（例: 36.5713,136.6547）。
 */
export function formatPlaceLocationValue(lat: number, lng: number): string {
  return `${roundCoordinate(lat)},${roundCoordinate(lng)}`;
}

// タグの値の各要素は通常の10進表記だけを許す（指数表記や空文字は不可）。
const COORDINATE_PART_RE = /^[+-]?(\d+\.?\d*|\.\d+)$/;

/**
 * place-location タグの値を緯度経度に戻す。
 * 形式が違う・範囲外の値は null（座標なしとして扱う）。
 */
export function parsePlaceLocationValue(value: string): LatLng | null {
  const parts = value.split(",");
  if (parts.length !== 2) return null;
  const latText = (parts[0] ?? "").trim();
  const lngText = (parts[1] ?? "").trim();
  if (!COORDINATE_PART_RE.test(latText) || !COORDINATE_PART_RE.test(lngText)) {
    return null;
  }
  const lat = Number(latText);
  const lng = Number(lngText);
  if (!isValidPlaceLocation(lat, lng)) return null;
  return { lat, lng };
}

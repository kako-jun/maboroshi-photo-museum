// 地図ピンの意匠（館の朱色のピン。トップのボタンと同じピン形）。
// 地図画面（PlaceMap）・場所ページの小地図（PlaceMiniMap）・投稿画面の
// ピッカー（post/PlacePinPicker）で共用する。Leaflet の divIcon の html に使う。

export const PIN_ICON_HTML = `<svg width="30" height="40" viewBox="0 0 20 27" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M10 25C10 25 2 15.6 2 9.5C2 5.1 5.6 1.5 10 1.5C14.4 1.5 18 5.1 18 9.5C18 15.6 10 25 10 25Z" fill="#a83e26" stroke="#faf6eb" stroke-width="1.6"/><circle cx="10" cy="9.5" r="3.2" fill="#faf6eb"/></svg>`;

/** divIcon の寸法・アンカー（ピン先端が座標に合うように）。 */
export const PIN_ICON_SIZE: [number, number] = [30, 40];
export const PIN_ICON_ANCHOR: [number, number] = [15, 38];

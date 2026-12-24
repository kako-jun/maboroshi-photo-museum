// 場所を追加するフォーム（スライス19、Issue #57）。
//
// 利用者が新しい場所を増やすための入力欄一式。送信すると場所の定義
// イベント（nostr/events.ts の buildPlaceDefinitionTemplate）を署名して
// 公開し、場所 ID は署名済みイベントの id になる。成功した場所は、
// 署名済みイベントを解釈し直した Place（browse/place-definitions.ts）を
// onAdded で親へ渡す（親は投稿画面の選択に使う）。onAdded が無い使われ方
// （トップの場所一覧）では、この部品自身が完了表示（投稿画面と場所ページ
// へのリンク）を出す。
// 鍵が無い場合は投稿画面と同じ KeySetup で鍵の用意から始める。
// ピンは任意で、置けば定義イベントに place-location として載る
// （ピッカーは投稿画面の場所のピンと同じ PlacePinPicker を再利用）。
// ピンの配置は地図ピッカーが主役で、投稿フロー内から登録する場合は
// 写真の EXIF GPS がピンの初期位置として渡ってくる（initialPin）。
// 初期位置は「そのまま採用」ではなく出発点で、利用者は地図で動かせるし
// 外すこともできる。写真なしの単独登録では地図タップで置く。

import { useEffect, useRef, useState } from "react";
import { parsePlaceDefinitionEvent, placePageHref } from "../browse/place-definitions.ts";
import type { Place, PlaceLocation } from "../data/places.ts";
import { publishEvent } from "../nostr/client.ts";
import { buildPlaceDefinitionTemplate } from "../nostr/events.ts";
import { hasStoredKey, isNip07Enabled, signTemplate } from "../nostr/keys.ts";
import { DEFAULT_FACET_LABELS } from "../nostr/place-definition.ts";
import { formatPlaceLocationValue } from "../nostr/place-location.ts";
import { KeySetup, useNip07Available } from "./KeySetup.tsx";
import PlacePinPicker from "./PlacePinPicker.tsx";

type Phase =
  | { status: "idle" }
  | { status: "working" }
  | { status: "error"; message: string }
  | { status: "done"; place: Place };

export default function AddPlaceForm({
  initialPin,
  onAdded,
  onCancel,
}: {
  /**
   * ピンの初期位置（任意）。投稿フロー内で、選んだ写真の EXIF GPS が
   * ある場合にだけ渡ってくる。利用者がピンを触るまでは、初期位置の
   * 到着に追随してピンを置き直す。
   */
  initialPin?: PlaceLocation | null;
  /** 追加成功時に、追加された場所を受け取る（投稿画面が選択に使う）。 */
  onAdded?: (place: Place) => void;
  /** 「やめる」が押されたとき（任意）。 */
  onCancel?: () => void;
}) {
  const [keyReady, setKeyReady] = useState<boolean>(() => hasStoredKey() || isNip07Enabled());
  const nip07Available = useNip07Available();
  const [name, setName] = useState("");
  const [eraNote, setEraNote] = useState("");
  const [facetLabels, setFacetLabels] = useState<string[]>([...DEFAULT_FACET_LABELS]);
  const [pin, setPin] = useState<PlaceLocation | null>(initialPin ?? null);
  // ピンが EXIF の初期位置のままか（利用者が地図で動かす・外すと false）。
  const [pinFromExif, setPinFromExif] = useState<boolean>(initialPin != null);
  const [phase, setPhase] = useState<Phase>({ status: "idle" });
  // 二重送信防止の ref ガード（PostComposer と同じ作法）。
  const submittingRef = useRef(false);
  // 利用者がピンを触ったか。触るまでは initialPin の到着に追随する。
  const pinTouchedRef = useRef(false);
  const working = phase.status === "working";

  // 写真が後から選ばれて EXIF の初期位置が届いた場合の追随。
  useEffect(() => {
    if (pinTouchedRef.current) return;
    setPin(initialPin ?? null);
    setPinFromExif(initialPin != null);
  }, [initialPin]);

  /** 利用者によるピンの変更（地図のタップ・ドラッグ）。初期位置の追随はここで終わる。 */
  function handlePinChange(next: PlaceLocation) {
    pinTouchedRef.current = true;
    setPin(next);
    setPinFromExif(false);
  }

  function handlePinRemove() {
    pinTouchedRef.current = true;
    setPin(null);
    setPinFromExif(false);
  }

  if (!keyReady) {
    return <KeySetup onReady={() => setKeyReady(true)} nip07Available={nip07Available} />;
  }

  if (phase.status === "done") {
    const { place } = phase;
    return (
      <div>
        <p className="post-done-title">場所を追加しました。</p>
        <p className="post-note">
          「{place.name}」は Nostr に公開されました。反映には少し時間がかかることがあります。
        </p>
        <p>
          <a className="post-place-link" href={`/post/?place=${place.id}`}>
            この場所に写真を投稿する
          </a>
        </p>
        <p>
          <a className="post-place-link" href={placePageHref(place)}>
            {place.name}のページを見る
          </a>
        </p>
        <button
          type="button"
          className="post-secondary"
          onClick={() => {
            setName("");
            setEraNote("");
            setFacetLabels([...DEFAULT_FACET_LABELS]);
            pinTouchedRef.current = false;
            setPin(initialPin ?? null);
            setPinFromExif(initialPin != null);
            setPhase({ status: "idle" });
          }}
        >
          続けて追加する
        </button>
        {onCancel !== undefined && (
          <button type="button" className="post-secondary" onClick={onCancel}>
            閉じる
          </button>
        )}
      </div>
    );
  }

  function handleFacetChange(index: number, value: string) {
    setFacetLabels((prev) => prev.map((label, i) => (i === index ? value : label)));
  }

  function handleFacetRemove(index: number) {
    setFacetLabels((prev) => prev.filter((_, i) => i !== index));
  }

  function handleFacetAdd() {
    setFacetLabels((prev) => [...prev, ""]);
  }

  async function handleSubmit() {
    if (working || submittingRef.current) return;
    submittingRef.current = true;
    setPhase({ status: "working" });
    try {
      const template = buildPlaceDefinitionTemplate({
        name,
        eraNote,
        facetLabels,
        placeLocation: pin,
      });
      const signed = await signTemplate(template);
      await publishEvent(signed);
      // 場所 ID は署名済みイベントの id。追加された場所は、イベントを
      // 解釈し直した形で組み立てる（書き側と読み側で形がずれないように）。
      const place = parsePlaceDefinitionEvent(signed);
      if (place === null) {
        throw new Error("場所の追加に失敗しました。もう一度お試しください。");
      }
      setPhase({ status: "done", place });
      onAdded?.(place);
    } catch (error) {
      setPhase({
        status: "error",
        message:
          error instanceof Error ? error.message : "場所の追加に失敗しました。もう一度お試しください。",
      });
    } finally {
      submittingRef.current = false;
    }
  }

  return (
    <div>
      <label className="post-label" htmlFor="add-place-name">
        場所の名前
      </label>
      <input
        id="add-place-name"
        className="post-input"
        type="text"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="例: 旧・山田商店"
        disabled={working}
      />

      <label className="post-label" htmlFor="add-place-era">
        時代メモ（任意）
      </label>
      <input
        id="add-place-era"
        className="post-input"
        type="text"
        value={eraNote}
        onChange={(e) => setEraNote(e.target.value)}
        placeholder="例: 1998年閉店"
        disabled={working}
      />

      <span className="post-label">集める面</span>
      <p className="post-note">
        この場所の写真で集める面です。写真を投稿するときに、写っている面を選んで結びつけます。面が全部集まると、その場所が蘇ります。
      </p>
      {facetLabels.map((label, index) => (
        <div className="add-place-facet" key={index}>
          <input
            className="post-input"
            type="text"
            value={label}
            onChange={(e) => handleFacetChange(index, e.target.value)}
            placeholder="面の名前"
            aria-label={`面 ${index + 1} の名前`}
            disabled={working}
          />
          <button
            type="button"
            className="add-place-facet-remove"
            onClick={() => handleFacetRemove(index)}
            disabled={working || facetLabels.length <= 1}
            aria-label={`面 ${index + 1} を削除`}
          >
            削除
          </button>
        </div>
      ))}
      <button type="button" className="post-secondary" onClick={handleFacetAdd} disabled={working}>
        面を追加する
      </button>

      <span className="post-label">場所のピン（任意）</span>
      <p className="post-note">
        ピンを置くと、この場所が地図に出るようになります。置かなければ、最初の写真の投稿のときに設定できます。
      </p>
      {pinFromExif && pin !== null && (
        <p className="post-note">
          写真の位置情報をピンの初期位置にしています。下の地図で調整できます。
        </p>
      )}
      <PlacePinPicker pin={pin} onChange={handlePinChange} />
      {pin !== null ? (
        <p className="post-note">
          ピン（緯度,経度）: {formatPlaceLocationValue(pin.lat, pin.lng)}
          <button
            type="button"
            className="post-secondary"
            onClick={handlePinRemove}
            disabled={working}
          >
            ピンを外す
          </button>
        </p>
      ) : (
        <p className="post-note">地図をタップするとピンを置けます。ピンはドラッグで動かせます。</p>
      )}

      {phase.status === "error" && <p className="post-error">{phase.message}</p>}

      <button
        type="button"
        className="post-submit"
        onClick={handleSubmit}
        disabled={working}
      >
        場所を追加する
      </button>
      {onCancel !== undefined && (
        <button type="button" className="post-secondary" onClick={onCancel} disabled={working}>
          やめる
        </button>
      )}
    </div>
  );
}

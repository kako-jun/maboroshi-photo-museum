// 場所を編集するフォーム（スライス35、Issue #89）。
//
// 利用者が追加した場所の名前・時代メモ・ピンを後から直すための入力欄
// 一式。編集は誰でもできる（追加した本人だけに限らない。みんなで
// 直し合うウィキ的な前提で、最新の編集が勝つ。kako の訂正、2026-12-24）。
// 送信すると場所の編集イベント（nostr/events.ts の
// buildPlaceEditTemplate）を署名して公開し、成功した場所は、署名済み
// イベントを解釈して元の場所へ適用した Place（browse/place-edits.ts）を
// onEdited で親へ渡す（親は場所ページの見出しなどを差し替える）。
// 鍵が無い場合は場所追加と同じ KeySetup で鍵の用意から始める。
//
// 編集はスナップショット形式: フォームはその場所の現在の実効値
// （定義＋最新の編集＋写真から導出されたピン）で初期化し、送信時は
// 表示している値の全体を編集イベントに載せる。ピンを外して保存すれば
// ピンは外れ、時代メモを空にして保存すれば時代メモは消える。
// 現在のピンの解決は、定義のピンが無ければ投稿からの導出
// （browse/place-location.ts の loadDerivedPlaceLocations）で補う。
// 解決が終わるまでは送信できない（導出されたピンを見落としたまま
// 保存して、ピンを意図せず外してしまわないため）。解決に失敗した
// 場合も送信できないままにし、失敗表示と再試行を出す（定義のピン
// だけで送信を解禁すると、導出ピンだけがある場所で、名前だけを
// 直したつもりの編集が既存の導出ピンを意図せず消してしまうため）。
// 再試行で解決できれば通常どおり送信できる。

import { useEffect, useRef, useState } from "react";
import { notifyContentChanged } from "../browse/content-changed.ts";
import { loadDerivedPlaceLocations } from "../browse/place-location.ts";
import { applyPlaceEdit, parsePlaceEditEvent } from "../browse/place-edits.ts";
import type { Place, PlaceLocation } from "../data/places.ts";
import { publishEvent } from "../nostr/client.ts";
import { buildPlaceEditTemplate } from "../nostr/events.ts";
import { hasStoredKey, isNip07Enabled, signTemplate } from "../nostr/keys.ts";
import { formatPlaceLocationValue } from "../nostr/place-location.ts";
import { KeySetup, useKeyChanged, useNip07Available } from "./KeySetup.tsx";
import PlacePinPicker from "./PlacePinPicker.tsx";

type Phase =
  | { status: "idle" }
  | { status: "working" }
  | { status: "error"; message: string }
  | { status: "done"; place: Place };

export default function EditPlaceForm({
  place,
  onEdited,
  onCancel,
}: {
  /** 編集対象の場所（統合一覧の実効値。ピンは定義・編集由来のもの）。 */
  place: Place;
  /** 編集成功時に、編集後の場所を受け取る（場所ページが見出し等を差し替える）。 */
  onEdited?: (place: Place) => void;
  /** 「やめる」「閉じる」が押されたとき（任意）。 */
  onCancel?: () => void;
}) {
  const [keyReady, setKeyReady] = useState<boolean>(() => hasStoredKey() || isNip07Enabled());
  // 他のパネルで鍵が用意されたら、その場で判定し直す（AddPlaceForm と同じ作法）。
  useKeyChanged(() => setKeyReady(hasStoredKey() || isNip07Enabled()));
  const nip07Available = useNip07Available();
  const [name, setName] = useState(place.name);
  const [eraNote, setEraNote] = useState(place.eraNote);
  const [pin, setPin] = useState<PlaceLocation | null>(place.location ?? null);
  // 表示中のピンが写真の投稿から導出されたものか（定義・編集由来でない）。
  const [pinFromPosts, setPinFromPosts] = useState(false);
  // 現在のピンの解決（導出の取得）が終わったか。終わるまで保存しない。
  const [pinSettled, setPinSettled] = useState(place.location !== undefined);
  // 導出の取得に失敗したか。失敗中は保存できないまま（pinSettled は
  // false のまま）、失敗表示と再試行を出す。再試行のたびに pinAttempt
  // を進めて取得し直す。
  const [pinLoadFailed, setPinLoadFailed] = useState(false);
  const [pinAttempt, setPinAttempt] = useState(0);
  const [phase, setPhase] = useState<Phase>({ status: "idle" });
  // 二重送信防止の ref ガード（AddPlaceForm と同じ作法）。
  const submittingRef = useRef(false);
  // 利用者がピンを触ったか。触るまでは解決の到着に追随する。
  const pinTouchedRef = useRef(false);
  const working = phase.status === "working";

  // 定義にピンが無い場所は、写真から導出されたピンが現在のピンになる。
  // 導出を取得して、利用者がピンを触っていなければ初期値として反映する。
  useEffect(() => {
    if (place.location !== undefined) return;
    let cancelled = false;
    loadDerivedPlaceLocations()
      .then((derived) => {
        if (cancelled) return;
        const resolved = derived.get(place.id) ?? null;
        if (!pinTouchedRef.current && resolved !== null) {
          setPin(resolved);
          setPinFromPosts(true);
        }
        setPinLoadFailed(false);
        setPinSettled(true);
      })
      .catch(() => {
        // 失敗時は保存を解禁しない（pinSettled は false のまま）。
        // 導出ピンを見落としたまま保存を許すと、意図せずピンを消す
        // 編集になりうるため、再試行で解決するまで待つ。
        if (!cancelled) setPinLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [place.id, place.location, pinAttempt]);

  /** 導出ピンの取得の再試行。失敗表示を消して、取得をやり直す。 */
  function handlePinRetry() {
    setPinLoadFailed(false);
    setPinAttempt((n) => n + 1);
  }

  /** 利用者によるピンの変更（地図のタップ・ドラッグ）。解決の追随はここで終わる。 */
  function handlePinChange(next: PlaceLocation) {
    pinTouchedRef.current = true;
    setPin(next);
    setPinFromPosts(false);
  }

  function handlePinRemove() {
    pinTouchedRef.current = true;
    setPin(null);
    setPinFromPosts(false);
  }

  if (!keyReady) {
    return <KeySetup onReady={() => setKeyReady(true)} nip07Available={nip07Available} />;
  }

  if (phase.status === "done") {
    return (
      <div>
        <p className="post-done-title">場所を編集しました。</p>
        <p className="post-note">
          「{phase.place.name}」の編集は Nostr に公開されました。反映には少し時間がかかることがあります。
        </p>
        {onCancel !== undefined && (
          <button type="button" className="post-secondary" onClick={onCancel}>
            閉じる
          </button>
        )}
      </div>
    );
  }

  async function handleSubmit() {
    if (working || submittingRef.current) return;
    submittingRef.current = true;
    setPhase({ status: "working" });
    try {
      const template = buildPlaceEditTemplate({
        placeId: place.id,
        name,
        eraNote,
        placeLocation: pin,
      });
      const signed = await signTemplate(template);
      await publishEvent(signed);
      // 編集後の場所は、署名済みイベントを解釈し直して元の場所へ適用した
      // 形で組み立てる（書き側と読み側で形がずれないように）。
      const edit = parsePlaceEditEvent(signed);
      if (edit === null) {
        throw new Error("場所の編集に失敗しました。もう一度お試しください。");
      }
      const updated = applyPlaceEdit(place, edit);
      // 編集が公開されたら、他のパネルへ内容の変更を通知する。
      notifyContentChanged();
      setPhase({ status: "done", place: updated });
      onEdited?.(updated);
    } catch (error) {
      setPhase({
        status: "error",
        message:
          error instanceof Error ? error.message : "場所の編集に失敗しました。もう一度お試しください。",
      });
    } finally {
      submittingRef.current = false;
    }
  }

  return (
    <div>
      <label className="post-label" htmlFor="edit-place-name">
        場所の名前
      </label>
      <input
        id="edit-place-name"
        className="post-input"
        type="text"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="例: 旧・山田商店"
        disabled={working}
      />

      <label className="post-label" htmlFor="edit-place-era">
        時代メモ（任意）
      </label>
      <input
        id="edit-place-era"
        className="post-input"
        type="text"
        value={eraNote}
        onChange={(e) => setEraNote(e.target.value)}
        placeholder="例: 1998年閉店"
        disabled={working}
      />

      <span className="post-label">場所のピン（任意）</span>
      {pinFromPosts && pin !== null && (
        <p className="post-note">
          このピンは写真の投稿で付いたものです。編集して保存すると、この場所のピンとして確定します。
        </p>
      )}
      <PlacePinPicker pin={pin} onChange={handlePinChange} />
      {pin !== null ? (
        <p className="post-note">
          ピン（緯度,経度）: {formatPlaceLocationValue(pin.lat, pin.lng)}
          <button
            type="button"
            className="post-text-button"
            onClick={handlePinRemove}
            disabled={working}
          >
            ピンを外す
          </button>
        </p>
      ) : (
        <p className="post-note">地図をタップするとピンを置けます。ピンはドラッグで動かせます。</p>
      )}
      {pinLoadFailed && (
        <>
          <p className="post-error">
            ピンを確認するための情報を読み込めませんでした。通信状態を確認して、もう一度お試しください。
          </p>
          <button type="button" className="feed-retry" onClick={handlePinRetry} disabled={working}>
            もう一度読み込む
          </button>
        </>
      )}

      {phase.status === "error" && <p className="post-error">{phase.message}</p>}

      <button
        type="button"
        className="post-submit"
        onClick={handleSubmit}
        disabled={working || !pinSettled}
      >
        場所を編集する
      </button>
      {onCancel !== undefined && (
        <button type="button" className="post-secondary" onClick={onCancel} disabled={working}>
          やめる
        </button>
      )}
    </div>
  );
}

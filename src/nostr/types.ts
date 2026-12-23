// Nostr コアの型定義（hanoba と同じ流儀で nostr-tools の型を薄く再エクスポートする）。

import type { EventTemplate as NostrToolsEventTemplate, NostrEvent as NostrToolsEvent } from "nostr-tools";

/**
 * 署名前のイベントテンプレート。`{ kind, created_at, tags, content }`。
 * nostr-tools の EventTemplate と同一（再エクスポート）。
 */
export type EventTemplate = NostrToolsEventTemplate;

/**
 * 署名済みイベント。id / sig / pubkey を含む。
 * nostr-tools の NostrEvent と同一（再エクスポート）。
 */
export type NostrEvent = NostrToolsEvent;

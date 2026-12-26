// PostEngagement（褒める／コメント）の表示と操作を検証する。
// relay 呼び出し（nostr/client）と著者名の解決（browse/profiles）はモックし、
// 鍵は実 keys.ts（localStorage）を使う。数え方の正しさは reactions /
// comments / client のテストで固定し、ここは UI の分岐と配線を見る。
const {
  fetchReactionStateMock,
  publishReactionMock,
  deleteReactionMock,
  fetchRepliesMock,
  publishReplyMock,
  deleteCommentMock,
  loadAuthorNamesMock,
} = vi.hoisted(() => ({
  fetchReactionStateMock: vi.fn(),
  publishReactionMock: vi.fn(),
  deleteReactionMock: vi.fn(),
  fetchRepliesMock: vi.fn(),
  publishReplyMock: vi.fn(),
  deleteCommentMock: vi.fn(),
  loadAuthorNamesMock: vi.fn(),
}));

vi.mock("../nostr/client.ts", () => ({
  fetchReactionState: fetchReactionStateMock,
  publishReaction: publishReactionMock,
  deleteReaction: deleteReactionMock,
  fetchReplies: fetchRepliesMock,
  publishReply: publishReplyMock,
  deleteComment: deleteCommentMock,
}));

vi.mock("./profiles.ts", () => ({
  loadAuthorNames: loadAuthorNamesMock,
}));

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { getPublicKey } from "nostr-tools/pure";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateAndStoreSecretKey } from "../nostr/keys.ts";
import type { NostrEvent } from "../nostr/types.ts";
import { CONTENT_CHANGED_EVENT } from "./content-changed.ts";
import type { PostEngagementCounts } from "./engagement.ts";
import type { PhotoPost } from "./parse.ts";
import PostEngagement from "./PostEngagement.tsx";

const AUTHOR_PK = "a".repeat(64);
const OTHER_PK = "b".repeat(64);

const POST: PhotoPost = {
  id: "post-1",
  pubkey: AUTHOR_PK,
  authorLabel: "aaaaaaaa…aaaa",
  createdAt: 1766625000,
  dateLabel: "2026年12月24日",
  caption: "閉店した駅前食堂",
  imageUrls: ["https://example.com/shop.jpg"],
  media: [{ url: "https://example.com/shop.jpg", mime: "image/jpeg", isVideo: false, durationSec: null }],
  generated: false,
  takenDates: [null],
  takenLabel: null,
};

function counts(partial: Partial<PostEngagementCounts> = {}): PostEngagementCounts {
  return { reactionCount: 0, commentCount: 0, myReactionId: undefined, ...partial };
}

function replyEvent(partial: Partial<NostrEvent> & { id: string }): NostrEvent {
  return {
    pubkey: OTHER_PK,
    created_at: 1766625000,
    kind: 1,
    tags: [["e", "post-1", "", "root"]],
    content: "コメント",
    sig: "sig",
    ...partial,
  };
}

/** コメント欄の開閉ボタン（送信ボタン「コメントする」と区別するため数まで含めて厳密に引く）。 */
function commentToggle(): HTMLElement {
  return screen.getByRole("button", { name: /^コメント( \d+)?$/ });
}

describe("PostEngagement", () => {
  let myPubkey: string;

  beforeEach(() => {
    window.localStorage.clear();
    myPubkey = getPublicKey(generateAndStoreSecretKey());
    for (const mock of [
      fetchReactionStateMock,
      publishReactionMock,
      deleteReactionMock,
      fetchRepliesMock,
      publishReplyMock,
      deleteCommentMock,
      loadAuthorNamesMock,
    ]) {
      mock.mockReset();
    }
    publishReactionMock.mockResolvedValue({ status: "published" });
    deleteReactionMock.mockResolvedValue(undefined);
    fetchReactionStateMock.mockResolvedValue({ count: 0, myReactionId: undefined });
    fetchRepliesMock.mockResolvedValue([]);
    publishReplyMock.mockResolvedValue(replyEvent({ id: "new-comment", pubkey: myPubkey }));
    deleteCommentMock.mockResolvedValue(undefined);
    loadAuthorNamesMock.mockResolvedValue(new Map());
  });

  it("初期値の数を出し、0 の数は出さない（hanoba のカードと同じ）", () => {
    const { rerender } = render(
      <PostEngagement post={POST} initial={counts({ reactionCount: 3, commentCount: 2 })} />,
    );
    expect(screen.getByRole("button", { name: /褒める/ })).toHaveTextContent("3");
    expect(commentToggle()).toHaveTextContent("2");

    rerender(<PostEngagement post={POST} initial={counts()} />);
    expect(screen.getByRole("button", { name: /褒める/ })).not.toHaveTextContent("0");
    expect(commentToggle()).not.toHaveTextContent("0");
  });

  it("褒める: publish 後に relay 由来の状態で表示を揃え、内容変更を通知する", async () => {
    fetchReactionStateMock.mockResolvedValue({ count: 4, myReactionId: "r-new" });
    const changed = vi.fn();
    window.addEventListener(CONTENT_CHANGED_EVENT, changed);
    render(<PostEngagement post={POST} initial={counts({ reactionCount: 3 })} />);

    fireEvent.click(screen.getByRole("button", { name: /褒める/ }));

    await waitFor(() => expect(publishReactionMock).toHaveBeenCalledWith("post-1", AUTHOR_PK));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /褒める/ })).toHaveTextContent("4"),
    );
    expect(screen.getByRole("button", { name: /褒める/ })).toHaveAttribute("aria-pressed", "true");
    expect(changed).toHaveBeenCalled();
    window.removeEventListener(CONTENT_CHANGED_EVENT, changed);
  });

  it("褒めの取り消し: kind:5 で消し、削除した id を除外して数え直す", async () => {
    fetchReactionStateMock.mockResolvedValue({ count: 2, myReactionId: undefined });
    render(
      <PostEngagement
        post={POST}
        initial={counts({ reactionCount: 3, myReactionId: "r-mine" })}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /褒める/ }));

    await waitFor(() => expect(deleteReactionMock).toHaveBeenCalledWith("r-mine"));
    expect(fetchReactionStateMock).toHaveBeenCalledWith("post-1", {
      excludeReactionId: "r-mine",
    });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /褒める/ })).toHaveTextContent("2"),
    );
    expect(screen.getByRole("button", { name: /褒める/ })).toHaveAttribute("aria-pressed", "false");
  });

  it("褒めるのに失敗したらエラーを出し、数は変えない", async () => {
    publishReactionMock.mockRejectedValue(new Error("褒めたことを読み取りリレーで確認できませんでした"));
    render(<PostEngagement post={POST} initial={counts({ reactionCount: 3 })} />);

    fireEvent.click(screen.getByRole("button", { name: /褒める/ }));

    expect(
      await screen.findByText("褒めたことを読み取りリレーで確認できませんでした"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /褒める/ })).toHaveTextContent("3");
  });

  it("鍵が無い人が褒めようとすると、鍵の用意へ案内する（publish しない）", async () => {
    window.localStorage.clear();
    render(<PostEngagement post={POST} initial={counts()} />);

    fireEvent.click(screen.getByRole("button", { name: /褒める/ }));

    expect(await screen.findByText(/鍵の用意が必要です/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "投稿ページ" })).toHaveAttribute("href", "/post/");
    expect(publishReactionMock).not.toHaveBeenCalled();
  });

  it("コメント: 開くと古い順に並び、著者名と本文が出る", async () => {
    fetchRepliesMock.mockResolvedValue([
      replyEvent({ id: "c2", content: "新しいコメント", created_at: 1766630000 }),
      replyEvent({ id: "c1", content: "古いコメント", created_at: 1766620000 }),
    ]);
    loadAuthorNamesMock.mockResolvedValue(new Map([[OTHER_PK, "みどり"]]));
    render(<PostEngagement post={POST} initial={counts({ commentCount: 2 })} />);

    fireEvent.click(commentToggle());

    await screen.findByText("古いコメント");
    const bodies = document.querySelectorAll(".comment-body");
    expect([...bodies].map((el) => el.textContent)).toEqual(["古いコメント", "新しいコメント"]);
    expect(screen.getAllByText("みどり")).toHaveLength(2);
    expect(fetchRepliesMock).toHaveBeenCalledWith("post-1");
  });

  it("コメントを書くと publish して取り直し、一覧と数が増える", async () => {
    fetchRepliesMock.mockResolvedValue([]);
    render(<PostEngagement post={POST} initial={counts()} />);
    fireEvent.click(commentToggle());
    await screen.findByText("まだコメントはありません。");

    fetchRepliesMock.mockResolvedValue([
      replyEvent({ id: "c1", pubkey: myPubkey, content: "私のコメント", created_at: 1766640000 }),
    ]);
    fireEvent.change(screen.getByLabelText("コメントを書く"), {
      target: { value: "私のコメント" },
    });
    fireEvent.click(screen.getByRole("button", { name: "コメントする" }));

    await waitFor(() =>
      expect(publishReplyMock).toHaveBeenCalledWith({
        content: "私のコメント",
        parentId: "post-1",
      }),
    );
    expect(await screen.findByText("私のコメント")).toBeInTheDocument();
    expect(commentToggle()).toHaveTextContent("1");
  });

  it("自分のコメントは確認つきで削除でき、数が減る", async () => {
    fetchRepliesMock.mockResolvedValue([
      replyEvent({ id: "c1", pubkey: myPubkey, content: "消すコメント", created_at: 1766620000 }),
      replyEvent({ id: "c2", content: "残るコメント", created_at: 1766630000 }),
    ]);
    render(<PostEngagement post={POST} initial={counts({ commentCount: 2 })} />);
    fireEvent.click(commentToggle());
    await screen.findByText("消すコメント");

    // 他人のコメントには削除ボタンが無い。
    expect(screen.getAllByRole("button", { name: "削除" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "削除" }));
    fireEvent.click(screen.getByRole("button", { name: "削除する" }));

    await waitFor(() => expect(deleteCommentMock).toHaveBeenCalledWith("c1"));
    await waitFor(() => expect(screen.queryByText("消すコメント")).not.toBeInTheDocument());
    expect(screen.getByText("残るコメント")).toBeInTheDocument();
    expect(commentToggle()).toHaveTextContent("1");
  });

  it("鍵が無い人にはコメント欄の代わりに鍵の用意を案内する", async () => {
    window.localStorage.clear();
    fetchRepliesMock.mockResolvedValue([]);
    render(<PostEngagement post={POST} initial={counts()} />);
    fireEvent.click(commentToggle());

    expect(await screen.findByText(/コメントするには鍵の用意が必要です/)).toBeInTheDocument();
    expect(screen.queryByLabelText("コメントを書く")).not.toBeInTheDocument();
  });
});

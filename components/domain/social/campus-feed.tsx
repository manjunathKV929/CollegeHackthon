"use client";

import * as React from "react";
import Link from "next/link";
import { Bookmark, Flag, Heart, MessageSquare } from "lucide-react";
import { StatusState } from "@/components/feedback/status-state";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { ClubRecord } from "@/modules/clubs/service";
import type { CommentRecord, PostRecord } from "@/modules/social/service";

export interface CampusFeedProps {
  initialPosts: PostRecord[];
  initialNextCursor: string | null;
  myClubs: ClubRecord[];
  canPost: boolean;
}

export function CampusFeed({
  initialPosts,
  initialNextCursor,
  myClubs,
  canPost,
}: CampusFeedProps): React.JSX.Element {
  const [posts, setPosts] = React.useState(initialPosts);
  const [nextCursor, setNextCursor] = React.useState(initialNextCursor);
  const [savedOnly, setSavedOnly] = React.useState(false);

  // Composer
  const [bodyText, setBodyText] = React.useState("");
  const [visibility, setVisibility] = React.useState<"campus" | "followers_only" | "club_only">(
    "campus"
  );
  const [clubId, setClubId] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    tone: "success" | "danger";
    text: string;
  } | null>(null);

  // Expanded comments per post
  const [commentsByPost, setCommentsByPost] = React.useState<Record<string, CommentRecord[]>>({});
  const [commentDrafts, setCommentDrafts] = React.useState<Record<string, string>>({});

  async function reloadFeed(onlySaved: boolean, cursor?: string | null) {
    setBusy(true);
    try {
      const qs = new URLSearchParams();
      if (onlySaved) qs.set("saved", "true");
      if (cursor) qs.set("cursor", cursor);
      const response = await fetch(`/api/v1/feed?${qs.toString()}`);
      const body = (await response.json()) as {
        data?: { items: PostRecord[]; nextCursor: string | null };
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setFeedback({ tone: "danger", text: body.error?.message ?? "Unable to load feed." });
        return;
      }
      setPosts((prev) => (cursor ? [...prev, ...body.data!.items] : body.data!.items));
      setNextCursor(body.data.nextCursor);
    } catch {
      setFeedback({ tone: "danger", text: "Network error while loading feed." });
    } finally {
      setBusy(false);
    }
  }

  async function handlePublishPost(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/v1/feed", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          postType: visibility === "club_only" ? "club_update" : "update",
          body: bodyText,
          visibility,
          clubId: visibility === "club_only" && clubId ? clubId : null,
        }),
      });
      const resBody = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setFeedback({
          tone: "danger",
          text: resBody.error?.message ?? "Unable to publish post.",
        });
        return;
      }
      setBodyText("");
      setFeedback({ tone: "success", text: "Post published to your campus feed." });
      await reloadFeed(savedOnly, null);
    } catch {
      setFeedback({ tone: "danger", text: "Network error while publishing post." });
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleReact(post: PostRecord) {
    const endpoint = post.viewerReacted
      ? `/api/v1/posts/${post.id}/reactions/me`
      : `/api/v1/posts/${post.id}/reactions`;
    const response = await fetch(endpoint, {
      method: post.viewerReacted ? "DELETE" : "POST",
      ...(post.viewerReacted
        ? {}
        : {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ reactionType: "like" }),
          }),
    });
    if (response.ok) {
      setPosts((prev) =>
        prev.map((p) =>
          p.id === post.id
            ? {
                ...p,
                viewerReacted: !p.viewerReacted,
                reactionCount: p.reactionCount + (p.viewerReacted ? -1 : 1),
              }
            : p
        )
      );
    }
  }

  async function handleToggleSave(post: PostRecord) {
    const response = await fetch(`/api/v1/posts/${post.id}/save`, {
      method: post.viewerSaved ? "DELETE" : "POST",
    });
    if (response.ok) {
      setPosts((prev) =>
        prev.map((p) => (p.id === post.id ? { ...p, viewerSaved: !p.viewerSaved } : p))
      );
    }
  }

  async function handleToggleComments(postId: string) {
    if (commentsByPost[postId]) {
      setCommentsByPost((prev) => {
        const next = { ...prev };
        delete next[postId];
        return next;
      });
      return;
    }

    const response = await fetch(`/api/v1/posts/${postId}/comments`);
    const body = (await response.json()) as { data?: { items: CommentRecord[] } };
    if (response.ok && body.data) {
      setCommentsByPost((prev) => ({ ...prev, [postId]: body.data!.items }));
    }
  }

  async function handleAddComment(e: React.FormEvent<HTMLFormElement>, postId: string) {
    e.preventDefault();
    const draft = commentDrafts[postId]?.trim();
    if (!draft) return;

    const response = await fetch(`/api/v1/posts/${postId}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: draft }),
    });
    const body = (await response.json()) as { data?: CommentRecord };
    if (response.ok && body.data) {
      setCommentsByPost((prev) => ({
        ...prev,
        [postId]: [...(prev[postId] ?? []), body.data!],
      }));
      setCommentDrafts((prev) => ({ ...prev, [postId]: "" }));
      setPosts((prev) =>
        prev.map((p) => (p.id === postId ? { ...p, commentCount: p.commentCount + 1 } : p))
      );
    }
  }

  async function handleReportPost(postId: string) {
    const response = await fetch(`/api/v1/posts/${postId}/report`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: "inappropriate", details: "Flagged from campus feed" }),
    });
    if (response.ok) {
      setFeedback({
        tone: "success",
        text: "Post reported to your college moderation queue.",
      });
    }
  }

  return (
    <div className="space-y-6">
      {feedback ? (
        <Alert
          tone={feedback.tone}
          title={feedback.tone === "success" ? "Done" : "Error"}
          description={feedback.text}
        />
      ) : null}

      {canPost ? (
        <Card>
          <CardHeader>
            <CardTitle>Share with Your Campus</CardTitle>
            <CardDescription>
              Posts remain strictly private to your verified college.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handlePublishPost} className="space-y-3">
              <textarea
                aria-label="Write a campus update"
                required
                maxLength={3000}
                rows={3}
                value={bodyText}
                onChange={(e) => setBodyText(e.target.value)}
                disabled={busy}
                placeholder="Share an update, club highlight, or campus question..."
                className="w-full rounded-lg border border-border bg-surface p-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-primary"
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Post visibility"
                    value={visibility}
                    onChange={(e) =>
                      setVisibility(e.target.value as "campus" | "followers_only" | "club_only")
                    }
                    disabled={busy}
                    className="h-9 rounded-lg border border-border bg-surface px-3 text-sm"
                  >
                    <option value="campus">Campus-wide</option>
                    <option value="followers_only">Followers only</option>
                    {myClubs.length > 0 ? (
                      <option value="club_only">Club members only</option>
                    ) : null}
                  </select>

                  {visibility === "club_only" ? (
                    <select
                      aria-label="Target club"
                      required
                      value={clubId}
                      onChange={(e) => setClubId(e.target.value)}
                      disabled={busy}
                      className="h-9 rounded-lg border border-border bg-surface px-3 text-sm"
                    >
                      <option value="">Select club...</option>
                      {myClubs.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  ) : null}
                </div>
                <Button type="submit" size="sm" disabled={busy || !bodyText.trim()}>
                  {busy ? "Posting..." : "Publish Post"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-foreground">
          {savedOnly ? "Saved Posts" : "Campus Feed"}
        </h2>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant={!savedOnly ? "primary" : "outline"}
            onClick={() => {
              setSavedOnly(false);
              void reloadFeed(false, null);
            }}
          >
            All Feed
          </Button>
          <Button
            size="sm"
            variant={savedOnly ? "primary" : "outline"}
            onClick={() => {
              setSavedOnly(true);
              void reloadFeed(true, null);
            }}
          >
            Saved
          </Button>
        </div>
      </div>

      {posts.length === 0 ? (
        <StatusState
          status="empty"
          title={savedOnly ? "No saved posts" : "No campus posts yet"}
          description="Published updates from verified members of your college will appear here."
        />
      ) : (
        <div className="space-y-4">
          {posts.map((post) => (
            <Card key={post.id}>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <Link
                      href={`/profile/${post.authorId}`}
                      className="text-sm font-semibold text-foreground hover:text-primary hover:underline"
                    >
                      {post.authorName}
                    </Link>
                    <p className="text-xs text-muted-foreground">{post.createdAt}</p>
                  </div>
                  <Badge tone="neutral">{post.visibility.replace("_", " ")}</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="whitespace-pre-wrap text-sm text-foreground">{post.body}</p>

                <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                  <Button
                    size="sm"
                    variant={post.viewerReacted ? "primary" : "ghost"}
                    onClick={() => handleToggleReact(post)}
                  >
                    <Heart className="h-4 w-4" />
                    {post.reactionCount}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => handleToggleComments(post.id)}>
                    <MessageSquare className="h-4 w-4" />
                    {post.commentCount}
                  </Button>
                  <Button
                    size="sm"
                    variant={post.viewerSaved ? "secondary" : "ghost"}
                    onClick={() => handleToggleSave(post)}
                  >
                    <Bookmark className="h-4 w-4" />
                    {post.viewerSaved ? "Saved" : "Save"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label="Report post"
                    onClick={() => handleReportPost(post.id)}
                  >
                    <Flag className="h-4 w-4" />
                    Report
                  </Button>
                </div>

                {commentsByPost[post.id] ? (
                  <div className="space-y-3 rounded-lg border border-border bg-surface-muted p-3">
                    {commentsByPost[post.id]!.length === 0 ? (
                      <p className="text-xs text-muted-foreground">No comments yet.</p>
                    ) : (
                      <ul className="space-y-2">
                        {commentsByPost[post.id]!.map((c) => (
                          <li key={c.id} className="text-xs">
                            <span className="font-semibold text-foreground">{c.authorName}: </span>
                            <span className="text-foreground">{c.body}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <form onSubmit={(e) => handleAddComment(e, post.id)} className="flex gap-2">
                      <Input
                        aria-label="Add comment"
                        value={commentDrafts[post.id] ?? ""}
                        onChange={(e) =>
                          setCommentDrafts((prev) => ({ ...prev, [post.id]: e.target.value }))
                        }
                        placeholder="Write a comment..."
                        className="h-8 text-xs"
                      />
                      <Button type="submit" size="sm">
                        Reply
                      </Button>
                    </form>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {nextCursor ? (
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => reloadFeed(savedOnly, nextCursor)}
        >
          Load Older Posts
        </Button>
      ) : null}
    </div>
  );
}

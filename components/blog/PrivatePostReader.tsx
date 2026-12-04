"use client";

import PrivateImage from "./PrivateImage";
import PrivateCover from "@/components/shared/PrivateCover";
import { Box, Button, FormControl, FormLabel, Input, Stack, Text } from "@chakra-ui/react";
import type { Discussion } from "@hiveio/dhive";
import { useMemo, useState } from "react";
import { privatePostHtml } from "@/lib/markdown/privatePostHtml";
import { useTranslations } from "@/lib/i18n/hooks";

import useEffectiveHiveUser from "@/hooks/useEffectiveHiveUser";
import AddPostPassword from "./AddPostPassword";
import { hasPostPassword, openWithPassword, openPost } from "@/lib/hive/privatePost";
import { readPrivatePostImages } from "@/lib/hive/privatePostImages";

import PostLayout from "./PostLayout";
import PostDetails from "./PostDetails";
import { usePrivateProfile } from "@/contexts/PrivateProfileSession";
import { publicPostPreview } from "@/lib/hive/privatePostPreview";
import PrivateDiscussion from "./PrivateDiscussion";

type PlainPost = Awaited<ReturnType<typeof openPost>>;

function Reader({ post, canOpen }: { post: Discussion; canOpen: boolean }) {
  const t = useTranslations("privateReader");
  const share = useTranslations("passwordAccess");
  const [password, setPassword] = useState("");
  const [metadata, setMetadata] = useState(post.json_metadata);
  const session = usePrivateProfile();
  const [local, setPlain] = useState<PlainPost | null>(null);
  const shared = session?.read(post);
  const plain = shared || local;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const html = useMemo(
    () => (plain ? privatePostHtml(plain.body) : ""),
    [plain],
  );

  async function unlock(byPassword = false) {
    setBusy(true);
    setError("");
    try {
      setPlain(byPassword ? await openWithPassword(post.author, post.body, metadata, password) : await openPost(post.author, post.body, metadata));
      setPassword("");
    } catch (err) {
      setError(byPassword ? share("failed") : err instanceof Error ? err.message : t("openError"));
    } finally {
      setBusy(false);
    }
  }

  const content = (
    <Stack spacing={4}>
      {plain ? (
        <>
          <Box
            className="post-prose"
            dangerouslySetInnerHTML={{ __html: html }}
          />
          {readPrivatePostImages(plain.metadata).map((image, i) => (
            <PrivateImage key={image.cid + i} image={image} index={i} />
          ))}
          {!hasPostPassword(metadata) && <AddPostPassword post={post} onSaved={setMetadata} />}
          <Button
            alignSelf="start"
            onClick={() => {
              setPlain(null);
              if (shared) session?.lock();
            }}
          >
            {t("lock")}
          </Button>
        </>
      ) : (
        <>
          <PrivateCover />
          {hasPostPassword(metadata) && <form onSubmit={event => { event.preventDefault(); if (!busy && password) void unlock(true); }}>
            <FormControl isRequired isDisabled={busy}>
              <FormLabel>{share("label")}</FormLabel>
              <Input type="password" value={password} autoComplete="off" onChange={e => setPassword(e.target.value)} />
            </FormControl>
            <Button type="submit" isLoading={busy} isDisabled={!password}>{share("open")}</Button>
          </form>}
          {canOpen && (
            <Button alignSelf="start" isLoading={busy} onClick={() => unlock()}>
              {t("unlock")}
            </Button>
          )}
          {error && <Text role="alert">{error}</Text>}
        </>
      )}
    </Stack>
  );
  return (
    <PostLayout
      article={
        <PostDetails
          post={publicPostPreview(post)}
          onOpenConversation={() => {}}
          privateView={{ title: plain?.title || t("title"), content }}
        />
      }
      comments={
        plain && (
          <PrivateDiscussion author={post.author} permlink={post.permlink} />
        )
      }
    />
  );
}

export default function PrivatePostReader({ post }: { post: Discussion }) {
  const { handle } = useEffectiveHiveUser();
  const canOpen = !handle || handle === post.author;
  // Bind plaintext lifetime to the wallet identity AND the chain revision.
  return (
    <Reader
      key={JSON.stringify([
        handle,
        post.author,
        post.permlink,
        post.last_update,
        post.body,
      ])}
      post={post}
      canOpen={canOpen}
    />
  );
}

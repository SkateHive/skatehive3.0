"use client";

import { parseJsonMetadata } from "@/lib/hive/metadata-utils";
import { postPrivacyUrl } from "@/lib/hive/postPrivacyUrl";
import PrivateImage from "./PrivateImage";
import PrivateCover from "@/components/shared/PrivateCover";
import { Box, Button, FormControl, FormLabel, Input, Stack, Text } from "@chakra-ui/react";
import type { Discussion } from "@hiveio/dhive";
import { useMemo, useState } from "react";
import { privatePostHtml } from "@/lib/markdown/privatePostHtml";
import { useTranslations } from "@/lib/i18n/hooks";

import useEffectiveHiveUser from "@/hooks/useEffectiveHiveUser";
import { hasPostPassword, openWithPassword, openPostAs, canReadWithMemo } from "@/lib/hive/privatePost";
import { readPrivatePostImages } from "@/lib/hive/privatePostImages";

import PostLayout from "./PostLayout";
import PostDetails from "./PostDetails";
import { usePrivateProfile } from "@/contexts/PrivateProfileSession";
import { publicPostPreview } from "@/lib/hive/privatePostPreview";
import AddPostPassword from "./AddPostPassword";
import PrivateDiscussion from "./PrivateDiscussion";

type PlainPost = Awaited<ReturnType<typeof openPostAs>>;

function Reader({ post, reader, canOpen }: { post: Discussion; reader: string; canOpen: boolean }) {
  const t = useTranslations("privateReader");
  const privacy = useTranslations("postPrivacy");
  const {handle} = useEffectiveHiveUser();
  const share = useTranslations("passwordAccess");
  const [password, setPassword] = useState("");
  const [metadata,setMetadata] = useState(post.json_metadata);
  const sharedWithFollowers = Object.keys(parseJsonMetadata(metadata)?.encrypted?.keys || {}).some(name => name !== post.author);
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
      setPlain(byPassword ? await openWithPassword(post.author, post.body, metadata, password) : await openPostAs(reader, post.author, post.body, metadata));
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
          {handle === post.author && !hasPostPassword(metadata) && !sharedWithFollowers && <AddPostPassword post={post} onSaved={setMetadata} />}
          {handle === post.author && <Button as="a" alignSelf="start" href={postPrivacyUrl(post.author,post.permlink)}>{privacy("change")}</Button>}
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
          <PrivateCover post={post} />
          {hasPostPassword(metadata) && <form onSubmit={event => { event.preventDefault(); if (!busy && password) void unlock(true); }}>
            <FormControl isRequired isDisabled={busy}>
              <FormLabel>{share("label")}</FormLabel>
              <Input type="password" value={password} autoComplete="off" onChange={e => setPassword(e.target.value)} />
            </FormControl>
            <Button type="submit" isLoading={busy} isDisabled={!password}>{share("open")}</Button>
          </form>}
          {!handle && sharedWithFollowers && <Text>{privacy("signInFollower")}</Text>}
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
  const canOpen = !handle || handle === post.author || canReadWithMemo(post.json_metadata, handle);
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
      reader={handle || post.author}
      canOpen={canOpen}
    />
  );
}

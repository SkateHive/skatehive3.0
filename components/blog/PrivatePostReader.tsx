"use client";

import { Box, Button, Heading, Image, Stack, Text } from "@chakra-ui/react";
import type { Discussion } from "@hiveio/dhive";
import { useEffect, useMemo, useState } from "react";
import { privatePostHtml } from "@/lib/markdown/privatePostHtml";
import { useTranslations } from "@/lib/i18n/hooks";

import useEffectiveHiveUser from "@/hooks/useEffectiveHiveUser";
import { LOCKED_IMAGE, openPost } from "@/lib/hive/privatePost";
import { decryptPostImage, readPrivatePostImages, type PrivatePostImage } from "@/lib/hive/privatePostImages";

import PrivateDiscussion from "./PrivateDiscussion";

function PrivateImage({ image, index }: { image: PrivatePostImage; index: number }) {
  const t = useTranslations("privateReader");
  const [src, setSrc] = useState("");
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let disposed = false;
    let url: string | undefined;
    setFailed(false);
    decryptPostImage(image).then((blob) => {
      if (disposed) return;
      url = URL.createObjectURL(blob);
      setSrc(url);
    }).catch(() => { if (!disposed) setFailed(true); });
    return () => {
      disposed = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [image, attempt]);

  if (failed) return <Button onClick={() => setAttempt(n => n + 1)}>{t("retryPhoto")} {index + 1}</Button>;
  if (!src) return <Text>{t("openingPhoto")} {index + 1}…</Text>;
  return <Image src={src} alt={`${t("photo")} ${index + 1}`} maxH="80vh" objectFit="contain" />;
}

type PlainPost = Awaited<ReturnType<typeof openPost>>;

function Reader({ post, canOpen }: { post: Discussion; canOpen: boolean }) {
  const t = useTranslations("privateReader");
  const [plain, setPlain] = useState<PlainPost | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const html = useMemo(() => plain ? privatePostHtml(plain.body) : "", [plain]);

  async function unlock() {
    setBusy(true);
    setError("");
    try { setPlain(await openPost(post.author, post.body, post.json_metadata)); }
    catch (err) { setError(err instanceof Error ? err.message : t("openError")); }
    finally { setBusy(false); }
  }

  return (
    <Stack as="article" maxW="container.md" mx="auto" p={6} spacing={4}>
      <Text color="dim">@{post.author}</Text>
      {plain ? (
        <>
          <Heading>{plain.title}</Heading>
          <Box className="post-prose" dangerouslySetInnerHTML={{ __html: html }} />
          {readPrivatePostImages(plain.metadata).map((image, i) =>
            <PrivateImage key={image.cid + i} image={image} index={i} />
          )}
          <Button alignSelf="start" onClick={() => setPlain(null)}>{t("lock")}</Button>
          <PrivateDiscussion author={post.author} permlink={post.permlink} />
        </>
      ) : (
        <>
          <Image src={new URL(LOCKED_IMAGE).pathname} alt="" aspectRatio={1200 / 630} objectFit="cover" />
          <Heading>{t("title")}</Heading>
          {canOpen && (
            <Button alignSelf="start" isLoading={busy} onClick={unlock}>{t("unlock")}</Button>
          )}
          {error && <Text role="alert">{error}</Text>}
        </>
      )}
    </Stack>
  );
}

export default function PrivatePostReader({ post }: { post: Discussion }) {
  const { handle } = useEffectiveHiveUser();
  const canOpen = !handle || handle === post.author;
  // Bind plaintext lifetime to the wallet identity AND the chain revision.
  return <Reader key={JSON.stringify([handle, post.author, post.permlink, post.last_update, post.body])} post={post} canOpen={canOpen} />;
}

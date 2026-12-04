"use client";

import { getLastSnapsContainer } from "@/lib/hive/client-functions";
import { useRef, useState } from "react";
import { Box, Button, FormControl, FormLabel, Heading, Input, Link, Text, Textarea, VStack } from "@chakra-ui/react";
import { useAioha } from "@aioha/react-ui";
import NextLink from "next/link";
import { useTranslations } from "@/contexts/LocaleContext";
import { HIVE_CONFIG } from "@/config/app.config";
import { sealPost } from "@/lib/hive/privatePost";
import { PRIVATE_IMAGE_ACCEPT, uploadPrivatePostImage } from "@/lib/hive/privatePostImages";
import { stripPhotoMetadata } from "@/lib/utils/stripPhotoMetadata";
import PhotoPrivacyOptions from "@/components/compose/PhotoPrivacyOptions";

export function PrivateComposerPage({ snap = false }: { snap?: boolean }) {
  const { user } = useAioha();
  return <PrivateComposer key={user || ""} author={user || ""} snap={snap} />;
}

function PrivateComposer({ author, snap }: { author: string; snap: boolean }) {
  const t = useTranslations("composePrivacy");
  const { aioha } = useAioha();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [strip, setStrip] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [published, setPublished] = useState("");
  const busy = useRef(false);
  const permlink = useRef("");

  async function publish() {
    if (busy.current || published || !author || (!snap && !title.trim()) || (!body.trim() && !photos.length)) return;
    busy.current = true;
    setPending(true);
    setError("");
    try {
      if (!permlink.current) permlink.current = "private-" + crypto.randomUUID();
      const images = [];
      for (const file of photos) {
        images.push(await uploadPrivatePostImage(strip ? await stripPhotoMetadata(file) : file));
      }
      const community = HIVE_CONFIG.COMMUNITY_TAG;
      const parent = snap ? await getLastSnapsContainer() : { author: null, permlink: community };
      if (snap && (parent.author !== HIVE_CONFIG.THREADS.AUTHOR || !/^snap-container-[a-z0-9-]+$/.test(parent.permlink))) throw new Error(t("failed"));
      const post = await sealPost(author, {
        title: snap ? "" : title,
        body,
        metadata: { tags: [community], private_images: images },
      }, community);
      if (aioha.getCurrentUser() !== author) throw new Error(t("accountChanged"));
      const result = await aioha.comment(parent.author, parent.permlink, permlink.current, post.title, post.body, JSON.parse(post.json_metadata));
      if (!result.success) throw new Error(result.error || t("failed"));
      setPublished(`/post/${author}/${permlink.current}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("failed"));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <Box as="main" maxW="680px" mx="auto" px={5} py={8} color="text">
      <VStack align="stretch" spacing={5}>
        <Link as={NextLink} href="/compose" color="primary">{t("publicEditor")}</Link>
        <Heading size="lg">{t(snap ? "privateSnap" : "privateHeading")}</Heading>
        {published ? (
          <Link as={NextLink} href={published} color="primary">{t("openPost")}</Link>
        ) : (
          <>
            <Text color="dim">{t("privateHint")}</Text>
            {!snap && <FormControl isDisabled={pending} isRequired>
              <FormLabel>{t("title")}</FormLabel>
              <Input value={title} maxLength={123} onChange={e => setTitle(e.target.value)} />
            </FormControl>}
            <FormControl isDisabled={pending}>
              <FormLabel>{t("body")}</FormLabel>
              <Textarea value={body} rows={10} onChange={e => setBody(e.target.value)} />
            </FormControl>
            <FormControl isDisabled={pending}>
              <FormLabel>{t("photos")}</FormLabel>
              <Input type="file" multiple accept={PRIVATE_IMAGE_ACCEPT} onChange={e => setPhotos(Array.from(e.target.files || []))} />
            </FormControl>
            <PhotoPrivacyOptions enabled={strip} onChange={value => { if (!pending) setStrip(value); }} />
            {!author && <Text>{t("connect")}</Text>}
            {error && <Text role="alert" color="error">{error}</Text>}
            <Button alignSelf="start" bg="primary" color="background" isLoading={pending} loadingText={t("preparing")}
              isDisabled={!author || (!snap && !title.trim()) || (!body.trim() && !photos.length)} onClick={publish}>
              {t("publish")}
            </Button>
          </>
        )}
      </VStack>
    </Box>
  );
}

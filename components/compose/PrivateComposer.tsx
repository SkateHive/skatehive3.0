"use client";

import { getLastSnapsContainer } from "@/lib/hive/client-functions";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Box, Button, Checkbox, FormControl, FormLabel, HStack, Heading, Input, Link, Text, Textarea, VStack } from "@chakra-ui/react";
import { useAioha } from "@aioha/react-ui";
import NextLink from "next/link";
import { useTranslations } from "@/contexts/LocaleContext";
import { HIVE_CONFIG } from "@/config/app.config";
import SharingPassword from "./SharingPassword";
import { sealPasswordPost, sealPost } from "@/lib/hive/privatePost";
import { PRIVATE_IMAGE_ACCEPT, uploadPrivatePostImage } from "@/lib/hive/privatePostImages";
import { stripPhotoMetadata } from "@/lib/utils/stripPhotoMetadata";
import PhotoPrivacyOptions from "@/components/compose/PhotoPrivacyOptions";

export function PrivateComposerPage({ snap = false }: { snap?: boolean }) {
  const { user } = useAioha();
  return <PrivateComposer key={user || ""} author={user || ""} snap={snap} />;
}

/** Private snap form shown inside the feed's snap composer when its private toggle is on. */
export function InlinePrivateSnapComposer({ initialBody, toggle }: { initialBody?: string; toggle: (busy: boolean) => ReactNode }) {
  const { user } = useAioha();
  return <PrivateComposer key={user || ""} author={user || ""} snap inline initialBody={initialBody} toggle={toggle} />;
}

function PrivateComposer({ author, snap, inline = false, initialBody = "", toggle }: {
  author: string;
  snap: boolean;
  inline?: boolean;
  initialBody?: string;
  toggle?: (busy: boolean) => ReactNode;
}) {
  const t = useTranslations("composePrivacy");
  const share = useTranslations("passwordAccess");
  const [byPassword, setByPassword] = useState(false);
  const [password, setPassword] = useState("");
  const invalidPassword = byPassword && password.trim().length < 16;
  const { aioha } = useAioha();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState(initialBody);
  const [photos, setPhotos] = useState<File[]>([]);
  const [strip, setStrip] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [published, setPublished] = useState("");
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const busy = useRef(false);
  const permlink = useRef("");

  async function publish() {
    if (invalidPassword || busy.current || published || !author || (!snap && !title.trim()) || (!body.trim() && !photos.length)) return;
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
      const payload = {
        title: snap ? "" : title,
        body,
        metadata: { tags: [community], private_images: images },
      };
      if (!active.current || aioha.getCurrentUser() !== author) throw new Error(t("accountChanged"));
      const post = byPassword ? await sealPasswordPost(author, payload, community, password) : await sealPost(author, payload, community);
      if (!active.current || aioha.getCurrentUser() !== author) throw new Error(t("accountChanged"));
      const result = await aioha.comment(parent.author, parent.permlink, permlink.current, post.title, post.body, JSON.parse(post.json_metadata));
      if (!result.success) throw new Error(result.error || t("failed"));
      setPassword("");
      setPublished(`/post/${author}/${permlink.current}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("failed"));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <Box as={inline ? "div" : "main"} maxW={inline ? undefined : "680px"} mx="auto" px={inline ? 4 : 5} py={inline ? 4 : 8} color="text">
      <VStack align="stretch" spacing={inline ? 3 : 5}>
        {!inline && <Link as={NextLink} href="/compose" color="primary">{t("publicEditor")}</Link>}
        {!inline && <Heading size="lg">{byPassword ? share("mode") : t(snap ? "privateSnap" : "privateHeading")}</Heading>}
        {published ? (
          <HStack justify="space-between">
            <Link as={NextLink} href={published} color="primary">{t("openPost")}</Link>
            {toggle?.(false)}
          </HStack>
        ) : (
          <>
            <Text color="dim">{t("privateHint")}</Text>
            <Checkbox isChecked={byPassword} isDisabled={pending} onChange={e => { setByPassword(e.target.checked); setPassword(""); }}>{share("mode")}</Checkbox>
            {byPassword && <SharingPassword value={password} onChange={setPassword} disabled={pending} />}
            {!snap && <FormControl isDisabled={pending} isRequired>
              <FormLabel>{t("title")}</FormLabel>
              <Input value={title} maxLength={123} onChange={e => setTitle(e.target.value)} />
            </FormControl>}
            <FormControl isDisabled={pending}>
              {!inline && <FormLabel>{t("body")}</FormLabel>}
              <Textarea aria-label={t("body")} value={body} rows={inline ? 4 : 10} bg={inline ? "background" : undefined} autoFocus={inline} onChange={e => setBody(e.target.value)} />
            </FormControl>
            <FormControl isDisabled={pending}>
              <FormLabel>{t("photos")}</FormLabel>
              <Input type="file" multiple accept={PRIVATE_IMAGE_ACCEPT} onChange={e => setPhotos(Array.from(e.target.files || []))} />
            </FormControl>
            <PhotoPrivacyOptions enabled={strip} onChange={value => { if (!pending) setStrip(value); }} />
            {!author && <Text>{t("connect")}</Text>}
            {error && <Text role="alert" color="error">{error}</Text>}
            <HStack justify={toggle ? "space-between" : "flex-start"}>
              {toggle?.(pending)}
              <Button bg="primary" color="background" isLoading={pending} loadingText={t("preparing")}
                isDisabled={invalidPassword || !author || (!snap && !title.trim()) || (!body.trim() && !photos.length)} onClick={publish}>
                {byPassword ? share("publish") : t("publish")}
              </Button>
            </HStack>
          </>
        )}
      </VStack>
    </Box>
  );
}

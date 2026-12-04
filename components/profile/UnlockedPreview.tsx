"use client";
import Link from "next/link";
import { Box, Heading, Image, Text } from "@chakra-ui/react";
import type { PrivatePayload } from "@/public/private-magposts/crypto.mjs";
import { readPrivatePostImages } from "@/lib/hive/privatePostImages";
import { useMemo } from "react";
import { extractPostThumbnail } from "@/lib/utils/postThumbnail";
import { privatePostHtml } from "@/lib/markdown/privatePostHtml";
import PrivateImage from "@/components/blog/PrivateImage";

export default function UnlockedPreview({
  author,
  permlink,
  plain,
}: {
  author: string;
  permlink: string;
  plain: PrivatePayload;
}) {
  const photo = readPrivatePostImages(plain.metadata)[0];
  const thumbnail = useMemo(() => {
    if (photo) return null;
    const cover = plain.metadata?.thumbnail;
    const selectedCover = Array.isArray(cover) ? cover.find(url => typeof url === "string" && url.trim()) : cover;
    if (typeof selectedCover === "string" && selectedCover.trim()) return selectedCover;
    const thumbnail = extractPostThumbnail({ body: plain.body, json_metadata: plain.metadata });
    if (thumbnail || !/(?:<img\b|!\[)/i.test(plain.body)) return thumbnail;
    // Older magazine posts embed photos directly in HTML.
    const template = document.createElement("template");
    template.innerHTML = privatePostHtml(plain.body);
    return template.content.querySelector("img[src]")?.getAttribute("src");
  }, [plain, photo]);
  return (
    <Box
      as={Link}
      display="block"
      p={3}
      href={`/post/${encodeURIComponent(author)}/${encodeURIComponent(permlink)}`}
    >
      {photo ? <PrivateImage image={photo} index={0} /> : thumbnail && (
        <Image src={thumbnail} alt="" w="100%" maxH="20rem" objectFit="cover" loading="lazy" referrerPolicy="no-referrer" />
      )}
      <Heading size="sm">{plain.title}</Heading>
      <Text noOfLines={3}>{plain.body}</Text>
    </Box>
  );
}

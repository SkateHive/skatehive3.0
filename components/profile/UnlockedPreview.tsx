"use client";
import Link from "next/link";
import { Box, Heading, Text } from "@chakra-ui/react";
import type { PrivatePayload } from "@/public/private-magposts/crypto.mjs";
import { readPrivatePostImages } from "@/lib/hive/privatePostImages";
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
  return (
    <Box
      as={Link}
      display="block"
      p={3}
      href={`/post/${encodeURIComponent(author)}/${encodeURIComponent(permlink)}`}
    >
      {photo && <PrivateImage image={photo} index={0} />}
      <Heading size="sm">{plain.title}</Heading>
      <Text noOfLines={3}>{plain.body}</Text>
    </Box>
  );
}

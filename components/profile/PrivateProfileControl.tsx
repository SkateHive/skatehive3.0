"use client";
import Link from "next/link";
import { Box, Button, Text } from "@chakra-ui/react";
import { postPrivacyUrl } from "@/lib/hive/postPrivacyUrl";
import { usePrivateProfile } from "@/contexts/PrivateProfileSession";
import { useTranslations } from "@/lib/i18n/hooks";

export default function PrivateProfileControl({ author }: { author: string }) {
  const session = usePrivateProfile();
  const t = useTranslations("privateReader");
  if (!session?.owner || session.owner !== author) return null;
  return (
    <Box my={2}>
      <Button as={Link} size="sm" mr={2} href={postPrivacyUrl(author, undefined, "pending")}>
        {t("encryptPending")}
      </Button>
      {!session.done && (
        <Button size="sm" isDisabled={session.busy} onClick={session.unlock}>
          {t("unlockProfile")}
        </Button>
      )}
      {(session.busy || session.done || session.count > 0) && (
        <Button size="sm" onClick={session.lock}>
          {t("lockProfile")}
        </Button>
      )}
      {(session.busy || session.done || session.count > 0) && (
        <Text role="status">
          {t("openedCount")} {session.count}
        </Text>
      )}
      {session.error && <Text role="alert">{session.error}</Text>}
    </Box>
  );
}

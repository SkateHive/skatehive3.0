import { Box, Button, Flex, Text } from "@chakra-ui/react";
import { postPrivacyUrl } from "@/lib/hive/postPrivacyUrl";
import { useTranslations } from "@/lib/i18n/hooks";

export default function AdvancedPostPrivacy({author}: {author:string}) {
  const privacy = useTranslations("postPrivacy");
  return <Box as="details" w="full">
    <summary>{privacy("advanced")}</summary>
    <Text my={2}>{privacy("heading")}</Text>
    <Flex gap={2} flexWrap="wrap">
      {(["memo","password","followers"] as const).map(mode =>
        <Button as="a" key={mode} size="sm" href={postPrivacyUrl(author, undefined, mode)}>{privacy(mode)}</Button>
      )}
    </Flex>
  </Box>;
}

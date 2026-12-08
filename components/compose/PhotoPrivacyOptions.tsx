import { Box, Checkbox, Text } from "@chakra-ui/react";
import { useTranslations } from "@/contexts/LocaleContext";

export default function PhotoPrivacyOptions({ enabled, onChange }: {
  enabled: boolean;
  onChange: (enabled: boolean) => void;
}) {
  const t = useTranslations("composePrivacy");
  return (
    <Box as="details" color="text" py={2}>
      <summary>{t("advanced")}</summary>
      <Checkbox mt={3} isChecked={enabled} onChange={event => onChange(event.target.checked)}>
        {t("removeMetadata")}
      </Checkbox>
      <Text mt={1} color="dim" fontSize="sm">{t("metadataHint")}</Text>
    </Box>
  );
}

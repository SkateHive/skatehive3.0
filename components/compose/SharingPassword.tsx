"use client";
import { Button, FormControl, FormHelperText, FormLabel, Input } from "@chakra-ui/react";
import { useState } from "react";
import { useTranslations } from "@/lib/i18n/hooks";

export default function SharingPassword({value, onChange, disabled}: {
  value: string; onChange: (value: string) => void; disabled: boolean;
}) {
  const t = useTranslations("passwordAccess");
  const [visible, setVisible] = useState(false);
  function generate() {
    onChange(Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join(""));
    setVisible(true);
  }
  return <FormControl isDisabled={disabled} isRequired>
    <FormLabel>{t("label")}</FormLabel>
    <Input type={visible ? "text" : "password"} autoComplete="off" spellCheck={false} autoCapitalize="none"
      value={value} onChange={e => onChange(e.target.value)} minLength={16} />
    <Button size="sm" onClick={() => setVisible(!visible)} isDisabled={disabled}>{t(visible ? "hide" : "show")}</Button>
    <Button size="sm" onClick={generate} isDisabled={disabled}>{t("generate")}</Button>
    <FormHelperText>{t("hint")}</FormHelperText>
  </FormControl>;
}

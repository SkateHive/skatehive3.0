"use client";
import { Button, Image, Text } from "@chakra-ui/react";
import { useEffect, useState } from "react";
import { useTranslations } from "@/lib/i18n/hooks";
import {
  decryptPostImage,
  type PrivatePostImage,
} from "@/lib/hive/privatePostImages";

export default function PrivateImage({
  image,
  index,
}: {
  image: PrivatePostImage;
  index: number;
}) {
  const t = useTranslations("privateReader");
  const [src, setSrc] = useState("");
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let disposed = false;
    let url: string | undefined;
    setFailed(false);
    decryptPostImage(image)
      .then((blob) => {
        if (disposed) return;
        url = URL.createObjectURL(blob);
        setSrc(url);
      })
      .catch(() => {
        if (!disposed) setFailed(true);
      });
    return () => {
      disposed = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [image, attempt]);

  if (failed)
    return (
      <Button onClick={() => setAttempt((n) => n + 1)}>
        {t("retryPhoto")} {index + 1}
      </Button>
    );
  if (!src)
    return (
      <Text>
        {t("openingPhoto")} {index + 1}…
      </Text>
    );
  return (
    <Image
      src={src}
      alt={`${t("photo")} ${index + 1}`}
      maxH="80vh"
      objectFit="contain"
    />
  );
}

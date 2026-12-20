"use client";
import { useEffect, useState } from "react";
import {
  Button,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  Text,
  VStack,
} from "@chakra-ui/react";
import { useLocale } from "@/contexts/LocaleContext";

// One-off notice for the move of Skatehive media from Pinata to our own IPFS
// node. It stops showing by itself after ENDS_AT, so no follow-up deploy is
// needed; delete this file and its use in RootLayoutClient afterwards.
const ENDS_AT = Date.parse("2026-12-21T06:00:00Z");
const SEEN_KEY = "maintenance_ipfs_2026_12_seen";

const TEXT = {
  pt: {
    title: "Manutenção em andamento",
    body: [
      "Estamos levando as fotos e vídeos da Skatehive para um servidor próprio da comunidade, para tudo carregar melhor.",
      "Nada se perde e nenhum link muda. Por alguns minutos, algumas imagens e vídeos podem demorar para abrir, e o envio de fotos e vídeos pode falhar. Se der erro, espere um pouco e tente de novo.",
    ],
    ok: "Valeu, entendi",
  },
  en: {
    title: "Maintenance in progress",
    body: [
      "We're moving Skatehive's photos and videos to the community's own server so everything loads better.",
      "Nothing gets lost and no links change. For a few minutes some images and videos may load slowly, and photo or video uploads may fail. If one does, wait a bit and try again.",
    ],
    ok: "Got it",
  },
};

export default function MaintenanceNotice() {
  const { locale } = useLocale();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (Date.now() >= ENDS_AT) return;
    try {
      if (localStorage.getItem(SEEN_KEY)) return;
    } catch {
      // storage blocked: show it anyway, once per page load
    }
    setOpen(true);
  }, []);

  const close = () => {
    setOpen(false);
    try {
      localStorage.setItem(SEEN_KEY, "1");
    } catch {
      // ignore
    }
  };

  const t = locale.startsWith("pt") ? TEXT.pt : TEXT.en;

  return (
    <Modal isOpen={open} onClose={close} isCentered size="md">
      <ModalOverlay />
      <ModalContent bg="background" color="text" border="1px solid" borderColor="primary" mx={4}>
        <ModalHeader>{t.title}</ModalHeader>
        <ModalBody>
          <VStack align="start" spacing={3}>
            {t.body.map((p) => (
              <Text key={p}>{p}</Text>
            ))}
          </VStack>
        </ModalBody>
        <ModalFooter>
          <Button onClick={close} bg="primary" color="background" _hover={{ opacity: 0.85 }}>
            {t.ok}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}

"use client";
import { Box, Center, Image } from "@chakra-ui/react";
import { useEffect, useState } from "react";

export default function SplashScreen({ onFinish }: { onFinish: () => void }) {
  const [show, setShow] = useState(true);
  const [fadeOut, setFadeOut] = useState(false);

  useEffect(() => {
    // A fixed timer, not window "load": the page now mounts under the splash and
    // its images would hold "load" back. The page stays out of Tab/AT reach meanwhile.
    const app = document.getElementById("app-root");
    app?.setAttribute("inert", "");
    let hideTimer: ReturnType<typeof setTimeout>;
    const fadeTimer = setTimeout(() => {
      setFadeOut(true);
      hideTimer = setTimeout(() => {
        app?.removeAttribute("inert");
        setShow(false);
        onFinish();
      }, 500); // Match this with the CSS transition time
    }, 1200);

    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(hideTimer);
      app?.removeAttribute("inert");
    };
    // Run once: the parent passes a new onFinish each render, which would restart the timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!show) return null;

  return (
    <Box
      position="fixed"
      top="0"
      left="0"
      width="100vw"
      height="100vh"
      background="#000"
      display="flex"
      alignItems="center"
      justifyContent="center"
      zIndex="9999"
      opacity={fadeOut ? 0 : 1}
      transition="opacity 0.5s ease"
    >
      <Center flexDirection="column">
        <Image
          src="/SKATE_HIVE_VECTOR_FIN.svg"
          alt="Skatehive Logo"
          width="250px"
        />
      </Center>
    </Box>
  );
}

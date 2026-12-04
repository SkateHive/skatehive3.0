import { Box, Flex } from "@chakra-ui/react";
import type { ReactNode } from "react";

export default function PostLayout({
  article,
  comments,
}: {
  article: ReactNode;
  comments?: ReactNode;
}) {
  return (
    <Box className="post-page" bg="background" color="text" minH="100vh">
      <Flex
        direction={{ base: "column", md: "row" }}
        h={{ base: "auto", md: "100vh" }}
        gap={4}
      >
        <Box
          flex={1}
          h={{ base: "auto", md: "100vh" }}
          overflowY="auto"
          sx={{
            "&::-webkit-scrollbar": { display: "none" },
            scrollbarWidth: "none",
          }}
        >
          {article}
        </Box>
        {comments && (
          <Box
            id="comments"
            width={{ base: "100%", md: "35%" }}
            h={{ base: "auto", md: "100vh" }}
            overflowY="auto"
            sx={{
              "&::-webkit-scrollbar": { display: "none" },
              scrollbarWidth: "none",
            }}
          >
            {comments}
          </Box>
        )}
      </Flex>
    </Box>
  );
}

"use client";

import { Box, Button, Heading, Spinner, Stack, Text } from "@chakra-ui/react";
import type { Discussion } from "@hiveio/dhive";
import { useEffect, useState } from "react";
import HiveClient from "@/lib/hive/hiveclient";
import { hasPrivateContent } from "@/lib/hive/privatePostPreview";
import { useTranslations } from "@/lib/i18n/hooks";
import { privatePostHtml } from "@/lib/markdown/privatePostHtml";
import { filterAutoComments } from "@/lib/utils/postUtils";

type Parent = Pick<Discussion, "author" | "permlink">;

function Comment({ comment }: { comment: Discussion }) {
  const t = useTranslations("privateReader");
  const [expanded, setExpanded] = useState(false);
  const encrypted = hasPrivateContent(comment);
  return (
    <Box as="li" py={2}>
      <Text fontWeight="bold">@{comment.author}</Text>
      {encrypted ? <Text>{t("title")}</Text> :
        <Box className="post-prose" dangerouslySetInnerHTML={{ __html: privatePostHtml(comment.body) }} />}
      {!encrypted && comment.children > 0 && (
        <Button variant="link" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {t(expanded ? "hideReplies" : "showReplies")}
        </Button>
      )}
      {expanded && <CommentList author={comment.author} permlink={comment.permlink} />}
    </Box>
  );
}

function CommentList({ author, permlink }: Parent) {
  const t = useTranslations("privateReader");
  const [comments, setComments] = useState<Discussion[] | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setError(false);
    HiveClient.database.call("get_content_replies", [author, permlink]).then((rows: Discussion[]) => {
      if (active) setComments(filterAutoComments(rows.filter(row => row.parent_author === author && row.parent_permlink === permlink)));
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [author, permlink, attempt]);

  if (error) return <Box role="alert">{t("commentsError")} <Button onClick={() => setAttempt(attempt + 1)}>{t("retry")}</Button></Box>;
  if (!comments) return <Spinner size="sm" />;
  if (!comments.length) return <Text>{t("noComments")}</Text>;
  return <Stack as="ul" listStyleType="none" pl={3}>{comments.map(comment =>
    <Comment key={comment.author + "/" + comment.permlink} comment={comment} />
  )}</Stack>;
}

export default function PrivateDiscussion(parent: Parent) {
  const t = useTranslations("privateReader");
  return <Box as="section" id="comments">
    <Heading as="h2" size="md">{t("comments")}</Heading>
    <CommentList {...parent} />
  </Box>;
}

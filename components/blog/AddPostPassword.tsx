"use client";
import { useRef, useState } from "react";
import { Button, Stack, Text } from "@chakra-ui/react";
import { useAioha } from "@aioha/react-ui";
import type { Discussion } from "@hiveio/dhive";
import SharingPassword from "@/components/compose/SharingPassword";
import { useTranslations } from "@/lib/i18n/hooks";
import { getPost } from "@/lib/hive/client-functions";
import { addPostPassword } from "@/lib/hive/privatePost";

export default function AddPostPassword({post, onSaved}: {post: Discussion; onSaved: (metadata:string) => void}) {
  const {user, aioha} = useAioha();
  const t = useTranslations("passwordAccess");
  const [editing, setEditing] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const running = useRef(false);
  if (user !== post.author) return null;
  async function save() {
    if (running.current || password.trim().length < 16) return;
    running.current = true;
    setBusy(true); setError("");
    try {
      const metadata = await addPostPassword(post.author, post.body, post.json_metadata, password);
      const current = await getPost(post.author, post.permlink);
      if (current.author !== post.author || current.permlink !== post.permlink || current.body !== post.body ||
          current.json_metadata !== post.json_metadata || current.last_update !== post.last_update ||
          aioha.getCurrentUser() !== post.author) throw new Error(t("changed"));
      const result = await aioha.comment(current.parent_author || null, current.parent_permlink,
        current.permlink, current.title, current.body, JSON.parse(metadata));
      if (!result.success) throw new Error(result.error || t("failed"));
      setPassword(""); onSaved(metadata);
    } catch (err) { setError(err instanceof Error ? err.message : t("failed")); }
    finally { running.current = false; setBusy(false); }
  }
  if (!editing) return <Button alignSelf="start" onClick={() => setEditing(true)}>{t("add")}</Button>;
  return <Stack>
    <SharingPassword value={password} onChange={setPassword} disabled={busy} />
    <Button isLoading={busy} isDisabled={password.trim().length < 16} onClick={save}>{t("save")}</Button>
    <Button isDisabled={busy} onClick={() => { setPassword(""); setEditing(false); setError(""); }}>{t("cancel")}</Button>
    {error && <Text role="alert">{error}</Text>}
  </Stack>;
}

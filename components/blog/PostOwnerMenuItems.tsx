import { useTranslations } from "@/lib/i18n/hooks";
import { postPrivacyUrl } from "@/lib/hive/postPrivacyUrl";
import NextLink from "next/link";
import { MenuItem } from "@chakra-ui/react";
import { DeleteIcon } from "@chakra-ui/icons";
import { SlPencil } from "react-icons/sl";

interface PostOwnerMenuItemsProps {
  author: string;
  permlink: string;
  canEdit: boolean;
  canMigrate: boolean;
  locked: boolean;
  onDelete: () => void;
  isDeleting: boolean;
}

// Owner-only actions for post cards. Editing happens on the post page
// (?edit=1 opens the editor there) since cards don't carry the editor.
export default function PostOwnerMenuItems({
  author,
  permlink,
  canEdit, canMigrate, locked,
  onDelete,
  isDeleting,
}: PostOwnerMenuItemsProps) {
  const privacy = useTranslations("postPrivacy");
  return (
    <>
      {canEdit && (
        <MenuItem
          as={NextLink}
          href={`/post/${author}/${permlink}?edit=1`}
          bg="background"
          color="primary"
        >
          <SlPencil style={{ marginRight: "8px" }} />
          Edit
        </MenuItem>
      )}
      {canMigrate && (
        <MenuItem as="a" href={postPrivacyUrl(author,permlink)}>
          {privacy(locked ? "change" : "encrypt")}
        </MenuItem>
      )}
      <MenuItem
        onClick={onDelete}
        bg="background"
        color="error"
        isDisabled={isDeleting}
      >
        <DeleteIcon style={{ marginRight: "8px" }} />
        Delete
      </MenuItem>
    </>
  );
}

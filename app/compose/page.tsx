"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Flex,
  Input,
  Button,
  Center,
  Spinner,
  Box,
  Text,
  HStack,
  VStack,
  Alert,
  AlertIcon,
  Tooltip,
  Switch,
  Link,
  useToast,
} from "@chakra-ui/react";
import ImageCompressor, {
  ImageCompressorRef,
} from "@/lib/utils/ImageCompressor";
import VideoUploader, {
  VideoUploaderRef,
} from "@/components/homepage/VideoUploader";
import HashtagInput from "@/components/compose/HashtagInput";
import BeneficiariesInput from "@/components/compose/BeneficiariesInput";
import ThumbnailPicker from "@/components/compose/ThumbnailPicker";
import PhotoPrivacyOptions from "@/components/compose/PhotoPrivacyOptions";
import { stripPhotoMetadata } from "@/lib/utils/stripPhotoMetadata";
import MarkdownEditor from "@/components/compose/MarkdownEditor";
import { useComposeForm } from "@/hooks/useComposeForm";
import { useComposeIdentity } from "@/hooks/useComposeIdentity";
import { useImageUpload, useVideoUpload, useFileDropUpload } from "@/hooks/useFileUpload";
import { generateVideoIframeMarkdown, prepareImageArray } from "@/lib/markdown/composeUtils";
import { useDropzone } from "react-dropzone";
import { HIVE_CONFIG } from "@/config/app.config";
import { useTranslations } from "@/contexts/LocaleContext";
import { isHeicFile, convertHeicIfNeeded } from "@/lib/utils/heicToJpeg";
import { useSkateDialog } from "@/hooks/useSkateDialog";
import { ErrorBoundaryWithReport } from "@/components/shared/ErrorBoundary";
import { useRouter } from "next/navigation";
import { FaArrowLeft, FaFileAlt, FaSave } from "react-icons/fa";
import {
  ComposeDraft,
  createDraftId,
  createTemplateFromDraft,
  getActiveComposeDraftId,
  getComposeDraft,
  getComposeTemplates,
  migrateComposeDrafts,
  saveComposeTemplate,
  saveComposeDraft,
} from "@/lib/compose/drafts";

export default function Composer() {
  const t = useTranslations();
  const router = useRouter();
  const toast = useToast();
  const { prompt, SkateDialogComponent } = useSkateDialog();
  const {
    markdown,
    setMarkdown,
    title,
    setTitle,
    hashtagInput,
    setHashtagInput,
    hashtags,
    setHashtags,
    beneficiaries,
    setBeneficiaries,
    placeholderIndex,
    selectedThumbnail,
    setSelectedThumbnail,
    uploadedThumbnail,
    setUploadedThumbnail,
    previewMode,
    placeholders,
    user,
    insertAtCursorWrapper,
    handleSubmit: originalHandleSubmit,
    isSubmitting,
  } = useComposeForm();

  const [removePhotoMetadata, setRemovePhotoMetadata] = useState(false);
  const [activeSettingsTab, setActiveSettingsTab] = useState<string>("thumbnail");
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [lastDraftSavedAt, setLastDraftSavedAt] = useState<string | null>(null);
  const {
    draftKey,
    draftAliasKeys,
    isReady: isIdentityReady,
  } = useComposeIdentity();
  // Draft namespace whose content is currently in the editor (undefined until
  // the first load). Autosave is held off while it doesn't match the current
  // identity so one account's content is never written into another's bucket.
  const [loadedDraftKey, setLoadedDraftKey] = useState<string | null | undefined>(undefined);
  const hasLoadedInitialDraft = loadedDraftKey !== undefined && loadedDraftKey === draftKey;

  const handleSubmit = originalHandleSubmit;

  const [schedulingEnabled, setSchedulingEnabled] = useState(false);
  const [scheduledAt, setScheduledAt] = useState("");
  const [isScheduling, setIsScheduling] = useState(false);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [scheduleNeedsAuthority, setScheduleNeedsAuthority] = useState(false);

  const handleScheduleSubmit = async () => {
    setScheduleError(null);
    setScheduleNeedsAuthority(false);

    if (!scheduledAt || new Date(scheduledAt).getTime() <= Date.now()) {
      setScheduleError(t("compose.scheduleDateInPast"));
      return;
    }

    setIsScheduling(true);
    try {
      const imageArray = prepareImageArray(markdown, selectedThumbnail ?? "");
      const response = await fetch("/api/userbase/hive/scheduled-posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          parent_permlink: HIVE_CONFIG.COMMUNITY_TAG,
          title,
          body: markdown,
          json_metadata: {
            tags: hashtags,
            app: "Skatehive App 3.0",
            image: imageArray,
          },
          beneficiaries,
          scheduled_at: new Date(scheduledAt).toISOString(),
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (response.status === 403) {
        setScheduleNeedsAuthority(true);
        return;
      }
      if (response.status === 400 && (data as any)?.code === "HIVE_IDENTITY_NOT_LINKED") {
        setScheduleError(t("compose.scheduleNoHiveIdentity"));
        return;
      }
      if (!response.ok) {
        setScheduleError(t("compose.scheduleError"));
        return;
      }

      const formattedDate = new Intl.DateTimeFormat(undefined, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(scheduledAt));

      toast({
        title: t("compose.scheduleSuccess"),
        description: formattedDate,
        status: "success",
        duration: 4000,
        isClosable: true,
      });

      // Honest scheduling: if the processor has not ticked recently, the post
      // will NOT go out on time — tell the user now, not never.
      if (data?.processing_delayed) {
        toast({
          title: t("compose.scheduleDelayedNote"),
          status: "warning",
          duration: 9000,
          isClosable: true,
        });
      }

      setMarkdown("");
      setTitle("");
      setHashtags([]);
      setHashtagInput("");
      setBeneficiaries([]);
      setSelectedThumbnail(null);
      setUploadedThumbnail(null);
      setSchedulingEnabled(false);
      setScheduledAt("");

      setTimeout(() => router.push("/"), 1500);
    } finally {
      setIsScheduling(false);
    }
  };

  React.useEffect(() => {}, [
    beneficiaries,
    title,
    markdown,
    hashtags,
    isSubmitting,
  ]);

  const imageCompressorRef = useRef<ImageCompressorRef>(null);
  const videoUploaderRef = useRef<VideoUploaderRef>(null);

  const hasDraftContent =
    title.trim().length > 0 ||
    markdown.trim().length > 0 ||
    hashtags.length > 0 ||
    !!selectedThumbnail ||
    beneficiaries.length > 0;

  const buildDraft = useCallback(
    (draftId?: string): ComposeDraft => {
      const now = new Date().toISOString();
      const id = draftId || activeDraftId || createDraftId();
      const existingDraft = draftId || activeDraftId ? getComposeDraft(id, draftKey) : null;

      return {
        id,
        title,
        markdown,
        hashtags,
        selectedThumbnail,
        uploadedThumbnail,
        beneficiaries,
        createdAt: existingDraft?.createdAt || now,
        updatedAt: now,
      };
    },
    [
      activeDraftId,
      beneficiaries,
      hashtags,
      markdown,
      selectedThumbnail,
      title,
      uploadedThumbnail,
      draftKey,
    ]
  );

  const saveCurrentDraft = useCallback(
    (force = false) => {
      if (!force && !hasDraftContent) return;

      const draft = buildDraft();
      saveComposeDraft(draft, draftKey);
      setActiveDraftId(draft.id);
      setLastDraftSavedAt(draft.updatedAt);
    },
    [buildDraft, draftKey, hasDraftContent]
  );

  const handleSaveTemplate = useCallback(() => {
    if (!title.trim() && !markdown.trim()) {
      toast({
        title: t("createWorkspace.templateNeedsContent"),
        status: "warning",
        duration: 2200,
        isClosable: true,
      });
      return;
    }

    const template = createTemplateFromDraft({ title, markdown });
    saveComposeTemplate(template);
    toast({
      title: t("createWorkspace.templateSaved"),
      status: "success",
      duration: 2200,
      isClosable: true,
    });
  }, [markdown, t, title, toast]);

  useEffect(() => {
    if (!isIdentityReady || loadedDraftKey === draftKey) return;

    migrateComposeDrafts(draftKey, draftAliasKeys);

    const searchParams = new URLSearchParams(window.location.search);
    const draftId = searchParams.get("draft");
    const templateId = searchParams.get("template");
    const startsNewDraft = searchParams.get("new") === "1";
    const restoreDraft = (draft: ComposeDraft) => {
      setTitle(draft.title);
      setMarkdown(draft.markdown);
      setHashtags(draft.hashtags);
      setHashtagInput("");
      setBeneficiaries(draft.beneficiaries);
      setSelectedThumbnail(draft.selectedThumbnail);
      setUploadedThumbnail(draft.uploadedThumbnail);
      setActiveDraftId(draft.id);
      setLastDraftSavedAt(draft.updatedAt);
    };

    const clearDraftState = (nextActiveDraftId: string | null) => {
      setTitle("");
      setMarkdown("");
      setHashtags([]);
      setHashtagInput("");
      setBeneficiaries([]);
      setSelectedThumbnail(null);
      setUploadedThumbnail(null);
      setActiveDraftId(nextActiveDraftId);
      setLastDraftSavedAt(null);
    };

    if (loadedDraftKey === null && draftKey !== null) {
      // A guest logged in: it's the same person, so keep what they typed and
      // let the next autosave land in their own bucket.
    } else if (loadedDraftKey !== undefined) {
      // Switched accounts (or logged out) mid-session: show the new
      // identity's active draft, or a blank composer — never the previous
      // user's content. URL params were already applied on the first load
      // and are not re-applied, so a ?template= can't overwrite the editor.
      const storedDraftId = getActiveComposeDraftId(draftKey);
      const draft = storedDraftId ? getComposeDraft(storedDraftId, draftKey) : null;

      if (draft) {
        restoreDraft(draft);
      } else {
        clearDraftState(storedDraftId);
      }
    } else if (draftId) {
      // A missing/unauthorized draft id (stale link, or another user's id)
      // must not leave stale content on screen.
      const draft = getComposeDraft(draftId, draftKey);
      if (draft) {
        restoreDraft(draft);
      } else {
        clearDraftState(null);
      }
    } else if (templateId) {
      const template = getComposeTemplates().find((item) => item.id === templateId);
      if (template) {
        setTitle(template.title || "");
        setMarkdown(
          template.markdown ||
            (template.bodyKey ? t(`createWorkspace.templates.${template.bodyKey}`) : "")
        );
        setHashtags([]);
        setHashtagInput("");
        setActiveDraftId(createDraftId());
      }
    } else if (startsNewDraft) {
      setActiveDraftId(createDraftId());
    } else {
      const storedDraftId = getActiveComposeDraftId(draftKey);
      const draft = storedDraftId ? getComposeDraft(storedDraftId, draftKey) : null;

      if (draft) {
        restoreDraft(draft);
      } else if (storedDraftId) {
        setActiveDraftId(storedDraftId);
      }
    }

    setLoadedDraftKey(draftKey);
  }, [
    draftAliasKeys,
    draftKey,
    isIdentityReady,
    loadedDraftKey,
    setBeneficiaries,
    setHashtagInput,
    setHashtags,
    setMarkdown,
    setSelectedThumbnail,
    setTitle,
    setUploadedThumbnail,
    t,
  ]);

  useEffect(() => {
    if (!hasLoadedInitialDraft) return;

    const interval = window.setInterval(() => saveCurrentDraft(), 30000);
    const saveBeforeExit = () => saveCurrentDraft();
    const saveOnBlur = () => saveCurrentDraft();

    window.addEventListener("beforeunload", saveBeforeExit);
    window.addEventListener("blur", saveOnBlur);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener("beforeunload", saveBeforeExit);
      window.removeEventListener("blur", saveOnBlur);
    };
  }, [hasLoadedInitialDraft, saveCurrentDraft]);

  useEffect(() => {
    if (!hasLoadedInitialDraft || !hasDraftContent) return;

    const timeout = window.setTimeout(() => saveCurrentDraft(), 1200);
    return () => window.clearTimeout(timeout);
  }, [hasDraftContent, hasLoadedInitialDraft, saveCurrentDraft]);

  const handleImageUploadWithCaption = async (
    url: string | null,
    fileName?: string,
    originalFile?: File
  ) => {
    setIsImageUploading(true);
    setUploadError(null);
    if (url) {
      try {
        const blob = await fetch(url).then((res) => {
          if (!res.ok) throw new Error(`Failed to fetch blob: ${res.status}`);
          return res.blob();
        });
        const { uploadToIpfs } = await import("@/lib/markdown/composeUtils");
        const photo = removePhotoMetadata ? await stripPhotoMetadata(blob) : null;
        const ipfsUrl = await uploadToIpfs(photo ?? blob, photo?.name || fileName || "compressed-image.jpg");
        insertAtCursorWrapper(`\n![](${ipfsUrl})\n`);
      } catch (error) {
        console.error("Error uploading image:", error);
        setUploadError(`Failed to upload image: ${error instanceof Error ? error.message : 'Unknown error'}`);
      } finally {
        setIsImageUploading(false);
      }
    } else {
      setUploadError("Image upload failed. No URL received from compressor.");
      setIsImageUploading(false);
    }
  };

  const {
    isUploading: isImageUploading,
    isCompressingImage,
    createImageTrigger,
    setIsUploading: setIsImageUploading,
  } = useImageUpload(insertAtCursorWrapper, {
    onRequestDescription: prompt,
  });

  const {
    isCompressingVideo,
    createVideoTrigger,
    setIsCompressingVideo,
  } = useVideoUpload(insertAtCursorWrapper);

  const [videoError, setVideoError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [showThumbnailWarning, setShowThumbnailWarning] = useState(false);

  const handleGifUpload = async (gifBlob: Blob, fileName: string) => {
    try {
      const gifFileName = fileName.endsWith(".gif")
        ? fileName
        : `${fileName}.gif`;

      const gifFile = new File([gifBlob], gifFileName, { type: "image/gif" });

      const { uploadToIpfs } = await import("@/lib/markdown/composeUtils");
      const photo = removePhotoMetadata ? await stripPhotoMetadata(gifFile) : gifFile;
      const ipfsUrl = await uploadToIpfs(photo, photo.name);

      insertAtCursorWrapper(`\n![](${ipfsUrl})\n`);
    } catch (error) {
      console.error("Error uploading GIF to IPFS:", error);
      throw error;
    }
  };

  const handleImageTrigger = createImageTrigger(imageCompressorRef);
  const handleVideoTrigger = createVideoTrigger(videoUploaderRef);

  // Unified media upload handler - simply triggers the appropriate uploader based on their internal file inputs
  const handleMediaUpload = () => {
    // Create a temporary file input that accepts both images and videos
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*,video/*';
    input.style.display = 'none';
    document.body.appendChild(input);
    
    input.onchange = async (e: Event) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      document.body.removeChild(input);
      
      if (!file) return;
      
      if (file.type.startsWith('image/') || isHeicFile(file)) {
        // Set state for image upload
        setIsImageUploading(true);
        // Convert HEIC → JPEG before processing
        const imageFile = isHeicFile(file) ? await convertHeicIfNeeded(file) : file;
        // Manually process the image file through the image upload pipeline
        const reader = new FileReader();
        reader.onload = async () => {
          const url = reader.result as string;
          await handleImageUploadWithCaption(url, imageFile.name, imageFile);
        };
        reader.readAsDataURL(imageFile);
      } else if (file.type.startsWith('video/')) {
        // Directly pass file to video uploader's handleFile method
        if (videoUploaderRef.current) {
          setIsCompressingVideo(true);
          videoUploaderRef.current.handleFile(file);
        }
      }
    };
    
    input.click();
  };

  const { isUploading: isDropUploading, onDrop, errors: dropErrors } = useFileDropUpload(
    insertAtCursorWrapper, removePhotoMetadata
  );
  const { isDragActive } = useDropzone({ onDrop, noClick: true });

  const isUploading = isImageUploading || isDropUploading;

  return (
    <ErrorBoundaryWithReport>
    <Flex
      width="100%"
      minHeight="100vh"
      bg="background"
      justify="center"
      p={{ base: 3, md: 6 }}
      direction="column"
    >
      <Flex
        direction={{ base: "column", md: "row" }}
        align={{ base: "stretch", md: "center" }}
        justify={{ base: "flex-start", md: "space-between" }}
        mb={4}
        gap={3}
        width="100%"
        maxWidth="1200px"
        mx="auto"
      >
        <Button
          leftIcon={<FaArrowLeft />}
          variant="outline"
          borderColor="border"
          color="text"
          borderRadius="none"
          onClick={() => router.push("/compose/workspace")}
          alignSelf={{ base: "flex-start", md: "center" }}
        >
          {t("common.back")}
        </Button>
        <Input
          placeholder={placeholders[placeholderIndex]}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          size="lg"
          fontSize="1.5rem"
          fontWeight="600"
          flex="1"
          minW={0}
          border="1px solid"
          borderColor="inputBorder"
          color="inputText"
          bg="inputBg"
          _placeholder={{ color: "inputPlaceholder" }}
          _hover={{ borderColor: "primary" }}
          _focus={{
            borderColor: "primary",
            boxShadow: "0 0 0 1px var(--chakra-colors-primary)",
          }}
          maxLength={123}
        />
      </Flex>

      <Box width="100%" maxW="1200px" mx="auto" mb={4}>
        <HStack spacing={3} flexWrap="wrap">
          <Text fontWeight="bold">{t("composePrivacy.visibility")}</Text>
          <Text>{t("composePrivacy.public")}</Text>
          <Link href="/compose/private" color="primary">{t("composePrivacy.startPrivate")}</Link>
        </HStack>
        <PhotoPrivacyOptions enabled={removePhotoMetadata} onChange={setRemovePhotoMetadata} />
        {dropErrors.length > 0 && <Text role="alert" color="error">{dropErrors.join(" · ")}</Text>}
      </Box>

      {isUploading && (
        <Center mb={3}>
          <HStack spacing={2} color="dim">
            <Spinner size="sm" color="primary" />
            <Text fontSize="sm">{t('compose.uploading')}</Text>
          </HStack>
        </Center>
      )}

      <Flex width="100%" justify="center" mb={3}>
        <Box width="100%" maxWidth="1200px">
          <VideoUploader
            ref={videoUploaderRef}
            username={user || undefined}
            onUploadStart={() => {
              setVideoError(null);
              setIsCompressingVideo(true);
            }}
            onUploadFinish={() => {
              setIsCompressingVideo(false);
            }}
            onError={(error: string) => {
              console.error("Video upload error:", error);
              setVideoError(error);
            }}
            onUpload={(result: { url?: string; hash?: string } | null) => {
              if (result?.url) {
                // Insert iframe into markdown body using utility function
                insertAtCursorWrapper(generateVideoIframeMarkdown(result.url));
              }
            }}
          />
        </Box>
      </Flex>

      {videoError && (
        <Alert 
          status="error" 
          mb={3} 
          maxWidth="1200px" 
          mx="auto" 
          width="100%"
          bg="rgba(200, 50, 50, 0.1)"
          border="1px solid"
          borderColor="error"
          color="text"
        >
          <AlertIcon color="error" />
          <Box flex="1">
            <Text fontWeight="bold" mb={1}>{t('compose.videoUploadFailed')}</Text>
            <Text whiteSpace="pre-wrap" fontSize="sm">{videoError}</Text>
          </Box>
          <Button
            size="sm"
            variant="ghost"
            color="error"
            onClick={() => setVideoError(null)}
          >
            {t('compose.dismiss')}
          </Button>
        </Alert>
      )}

      <Flex
        h="500px"
        justify="center"
        width="100%"
        maxWidth="1200px"
        mx="auto"
        border="1px solid"
        borderColor="border"
      >
        <Box flex={1} display="flex" flexDirection="column" overflow="hidden">
          <MarkdownEditor
            markdown={markdown}
            setMarkdown={setMarkdown}
            onDrop={onDrop}
            isDragActive={isDragActive}
            previewMode={previewMode}
            user={user}
            handleMediaUpload={handleMediaUpload}
            isUploading={isUploading}
            insertAtCursor={insertAtCursorWrapper}
            handleGifUpload={handleGifUpload}
          />
        </Box>

        <ImageCompressor
          ref={imageCompressorRef}
          onUpload={handleImageUploadWithCaption}
          isProcessing={isCompressingImage}
          hideStatus={true}
        />
      </Flex>

      {uploadError && (
        <Alert 
          status="error" 
          mb={3} 
          maxWidth="1200px" 
          mx="auto" 
          width="100%"
          bg="rgba(200, 50, 50, 0.1)"
          border="1px solid"
          borderColor="error"
          color="text"
        >
          <AlertIcon color="error" />
          <Box flex="1">
            <Text fontWeight="bold" mb={1}>{t('compose.imageUploadFailed')}</Text>
            <Text whiteSpace="pre-wrap" fontSize="sm">{uploadError}</Text>
          </Box>
          <Button
            size="sm"
            variant="ghost"
            color="error"
            onClick={() => setUploadError(null)}
          >
            {t('compose.dismiss')}
          </Button>
        </Alert>
      )}

      <Box maxWidth="1200px" mx="auto" width="100%" mt={4}>
        <HashtagInput
          hashtags={hashtags}
          hashtagInput={hashtagInput}
          setHashtagInput={setHashtagInput}
          setHashtags={setHashtags}
        />
      </Box>

      <Box mt={4} maxWidth="1200px" mx="auto" width="100%">
        <HStack spacing={0} mb={0} align="stretch">
          <Button
            size="sm"
            onClick={() => setActiveSettingsTab("thumbnail")}
            border="1px solid"
            borderColor={activeSettingsTab === "thumbnail" ? "primary" : "border"}
            borderBottomColor={activeSettingsTab === "thumbnail" ? "background" : "border"}
            bg={activeSettingsTab === "thumbnail" ? "panel" : "transparent"}
            color={activeSettingsTab === "thumbnail" ? "primary" : "dim"}
            fontWeight="medium"
            fontSize="sm"
            _hover={{
              bg: activeSettingsTab === "thumbnail" ? "panelHover" : "subtle",
              color: activeSettingsTab === "thumbnail" ? "primary" : "text",
            }}
            mr="-1px"
            px={4}
            h="36px"
          >
            🖼️ {t('compose.thumbnail')}
          </Button>
          <Button
            size="sm"
            onClick={() => setActiveSettingsTab("beneficiaries")}
            border="1px solid"
            borderColor={activeSettingsTab === "beneficiaries" ? "primary" : "border"}
            borderBottomColor={activeSettingsTab === "beneficiaries" ? "background" : "border"}
            bg={activeSettingsTab === "beneficiaries" ? "panel" : "transparent"}
            color={activeSettingsTab === "beneficiaries" ? "primary" : "dim"}
            fontWeight="medium"
            fontSize="sm"
            _hover={{
              bg: activeSettingsTab === "beneficiaries" ? "panelHover" : "subtle",
              color: activeSettingsTab === "beneficiaries" ? "primary" : "text",
            }}
            ml="-1px"
            px={4}
            h="36px"
          >
            💰 {t('compose.beneficiaries')} {beneficiaries.length > 0 && `(${beneficiaries.length})`}
          </Button>
        </HStack>

        {activeSettingsTab === "thumbnail" && (
          <Box
            p={4}
            bg="panel"
            border="1px solid"
            borderColor="border"
          >
            <ThumbnailPicker
              removePhotoMetadata={removePhotoMetadata}
              show={true}
              markdown={markdown}
              selectedThumbnail={selectedThumbnail}
              setSelectedThumbnail={setSelectedThumbnail}
              uploadedThumbnail={uploadedThumbnail}
              setUploadedThumbnail={setUploadedThumbnail}
            />
          </Box>
        )}

        {activeSettingsTab === "beneficiaries" && (
          <Box
            p={4}
            bg="panel"
            border="1px solid"
            borderColor="border"
          >
            <BeneficiariesInput
              beneficiaries={beneficiaries}
              setBeneficiaries={(newBeneficiaries) => {
                setBeneficiaries(newBeneficiaries);
              }}
              isSubmitting={isSubmitting}
            />
          </Box>
        )}
      </Box>

      {showThumbnailWarning && !selectedThumbnail && (
        <Alert
          status="warning"
          mb={3}
          maxWidth="1200px"
          mx="auto"
          width="100%"
          bg="rgba(255, 193, 7, 0.1)"
          border="1px solid"
          borderColor="warning"
          color="text"
        >
          <AlertIcon color="warning" />
          <Box flex="1">
            <Text fontWeight="bold" mb={1}>{t('compose.thumbnailRequired')}</Text>
            <Text fontSize="sm">{t('compose.selectThumbnailWarning')}</Text>
          </Box>
          <Button
            size="sm"
            variant="ghost"
            color="warning"
            onClick={() => {
              setShowThumbnailWarning(false);
              setActiveSettingsTab("thumbnail");
            }}
          >
            {t('compose.selectThumbnail')}
          </Button>
        </Alert>
      )}

      <Flex
        mt={4}
        justify="space-between"
        align={{ base: "stretch", md: "center" }}
        direction={{ base: "column", md: "row" }}
        gap={3}
        maxWidth="1200px"
        mx="auto"
        width="100%"
      >
        <VStack align={{ base: "stretch", md: "start" }} spacing={3}>
          <Text fontSize="sm" color="dim">
            {t("createWorkspace.savedStatus")}:{" "}
            {lastDraftSavedAt
              ? new Intl.DateTimeFormat(undefined, {
                  month: "short",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                }).format(new Date(lastDraftSavedAt))
              : t("createWorkspace.notSavedYet")}
          </Text>
          <Flex direction={{ base: "column", md: "row" }} gap={3} width="100%">
          <Button
            size="md"
            leftIcon={<FaSave />}
            variant="outline"
            borderColor="primary"
            color="primary"
            borderRadius="none"
            onClick={() => saveCurrentDraft(true)}
            isDisabled={!hasDraftContent}
            width={{ base: "100%", md: "auto" }}
          >
            {t("createWorkspace.saveDraft")}
          </Button>
          <Button
            size="md"
            leftIcon={<FaFileAlt />}
            variant="outline"
            borderColor="primary"
            color="primary"
            borderRadius="none"
            onClick={handleSaveTemplate}
            isDisabled={!title.trim() && !markdown.trim()}
            width={{ base: "100%", md: "auto" }}
          >
            {t("createWorkspace.saveTemplate")}
          </Button>
          </Flex>
        </VStack>
        <VStack align={{ base: "stretch", md: "end" }} spacing={3}>
          <HStack justify={{ base: "flex-start", md: "flex-end" }} spacing={3}>
            <Switch
              id="schedule-toggle"
              isChecked={schedulingEnabled}
              size="sm"
              onChange={(e) => {
                setSchedulingEnabled(e.target.checked);
                if (!e.target.checked) {
                  setScheduledAt("");
                  setScheduleError(null);
                  setScheduleNeedsAuthority(false);
                }
              }}
            />
            <Text
              as="label"
              htmlFor="schedule-toggle"
              fontSize="sm"
              color="dim"
              cursor="pointer"
              userSelect="none"
            >
              {t("compose.scheduleForLater")}
            </Text>
          </HStack>

          {schedulingEnabled && (
            <VStack align={{ base: "stretch", md: "end" }} spacing={2}>
              <Input
                type="datetime-local"
                value={scheduledAt}
                onChange={(e) => {
                  setScheduledAt(e.target.value);
                  setScheduleError(null);
                  setScheduleNeedsAuthority(false);
                }}
                min={(() => {
                  const d = new Date(Date.now() + 60_000);
                  const off = d.getTimezoneOffset() * 60_000;
                  return new Date(d.getTime() - off).toISOString().slice(0, 16);
                })()}
                size="sm"
                border="1px solid"
                borderColor={scheduleError ? "error" : "inputBorder"}
                color="inputText"
                bg="inputBg"
                borderRadius="none"
                _hover={{ borderColor: "primary" }}
                _focus={{
                  borderColor: "primary",
                  boxShadow: "0 0 0 1px var(--chakra-colors-primary)",
                }}
                maxWidth={{ base: "100%", md: "240px" }}
                aria-label={t("compose.scheduleDateTimeLabel")}
              />
              {scheduleError && (
                <Text fontSize="xs" color="error">
                  {scheduleError}
                </Text>
              )}
              {scheduleNeedsAuthority && (
                <Text fontSize="xs" color="warning" maxWidth={{ base: "100%", md: "240px" }}>
                  {t("compose.scheduleAuthorityNeeded")}{" "}
                  <Link href="/settings/hive" color="primary" textDecoration="underline">
                    {t("compose.scheduleAuthoritySettingsLink")}
                  </Link>
                </Text>
              )}
            </VStack>
          )}

          <Tooltip
            label={
              schedulingEnabled && !scheduledAt
                ? t("compose.selectDateTime")
                : !selectedThumbnail
                ? t("compose.selectThumbnailFirst")
                : !title.trim()
                ? t("compose.addTitleFirst")
                : ""
            }
            isDisabled={
              !!selectedThumbnail &&
              !!title.trim() &&
              !isSubmitting &&
              !isScheduling &&
              (!schedulingEnabled || !!scheduledAt)
            }
            hasArrow
            bg="error"
            color="white"
            placement="top"
          >
            <Button
              size="md"
              bg="primary"
              color="background"
              fontWeight="bold"
              borderRadius="none"
              onClick={() => {
                if (!selectedThumbnail) {
                  setShowThumbnailWarning(true);
                  return;
                }
                if (schedulingEnabled) {
                  handleScheduleSubmit();
                } else {
                  handleSubmit();
                }
              }}
              isLoading={isSubmitting || isScheduling}
              loadingText={
                schedulingEnabled
                  ? t("compose.scheduling")
                  : t("compose.publishing")
              }
              isDisabled={
                isSubmitting ||
                isScheduling ||
                !title.trim() ||
                !selectedThumbnail ||
                (schedulingEnabled && !scheduledAt)
              }
              px={10}
              h="44px"
              width={{ base: "100%", md: "auto" }}
              _hover={{ bg: "accent" }}
            >
              {schedulingEnabled ? t("compose.schedulePost") : t("compose.publish")}
            </Button>
          </Tooltip>
        </VStack>
      </Flex>
      <SkateDialogComponent />
    </Flex>
    </ErrorBoundaryWithReport>
  );
}

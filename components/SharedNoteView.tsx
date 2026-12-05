"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { SignInButton } from "@clerk/nextjs";
import { convexQuery, useConvexMutation } from "@convex-dev/react-query";
import { useQuery } from "@tanstack/react-query";
import { Content, Editor, EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Link from "@tiptap/extension-link";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import { CustomCodeBlockLowlight } from "./editor/CodeBlockExtension";
import { CustomImage } from "./editor/ImageExtension";
import { FileAttachment } from "./editor/FileAttachmentExtension";
import { MediaUploadNode } from "./editor/MediaUploadExtension";
import { MediaUploadExtension } from "@/lib/editor/mediaDropPaste";
import {
  getMediaErrorMessage,
  type MediaUploadError,
} from "@/lib/editor/mediaUpload";
import { ConvexError } from "convex/values";
import { Eye, Pencil } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useDebouncedCallback } from "use-debounce";

import CommentsButton from "@/components/CommentsButton";
import CommentsPanel from "@/components/CommentsPanel";
import SharedHeader from "@/components/SharedHeader";
import SharedUnavailable from "@/components/SharedUnavailable";
import SyncStatus from "@/components/SyncStatus";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";

type SaveStatus = "idle" | "unsaved" | "saving" | "success" | "error";

interface SharedNoteData {
  title: string;
  content: string;
  role: "view" | "edit";
  canEdit: boolean;
  isAuthenticated: boolean;
}

function safeParse(raw: string): Content {
  try {
    if (!raw || raw.trim() === "") return "";
    return JSON.parse(raw) as Content;
  } catch {
    return "";
  }
}

export default function SharedNoteView({ token }: Readonly<{ token: string }>) {
  const t = useTranslations("SharedNote");
  const { data, isPending } = useQuery(
    convexQuery(api.shareLinks.getSharedNote, { token }),
  );

  if (isPending) {
    return (
      <>
        <SharedHeader
          badgeLabel={t("badgeView")}
          badgeIcon={<Eye className="size-4" />}
        />
        <main className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
          <Skeleton className="h-8 w-2/3" />
          <div className="mt-6 flex flex-col gap-3">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
          </div>
        </main>
      </>
    );
  }

  if (data === null || data === undefined) {
    return <SharedUnavailable />;
  }

  return <SharedNoteBody data={data} token={token} />;
}

function SharedNoteBody({
  data,
  token,
}: Readonly<{ data: SharedNoteData; token: string }>) {
  const t = useTranslations("SharedNote");
  const tEditor = useTranslations("Editor");
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [revoked, setRevoked] = useState(false);
  const [href, setHref] = useState("");
  const [isCommentsOpen, setIsCommentsOpen] = useState(false);
  const commentsTarget = useMemo(
    () => ({ kind: "link" as const, token }),
    [token],
  );

  const editable = data.canEdit && !revoked;

  const handleMediaError = (error: MediaUploadError) => {
    const msg = getMediaErrorMessage(error, (code, values) =>
      values
        ? tEditor(`media.errors.${code}`, values)
        : tEditor(`media.errors.${code}`),
    );
    if (msg) toast.error(msg);
  };

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        codeBlock: false,
      }),
      CustomCodeBlockLowlight,
      Link,
      CustomImage.configure({ shareToken: token }),
      FileAttachment.configure({ shareToken: token }),
      MediaUploadNode.configure({
        getShareToken: () => token,
        onError: handleMediaError,
      }),
      MediaUploadExtension.configure({
        getShareToken: () => token,
        uploadingLabel: filename => tEditor("media.uploading", { filename }),
        onError: handleMediaError,
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
    ],
    content: safeParse(data.content),
    editable,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: "flex-1 overflow-y-auto border rounded-md p-4",
      },
    },
  });

  const saveMutation = useConvexMutation(
    api.shareLinks.updateSharedNoteContent,
  );

  const isMountedRef = useRef(true);
  const saveStatusRef = useRef(saveStatus);
  saveStatusRef.current = saveStatus;

  const saveContent = async (json: Content) => {
    if (isMountedRef.current) setSaveStatus("saving");
    try {
      await saveMutation({ token, content: JSON.stringify(json) });
      if (isMountedRef.current) setSaveStatus("success");
    } catch (err) {
      if (
        err instanceof ConvexError &&
        (err.data === "LINK_INVALID" || err.data === "UNAUTHENTICATED")
      ) {
        if (isMountedRef.current) setRevoked(true);
      } else if (isMountedRef.current) setSaveStatus("error");
    }
  };

  const debouncedSave = useDebouncedCallback(saveContent, 1000);
  const debouncedSaveRef = useRef(debouncedSave);
  debouncedSaveRef.current = debouncedSave;

  // Handle unmount (navigating away): flush pending debounced save
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      void debouncedSaveRef.current.flush();
    };
  }, []);

  // Handle browser close / reload / visibility change (minimize or background tab)
  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (saveStatusRef.current === "unsaved") {
        void debouncedSaveRef.current.flush();
        event.preventDefault();
        event.returnValue = "";
      }
    };

    const handleVisibilityChange = () => {
      if (
        document.visibilityState === "hidden" &&
        saveStatusRef.current === "unsaved"
      ) {
        void debouncedSaveRef.current.flush();
      }
    };

    const handlePageHide = () => {
      if (saveStatusRef.current === "unsaved") {
        void debouncedSaveRef.current.flush();
      }
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", handlePageHide);

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handlePageHide);
    };
  }, []);

  useEffect(() => {
    setHref(window.location.href);
  }, []);

  useEffect(() => {
    document.title = data.title || t("pageTitle");
  }, [data.title, t]);

  // Editable flips live after sign-in (D-09) or on revoke.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    if (editor.isEditable !== editable) editor.setEditable(editable);
  }, [editor, editable]);

  // Apply remote content without clobbering local typing or echoing own saves.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    if (editable && (saveStatus === "unsaved" || saveStatus === "saving")) {
      return;
    }
    const incoming = safeParse(data.content);
    const incomingJSON =
      typeof incoming === "string" ? incoming : JSON.stringify(incoming);
    if (JSON.stringify(editor.getJSON()) === incomingJSON) return;
    editor.commands.setContent(incoming, { emitUpdate: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, data.content]);

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const updateListener = ({ editor }: { editor: Editor }) => {
      if (!editor.isEditable) return;
      setSaveStatus("unsaved");
      void debouncedSave(editor.getJSON());
    };
    editor.on("update", updateListener);
    return () => {
      editor.off("update", updateListener);
    };
  }, [editor, debouncedSave]);

  useEffect(() => {
    if (saveStatus !== "success") return;
    const id = setTimeout(() => {
      setSaveStatus(s => (s === "success" ? "idle" : s));
    }, 2000);
    return () => clearTimeout(id);
  }, [saveStatus]);

  if (revoked) {
    return <SharedUnavailable message={t("revokedEditError")} />;
  }

  const retrySave =
    editable && editor
      ? () => {
          void saveContent(editor.getJSON());
        }
      : undefined;

  return (
    <>
      <SharedHeader
        badgeLabel={data.role === "edit" ? t("badgeEdit") : t("badgeView")}
        badgeIcon={
          data.role === "edit" ? (
            <Pencil className="size-4" />
          ) : (
            <Eye className="size-4" />
          )
        }
        status={<SyncStatus status={saveStatus} onRetry={retrySave} />}
        actions={
          <CommentsButton
            target={commentsTarget}
            isOpen={isCommentsOpen}
            onClick={() => setIsCommentsOpen(o => !o)}
          />
        }
      />
      {data.role === "edit" && !data.isAuthenticated && (
        <div className="sticky top-0 z-10 border-b bg-muted">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-6">
            <p className="text-sm">{t("signInBanner")}</p>
            {href && (
              <SignInButton mode="modal" forceRedirectUrl={href}>
                <Button size="sm">{t("signInCta")}</Button>
              </SignInButton>
            )}
          </div>
        </div>
      )}
      <main className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
        <h1 className="text-[32px] font-semibold leading-tight">
          {data.title || t("untitled")}
        </h1>
        <div className="mt-6">
          <EditorContent editor={editor} />
        </div>
      </main>
      <CommentsPanel
        target={commentsTarget}
        open={isCommentsOpen}
        onOpenChange={setIsCommentsOpen}
      />
    </>
  );
}

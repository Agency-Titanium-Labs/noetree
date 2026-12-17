import React, { useRef, useEffect } from "react";
import { Card } from "./ui/card";
import { useTranslations } from "next-intl";

interface NewNoteCardProps {
  onSave: (title: string) => void;
  onCancel: () => void;
}

export function NewNoteCard({ onSave, onCancel }: NewNoteCardProps) {
  const t = useTranslations("NoteCard");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const submittedRef = useRef(false);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    const focusAndSize = () => {
      el.focus();
      el.style.height = "auto";
      el.style.height = el.scrollHeight + "px";
    };
    focusAndSize();
    let frame = 0;
    if (document.activeElement !== el) {
      frame = requestAnimationFrame(focusAndSize);
    }
    return () => {
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter") {
      e.preventDefault(); // prevent newline before saving
      e.stopPropagation();
      submittedRef.current = true;
      onSave(e.currentTarget.value);
    }
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      submittedRef.current = true;
      onCancel();
    }
  };

  const handleBlur = () => {
    if (submittedRef.current) return;
    onCancel();
  };

  return (
    <Card className="nodrag nopan nowheel border-border shadow-md min-w-[120px] max-w-[240px] p-3 bg-background border-dashed border-2">
      <textarea
        ref={inputRef}
        placeholder={t("newNotePlaceholder")}
        rows={1}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
        onChange={e => {
          e.target.style.height = "auto";
          e.target.style.height = e.target.scrollHeight + "px";
        }}
        className="nodrag nopan nowheel w-full resize-none overflow-hidden bg-transparent text-sm font-semibold text-center border-none outline-none p-0 focus:ring-0 focus:outline-none leading-initial placeholder:text-muted-foreground"
        style={{ fieldSizing: "content" } as React.CSSProperties}
      />
    </Card>
  );
}

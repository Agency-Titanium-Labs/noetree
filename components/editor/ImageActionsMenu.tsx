"use client";

import type { Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import {
  AlignCenterVertical,
  AlignEndVertical,
  AlignStartVertical,
  StretchHorizontal,
  type LucideIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

type ImageAlign = "left" | "center" | "right" | "full";

const ALIGN_OPTIONS: ReadonlyArray<{
  value: ImageAlign;
  labelKey: "alignLeft" | "alignCenter" | "alignRight" | "alignFull";
  Icon: LucideIcon;
}> = [
  { value: "left", labelKey: "alignLeft", Icon: AlignStartVertical },
  { value: "center", labelKey: "alignCenter", Icon: AlignCenterVertical },
  { value: "right", labelKey: "alignRight", Icon: AlignEndVertical },
  { value: "full", labelKey: "alignFull", Icon: StretchHorizontal },
];

export function isImageNodeSelected(editor: Editor | null): boolean {
  if (!editor) return false;
  const { selection } = editor.state;
  return (
    selection instanceof NodeSelection && selection.node.type.name === "image"
  );
}

interface ImageActionsMenuProps {
  editor: Editor;
  variant: "bubble" | "toolbar";
}

export default function ImageActionsMenu({
  editor,
  variant,
}: Readonly<ImageActionsMenuProps>) {
  const t = useTranslations("Editor.media");
  const attrs = editor.getAttributes("image") as { align?: string };
  const rawAlign = attrs.align;
  const align: ImageAlign =
    rawAlign === "center" || rawAlign === "right" || rawAlign === "full"
      ? rawAlign
      : "left";

  const preventBlur = (e: React.SyntheticEvent) => e.preventDefault();

  const setAlign = (nextAlign: ImageAlign) => {
    editor
      .chain()
      .focus()
      .updateAttributes("image", { align: nextAlign })
      .run();
  };

  if (variant === "toolbar") {
    return (
      <ButtonGroup>
        {ALIGN_OPTIONS.map(({ value, labelKey, Icon }) => {
          const label = t(labelKey);
          const isActive = align === value;
          return (
            <Tooltip key={value}>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="icon-sm"
                  variant={isActive ? "secondary" : "ghost"}
                  aria-label={label}
                  aria-pressed={isActive}
                  onPointerDown={preventBlur}
                  onMouseDown={preventBlur}
                  onClick={() => setAlign(value)}
                >
                  <Icon />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">{label}</TooltipContent>
            </Tooltip>
          );
        })}
      </ButtonGroup>
    );
  }

  return (
    <ToggleGroup type="single" size="sm" value={align}>
      {ALIGN_OPTIONS.map(({ value, labelKey, Icon }) => {
        const label = t(labelKey);
        return (
          <ToggleGroupItem
            key={value}
            value={value}
            aria-label={label}
            onPointerDown={preventBlur}
            onMouseDown={preventBlur}
            onClick={() => setAlign(value)}
          >
            <Icon />
          </ToggleGroupItem>
        );
      })}
    </ToggleGroup>
  );
}

"use client";

import type React from "react";
import { Panel, useReactFlow, useViewportStore } from "@xyflow/react";
import {
  ArrowDownUp,
  ArrowLeftRight,
  Crosshair,
  Map as MapIcon,
  Maximize,
  Minus,
  Plus,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Toggle } from "@/components/ui/toggle";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  TREE_MAX_ZOOM,
  TREE_MIN_ZOOM,
  type TreeOrientation,
} from "@/lib/treeLayout";

const FIT_VIEW_OPTIONS = {
  padding: 0.2,
  maxZoom: 1,
  duration: 300,
};

function ControlTooltip({
  label,
  children,
}: Readonly<{ label: string; children: React.ReactElement }>) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  );
}

interface TreeControlsProps {
  orientation: TreeOrientation;
  showMinimap: boolean;
  hasSelectedNote: boolean;
  onRecenter: () => void;
  onToggleOrientation: () => void;
  onToggleMinimap: () => void;
}

/**
 * Floating shadcn toolbar rendered inside a React Flow Panel for tree navigation and layout controls.
 */
export function TreeControls({
  orientation,
  showMinimap,
  hasSelectedNote,
  onRecenter,
  onToggleOrientation,
  onToggleMinimap,
}: Readonly<TreeControlsProps>) {
  const t = useTranslations("NotesTree");
  const { zoomIn, zoomOut, fitView } = useReactFlow();
  const isMinZoom = useViewportStore(s => s.transform[2] <= TREE_MIN_ZOOM);
  const isMaxZoom = useViewportStore(s => s.transform[2] >= TREE_MAX_ZOOM);

  return (
    <Panel position="bottom-left">
      <TooltipProvider delayDuration={300}>
        <div
          role="toolbar"
          className="flex items-center gap-1 rounded-full border border-border/60 bg-background/85 p-1 shadow-lg backdrop-blur-md"
        >
          <ControlTooltip label={t("zoomIn")}>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="rounded-full"
              disabled={isMaxZoom}
              aria-label={t("zoomIn")}
              onClick={() => void zoomIn({ duration: 200 })}
            >
              <Plus />
            </Button>
          </ControlTooltip>
          <ControlTooltip label={t("zoomOut")}>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="rounded-full"
              disabled={isMinZoom}
              aria-label={t("zoomOut")}
              onClick={() => void zoomOut({ duration: 200 })}
            >
              <Minus />
            </Button>
          </ControlTooltip>
          <ControlTooltip label={t("fitView")}>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="rounded-full"
              aria-label={t("fitView")}
              onClick={() => void fitView(FIT_VIEW_OPTIONS)}
            >
              <Maximize />
            </Button>
          </ControlTooltip>
          <Separator orientation="vertical" className="mx-0.5 h-5" />
          {hasSelectedNote && (
            <ControlTooltip label={t("recenter")}>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="rounded-full"
                aria-label={t("recenter")}
                onClick={onRecenter}
              >
                <Crosshair />
              </Button>
            </ControlTooltip>
          )}
          <ControlTooltip
            label={
              orientation === "TB"
                ? t("orientationHorizontal")
                : t("orientationVertical")
            }
          >
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="rounded-full"
              aria-label={t("toggleOrientation")}
              onClick={onToggleOrientation}
            >
              {orientation === "TB" ? <ArrowLeftRight /> : <ArrowDownUp />}
            </Button>
          </ControlTooltip>
          <ControlTooltip label={t("toggleMinimap")}>
            <Toggle
              size="sm"
              pressed={showMinimap}
              onPressedChange={onToggleMinimap}
              aria-label={t("toggleMinimap")}
              className="size-8 rounded-full px-0"
            >
              <MapIcon />
            </Toggle>
          </ControlTooltip>
        </div>
      </TooltipProvider>
    </Panel>
  );
}

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Captions,
  Check,
  ChevronDown,
  ChevronRight,
  FileCode2,
  Film,
  Frame,
  GripVertical,
  Image as ImageIcon,
  Layers,
  Mic,
  Music,
  Palette,
  Play,
  Scissors,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  Type,
  Video,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { getCardPreviewBox } from './CanvasCard';
import type { SceneFormat } from '../types/studio';

export type NodeLibraryPresetKind =
  | 'empty-video'
  | 'generator'
  | 'sequence'
  | 'trim'
  | 'filter'
  | 'style'
  | 'subtitles'
  | 'image-prep'
  | 'splitter'
  | 'ducking'
  | 'premiere-xml'
  | 'text-note'
  | 'group-frame';
export type NodeLibraryCategory =
  | 'favorites'
  | 'all'
  | 'scenes'
  | 'inheritance'
  | 'data-audio'
  | 'layout';
export type NodeLibrarySortMode = 'default' | 'alpha' | 'favorites';

export const NODE_PRESET_DRAG_MIME = 'application/x-crods-node-preset';

interface NodeLibraryPresetItem {
  kind: NodeLibraryPresetKind;
  category: Exclude<NodeLibraryCategory, 'all' | 'favorites'>;
  title: string;
  keywords: string;
  description: string;
}

interface NodeLibraryDrawerProps {
  isOpen: boolean;
  widthPx: number;
  selectedFormat: SceneFormat;
  cameraZoom: number;
  favoritePresets: string[];
  onToggleFavoritePreset: (preset: NodeLibraryPresetKind) => void;
  onClose: () => void;
  onInsertPreset: (preset: NodeLibraryPresetKind) => void;
  onDropPresetAtClient: (preset: NodeLibraryPresetKind, clientX: number, clientY: number) => void;
}

interface DragState {
  preset: NodeLibraryPresetKind;
  startX: number;
  startY: number;
  clientX: number;
  clientY: number;
  isDragging: boolean;
}

interface HoverTooltipState {
  item: NodeLibraryPresetItem;
  top: number;
  left: number;
}

/** Realistic miniature / full-size node silhouette used both inside Library previews and Ghost Drag. */
const NodeVisualBody: React.FC<{
  kind: NodeLibraryPresetKind;
  format: SceneFormat;
  fullSize?: boolean;
}> = ({ kind, format, fullSize = false }) => {
  const { t } = useI18n();
  if (kind === 'empty-video') {
    const box = getCardPreviewBox(format, 'video');
    const width = fullSize ? box.width : 280;
    const height = fullSize ? box.height : format === '9:16' ? 230 : format === '1:1' ? 210 : 168;
    const footerH = 58;
    return (
      <div
        className="relative rounded-[14px] border border-white/[0.11] bg-[#121217] shadow-[0_18px_46px_rgba(0,0,0,0.65)]"
        style={{ width: `${width}px` }}
      >
        {/* Left Input Pins: White Exec, Orange Audio, Purple Image, Yellow Data */}
        <span className="absolute -left-[6px] top-[34%] h-2.5 w-2.5 rounded-full border border-[#0B0B0F] bg-[#F8FAFC]" />
        <span className="absolute -left-[6px] top-[44%] h-2.5 w-2.5 rounded-full border border-[#0B0B0F] bg-[#F97316]" />
        <span className="absolute -left-[6px] top-[54%] h-2.5 w-2.5 rounded-full border border-[#0B0B0F] bg-[#A855F7]" />
        <span className="absolute -left-[6px] top-[64%] h-2.5 w-2.5 rounded-full border border-[#0B0B0F] bg-[#EAB308]" />
        {/* Right Output Pin: White Exec */}
        <span className="absolute -right-[6px] top-[34%] h-2.5 w-2.5 rounded-full border border-[#0B0B0F] bg-[#F8FAFC]" />

        {/* Header */}
        <div className="flex h-[42px] items-center justify-between border-b border-white/[0.06] px-3.5">
          <div className="flex items-baseline gap-2 min-w-0">
            <span className="truncate text-[12px] font-medium text-zinc-100">{t.cards.emptyScene}</span>
            <span className="shrink-0 font-mono text-[10px] text-zinc-500">v1 · {format}</span>
          </div>
        </div>

        {/* Dashed Stage */}
        <div
          className="flex flex-col items-center justify-center bg-[#0C0D12] p-3.5"
          style={{ height: `${height}px` }}
        >
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-white/[0.12] bg-white/[0.015] px-4 text-center">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.09] bg-[#13151C] text-zinc-400">
              <Video className="h-4.5 w-4.5" />
            </div>
            <div className="text-[12.5px] font-medium text-zinc-200">{t.cards.emptyScene}</div>
            <div className="font-mono text-[10.5px] text-zinc-500">
              {t.cards.awaitingGeneration} · {format}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div
          className="flex items-center justify-between gap-2 border-t border-white/[0.06] bg-[#121217] px-3.5"
          style={{ height: `${footerH}px` }}
        >
          <div className="flex items-center gap-2 text-zinc-500">
            <Play className="h-3.5 w-3.5 fill-current text-zinc-400" />
            <div className="h-[3px] w-20 rounded-full bg-white/[0.12]" />
            <span className="font-mono text-[10px]">00:00</span>
          </div>
          <div className="rounded-lg border border-white/[0.09] bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-zinc-200">
            {t.common.select}
          </div>
        </div>
      </div>
    );
  }

  if (kind === 'generator') {
    const box = getCardPreviewBox(format, 'generator');
    return (
      <div
        className="relative rounded-[14px] border border-white/[0.11] bg-[#121217] shadow-[0_18px_46px_rgba(0,0,0,0.65)]"
        style={{ width: `${box.width}px` }}
      >
        <span className="absolute -left-[6px] top-[28%] h-2.5 w-2.5 rounded-sm border border-[#0B0B0F] bg-[#F8FAFC]" />
        <span className="absolute -left-[6px] top-[44%] h-2.5 w-2.5 rounded-full border border-[#0B0B0F] bg-[#F97316]" />
        <span className="absolute -left-[6px] top-[60%] h-2.5 w-2.5 rounded-md border border-[#0B0B0F] bg-[#A855F7]" />
        <span className="absolute -left-[6px] top-[76%] h-2.5 w-2.5 rounded-[3px] border border-[#0B0B0F] bg-[#EAB308]" />
        <span className="absolute -right-[6px] top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-sm border border-[#0B0B0F] bg-[#F8FAFC]" />

        <div className="flex h-[42px] items-center justify-between border-b border-white/[0.06] px-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-blue-400" />
            <span className="truncate text-[12px] font-medium text-zinc-100">
              {t.nodeLibrary.presets.generatorTitle}
            </span>
          </div>
          <span className="font-mono text-[10px] text-blue-300/80">
            {t.nodeLibrary.extraNodes.generatorBadge}
          </span>
        </div>

        <div className="space-y-2.5 bg-[#0D0E13] p-3">
          <div className="flex h-7 items-center justify-between rounded-lg border border-white/10 bg-[#141417] px-2 text-[10.5px] text-zinc-100">
            <span>{t.nodeLibrary.extraNodes.generatorModeVideo}</span>
            <span className="text-zinc-500">▾</span>
          </div>
          <div className="h-7 rounded-lg border border-white/10 bg-[#141417] px-2 py-1.5 text-[10px] text-zinc-500 truncate">
            {t.nodeLibrary.extraNodes.generatorNamePlaceholder}
          </div>
          <div className="flex h-8 items-center justify-center rounded-lg bg-blue-500/85 text-[11px] font-semibold text-white">
            {t.common.select}
          </div>
        </div>
      </div>
    );
  }

  if (kind === 'sequence') {
    const box = getCardPreviewBox(format, 'sequence');
    return (
      <div
        className="relative rounded-[14px] border border-white/[0.11] bg-[#121217] shadow-[0_18px_46px_rgba(0,0,0,0.65)]"
        style={{ width: `${box.width}px` }}
      >
        <span className="absolute -left-[6px] top-[66px] h-2.5 w-2.5 -translate-y-1/2 rounded-sm border border-[#0B0B0F] bg-[#F8FAFC]" />
        <span className="absolute -left-[6px] top-[94px] h-2.5 w-2.5 -translate-y-1/2 rounded-sm border border-[#0B0B0F] bg-[#F8FAFC]" />
        <span className="absolute -left-[6px] top-[122px] h-2.5 w-2.5 -translate-y-1/2 rounded-full border border-[#0B0B0F] bg-[#F97316]" />
        <span className="absolute -right-[6px] top-[66px] h-2.5 w-2.5 -translate-y-1/2 rounded-sm border border-[#0B0B0F] bg-[#F8FAFC]" />

        <div className="flex h-[42px] items-center justify-between border-b border-white/[0.06] px-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <Layers className="h-3.5 w-3.5 shrink-0 text-zinc-200" />
            <span className="truncate text-[12px] font-medium text-zinc-100">
              {t.nodeLibrary.presets.sequenceTitle}
            </span>
          </div>
          <span className="font-mono text-[10px] text-zinc-500">
            {t.nodeLibrary.extraNodes.sequenceBadge}
          </span>
        </div>

        <div className="space-y-2.5 bg-[#0D0E13] p-3">
          <div className="space-y-1">
            <div className="flex h-[24px] items-center justify-between rounded-md border border-white/[0.06] bg-white/[0.02] px-2 text-[10px] font-mono text-zinc-400">
              <span>Then 0</span>
              <span className="text-zinc-200">Scene 1</span>
            </div>
            <div className="flex h-[24px] items-center justify-between rounded-md border border-white/[0.06] bg-white/[0.02] px-2 text-[10px] font-mono text-zinc-400">
              <span>Then 1</span>
              <span className="text-zinc-600">—</span>
            </div>
            <div className="flex h-[24px] items-center justify-between rounded-md border border-orange-500/20 bg-orange-500/[0.05] px-2 text-[10px] font-mono text-orange-300/90">
              <span className="flex items-center gap-1">
                <Music className="h-3 w-3" />
                {t.nodeLibrary.extraNodes.sequenceGlobalAudio}
              </span>
              <span>—</span>
            </div>
          </div>

          <div className="flex h-7 items-center justify-between rounded-md border border-white/[0.1] bg-[#0C0C10] px-2 text-[10.5px] text-zinc-300">
            <span>{t.nodeLibrary.extraNodes.transitionCrossfade}</span>
            <span className="text-zinc-500">▾</span>
          </div>

          <div className="flex h-8 items-center justify-center gap-1.5 rounded-lg bg-zinc-100 text-[11px] font-semibold text-zinc-950">
            <Film className="h-3.5 w-3.5" />
            <span>{t.nodeLibrary.extraNodes.sequenceRenderBtn}</span>
          </div>
        </div>
      </div>
    );
  }

  if (kind === 'style') {
    const box = getCardPreviewBox(format, 'style');
    return (
      <div
        className="relative rounded-[14px] border border-white/[0.11] bg-[#121217] shadow-[0_18px_46px_rgba(0,0,0,0.65)]"
        style={{ width: `${box.width}px` }}
      >
        <span className="absolute -right-[6px] top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-[3px] border border-[#0B0B0F] bg-[#EAB308]" />

        <div className="flex h-[42px] items-center justify-between border-b border-white/[0.06] px-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <Palette className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span className="truncate text-[12px] font-medium text-zinc-100">
              {t.nodeLibrary.presets.styleTitle}
            </span>
          </div>
          <span className="font-mono text-[10px] text-amber-300/80">
            {t.nodeLibrary.extraNodes.styleBadge}
          </span>
        </div>

        <div className="space-y-2.5 bg-[#0D0E13] p-3">
          <div className="flex h-5 overflow-hidden rounded-md border border-white/[0.1]">
            <div className="flex-1 bg-[#EAEAE6]" />
            <div className="flex-1 bg-[#1D39C4]" />
            <div className="flex-1 bg-[#0B0B0D]" />
          </div>
          <div className="space-y-1 text-[10px] font-mono text-zinc-300">
            <div className="flex items-center justify-between">
              <span className="text-zinc-500">{t.nodeLibrary.extraNodes.styleBg}</span>
              <span>#EAEAE6</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-zinc-500">{t.nodeLibrary.extraNodes.styleAccent}</span>
              <span>#1D39C4</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-zinc-500">{t.nodeLibrary.extraNodes.styleText}</span>
              <span>#0B0B0D</span>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-1.5 text-[10px] text-zinc-300">
            <div className="rounded border border-white/[0.08] bg-[#0C0C10] px-2 py-1 truncate">
              {t.nodeLibrary.extraNodes.styleFontInter}
            </div>
            <div className="rounded border border-white/[0.08] bg-[#0C0C10] px-2 py-1 truncate">
              {t.nodeLibrary.extraNodes.styleTempoDynamic}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (kind === 'splitter') {
    const box = getCardPreviewBox(format, 'splitter');
    return (
      <div
        className="relative rounded-[14px] border border-white/[0.11] bg-[#121217] shadow-[0_18px_46px_rgba(0,0,0,0.65)]"
        style={{ width: `${box.width}px` }}
      >
        <span className="absolute -left-[6px] top-[76px] h-2.5 w-2.5 -translate-y-1/2 rounded-[3px] border border-[#0B0B0F] bg-[#EAB308]" />
        <span className="absolute -right-[6px] top-[148px] h-2.5 w-2.5 -translate-y-1/2 rounded-[3px] border border-[#0B0B0F] bg-[#EAB308]" />
        <span className="absolute -right-[6px] top-[178px] h-2.5 w-2.5 -translate-y-1/2 rounded-[3px] border border-[#0B0B0F] bg-[#EAB308]" />

        <div className="flex h-[42px] items-center justify-between border-b border-white/[0.06] px-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <Scissors className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span className="truncate text-[12px] font-medium text-zinc-100">
              {t.nodeLibrary.presets.splitterTitle}
            </span>
          </div>
          <span className="font-mono text-[10px] text-amber-300/80">
            {t.nodeLibrary.extraNodes.splitterBadge}
          </span>
        </div>

        <div className="space-y-2 bg-[#0D0E13] p-3">
          <div className="h-11 rounded-md border border-white/[0.08] bg-[#0C0C10] px-2 py-1.5 text-[10px] text-zinc-500 line-clamp-2">
            {t.nodeLibrary.extraNodes.splitterPlaceholder}
          </div>
          <div className="flex items-center gap-1.5">
            <div className="rounded border border-white/[0.1] bg-[#0C0C10] px-2 py-1 font-mono text-[10px] text-zinc-300">
              8s
            </div>
            <div className="flex flex-1 items-center justify-center gap-1 rounded bg-amber-500/90 py-1 text-[10.5px] font-semibold text-zinc-950">
              <Scissors className="h-3 w-3" />
              <span>{t.nodeLibrary.extraNodes.splitterSplitBtn}</span>
            </div>
          </div>
          <div className="space-y-1">
            <div className="flex h-[24px] items-center justify-between rounded border border-amber-500/20 bg-amber-500/[0.05] px-2 font-mono text-[9.5px] text-amber-200/90">
              <span>Scene 1</span>
              <span>00:00–00:08</span>
            </div>
            <div className="flex h-[24px] items-center justify-between rounded border border-amber-500/20 bg-amber-500/[0.05] px-2 font-mono text-[9.5px] text-amber-200/90">
              <span>Scene 2</span>
              <span>00:08–00:16</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (kind === 'ducking') {
    const box = getCardPreviewBox(format, 'ducking');
    return (
      <div
        className="relative rounded-[14px] border border-white/[0.11] bg-[#121217] shadow-[0_18px_46px_rgba(0,0,0,0.65)]"
        style={{ width: `${box.width}px` }}
      >
        <span className="absolute -left-[6px] top-[66px] h-2.5 w-2.5 -translate-y-1/2 rounded-full border border-[#0B0B0F] bg-[#F97316]" />
        <span className="absolute -left-[6px] top-[94px] h-2.5 w-2.5 -translate-y-1/2 rounded-full border border-[#0B0B0F] bg-[#F97316]" />
        <span className="absolute -right-[6px] top-[80px] h-2.5 w-2.5 -translate-y-1/2 rounded-full border border-[#0B0B0F] bg-[#F97316]" />

        <div className="flex h-[42px] items-center justify-between border-b border-white/[0.06] px-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-orange-400" />
            <span className="truncate text-[12px] font-medium text-zinc-100">
              {t.nodeLibrary.presets.duckingTitle}
            </span>
          </div>
          <span className="font-mono text-[10px] text-orange-300/80">
            {t.nodeLibrary.extraNodes.duckingBadge}
          </span>
        </div>

        <div className="space-y-2.5 bg-[#0D0E13] p-3">
          <div className="space-y-1">
            <div className="flex h-[24px] items-center justify-between gap-2 overflow-hidden rounded border border-orange-500/25 bg-orange-500/[0.06] px-2 text-[10px] text-orange-200">
              <span className="flex shrink-0 items-center gap-1 whitespace-nowrap">
                <Mic className="h-3 w-3 shrink-0" />
                {t.nodeLibrary.extraNodes.duckingVoice}
              </span>
              <span className="flex-1 min-w-0 truncate text-right font-mono text-zinc-400">In 1</span>
            </div>
            <div className="flex h-[24px] items-center justify-between gap-2 overflow-hidden rounded border border-orange-500/15 bg-white/[0.02] px-2 text-[10px] text-orange-200/80">
              <span className="flex shrink-0 items-center gap-1 whitespace-nowrap">
                <Music className="h-3 w-3 shrink-0" />
                {t.nodeLibrary.extraNodes.duckingMusic}
              </span>
              <span className="flex-1 min-w-0 truncate text-right font-mono text-zinc-400">In 2</span>
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px]">
              <span className="text-zinc-400">{t.nodeLibrary.extraNodes.duckingLevel}</span>
              <span className="font-mono text-orange-300">20%</span>
            </div>
            <div className="h-1.5 rounded-full bg-white/[0.12] overflow-hidden">
              <div className="h-full w-1/4 bg-orange-500 rounded-full" />
            </div>
          </div>

          <div className="flex h-7 items-center justify-center gap-1.5 rounded-md border border-white/[0.1] bg-white/[0.04] text-[10.5px] text-zinc-200">
            <Play className="h-3 w-3 fill-current" />
            <span>{t.nodeLibrary.extraNodes.duckingPreviewPlay}</span>
          </div>
        </div>
      </div>
    );
  }

  if (kind === 'subtitles') {
    const box = getCardPreviewBox(format, 'subtitles');
    return (
      <div
        className="relative rounded-[14px] border border-white/[0.11] bg-[#121217] shadow-[0_18px_46px_rgba(0,0,0,0.65)]"
        style={{ width: `${box.width}px` }}
      >
        <span className="absolute -right-[6px] top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-[3px] border border-[#0B0B0F] bg-[#EAB308]" />
        <div className="flex h-[42px] items-center justify-between border-b border-white/[0.06] px-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <Captions className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span className="truncate text-[12px] font-medium text-zinc-100">
              {t.nodeLibrary.presets.subtitlesTitle}
            </span>
          </div>
          <span className="font-mono text-[10px] text-amber-300/80">
            {t.nodeLibrary.extraNodes.subtitlesBadge}
          </span>
        </div>
        <div className="space-y-2 bg-[#0D0E13] p-3">
          <div className="flex h-6 items-center justify-between rounded-md border border-white/10 bg-[#141417] px-2 text-[10px] text-zinc-200">
            <span className="truncate">{t.nodeLibrary.extraNodes.subtitlesModeKaraoke}</span>
            <span className="text-zinc-500">▾</span>
          </div>
          <div className="flex h-6 items-center justify-between rounded-md border border-white/10 bg-[#141417] px-2 text-[10px] text-zinc-300">
            <span className="truncate">{t.nodeLibrary.extraNodes.subtitlesPosBottom}</span>
            <span className="text-zinc-500">▾</span>
          </div>
          <div className="flex items-center justify-between text-[10px] font-mono text-zinc-300">
            <span className="text-zinc-500">{t.nodeLibrary.extraNodes.subtitlesAccentLabel}</span>
            <span className="flex items-center gap-1">
              <span className="h-3 w-3 rounded border border-white/20 bg-[#FACC15]" />
              #FACC15
            </span>
          </div>
          <div className="flex h-8 items-center justify-center rounded-md border border-white/[0.06] bg-[#09090D] text-[10.5px] font-semibold">
            <span className="text-zinc-400">CRODS </span>
            <span className="text-[#FACC15]">&nbsp;LIVE</span>
          </div>
        </div>
      </div>
    );
  }

  if (kind === 'trim') {
    const box = getCardPreviewBox(format, 'trim');
    return (
      <div
        className="relative rounded-[14px] border border-white/[0.11] bg-[#121217] shadow-[0_18px_46px_rgba(0,0,0,0.65)]"
        style={{ width: `${box.width}px` }}
      >
        <span className="absolute -left-[6px] top-[44%] h-2.5 w-2.5 -translate-y-1/2 rounded-sm border border-[#0B0B0F] bg-[#F8FAFC]" />
        <span className="absolute -left-[6px] top-[62%] h-2.5 w-2.5 -translate-y-1/2 rounded-md border border-[#0B0B0F] bg-[#A855F7]" />
        <span className="absolute -right-[6px] top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-sm border border-[#0B0B0F] bg-[#F8FAFC]" />
        <div className="flex h-[42px] items-center justify-between border-b border-white/[0.06] px-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <Film className="h-3.5 w-3.5 shrink-0 text-zinc-200" />
            <span className="truncate text-[12px] font-medium text-zinc-100">
              {t.nodeLibrary.presets.trimTitle}
            </span>
          </div>
          <span className="font-mono text-[10px] text-zinc-400">
            {t.nodeLibrary.extraNodes.trimBadge}
          </span>
        </div>
        <div className="space-y-2 bg-[#0D0E13] p-3">
          <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
            <div className="rounded-md border border-white/10 bg-[#141417] px-2 py-1 text-zinc-200">
              0s
            </div>
            <div className="rounded-md border border-white/10 bg-[#141417] px-2 py-1 text-zinc-200">
              10s
            </div>
          </div>
          <div className="flex items-center justify-between rounded-md border border-white/10 bg-[#141417] px-2 py-1 text-[10px] text-zinc-200">
            <span>1.0x</span>
            <span className="font-mono text-zinc-500">≈ 10.0s</span>
          </div>
          <div className="h-6 rounded-md border border-white/[0.08] bg-white/[0.02] px-2 py-1 text-[10px] text-zinc-400 truncate">
            {t.nodeLibrary.extraNodes.trimMuteLabel}
          </div>
        </div>
      </div>
    );
  }

  if (kind === 'image-prep') {
    const box = getCardPreviewBox(format, 'image-prep');
    return (
      <div
        className="relative rounded-[14px] border border-white/[0.11] bg-[#121217] shadow-[0_18px_46px_rgba(0,0,0,0.65)]"
        style={{ width: `${box.width}px` }}
      >
        <span className="absolute -left-[6px] top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-md border border-[#0B0B0F] bg-[#A855F7]" />
        <span className="absolute -right-[6px] top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-md border border-[#0B0B0F] bg-[#A855F7]" />
        <div className="flex h-[42px] items-center justify-between border-b border-white/[0.06] px-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <ImageIcon className="h-3.5 w-3.5 shrink-0 text-purple-400" />
            <span className="truncate text-[12px] font-medium text-zinc-100">
              {t.nodeLibrary.presets.imagePrepTitle}
            </span>
          </div>
          <span className="font-mono text-[10px] text-purple-300/80">
            {t.nodeLibrary.extraNodes.imagePrepBadge}
          </span>
        </div>
        <div className="space-y-1.5 bg-[#0D0E13] p-3">
          <div className="flex h-11 items-center justify-center rounded-md border border-white/[0.08] bg-[#08080C] text-[10px] text-purple-300/70">
            <ImageIcon className="h-4 w-4" />
          </div>
          <div className="flex h-5 items-center justify-between rounded border border-purple-500/35 bg-purple-500/15 px-2 text-[9.5px] text-purple-100">
            <span className="truncate">{t.nodeLibrary.extraNodes.imagePrepBw}</span>
            <span className="h-1.5 w-1.5 rounded-full bg-purple-400" />
          </div>
          <div className="flex h-5 items-center justify-between rounded border border-white/[0.06] bg-white/[0.02] px-2 text-[9.5px] text-zinc-400">
            <span className="truncate">{t.nodeLibrary.extraNodes.imagePrepGrain}</span>
            <span className="h-1.5 w-1.5 rounded-full bg-white/15" />
          </div>
          <div className="flex h-5 items-center justify-between rounded border border-white/[0.06] bg-white/[0.02] px-2 text-[9.5px] text-zinc-400">
            <span className="truncate">{t.nodeLibrary.extraNodes.imagePrepVignette}</span>
            <span className="h-1.5 w-1.5 rounded-full bg-white/15" />
          </div>
        </div>
      </div>
    );
  }

  if (kind === 'premiere-xml') {
    const box = getCardPreviewBox(format, 'premiere-xml');
    return (
      <div
        className="relative rounded-[14px] border border-white/[0.11] bg-[#121217] shadow-[0_18px_46px_rgba(0,0,0,0.65)]"
        style={{ width: `${box.width}px` }}
      >
        <span className="absolute -left-[6px] top-[38%] h-2.5 w-2.5 -translate-y-1/2 rounded-sm border border-[#0B0B0F] bg-[#F8FAFC]" />
        <span className="absolute -left-[6px] top-[52%] h-2.5 w-2.5 -translate-y-1/2 rounded-full border border-[#0B0B0F] bg-[#F97316]" />
        <span className="absolute -left-[6px] top-[66%] h-2.5 w-2.5 -translate-y-1/2 rounded-[3px] border border-[#0B0B0F] bg-[#EAB308]" />
        <span className="absolute -right-[6px] top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-[3px] border border-[#0B0B0F] bg-[#EAB308]" />
        <div className="flex h-[42px] items-center justify-between border-b border-white/[0.06] px-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <FileCode2 className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span className="truncate text-[12px] font-medium text-zinc-100">
              {t.nodeLibrary.presets.premiereXmlTitle}
            </span>
          </div>
          <span className="font-mono text-[10px] text-amber-300/80">
            {t.nodeLibrary.extraNodes.xmlBadge}
          </span>
        </div>
        <div className="space-y-2 bg-[#0D0E13] p-3">
          <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px] text-zinc-300">
            <div className="rounded border border-white/10 bg-[#141417] px-2 py-1">-30 dB</div>
            <div className="rounded border border-white/10 bg-[#141417] px-2 py-1">0.5s</div>
          </div>
          <div className="flex h-7 items-center justify-center rounded-lg bg-amber-500/90 text-[10.5px] font-semibold text-zinc-950">
            {t.nodeLibrary.extraNodes.xmlGenerateBtn}
          </div>
          <div className="flex h-7 items-center justify-center rounded-lg bg-blue-500/85 text-[10.5px] font-semibold text-white">
            {t.common.select}
          </div>
        </div>
      </div>
    );
  }

  if (kind === 'text-note') {
    const width = fullSize ? 280 : 256;
    return (
      <div
        className="relative rounded-xl border border-amber-400/30 bg-[#17161B]/95 p-3.5 shadow-[0_18px_46px_rgba(0,0,0,0.65)]"
        style={{ width: `${width}px` }}
      >
        <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-amber-200">
          <Type className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{t.canvas.textBtn}</span>
        </div>
        <div className="space-y-1.5">
          <div className="h-2.5 w-4/5 rounded bg-zinc-200/80" />
          <div className="h-2 w-full rounded bg-zinc-400/40" />
          <div className="h-2 w-3/5 rounded bg-zinc-400/30" />
        </div>
      </div>
    );
  }

  if (kind === 'group-frame') {
    const width = fullSize ? 460 : 280;
    const height = fullSize ? 300 : 176;
    return (
      <div
        className="relative rounded-2xl border border-blue-400/35 bg-blue-500/[0.06] shadow-[0_18px_46px_rgba(0,0,0,0.45)]"
        style={{ width: `${width}px`, height: `${height}px` }}
      >
        <div className="absolute -top-3.5 left-3 inline-flex h-7 items-center gap-1.5 rounded-lg border border-blue-400/40 bg-[#101C36]/95 px-2.5 text-[11px] font-semibold text-blue-200">
          <Frame className="h-3 w-3 shrink-0" />
          <span>{t.canvas.groupBtn}</span>
        </div>
        <div className="flex h-full w-full items-center justify-center rounded-2xl border border-dashed border-blue-400/15">
          <span className="font-mono text-[10px] text-blue-300/60">
            {fullSize ? '460 × 300' : 'Frame Zone'}
          </span>
        </div>
      </div>
    );
  }

  // Filter Node Preview
  const box = getCardPreviewBox(format, 'filter');
  const rows = [
    { label: t.cards.filterCategories.images, color: '#A855F7', enabled: true },
    { label: t.cards.filterCategories.audios, color: '#F97316', enabled: true },
    { label: t.cards.filterCategories.files, color: '#EAB308', enabled: false },
  ];

  return (
    <div
      className="relative rounded-[14px] border border-white/[0.11] bg-[#121217] shadow-[0_18px_46px_rgba(0,0,0,0.65)]"
      style={{ width: `${box.width}px` }}
    >
      {/* Left Input & Right Output: White Exec */}
      <span className="absolute -left-[6px] top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full border border-[#0B0B0F] bg-[#F8FAFC]" />
      <span className="absolute -right-[6px] top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full border border-[#0B0B0F] bg-[#F8FAFC]" />

      {/* Header */}
      <div className="flex h-[42px] items-center justify-between border-b border-white/[0.06] px-3.5">
        <div className="flex items-center gap-2 min-w-0">
          <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-blue-400" />
          <span className="truncate text-[12px] font-medium text-zinc-100">
            {t.cards.filterTitle}
          </span>
        </div>
        <span className="font-mono text-[10px] text-zinc-500">{t.cards.filterBadge}</span>
      </div>

      {/* Body */}
      <div
        className="flex flex-col gap-1.5 bg-[#0D0E13] p-2.5"
        style={{ height: `${fullSize ? box.height : 148}px` }}
      >
        {rows.map((row) => (
          <div
            key={row.label}
            className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#13141B] px-2.5 py-2"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: row.color }}
              />
              <span className="truncate text-[11.5px] font-medium text-zinc-200">
                {row.label}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span
                className={`flex h-4 w-4 items-center justify-center rounded border ${
                  row.enabled
                    ? 'border-blue-400 bg-blue-500 text-white'
                    : 'border-white/[0.2] bg-[#0B0C10] text-transparent'
                }`}
              >
                <Check className="h-2.5 w-2.5" />
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export const NodeLibraryDrawer: React.FC<NodeLibraryDrawerProps> = ({
  isOpen,
  widthPx,
  selectedFormat,
  cameraZoom,
  favoritePresets,
  onToggleFavoritePreset,
  onClose,
  onInsertPreset,
  onDropPresetAtClient,
}) => {
  const { t, lang } = useI18n();
  const isRu = lang === 'ru';
  const asideRef = useRef<HTMLElement>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<NodeLibraryCategory>('all');
  const [sortMode, setSortMode] = useState<NodeLibrarySortMode>('default');
  const [isSortOpen, setIsSortOpen] = useState(false);
  const sortMenuRef = useRef<HTMLDivElement>(null);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [hoverTooltip, setHoverTooltip] = useState<HoverTooltipState | null>(null);

  useEffect(() => {
    if (!isSortOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) {
        setIsSortOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsSortOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isSortOpen]);

  const favoriteSet = useMemo(() => new Set(favoritePresets), [favoritePresets]);
  const dragRef = useRef<DragState | null>(null);
  dragRef.current = dragState;

  const presetItems = useMemo<NodeLibraryPresetItem[]>(
    () => [
      {
        kind: 'text-note',
        category: 'layout',
        title: isRu ? 'Текстовая заметка' : 'Text Note',
        keywords:
          'text note sticker comment label heading annotation заметка текст стикер подпись заголовок',
        description: isRu
          ? 'Свободная текстовая карточка для пояснений, заголовков и заметок на холсте.'
          : 'Resizable text card for headings, annotations, and workflow notes on the canvas.',
      },
      {
        kind: 'group-frame',
        category: 'layout',
        title: isRu ? 'Рамка-группа' : 'Group Frame',
        keywords:
          'group frame zone section container box рамка группа зона контейнер область',
        description: isRu
          ? 'Цветная рамка-зона для организации этапов проекта. Не захватывает чужие ноды при перетаскивании.'
          : 'Color-coded zone frame for organizing project stages without grabbing unrelated nodes.',
      },
      {
        kind: 'empty-video',
        category: 'scenes',
        title: t.nodeLibrary.presets.emptyVideoTitle,
        keywords:
          'empty scene video blank blueprint prompt pin audio image file пустая сцена видео генерация узел холст промпт',
        description: t.nodeLibrary.presets.emptyVideoDesc,
      },
      {
        kind: 'generator',
        category: 'scenes',
        title: t.nodeLibrary.presets.generatorTitle,
        keywords:
          'generator content video image markdown md rule prompt universal генератор контент видео картинка файл правило универсальная',
        description: t.nodeLibrary.presets.generatorDesc,
      },
      {
        kind: 'sequence',
        category: 'scenes',
        title: t.nodeLibrary.presets.sequenceTitle,
        keywords:
          'sequence concat render scenes crossfade whip cut transition mp4 music склейка сцен рендер переход музыка',
        description: t.nodeLibrary.presets.sequenceDesc,
      },
      {
        kind: 'trim',
        category: 'scenes',
        title: t.nodeLibrary.presets.trimTitle,
        keywords:
          'video trim speed cut start end mute ffmpeg clip обрезка скорость звук клип отрезок',
        description: t.nodeLibrary.presets.trimDesc,
      },
      {
        kind: 'filter',
        category: 'inheritance',
        title: t.nodeLibrary.presets.filterTitle,
        keywords:
          'inheritance filter toggle controller exec wire image audio file фильтр наследование контроллер связей провод отключение картинки аудио файлы',
        description: t.nodeLibrary.presets.filterDesc,
      },
      {
        kind: 'style',
        category: 'data-audio',
        title: t.nodeLibrary.presets.styleTitle,
        keywords:
          'style variables colors palette font tempo hex design переменные стиля цвета шрифт темп дизайн',
        description: t.nodeLibrary.presets.styleDesc,
      },
      {
        kind: 'subtitles',
        category: 'data-audio',
        title: t.nodeLibrary.presets.subtitlesTitle,
        keywords:
          'subtitles karaoke captions style tiktok position font size color субтитры караоке стиль титры позиция размер цвет',
        description: t.nodeLibrary.presets.subtitlesDesc,
      },
      {
        kind: 'image-prep',
        category: 'data-audio',
        title: t.nodeLibrary.presets.imagePrepTitle,
        keywords:
          'image prep bw grayscale contrast grain vignette frame css filter обработка фото картинка чб зерно виньетка рамка цветокор',
        description: t.nodeLibrary.presets.imagePrepDesc,
      },
      {
        kind: 'splitter',
        category: 'data-audio',
        title: t.nodeLibrary.presets.splitterTitle,
        keywords:
          'script splitter voiceover chunks duration timecode scene local нарезчик сценария текст диктора части таймкод',
        description: t.nodeLibrary.presets.splitterDesc,
      },
      {
        kind: 'ducking',
        category: 'data-audio',
        title: t.nodeLibrary.presets.duckingTitle,
        keywords:
          'audio ducking sidechain voice music mixer volume приглушение музыки дакинг голос фон звук',
        description: t.nodeLibrary.presets.duckingDesc,
      },
      {
        kind: 'premiere-xml',
        category: 'data-audio',
        title: t.nodeLibrary.presets.premiereXmlTitle,
        keywords:
          'premiere xml rough cut silence detect fcp7 ffmpeg pauses timecode премьер нарезка пауз тишина таймкод xml',
        description: t.nodeLibrary.presets.premiereXmlDesc,
      },
    ],
    [isRu, t]
  );

  const categoryTabs = useMemo<Array<{ id: NodeLibraryCategory; label: string }>>(
    () => [
      { id: 'favorites', label: t.nodeLibrary.tabFavorites },
      { id: 'all', label: t.nodeLibrary.tabAll },
      { id: 'scenes', label: t.nodeLibrary.tabScenes },
      { id: 'inheritance', label: t.nodeLibrary.tabInheritance },
      { id: 'data-audio', label: t.nodeLibrary.tabDataAudio },
      { id: 'layout', label: isRu ? 'Заметки и рамки' : 'Layout & Notes' },
    ],
    [isRu, t]
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = presetItems.filter((item) => {
      if (activeCategory === 'favorites' && !favoriteSet.has(item.kind)) return false;
      if (
        activeCategory !== 'all' &&
        activeCategory !== 'favorites' &&
        item.category !== activeCategory
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
    if (sortMode === 'alpha') {
      return [...list].sort((a, b) => a.title.localeCompare(b.title));
    }
    if (sortMode === 'favorites') {
      return [...list].sort((a, b) => {
        const fa = favoriteSet.has(a.kind) ? 0 : 1;
        const fb = favoriteSet.has(b.kind) ? 0 : 1;
        return fa - fb;
      });
    }
    return list;
  }, [activeCategory, favoriteSet, presetItems, searchQuery, sortMode]);

  // Clear tooltip when closing drawer or starting drag
  useEffect(() => {
    if (!isOpen || dragState?.isDragging) {
      setHoverTooltip(null);
    }
  }, [isOpen, dragState?.isDragging]);

  // Pointer-event Ghost Drag & Drop lifecycle
  useEffect(() => {
    if (!dragState) return;

    const handlePointerMove = (e: PointerEvent) => {
      setDragState((prev) => {
        if (!prev) return null;
        const dist = Math.hypot(e.clientX - prev.startX, e.clientY - prev.startY);
        const nextDragging = prev.isDragging || dist >= 6;
        return {
          ...prev,
          clientX: e.clientX,
          clientY: e.clientY,
          isDragging: nextDragging,
        };
      });
    };

    const handlePointerUp = (e: PointerEvent) => {
      const curr = dragRef.current;
      setDragState(null);
      if (!curr) return;

      if (!curr.isDragging) {
        onInsertPreset(curr.preset);
        return;
      }

      const drawerRect = asideRef.current?.getBoundingClientRect();
      const droppedBackOnDrawer = Boolean(
        drawerRect && e.clientX >= drawerRect.left && e.clientX <= drawerRect.right
      );
      if (!droppedBackOnDrawer) {
        onDropPresetAtClient(curr.preset, e.clientX, e.clientY);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setDragState(null);
      }
    };

    const handlePointerCancel = () => {
      setDragState(null);
    };

    window.addEventListener('pointermove', handlePointerMove, true);
    window.addEventListener('pointerup', handlePointerUp, true);
    window.addEventListener('pointercancel', handlePointerCancel, true);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove, true);
      window.removeEventListener('pointerup', handlePointerUp, true);
      window.removeEventListener('pointercancel', handlePointerCancel, true);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [Boolean(dragState), onDropPresetAtClient, onInsertPreset]);

  const drawerRect = dragState?.isDragging ? asideRef.current?.getBoundingClientRect() : null;
  const isGhostOverDrawer = Boolean(
    dragState?.isDragging &&
      drawerRect &&
      dragState.clientX >= drawerRect.left &&
      dragState.clientX <= drawerRect.right
  );

  return (
    <>
      <aside
        ref={asideRef}
        aria-hidden={!isOpen}
        aria-label={t.nodeLibrary.title}
        onPointerDown={(e) => e.stopPropagation()}
        onContextMenu={(e) => e.preventDefault()}
        style={{
          width: `${widthPx}px`,
          transform: isOpen ? 'translate3d(0, 0, 0)' : 'translate3d(100%, 0, 0)',
          transition: 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1), opacity 240ms ease',
        }}
        className={`absolute right-0 top-0 bottom-0 z-30 flex flex-col border-l border-white/[0.08] bg-[#0B0B0F]/96 text-[#F4F4F5] shadow-[-16px_0_48px_rgba(0,0,0,0.65)] backdrop-blur-xl will-change-transform select-none ${
          isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      >
        {/* Header */}
        <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-white/[0.07] px-3.5">
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.04] text-zinc-300">
              <Layers className="h-3.5 w-3.5" />
            </div>
            <span className="truncate text-xs font-semibold tracking-wide text-zinc-100">
              {t.nodeLibrary.title}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            title={t.nodeLibrary.closeAria}
            aria-label={t.nodeLibrary.closeAria}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Search, Compact Sort Dropdown & Category Chips */}
        <div className="shrink-0 space-y-2.5 border-b border-white/[0.06] px-3.5 py-3">
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1 min-w-0">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.nodeLibrary.searchPlaceholder}
                aria-label={t.nodeLibrary.searchPlaceholder}
                className="h-8 w-full rounded-lg border border-white/[0.08] bg-[#121218] pl-8 pr-7 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-white/[0.2] focus:outline-none select-text"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label={t.nodeLibrary.clearSearchAria}
                  className="absolute right-1.5 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-zinc-500 hover:bg-white/[0.08] hover:text-zinc-200"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <div ref={sortMenuRef} className="relative shrink-0">
              <button
                type="button"
                aria-haspopup="listbox"
                aria-expanded={isSortOpen}
                aria-label={t.nodeLibrary.sortAria}
                title={
                  sortMode === 'alpha'
                    ? t.nodeLibrary.sortAlpha
                    : sortMode === 'favorites'
                      ? t.nodeLibrary.sortFavoritesFirst
                      : t.nodeLibrary.sortDefault
                }
                onClick={() => setIsSortOpen((prev) => !prev)}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/10 bg-[#141417] px-2 text-[11px] font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-[#1A1A20] hover:text-white"
              >
                <ArrowUpDown className="h-3.5 w-3.5 text-zinc-400" />
                <ChevronDown
                  className={`h-3 w-3 text-zinc-500 transition-transform ${
                    isSortOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {isSortOpen && (
                <div
                  role="listbox"
                  aria-label={t.nodeLibrary.sortAria}
                  className="absolute right-0 top-9 z-40 min-w-[168px] rounded-xl border border-white/10 bg-[#141417] p-1 shadow-[0_14px_36px_rgba(0,0,0,0.7)]"
                >
                  {(
                    [
                      { id: 'default', label: t.nodeLibrary.sortDefault },
                      { id: 'alpha', label: t.nodeLibrary.sortAlpha },
                      { id: 'favorites', label: t.nodeLibrary.sortFavoritesFirst },
                    ] as Array<{ id: NodeLibrarySortMode; label: string }>
                  ).map((opt) => {
                    const active = sortMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="option"
                        aria-selected={active}
                        onClick={() => {
                          setSortMode(opt.id);
                          setIsSortOpen(false);
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11px] transition-colors ${
                          active
                            ? 'bg-white/[0.1] font-medium text-white'
                            : 'text-zinc-300 hover:bg-white/[0.05] hover:text-white'
                        }`}
                      >
                        <span className="truncate">{opt.label}</span>
                        {active && <Check className="h-3 w-3 shrink-0 text-zinc-200" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div
            role="tablist"
            aria-label={t.nodeLibrary.categoriesAria}
            className="flex flex-wrap gap-1.5"
          >
            {categoryTabs.map((tab) => {
              const isActive = activeCategory === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveCategory(tab.id)}
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                    isActive
                      ? tab.id === 'favorites'
                        ? 'border-amber-500/40 bg-amber-500/20 text-amber-200'
                        : 'border-white/20 bg-white/[0.12] text-white'
                      : 'border-white/[0.08] bg-[#121218] text-zinc-400 hover:border-white/[0.14] hover:bg-white/[0.05] hover:text-zinc-200'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Presets Live Visual Mini-Previews (2-column compact grid) */}
        <div
          onScroll={() => setHoverTooltip(null)}
          className="flex-1 overflow-y-auto p-3"
        >
          {filteredItems.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/[0.08] bg-[#101015] px-4 py-8 text-center">
              <div className="text-xs font-medium text-zinc-400">
                {activeCategory === 'favorites' && !searchQuery.trim()
                  ? t.nodeLibrary.favoritesEmptyTitle
                  : t.nodeLibrary.emptyTitle}
              </div>
              <div className="mt-1 text-[11px] text-zinc-600">
                {activeCategory === 'favorites' && !searchQuery.trim()
                  ? t.nodeLibrary.favoritesEmptyHint
                  : t.nodeLibrary.emptyHint}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              {filteredItems.map((item, idx) => {
                const showSectionDividers =
                  activeCategory === 'all' && sortMode === 'default' && !searchQuery.trim();
                const showLayoutHeader =
                  showSectionDividers && idx === 0 && item.category === 'layout';
                const showNodesDivider =
                  showSectionDividers &&
                  idx > 0 &&
                  item.category !== 'layout' &&
                  filteredItems[idx - 1]?.category === 'layout';
                const isFav = favoriteSet.has(item.kind);
                const isEmptyVideo = item.kind === 'empty-video';
                const isLayoutPreset = item.kind === 'text-note' || item.kind === 'group-frame';
                const previewNaturalW = isEmptyVideo
                  ? 280
                  : item.kind === 'text-note'
                    ? 256
                    : item.kind === 'group-frame'
                      ? 280
                      : getCardPreviewBox(
                          selectedFormat,
                          item.kind as Exclude<NodeLibraryPresetKind, 'empty-video' | 'text-note' | 'group-frame'>
                        ).width;
                const previewNaturalH = isEmptyVideo
                  ? 42 + (selectedFormat === '9:16' ? 230 : selectedFormat === '1:1' ? 210 : 168) + 58
                  : item.kind === 'text-note'
                    ? 104
                    : item.kind === 'group-frame'
                      ? 176
                      : isLayoutPreset
                        ? 140
                        : item.kind === 'generator'
                          ? 42 + 150
                          : item.kind === 'sequence'
                            ? 42 + 188
                            : item.kind === 'style'
                              ? 42 + 150
                              : item.kind === 'subtitles'
                                ? 42 + 168
                                : item.kind === 'trim'
                                  ? 42 + 148
                                  : item.kind === 'image-prep'
                                    ? 42 + 156
                                    : item.kind === 'premiere-xml'
                                      ? 42 + 148
                                      : item.kind === 'splitter'
                                        ? 42 + 180
                                        : item.kind === 'ducking'
                                          ? 42 + 168
                                          : 42 + 148;
                // Compute compact scale so both width (including protruding pins) and height fit cleanly in 2-col cell.
                const colInnerW = Math.max(108, Math.floor((widthPx - 24 - 10) / 2) - 24);
                const maxStageH = 112;
                const previewScale = Math.min(
                  0.48,
                  colInnerW / (previewNaturalW + 22),
                  (maxStageH - 12) / previewNaturalH
                );
                const scaledHeight = Math.round(previewNaturalH * previewScale);
                const scaledWidth = Math.round(previewNaturalW * previewScale);

                return (
                  <React.Fragment key={item.kind}>
                    {showLayoutHeader && (
                      <div className="col-span-2 px-0.5 pt-0.5 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                        {isRu ? 'Разметка и заметки' : 'Layout & Notes'}
                      </div>
                    )}
                    {showNodesDivider && (
                      <div className="col-span-2 flex items-center gap-2 pt-1.5 pb-0.5">
                        <span className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                          {isRu ? 'Ноды' : 'Nodes'}
                        </span>
                        <div className="h-px flex-1 bg-white/[0.08]" />
                      </div>
                    )}
                    <div
                      role="button"
                      tabIndex={isOpen ? 0 : -1}
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        e.preventDefault();
                        e.stopPropagation();
                        setHoverTooltip(null);
                        setDragState({
                          preset: item.kind,
                          startX: e.clientX,
                          startY: e.clientY,
                          clientX: e.clientX,
                          clientY: e.clientY,
                          isDragging: false,
                        });
                      }}
                      onMouseEnter={(e) => {
                        if (dragState?.isDragging) return;
                        const rect = e.currentTarget.getBoundingClientRect();
                        const drawerLeft = asideRef.current?.getBoundingClientRect().left ?? rect.left;
                        setHoverTooltip({
                          item,
                          top: Math.max(16, Math.min(window.innerHeight - 130, rect.top + 8)),
                          left: Math.max(12, drawerLeft - 248),
                        });
                      }}
                      onMouseLeave={() => {
                        setHoverTooltip((prev) => (prev?.item.kind === item.kind ? null : prev));
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onInsertPreset(item.kind);
                        }
                      }}
                      className="group flex flex-col cursor-grab active:cursor-grabbing rounded-xl border border-white/[0.08] bg-[#121218] p-2 transition-colors duration-150 hover:border-white/[0.18] hover:bg-[#16161F]"
                    >
                      <div className="mb-1.5 flex items-center justify-between gap-1 px-0.5">
                        <span className="truncate text-[11px] font-medium text-zinc-100">
                          {item.title}
                        </span>
                        <div className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleFavoritePreset(item.kind);
                            }}
                            title={
                              isFav
                                ? t.nodeLibrary.removeFavoriteAria
                                : t.nodeLibrary.addFavoriteAria
                            }
                            aria-label={
                              isFav
                                ? t.nodeLibrary.removeFavoriteAria
                                : t.nodeLibrary.addFavoriteAria
                            }
                            className={`inline-flex h-4 w-4 items-center justify-center rounded transition-colors ${
                              isFav
                                ? 'text-amber-400 hover:text-amber-300'
                                : 'text-zinc-600 hover:text-zinc-300'
                            }`}
                          >
                            <Star
                              className={`h-3 w-3 ${isFav ? 'fill-current' : ''}`}
                            />
                          </button>
                          <GripVertical className="h-3 w-3 shrink-0 text-zinc-600 transition-colors group-hover:text-zinc-400" />
                        </div>
                      </div>

                      {/* Scaled Live Miniature Replica of the Real Node (pins unclipped) */}
                      <div
                        className="flex items-center justify-center rounded-lg border border-white/[0.05] bg-[#08080B] px-1.5 py-1.5"
                        style={{ height: `${maxStageH}px` }}
                      >
                        <div
                          className="pointer-events-none relative shrink-0"
                          style={{ width: `${scaledWidth}px`, height: `${scaledHeight}px` }}
                        >
                          <div
                            style={{
                              transform: `scale(${previewScale})`,
                              transformOrigin: 'top left',
                            }}
                          >
                            <NodeVisualBody kind={item.kind} format={selectedFormat} />
                          </div>
                        </div>
                      </div>
                    </div>
                  </React.Fragment>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer Hint */}
        <div className="shrink-0 border-t border-white/[0.06] px-3.5 py-2.5 text-[11px] text-zinc-500">
          {t.nodeLibrary.footerHint}
        </div>
      </aside>

      {/* Non-clipping Fixed Hover Tooltip (placed cleanly to the left of the drawer) */}
      {isOpen && hoverTooltip && !dragState?.isDragging && (
        <div
          role="tooltip"
          style={{
            top: `${hoverTooltip.top}px`,
            left: `${hoverTooltip.left}px`,
          }}
          className="pointer-events-none fixed z-50 w-[236px] rounded-xl border border-white/[0.12] bg-[#12131A]/96 p-3 text-left shadow-[0_18px_42px_rgba(0,0,0,0.75)] backdrop-blur-xl"
        >
          <div className="text-[11.5px] font-semibold text-zinc-100">
            {hoverTooltip.item.title}
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
            {hoverTooltip.item.description}
          </p>
        </div>
      )}

      {/* Pointer-Event Ghost Drag Phantom (exact canvas zoom scale, semi-transparent gray) */}
      {dragState?.isDragging && (
        <div
          aria-hidden="true"
          style={{
            left: 0,
            top: 0,
            transform: `translate3d(${dragState.clientX}px, ${dragState.clientY}px, 0) translate(-50%, -50%)`,
          }}
          className="pointer-events-none fixed z-50 select-none"
        >
          <div
            style={{
              transform: `scale(${cameraZoom})`,
              transformOrigin: 'center center',
              opacity: isGhostOverDrawer ? 0.2 : 0.45,
              filter: 'grayscale(100%)',
              transition: 'opacity 120ms ease',
            }}
          >
            <NodeVisualBody kind={dragState.preset} format={selectedFormat} fullSize />
          </div>
        </div>
      )}
    </>
  );
};

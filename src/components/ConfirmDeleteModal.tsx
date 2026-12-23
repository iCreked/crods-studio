import React, { useEffect, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { AnimatedModal } from './AnimatedModal';
import { useI18n } from '../i18n';
import type { CanvasCard, CanvasTextSticker } from '../types/studio';

interface ConfirmDeleteModalProps {
  card: CanvasCard | null;
  bulkCards?: CanvasCard[];
  bulkStickers?: CanvasTextSticker[];
  bulkConnIds?: string[];
  onCancel: () => void;
  onConfirm: (cardId: string, deleteFromDisk: boolean) => void;
  onConfirmBulk?: (cardIds: string[], stickerIds: string[], deleteFromDisk: boolean) => void;
  onConfirmBreakConnections?: (connIds: string[]) => void;
}

export const ConfirmDeleteModal: React.FC<ConfirmDeleteModalProps> = ({
  card,
  bulkCards = [],
  bulkStickers = [],
  bulkConnIds = [],
  onCancel,
  onConfirm,
  onConfirmBulk,
  onConfirmBreakConnections,
}) => {
  const { t } = useI18n();
  const [deleteFromDisk, setDeleteFromDisk] = useState(false);

  const isBulkConnections = !card && bulkCards.length === 0 && bulkStickers.length === 0 && bulkConnIds.length > 0;
  const isBulk = !card && (bulkCards.length + bulkStickers.length > 0);
  const isOpen = Boolean(card) || isBulk || isBulkConnections;

  const targetCards = card ? [card] : bulkCards;
  const totalCount = card
    ? 1
    : isBulkConnections
      ? bulkConnIds.length
      : bulkCards.length + bulkStickers.length;
  const diskFileCount = targetCards.filter((c) => Boolean(c.diskPath || c.workspaceRelPath)).length;

  useEffect(() => {
    if (isOpen) {
      setDeleteFromDisk(false);
    }
  }, [isOpen, card?.id, totalCount]);

  const previewItems = [
    ...bulkCards.map((c) => ({ id: c.id, label: c.title, kind: c.cardType })),
    ...bulkStickers.map((s) => ({
      id: s.id,
      label: s.text.trim() || t.canvas.stickerHeadingFallback,
      kind: 'text',
    })),
  ];

  const handleConfirm = () => {
    if (card) {
      onConfirm(card.id, deleteFromDisk && diskFileCount > 0);
    } else if (isBulkConnections && onConfirmBreakConnections) {
      onConfirmBreakConnections(bulkConnIds);
    } else if (isBulk && onConfirmBulk) {
      onConfirmBulk(
        bulkCards.map((c) => c.id),
        bulkStickers.map((s) => s.id),
        deleteFromDisk && diskFileCount > 0
      );
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        const target = e.target as HTMLElement | null;
        if (target?.tagName === 'TEXTAREA') return;
        e.preventDefault();
        e.stopPropagation();
        handleConfirm();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  });

  return (
    <AnimatedModal isOpen={isOpen} onClose={onCancel}>
      {isOpen && (
        <div className="mx-auto w-full max-w-[92vw] sm:max-w-md max-h-[88vh] overflow-y-auto rounded-[14px] border border-white/[0.08] bg-[#0D0F14]/98 text-[#F4F4F5] shadow-[0_32px_80px_rgba(0,0,0,0.82)] backdrop-blur-xl">
          <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-3.5">
            <div className="flex items-center gap-2 text-[13px] font-medium text-zinc-100">
              <Trash2 className="h-4 w-4 text-zinc-400" />
              <span>
                {isBulkConnections
                  ? t.deleteModal.breakWiresTitle(totalCount)
                  : isBulk
                    ? t.deleteModal.bulkItemsTitle(totalCount)
                    : t.deleteModal.singleCardTitle}
              </span>
            </div>
            <button
              type="button"
              onClick={onCancel}
              aria-label={t.common.close}
              className="rounded-md p-1 text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="px-5 py-4 space-y-3">
            {isBulkConnections ? (
              <p className="text-xs leading-relaxed text-zinc-400">
                {t.deleteModal.breakWiresDesc(totalCount)}
              </p>
            ) : isBulk ? (
              <>
                <div className="max-h-36 overflow-y-auto rounded-lg border border-white/[0.07] bg-white/[0.02] divide-y divide-white/[0.05]">
                  {previewItems.slice(0, 6).map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs"
                    >
                      <span className="truncate text-zinc-200">{item.label}</span>
                      <span className="shrink-0 font-mono text-[10px] text-zinc-500">
                        {item.kind === 'video'
                          ? t.deleteModal.kindVideo
                          : item.kind === 'audio'
                            ? t.deleteModal.kindAudio
                            : item.kind === 'filter'
                              ? t.deleteModal.kindFilter
                              : item.kind === 'file'
                                ? t.deleteModal.kindFile
                                : t.deleteModal.kindText}
                      </span>
                    </div>
                  ))}
                  {previewItems.length > 6 && (
                    <div className="px-3 py-1.5 font-mono text-[10px] text-zinc-500">
                      {t.deleteModal.moreItems(previewItems.length - 6)}
                    </div>
                  )}
                </div>
                <p className="text-xs leading-relaxed text-zinc-400">
                  {t.deleteModal.bulkItemsDesc}
                </p>
              </>
            ) : (
              card && (
                <>
                  <p className="text-[13px] font-medium text-zinc-100 truncate">«{card.title}»</p>
                  <p className="text-xs leading-relaxed text-zinc-400">
                    {deleteFromDisk
                      ? t.deleteModal.singleDeleteDiskDesc
                      : t.deleteModal.singleKeepDiskDesc}
                  </p>
                </>
              )
            )}

            {diskFileCount > 0 && (
              <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-white/[0.07] bg-white/[0.02] px-3 py-2 text-xs text-zinc-300 transition-colors hover:bg-white/[0.04] select-none">
                <input
                  type="checkbox"
                  checked={deleteFromDisk}
                  onChange={(e) => setDeleteFromDisk(e.target.checked)}
                  className="h-3.5 w-3.5 accent-rose-500 cursor-pointer"
                />
                <span>
                  {t.deleteModal.deleteFromDiskLabel}
                  <span className="ml-1.5 font-mono text-[10.5px] text-zinc-500">
                    ({diskFileCount})
                  </span>
                </span>
              </label>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-white/[0.07] bg-[#0A0C10] px-5 py-3">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg border border-white/[0.09] bg-white/[0.03] px-3.5 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.08] hover:text-zinc-100"
            >
              {t.common.cancel}
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="rounded-lg bg-rose-500/90 px-4 py-1.5 text-xs font-medium text-white transition-colors hover:bg-rose-500"
            >
              {isBulkConnections
                ? t.deleteModal.breakAllBtn
                : isBulk
                  ? t.deleteModal.deleteAllBtn
                  : deleteFromDisk
                    ? t.deleteModal.deleteForeverBtn
                    : t.deleteModal.removeFromCanvasBtn}
            </button>
          </div>
        </div>
      )}
    </AnimatedModal>
  );
};

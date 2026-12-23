import React from 'react';
import { Trash2, X } from 'lucide-react';
import { AnimatedModal } from './AnimatedModal';
import { useI18n } from '../i18n';
import type { ChatSession } from '../types/studio';

interface ConfirmDeleteChatModalProps {
  session: ChatSession | null;
  onCancel: () => void;
  onConfirm: (chatId: string) => void;
}

export const ConfirmDeleteChatModal: React.FC<ConfirmDeleteChatModalProps> = ({
  session,
  onCancel,
  onConfirm,
}) => {
  const { t } = useI18n();
  return (
    <AnimatedModal isOpen={Boolean(session)} onClose={onCancel}>
      {session && (
        <div className="mx-auto w-full max-w-[92vw] sm:max-w-md max-h-[88vh] overflow-y-auto rounded-[14px] border border-white/[0.08] bg-[#0D0F14]/98 text-[#F4F4F5] shadow-[0_32px_80px_rgba(0,0,0,0.82)] backdrop-blur-xl">
          <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-3.5">
            <div className="flex items-center gap-2 text-[13px] font-medium text-zinc-100">
              <Trash2 className="h-4 w-4 text-zinc-400" />
              <span>{t.deleteChatModal.title}</span>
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

          <div className="px-5 py-4 space-y-2">
            <p className="text-[13px] font-medium text-zinc-100 truncate">«{session.title}»</p>
            <p className="text-xs leading-relaxed text-zinc-400">
              {t.deleteChatModal.desc}
            </p>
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
              onClick={() => onConfirm(session.id)}
              className="rounded-lg bg-rose-500/90 px-4 py-1.5 text-xs font-medium text-white transition-colors hover:bg-rose-500"
            >
              {t.deleteChatModal.confirmBtn}
            </button>
          </div>
        </div>
      )}
    </AnimatedModal>
  );
};

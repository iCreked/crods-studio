import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, MessageSquare, Pencil, Trash2 } from 'lucide-react';
import { formatRub } from '../data/presets';
import { useI18n } from '../i18n';
import type { ChatSession } from '../types/studio';

interface ChatSessionDropdownProps {
  sessions: ChatSession[];
  activeChatId: string;
  onSelectChat: (chatId: string) => void;
  onRenameChat: (chatId: string, newTitle: string) => void;
  onRequestDeleteChat: (session: ChatSession) => void;
  className?: string;
  variant?: 'default' | 'ghost';
}

export const ChatSessionDropdown: React.FC<ChatSessionDropdownProps> = ({
  sessions,
  activeChatId,
  onSelectChat,
  onRenameChat,
  onRequestDeleteChat,
  className = '',
  variant = 'default',
}) => {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const [editingChatId, setEditingChatId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');

  const rootRef = useRef<HTMLDivElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);

  const activeSession = sessions.find((s) => s.id === activeChatId) ?? sessions[0];

  useEffect(() => {
    if (open) {
      setMounted(true);
      const raf = requestAnimationFrame(() => setVisible(true));
      return () => cancelAnimationFrame(raf);
    } else {
      setVisible(false);
      setEditingChatId(null);
      const timer = setTimeout(() => setMounted(false), 160);
      return () => clearTimeout(timer);
    }
  }, [open]);

  useEffect(() => {
    if (editingChatId) {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    }
  }, [editingChatId]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingChatId) {
          setEditingChatId(null);
        } else {
          setOpen(false);
        }
      }
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [editingChatId]);

  const commitRename = () => {
    if (!editingChatId) return;
    const trimmed = editingTitle.trim();
    if (trimmed) {
      onRenameChat(editingChatId, trimmed);
    }
    setEditingChatId(null);
  };

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        aria-label={t.chat.selectChatAria}
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={`flex w-full items-center gap-1.5 transition-colors duration-150 focus:outline-none ${
          variant === 'ghost'
            ? 'h-[24px] justify-start rounded-[6px] border-0 bg-transparent px-2 text-[12px] font-medium text-zinc-200 hover:bg-white/[0.06] hover:text-white focus-visible:ring-1 focus-visible:ring-white/[0.16]'
            : 'h-[32px] justify-between rounded-[11px] border border-white/[0.1] bg-[#0D0F14]/90 px-2.5 text-xs font-medium text-zinc-100 backdrop-blur-md hover:border-white/[0.18] hover:bg-[#14171F] focus:border-white/[0.24]'
        }`}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          {variant !== 'ghost' && <MessageSquare className="h-3.5 w-3.5 shrink-0 text-zinc-400" />}
          <span className="truncate">{activeSession?.title || t.chat.newChat}</span>
          {activeSession && variant !== 'ghost' && (
            <span className="shrink-0 font-mono text-[10px] tabular-nums text-zinc-500">
              · {activeSession.messages.length}
            </span>
          )}
        </div>
        <ChevronDown
          className={`shrink-0 transition-transform duration-150 ${
            variant === 'ghost' ? 'h-3 w-3 text-zinc-500' : 'h-3.5 w-3.5 text-zinc-400'
          } ${open ? 'rotate-180 text-zinc-200' : ''}`}
        />
      </button>

      {mounted && (
        <div
          role="listbox"
          style={{
            transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)',
          }}
          className={`absolute left-0 top-full z-50 mt-1.5 max-h-72 w-[280px] min-w-[280px] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-[12px] border border-white/[0.08] bg-[#0D0F14]/96 p-1.5 shadow-[0_20px_50px_rgba(0,0,0,0.75)] backdrop-blur-xl transition-all duration-150 origin-top ${
            visible
              ? 'opacity-100 scale-100 translate-y-0'
              : 'pointer-events-none opacity-0 scale-[0.96] -translate-y-1'
          }`}
        >
          {sessions.map((session) => {
            const isActive = session.id === activeChatId;
            const isEditing = editingChatId === session.id;
            const canDelete = sessions.length > 1 || session.messages.length > 0;

            return (
              <div
                key={session.id}
                role="option"
                aria-selected={isActive}
                onClick={() => {
                  if (isEditing) return;
                  onSelectChat(session.id);
                  setOpen(false);
                }}
                className={`group flex w-full cursor-pointer items-center justify-between gap-2 rounded-[8px] px-2.5 py-2 text-left text-xs transition-colors ${
                  isActive
                    ? 'bg-white/[0.08] text-zinc-100'
                    : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100'
                }`}
              >
                <div className="min-w-0 flex-1">
                  {isEditing ? (
                    <input
                      ref={renameInputRef}
                      type="text"
                      value={editingTitle}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setEditingTitle(e.target.value)}
                      onBlur={commitRename}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter') commitRename();
                        if (e.key === 'Escape') setEditingChatId(null);
                      }}
                      className="w-full rounded border border-white/[0.24] bg-white/[0.04] px-1.5 py-0.5 text-xs text-zinc-100 focus:outline-none"
                    />
                  ) : (
                    <>
                      <div className="flex items-center gap-1.5">
                        {isActive && <Check className="h-3 w-3 shrink-0 text-zinc-200" />}
                        <span className="truncate font-medium">{session.title}</span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 overflow-hidden whitespace-nowrap font-mono text-[10px] tabular-nums text-zinc-500">
                        <span className="shrink-0">{t.chat.msgsCount(session.messages.length)}</span>
                        <span aria-hidden="true" className="shrink-0">·</span>
                        <span className="shrink-0">{formatRub(session.sessionCostRub)}</span>
                        <span aria-hidden="true" className="shrink-0">·</span>
                        <span className="truncate">{session.createdAt}</span>
                      </div>
                    </>
                  )}
                </div>

                {!isEditing && (
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      title={t.chat.renameChat}
                      aria-label={`${t.chat.renameChat} ${session.title}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingChatId(session.id);
                        setEditingTitle(session.title);
                      }}
                      className="rounded-md p-1 text-zinc-500 opacity-70 transition-colors hover:bg-white/[0.08] hover:text-zinc-100 group-hover:opacity-100"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>

                    {canDelete && (
                      <button
                        type="button"
                        title={t.chat.deleteChat}
                        aria-label={`${t.chat.deleteChat} ${session.title}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpen(false);
                          onRequestDeleteChat(session);
                        }}
                        className="rounded-md p-1 text-zinc-500 opacity-70 transition-colors hover:bg-rose-500/15 hover:text-rose-400 group-hover:opacity-100"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

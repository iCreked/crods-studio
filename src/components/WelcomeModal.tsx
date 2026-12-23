import React from 'react';
import { ArrowUpRight, KeyRound, Settings } from 'lucide-react';
import { AnimatedModal } from './AnimatedModal';
import { useI18n } from '../i18n';

export const ROUTERAI_REFERRAL_URL = 'https://routerai.ru/p/66FSDES3';

interface WelcomeModalProps {
  isOpen: boolean;
  onOpenSettings: () => void;
  onDismiss: () => void;
}

export const WelcomeModal: React.FC<WelcomeModalProps> = ({
  isOpen,
  onOpenSettings,
  onDismiss,
}) => {
  const { t } = useI18n();

  return (
    <AnimatedModal isOpen={isOpen} onClose={onDismiss}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="crods-welcome-title"
        className="mx-auto w-full max-w-[92vw] sm:max-w-[460px] max-h-[88vh] overflow-y-auto rounded-[14px] border border-white/[0.09] bg-[#0D0F14]/98 text-[#F4F4F5] shadow-[0_32px_80px_rgba(0,0,0,0.86)] backdrop-blur-xl"
      >
        <div className="px-6 pt-6 pb-5">
          <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.04]">
            <KeyRound className="h-4 w-4 text-zinc-200" />
          </div>

          <h2
            id="crods-welcome-title"
            className="text-[17px] font-semibold tracking-[-0.02em] text-zinc-100"
          >
            {t.welcome.title}
          </h2>

          <p className="mt-2.5 text-[13px] leading-[1.55] text-zinc-400">
            {t.welcome.description}
          </p>

          <div className="mt-6 flex flex-col gap-2.5">
            <a
              href={ROUTERAI_REFERRAL_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-zinc-100 px-4 text-[13px] font-medium text-zinc-950 transition-colors hover:bg-white"
            >
              <span>{t.welcome.primaryCta}</span>
              <ArrowUpRight className="h-4 w-4 shrink-0" />
            </a>

            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-white/[0.12] bg-white/[0.04] px-4 text-[13px] font-medium text-zinc-200 transition-colors hover:border-white/[0.22] hover:bg-white/[0.08] hover:text-white"
            >
              <Settings className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
              <span>{t.welcome.secondaryCta}</span>
            </button>
          </div>
        </div>

        <div className="border-t border-white/[0.07] bg-[#0A0C10] px-6 py-2.5 text-center">
          <button
            type="button"
            onClick={onDismiss}
            className="text-[11.5px] text-zinc-500 transition-colors hover:text-zinc-200"
          >
            {t.welcome.closeBtn}
          </button>
        </div>
      </div>
    </AnimatedModal>
  );
};

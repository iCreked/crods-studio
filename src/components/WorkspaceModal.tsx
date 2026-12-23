import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  FolderOpen,
  Loader2,
  MinusSquare,
  RotateCcw,
  Search,
  Square,
  X,
} from 'lucide-react';
import { AnimatedModal } from './AnimatedModal';
import { useI18n } from '../i18n';
import type { WorkspaceRule } from '../types/studio';

interface WorkspaceModalProps {
  isOpen: boolean;
  folderName: string;
  folderPath: string;
  rules: WorkspaceRule[];
  onClose: () => void;
  onDirectorySelected: (payload: {
    folderName: string;
    folderPath: string;
    rules: WorkspaceRule[];
    dirHandle?: FileSystemDirectoryHandle;
  }) => void;
  onToggleRule: (ruleId: string) => void;
  onBulkSetRules?: (ruleIds: string[], enabled: boolean) => void;
  onClearWorkspace: () => void;
}

const PRIORITY_ROOT_ORDER = ['design.md', 'rules.md', 'claude.md'];
const TOKEN_WARNING_THRESHOLD = 25000;

function normalizeRelPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\/+/, '');
}

function getFileName(p: string): string {
  const norm = normalizeRelPath(p);
  const idx = norm.lastIndexOf('/');
  return idx >= 0 ? norm.slice(idx + 1) : norm;
}

function getDirPath(p: string): string {
  const norm = normalizeRelPath(p);
  const idx = norm.lastIndexOf('/');
  return idx >= 0 ? norm.slice(0, idx) : '';
}

function estimateTokens(chars: number): number {
  if (chars <= 0) return 0;
  return Math.round(chars / 3.5);
}

function formatTokens(tokens: number): string {
  if (tokens >= 1000) {
    const k = tokens / 1000;
    return `~${k >= 10 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, '')}k`;
  }
  return `~${tokens}`;
}

function formatKb(bytes: number, lang: 'en' | 'ru'): string {
  if (bytes < 1024) return `${bytes} ${lang === 'ru' ? 'Б' : 'B'}`;
  const kb = bytes / 1024;
  return `${kb >= 10 ? Math.round(kb) : kb.toFixed(1).replace(/\.0$/, '')} ${lang === 'ru' ? 'КБ' : 'KB'}`;
}

function isReferencePath(p: string): boolean {
  const lower = normalizeRelPath(p).toLowerCase();
  return lower.startsWith('references/') || lower.includes('/references/');
}

function ruleContentFingerprint(rule: WorkspaceRule): string {
  const len = rule.content.length;
  const head = rule.content.slice(0, 120);
  const tail = len > 120 ? rule.content.slice(-80) : '';
  return `${len}:${head}:${tail}`;
}

function isDefaultEnabledRule(relPath: string): boolean {
  const norm = normalizeRelPath(relPath);
  if (norm.includes('/')) return false;
  return norm.toLowerCase() === 'design.md';
}

export const WorkspaceModal: React.FC<WorkspaceModalProps> = ({
  isOpen,
  folderName,
  folderPath,
  rules,
  onClose,
  onDirectorySelected,
  onToggleRule,
  onBulkSetRules,
  onClearWorkspace,
}) => {
  const { lang, t } = useI18n();
  const [serverPathInput, setServerPathInput] = useState(folderPath);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [hideRefsAndDupes, setHideRefsAndDupes] = useState(true);
  const [onlySelected, setOnlySelected] = useState(false);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(() => new Set());
  const dirInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setServerPathInput(folderPath);
      setErrorMsg(null);
    }
  }, [isOpen, folderPath]);

  const setManyRules = (ids: string[], enabled: boolean) => {
    if (ids.length === 0) return;
    if (onBulkSetRules) {
      onBulkSetRules(ids, enabled);
      return;
    }
    const idSet = new Set(ids);
    for (const r of rules) {
      if (idSet.has(r.id) && r.enabled !== enabled) {
        onToggleRule(r.id);
      }
    }
  };

  const readDirectoryHandle = async (handle: FileSystemDirectoryHandle) => {
    const foundRules: WorkspaceRule[] = [];
    const seen = new Set<string>();

    const iterRoot = (handle as unknown as {
      values: () => AsyncIterable<FileSystemHandle>;
    }).values();
    for await (const entry of iterRoot) {
      if (entry.kind === 'file' && /\.(md|txt)$/i.test(entry.name)) {
        const lower = entry.name.toLowerCase();
        if (seen.has(lower)) continue;
        seen.add(lower);
        const fh = entry as FileSystemFileHandle;
        const file = await fh.getFile();
        foundRules.push({
          id: `rule-${entry.name}`,
          name: entry.name,
          path: entry.name,
          content: await file.text(),
          enabled: isDefaultEnabledRule(entry.name),
        });
      }
    }

    const walkSkills = async (dir: FileSystemDirectoryHandle, prefix: string) => {
      const iter = (dir as unknown as {
        values: () => AsyncIterable<FileSystemHandle>;
      }).values();
      for await (const entry of iter) {
        if (entry.kind === 'file' && /\.(md|txt)$/i.test(entry.name)) {
          const fh = entry as FileSystemFileHandle;
          const file = await fh.getFile();
          const rel = `${prefix}/${entry.name}`;
          const lower = rel.toLowerCase();
          if (seen.has(lower)) continue;
          seen.add(lower);
          foundRules.push({
            id: `rule-${rel}`,
            name: entry.name,
            path: rel,
            content: await file.text(),
            enabled: false,
          });
        } else if (entry.kind === 'directory') {
          await walkSkills(entry as FileSystemDirectoryHandle, `${prefix}/${entry.name}`);
        }
      }
    };

    try {
      const skillsDir = await handle.getDirectoryHandle('skills');
      await walkSkills(skillsDir, 'skills');
    } catch {
      // skills/ not present
    }

    return foundRules;
  };

  const handleBrowserPicker = async () => {
    setErrorMsg(null);
    const picker = (
      window as unknown as {
        showDirectoryPicker?: (opts?: { mode?: string }) => Promise<FileSystemDirectoryHandle>;
      }
    ).showDirectoryPicker;

    if (typeof picker === 'function') {
      try {
        setIsLoading(true);
        const dirHandle = await picker({ mode: 'readwrite' });
        const foundRules = await readDirectoryHandle(dirHandle);
        onDirectorySelected({
          folderName: dirHandle.name,
          folderPath: '',
          rules: foundRules,
          dirHandle,
        });
        setIsLoading(false);
        return;
      } catch (err) {
        setIsLoading(false);
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }

    dirInputRef.current?.click();
  };

  const handleWebkitDirChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setIsLoading(true);
    setErrorMsg(null);

    try {
      const firstRel = (files[0] as File & { webkitRelativePath?: string }).webkitRelativePath || '';
      const rootName = firstRel.split('/')[0] || t.workspace.localFolderFallback;
      const foundRules: WorkspaceRule[] = [];
      const seen = new Set<string>();

      for (const f of files) {
        const rel =
          (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
        const withoutRoot = normalizeRelPath(
          rel.includes('/') ? rel.slice(rel.indexOf('/') + 1) : rel
        );

        const isRootMd = !withoutRoot.includes('/') && /\.(md|txt)$/i.test(withoutRoot);
        const isSkillMd =
          withoutRoot.toLowerCase().startsWith('skills/') && /\.(md|txt)$/i.test(withoutRoot);

        if (isRootMd || isSkillMd) {
          const lower = withoutRoot.toLowerCase();
          if (seen.has(lower)) continue;
          seen.add(lower);
          foundRules.push({
            id: `rule-${withoutRoot}`,
            name: getFileName(withoutRoot),
            path: withoutRoot,
            content: await f.text(),
            enabled: isDefaultEnabledRule(withoutRoot),
          });
        }
      }

      onDirectorySelected({
        folderName: rootName,
        folderPath: '',
        rules: foundRules,
      });
    } catch {
      setErrorMsg(t.workspace.readDirError);
    } finally {
      setIsLoading(false);
      e.target.value = '';
    }
  };

  const handleServerScan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!serverPathInput.trim()) return;
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/workspace/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderPath: serverPathInput.trim() }),
      });
      const data = (await res.json()) as {
        folderName?: string;
        resolvedPath?: string;
        rules?: WorkspaceRule[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || t.workspace.scanDirError);
      }
      onDirectorySelected({
        folderName: data.folderName || 'Workspace',
        folderPath: data.resolvedPath || serverPathInput.trim(),
        rules: data.rules || [],
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t.workspace.scanDirError);
    } finally {
      setIsLoading(false);
    }
  };

  // Compute deduplication + references/ filter, keeping root/shortest path copies first.
  const { visibleRules, hiddenCount, rootRules, folderGroups, stats } = useMemo(() => {
    const sorted = [...rules].sort((a, b) => {
      const pa = normalizeRelPath(a.path || a.name);
      const pb = normalizeRelPath(b.path || b.name);
      const aRoot = !pa.includes('/');
      const bRoot = !pb.includes('/');
      if (aRoot !== bRoot) return aRoot ? -1 : 1;
      if (aRoot && bRoot) {
        const ia = PRIORITY_ROOT_ORDER.indexOf(pa.toLowerCase());
        const ib = PRIORITY_ROOT_ORDER.indexOf(pb.toLowerCase());
        if (ia !== -1 || ib !== -1) {
          if (ia === -1) return 1;
          if (ib === -1) return -1;
          return ia - ib;
        }
      }
      if (pa.length !== pb.length) return pa.length - pb.length;
      return pa.localeCompare(pb);
    });

    const seenFingerprints = new Set<string>();
    const q = searchQuery.trim().toLowerCase();
    const visible: WorkspaceRule[] = [];
    let hiddenByNoise = 0;

    for (const rule of sorted) {
      const normPath = normalizeRelPath(rule.path || rule.name);
      const fileName = getFileName(normPath);

      if (hideRefsAndDupes && !rule.enabled) {
        if (isReferencePath(normPath)) {
          hiddenByNoise++;
          continue;
        }
        const fp = ruleContentFingerprint(rule);
        if (seenFingerprints.has(fp)) {
          hiddenByNoise++;
          continue;
        }
        seenFingerprints.add(fp);
      } else if (hideRefsAndDupes) {
        // Still record fingerprint for enabled rules so duplicate copies are hidden
        seenFingerprints.add(ruleContentFingerprint(rule));
      }

      if (onlySelected && !rule.enabled) continue;

      if (q) {
        const matches =
          fileName.toLowerCase().includes(q) || normPath.toLowerCase().includes(q);
        if (!matches) continue;
      }

      visible.push(rule);
    }

    const roots: WorkspaceRule[] = [];
    const groupMap = new Map<string, WorkspaceRule[]>();
    for (const rule of visible) {
      const dir = getDirPath(rule.path || rule.name);
      if (!dir) {
        roots.push(rule);
      } else {
        const list = groupMap.get(dir) ?? [];
        list.push(rule);
        groupMap.set(dir, list);
      }
    }

    const groups = Array.from(groupMap.entries())
      .sort(([da], [db]) => da.localeCompare(db))
      .map(([dir, items]) => ({
        dir,
        items,
        enabledCount: items.filter((r) => r.enabled).length,
      }));

    let enabledChars = 0;
    let enabledCount = 0;
    for (const r of rules) {
      if (r.enabled) {
        enabledCount++;
        enabledChars += r.content.length;
      }
    }
    const enabledBytes = new TextEncoder().encode(
      rules
        .filter((r) => r.enabled)
        .map((r) => r.content)
        .join('')
    ).length;
    const approxTokens = estimateTokens(enabledChars);

    return {
      visibleRules: visible,
      hiddenCount: hiddenByNoise,
      rootRules: roots,
      folderGroups: groups,
      stats: {
        enabledCount,
        totalCount: rules.length,
        enabledBytes,
        approxTokens,
      },
    };
  }, [hideRefsAndDupes, onlySelected, rules, searchQuery]);

  // Auto-expand folders when searching or when there are only a few folders.
  useEffect(() => {
    if (!isOpen) return;
    if (searchQuery.trim() || onlySelected || folderGroups.length <= 3) {
      setExpandedFolders(new Set(folderGroups.map((g) => g.dir)));
    } else {
      setExpandedFolders((prev) => {
        if (prev.size > 0) return prev;
        const next = new Set<string>();
        for (const g of folderGroups) {
          if (g.enabledCount > 0) next.add(g.dir);
        }
        return next;
      });
    }
  }, [folderGroups, isOpen, onlySelected, searchQuery]);

  const toggleFolderAccordion = (dir: string) => {
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(dir)) next.delete(dir);
      else next.add(dir);
      return next;
    });
  };

  const renderRuleRow = (rule: WorkspaceRule, indented = false) => {
    const normPath = normalizeRelPath(rule.path || rule.name);
    const fileName = getFileName(normPath);
    const fileTokens = estimateTokens(rule.content.length);
    const fileBytes = Math.max(1, rule.content.length);

    return (
      <button
        key={rule.id}
        type="button"
        onClick={() => onToggleRule(rule.id)}
        className={`flex w-full items-start justify-between gap-3 px-3 py-2 text-left transition-colors ${
          indented ? 'pl-8' : ''
        } ${
          rule.enabled
            ? 'bg-white/[0.045] text-zinc-100 hover:bg-white/[0.07]'
            : 'text-zinc-300 hover:bg-white/[0.035]'
        }`}
      >
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <div className="mt-0.5 shrink-0">
            {rule.enabled ? (
              <CheckSquare className="h-3.5 w-3.5 text-zinc-100" />
            ) : (
              <Square className="h-3.5 w-3.5 text-zinc-600" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] font-medium leading-snug text-zinc-100 break-words">
              {fileName}
            </div>
            <div className="mt-0.5 font-mono text-[10.5px] leading-tight text-zinc-500 break-all">
              {normPath}
            </div>
          </div>
        </div>
        <div className="mt-0.5 shrink-0 text-right font-mono text-[10.5px] tabular-nums text-zinc-500 whitespace-nowrap">
          <div>{formatKb(fileBytes, lang)}</div>
          <div className="text-[9.5px] text-zinc-600">{formatTokens(fileTokens)}</div>
        </div>
      </button>
    );
  };

  const isOverTokenLimit = stats.approxTokens > TOKEN_WARNING_THRESHOLD;

  return (
    <AnimatedModal isOpen={isOpen} onClose={onClose}>
      <div className="mx-auto flex max-h-[88vh] w-full max-w-[92vw] md:max-w-[760px] flex-col overflow-y-auto rounded-[14px] border border-white/[0.08] bg-[#0D0F14]/98 text-[#F4F4F5] shadow-[0_32px_80px_rgba(0,0,0,0.82)] backdrop-blur-xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-white/[0.07] px-5 py-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <FolderOpen className="h-4 w-4 shrink-0 text-zinc-400" />
            <h2 className="text-[13px] font-medium tracking-[-0.01em] text-zinc-100">
              {t.workspace.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.workspace.closeAria}
            className="rounded-md p-1 text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Folder Picker & Current Path */}
        <div className="shrink-0 border-b border-white/[0.07] px-5 py-3.5 space-y-2.5">
          <input
            ref={dirInputRef}
            type="file"
            webkitdirectory=""
            multiple
            onChange={handleWebkitDirChange}
            className="hidden"
          />
          <form onSubmit={handleServerScan} className="flex items-center gap-2">
            <input
              type="text"
              value={serverPathInput}
              onChange={(e) => setServerPathInput(e.target.value)}
              placeholder={t.workspace.pathPlaceholder}
              className="min-w-0 flex-1 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 font-mono text-[11.5px] text-zinc-100 placeholder:font-sans placeholder:text-zinc-600 transition-colors focus:border-white/[0.24] focus:bg-white/[0.045] focus:outline-none"
            />
            <button
              type="submit"
              disabled={isLoading || !serverPathInput.trim()}
              className="inline-flex h-8 shrink-0 items-center rounded-lg bg-zinc-100 px-3.5 text-xs font-medium text-zinc-950 transition-colors hover:bg-white disabled:opacity-40"
            >
              {t.common.open}
            </button>
            <button
              type="button"
              disabled={isLoading}
              onClick={handleBrowserPicker}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.04] px-3 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/[0.08] disabled:opacity-50"
            >
              {isLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-400" />
              ) : (
                <FolderOpen className="h-3.5 w-3.5 text-zinc-400" />
              )}
              <span className="hidden sm:inline">{t.workspace.browseBtn}</span>
            </button>
          </form>

          {(folderPath || folderName) && (
            <div className="flex items-center justify-between gap-2 text-[11px] min-w-0">
              <div className="flex min-w-0 items-center gap-1.5 text-zinc-400">
                <span className="shrink-0 text-zinc-500">{t.workspace.currentLabel}</span>
                <span
                  className="truncate font-mono text-zinc-300"
                  title={folderPath || folderName}
                >
                  {folderPath || folderName}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setServerPathInput('');
                  onClearWorkspace();
                }}
                className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-200"
                title={t.workspace.resetTooltip}
              >
                <RotateCcw className="h-3 w-3" />
                <span>{t.workspace.resetBtn}</span>
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-lg border border-rose-500/25 bg-rose-500/[0.08] px-3 py-2 text-xs text-rose-200/95">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Filter Bar & Token Summary */}
        <div className="shrink-0 border-b border-white/[0.07] bg-[#0A0C10]/60 px-5 py-2.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-2 font-mono tabular-nums">
              <span className="text-zinc-200">
                {stats.enabledCount} / {stats.totalCount}
              </span>
              <span className="text-zinc-600">·</span>
              <span className="text-zinc-400">{formatKb(stats.enabledBytes, lang)}</span>
              <span className="text-zinc-600">·</span>
              <span className={isOverTokenLimit ? 'text-amber-300 font-medium' : 'text-zinc-400'}>
                {formatTokens(stats.approxTokens)} {t.workspace.tokensSuffix}
              </span>
              {isOverTokenLimit && (
                <span className="inline-flex items-center gap-1 text-[10.5px] font-sans text-amber-300/95">
                  <AlertTriangle className="h-3 w-3 shrink-0" />
                  <span>{t.workspace.overLimitLabel}</span>
                </span>
              )}
            </div>

            {hiddenCount > 0 && (
              <span className="font-mono text-[10.5px] text-zinc-500">
                {t.workspace.hiddenCount(hiddenCount)}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[180px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.workspace.searchPlaceholder}
                className="w-full rounded-lg border border-white/[0.08] bg-white/[0.03] py-1.5 pl-8 pr-7 text-[11.5px] text-zinc-100 placeholder:text-zinc-600 transition-colors focus:border-white/[0.24] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label={t.workspace.clearSearchAria}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                disabled={stats.enabledCount === 0}
                onClick={() =>
                  setManyRules(
                    rules.filter((r) => r.enabled).map((r) => r.id),
                    false
                  )
                }
                className="rounded-md border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.08] hover:text-white disabled:opacity-35"
              >
                {t.workspace.deselectAll}
              </button>
              <button
                type="button"
                disabled={visibleRules.length === 0}
                onClick={() =>
                  setManyRules(
                    visibleRules.map((r) => r.id),
                    true
                  )
                }
                className="rounded-md border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.08] hover:text-white disabled:opacity-35"
              >
                {t.workspace.selectVisible}
              </button>
              <button
                type="button"
                onClick={() => setOnlySelected((prev) => !prev)}
                className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  onlySelected
                    ? 'border-white/[0.22] bg-white/[0.1] text-zinc-100'
                    : 'border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-200'
                }`}
              >
                {t.workspace.selectedOnly}
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setHideRefsAndDupes((prev) => !prev)}
            className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400 transition-colors hover:text-zinc-200"
          >
            {hideRefsAndDupes ? (
              <CheckSquare className="h-3.5 w-3.5 text-zinc-200" />
            ) : (
              <Square className="h-3.5 w-3.5 text-zinc-600" />
            )}
            <span>{t.workspace.hideRefsAndDupes}</span>
          </button>
        </div>

        {/* Rules List */}
        <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-white/[0.05]">
          {rules.length === 0 ? (
            <div className="px-6 py-12 text-center space-y-1.5">
              <p className="text-[13px] font-medium text-zinc-200">{t.workspace.emptyTitle}</p>
              <p className="mx-auto max-w-md text-xs leading-relaxed text-zinc-500">
                {t.workspace.emptyDesc}
              </p>
            </div>
          ) : visibleRules.length === 0 ? (
            <div className="px-6 py-10 text-center text-xs text-zinc-500">
              {t.workspace.noMatches}
            </div>
          ) : (
            <>
              {/* Root priority files pinned at top */}
              {rootRules.length > 0 && (
                <div className="divide-y divide-white/[0.04]">
                  <div className="bg-[#0A0C10]/80 px-3 py-1.5 text-[10.5px] font-medium text-zinc-500">
                    {t.workspace.projectRoot}
                  </div>
                  {rootRules.map((rule) => renderRuleRow(rule, false))}
                </div>
              )}

              {/* Collapsible folder accordions */}
              {folderGroups.map((group) => {
                const isExpanded = expandedFolders.has(group.dir);
                const allSelected =
                  group.items.length > 0 && group.enabledCount === group.items.length;
                const someSelected = group.enabledCount > 0 && !allSelected;

                return (
                  <div key={group.dir} className="divide-y divide-white/[0.04]">
                    <div className="flex items-center justify-between gap-2 bg-[#0A0C10]/70 px-3 py-2 transition-colors hover:bg-white/[0.03]">
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setManyRules(
                              group.items.map((r) => r.id),
                              !allSelected
                            )
                          }
                          aria-label={
                            allSelected
                              ? t.workspace.deselectFolderAria(group.dir)
                              : t.workspace.selectFolderAria(group.dir)
                          }
                          className="shrink-0 text-zinc-400 hover:text-zinc-100"
                        >
                          {allSelected ? (
                            <CheckSquare className="h-3.5 w-3.5 text-zinc-100" />
                          ) : someSelected ? (
                            <MinusSquare className="h-3.5 w-3.5 text-zinc-300" />
                          ) : (
                            <Square className="h-3.5 w-3.5 text-zinc-600" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => toggleFolderAccordion(group.dir)}
                          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                        >
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                          )}
                          <span className="truncate font-mono text-[11.5px] font-medium text-zinc-300">
                            {group.dir}
                          </span>
                        </button>
                      </div>

                      <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-zinc-500">
                        {group.enabledCount} / {group.items.length}
                      </span>
                    </div>

                    {isExpanded && (
                      <div className="divide-y divide-white/[0.04]">
                        {group.items.map((rule) => renderRuleRow(rule, true))}
                      </div>
                    )}
                  </div>
                );
              })}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-white/[0.07] bg-[#0A0C10] px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-zinc-100 px-4 py-1.5 text-xs font-medium text-zinc-950 transition-colors hover:bg-white"
          >
            {t.common.done}
          </button>
        </div>
      </div>
    </AnimatedModal>
  );
};

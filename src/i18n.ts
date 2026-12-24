import React, { createContext, useContext } from 'react';
import type { ConnectionColor, GroupColor, PinType, StudioLanguage } from './types/studio';

export interface StudioTranslations {
  common: {
    cancel: string;
    save: string;
    done: string;
    close: string;
    open: string;
    select: string;
    selected: string;
    edit: string;
    stop: string;
    reset: string;
    delete: string;
    copy: string;
    copied: string;
    folderNotConnected: string;
    openFolder: string;
    openFolderTooltip: string;
    dismissNotice: string;
    error: string;
    loadingStudio: string;
  };
  canvas: {
    libraryButton: string;
    libraryOpenTooltip: string;
    expandChatTooltip: string;
    emptyTitle: string;
    emptyDescBeforeAudio: string;
    emptyDescMiddle: string;
    emptyDescAfterXml: string;
    dropFilesOverlay: string;
    bottomHint: string;
    textBtn: string;
    textBtnTooltip: string;
    groupBtn: string;
    groupBtnTooltip: string;
    zoomOut: string;
    zoomIn: string;
    centerAll: string;
    wireSelectedMany: (count: number) => string;
    wireSingle: (pinLabel: string) => string;
    wireLabelPlaceholder: string;
    breakSelectedWires: (count: number) => string;
    deleteWire: string;
    pinInput: string;
    pinOutput: string;
    pinWhiteLabel: string;
    pinLabels: Record<PinType, string>;
    defaultWireLabels: Record<PinType, string>;
    connColors: Record<ConnectionColor, string>;
    groupColors: Record<GroupColor, string>;
    newHeadingDefault: string;
    newGroupDefault: string;
    groupDefaultFallback: string;
    stickerHeadingFallback: string;
    stickerStyles: { plain: string; glass: string; badge: string };
    stickerTooltipFont?: string;
    groupHeaderTitle: string;
    groupDeleteFrameTitle: string;
    groupResizeTitle: string;
    stickerResizeAria: string;
    stickerDeleteAria: string;
    ctxAddText: string;
    ctxCreateGroup: string;
    ctxGroupSelected: (count: number) => string;
    ctxDeleteNode: string;
    ctxDeleteSelected: (count: number) => string;
  };
  nodeLibrary: {
    title: string;
    closeAria: string;
    searchPlaceholder: string;
    clearSearchAria: string;
    categoriesAria: string;
    tabAll: string;
    tabFavorites: string;
    tabScenes: string;
    tabInheritance: string;
    tabDataAudio: string;
    sortAria: string;
    sortDefault: string;
    sortAlpha: string;
    sortFavoritesFirst: string;
    addFavoriteAria: string;
    removeFavoriteAria: string;
    favoritesEmptyTitle: string;
    favoritesEmptyHint: string;
    emptyTitle: string;
    emptyHint: string;
    footerHint: string;
    presets: {
      promptTitle: string;
      promptDesc: string;
      emptyVideoTitle: string;
      emptyVideoDesc: string;
      filterTitle: string;
      filterDesc: string;
      sequenceTitle: string;
      sequenceDesc: string;
      styleTitle: string;
      styleDesc: string;
      splitterTitle: string;
      splitterDesc: string;
      duckingTitle: string;
      duckingDesc: string;
      generatorTitle: string;
      generatorDesc: string;
      subtitlesTitle: string;
      subtitlesDesc: string;
      trimTitle: string;
      trimDesc: string;
      imagePrepTitle: string;
      imagePrepDesc: string;
      premiereXmlTitle: string;
      premiereXmlDesc: string;
    };
    extraNodes: {
      promptBadge: string;
      promptPlaceholder: string;
      promptModeSequential: string;
      promptModeParallel: string;
      promptAutoRender: string;
      promptGenerateBtn: (count: number) => string;
      promptNoTargets: string;
      promptStopProgress: (current: number, total: number) => string;
      promptTargetsLabel: (count: number) => string;
      sequenceBadge: string;
      sequenceTransition: string;
      transitionCut: string;
      transitionCrossfade: string;
      transitionWhip: string;
      sequenceSlotsLabel: (count: number) => string;
      sequenceNoScenes: string;
      sequenceGlobalAudio: string;
      sequenceRenderBtn: string;
      sequenceRendering: (pct: number) => string;
      styleBadge: string;
      styleBg: string;
      styleAccent: string;
      styleText: string;
      styleFont: string;
      styleFontInter: string;
      styleFontMono: string;
      styleFontSerif: string;
      styleTempo: string;
      styleTempoCalm: string;
      styleTempoDynamic: string;
      styleTempoFast: string;
      splitterBadge: string;
      splitterPlaceholder: string;
      splitterDurationLabel: string;
      splitterSplitBtn: string;
      splitterNoChunks: string;
      splitterChunkCount: (count: number) => string;
      splitterWordsPerSec: string;
      duckingBadge: string;
      duckingVoice: string;
      duckingMusic: string;
      duckingNotConnected: string;
      duckingLevel: string;
      duckingPreviewPlay: string;
      duckingPreviewStop: string;
      duckingPreviewMissing: string;
      generatorBadge: string;
      generatorModeLabel: string;
      generatorModeVideo: string;
      generatorModeImage: string;
      generatorModeMarkdown: string;
      generatorModeTxt: string;
      generatorStudioArchLabel: string;
      generatorStudioArchHint: string;
      generatorNamePlaceholder: string;
      generatorContextLabel: string;
      generatorNoContext: string;
      subtitlesBadge: string;
      subtitlesStyleLabel: string;
      subtitlesModeKaraoke: string;
      subtitlesModeClassic: string;
      subtitlesModeHeadline: string;
      subtitlesModeNone: string;
      subtitlesPosLabel: string;
      subtitlesPosBottom: string;
      subtitlesPosCenter: string;
      subtitlesPosTop: string;
      subtitlesAccentLabel: string;
      subtitlesSizeLabel: string;
      trimBadge: string;
      trimStartLabel: string;
      trimEndLabel: string;
      trimSpeedLabel: string;
      trimMuteLabel: string;
      trimSourceConnected: (name: string) => string;
      trimSourceMissing: string;
      imagePrepBadge: string;
      imagePrepBw: string;
      imagePrepGrain: string;
      imagePrepVignette: string;
      imagePrepFrame: string;
      imagePrepNoImage: string;
      xmlBadge: string;
      xmlThresholdLabel: string;
      xmlMinPauseLabel: string;
      xmlGenerateBtn: string;
      xmlGenerating: string;
      xmlDownloadBtn: string;
      xmlNoSource: string;
      xmlSourceLabel: (name: string) => string;
      xmlScriptLabel: (name: string) => string;
      xmlReadyMeta: (clips: number, keptSec: string) => string;
      xmlGenerateSuccess: (fileName: string, clips: number) => string;
    };
  };
  cards: {
    emptyScene: string;
    awaitingGeneration: string;
    emptySceneHint: string;
    emptySceneTitleAttr: string;
    filterTitle: string;
    filterBadge: string;
    filterCategories: { images: string; audios: string; files: string };
    filterNoUpstream: string;
    filterToggleAria: (label: string) => string;
    generationError: string;
    checkApiSettings: string;
    zoomForPreview: string;
    generatingStage: string;
    cancelRenderTitle: string;
    previewNoStopHint: string;
    fullscreenRenderHint: string;
    fullscreenHint: string;
    removeFromCanvasTitle: string;
    audioCountSuffix: string;
    audioShort: string;
    renameAudioPlaceholder: string;
    renameAudioTitle: string;
    renameAudioBtn: string;
    renameFilePlaceholder: string;
    renameFileTitle: string;
    renameFileBtn: string;
    changeFormatTitle: string;
    audioTrackFallback: string;
    audioFileFallback: string;
    ttsSynthesizing: string;
    collapseText: string;
    expandTextTitle: string;
    copyVoiceText: string;
    showFullText: string;
    play: string;
    pause: string;
    audioScrubAria: string;
    volumeTitle: (pct: number) => string;
    muteAudio: string;
    unmuteAudio: string;
    volumeAria: string;
    restartFromZero: string;
    safeZonesReels: string;
    renderVideoTooltip: string;
    renderVideoAria: string;
    openFullscreenTooltip: string;
    selectedForEdit: string;
    selectForEdit: string;
    timelineScrubAria: string;
    cutSuffix: string;
    savingToFolder: string;
    expandFilePreview: string;
    collapseFilePreview: string;
    emptyFilePlaceholder: string;
    savedToDisk: string;
  };
  chat: {
    formatAria: string;
    workspaceTitle: string;
    workspaceActiveRules: (count: number) => string;
    workspaceFolderTooltip: (name: string) => string;
    settingsTooltip: string;
    collapseChatTooltip: string;
    newChat: string;
    newChatTooltip: string;
    costTooltip: (last: string, session: string) => string;
    resetCostTooltip: string;
    emptyTitle: string;
    emptySubtitle: string;
    steps: {
      analyzeActive: string;
      analyzeDone: string;
      designActive: string;
      designDone: string;
      buildActive: string;
      buildDone: string;
    };
    doneIn: (sec: string) => string;
    done: string;
    rawThinking: string;
    stopped: string;
    requestStopped: string;
    errorLabel: string;
    toCard: string;
    selectChatAria: string;
    msgsCount: (count: number) => string;
    renameChat: string;
    deleteChat: string;
    voiceLabel: string;
    voiceModelLabel: string;
    modelPlaceholder: string;
    customVoiceIdLabel: string;
    customVoiceIdPlaceholder: string;
    stability: string;
    similarity: string;
    styleEmotion: string;
    speed: string;
    fillingBadge: string;
    clearSelection: string;
    detachAudio: string;
    videoPathFallback: string;
    removeAttachment: (name: string) => string;
    promptPlaceholder: string;
    ttsPlaceholder: string;
    voiceSettingsTooltip: string;
    charsSuffix: string;
    attachFileTooltip: string;
    attachFileAria: string;
    selectModelAria: string;
    modeMediaTooltip: string;
    modeTtsTooltip: string;
    stopGenTooltip: string;
    sendTtsTooltip: string;
    sendTooltip: string;
    dropToAttach: string;
    imgGenMeta: string;
    vidGenMeta: string;
    defaultRefPrompt: string;
  };
  settings: {
    title: string;
    closeAria: string;
    languageLabel: string;
    languageHint: string;
    langEnglish: string;
    langRussian: string;
    uiEffectsLabel: string;
    uiEffectsHint: string;
    uiEffectsOn: string;
    uiEffectsOff: string;
    providerDefault: string;
    addProvider: string;
    nameLabel: string;
    namePlaceholder: string;
    apiKeyLabel: string;
    apiKeyPlaceholder: string;
    baseUrlLabel: string;
    baseUrlPlaceholder: string;
    routerAiHintPrefix: string;
    routerAiHintLink: string;
    routerAiHintSuffix: string;
    showKey: string;
    hideKey: string;
    deleteProvider: string;
    fetchModels: string;
    fetchErrorFallback: string;
    fetchSuccess: (name: string, count: number) => string;
    modelsHeader: (name: string, currency: string) => string;
    searchModelsPlaceholder: string;
    emptyModelsBefore: string;
    emptyModelsAfter: string;
    noModelsFound: (q: string) => string;
    colModel: string;
    colType: string;
    colPerUnit: string;
    perUnitFallback: string;
    unitPriceTitle: (unit: string) => string;
    loadMore: (shown: number, total: number) => string;
    ttsSectionTitle: string;
    ttsServerKeyActive: string;
    ttsApiKeyLabel: string;
    ttsApiKeyPlaceholderServer: string;
    ttsApiKeyPlaceholderLocal: string;
    ttsShowKey: string;
    ttsHideKey: string;
    ttsEndpointLabel: string;
    ttsEndpointsHintPrefix: string;
    ttsEndpointsHintMid: string;
    ttsRateLabel: string;
  };
  welcome: {
    title: string;
    description: string;
    primaryCta: string;
    secondaryCta: string;
    closeBtn: string;
  };
  workspace: {
    title: string;
    closeAria: string;
    pathPlaceholder: string;
    browseBtn: string;
    currentLabel: string;
    resetBtn: string;
    resetTooltip: string;
    tokensSuffix: string;
    overLimitLabel: string;
    hiddenCount: (count: number) => string;
    searchPlaceholder: string;
    clearSearchAria: string;
    deselectAll: string;
    selectVisible: string;
    selectedOnly: string;
    hideRefsAndDupes: string;
    emptyTitle: string;
    emptyDesc: string;
    noMatches: string;
    projectRoot: string;
    localFolderFallback: string;
    readDirError: string;
    scanDirError: string;
    selectFolderAria: (dir: string) => string;
    deselectFolderAria: (dir: string) => string;
  };
  deleteModal: {
    breakWiresTitle: (count: number) => string;
    bulkItemsTitle: (count: number) => string;
    singleCardTitle: string;
    breakWiresDesc: (count: number) => string;
    bulkItemsDesc: string;
    singleDeleteDiskDesc: string;
    singleKeepDiskDesc: string;
    deleteFromDiskLabel: string;
    moreItems: (count: number) => string;
    breakAllBtn: string;
    deleteAllBtn: string;
    deleteForeverBtn: string;
    removeFromCanvasBtn: string;
    kindVideo: string;
    kindAudio: string;
    kindFilter: string;
    kindFile: string;
    kindText: string;
  };
  deleteChatModal: {
    title: string;
    desc: string;
    confirmBtn: string;
  };
  fullscreen: {
    previewTab: string;
    codeTab: string;
    applyCode: string;
    fixBtn: string;
    renderBtn: string;
    renderShort: string;
    safeZones916: string;
    restartFromStart: string;
    playSpace: string;
    pauseSpace: string;
    scrubAria: string;
    interactivePendingHint: string;
  };
  mixer: {
    title: string;
    subtitle: (sceneTitle: string) => string;
    sceneFallback: string;
    voiceoverLabel: string;
    voicePrefix: (voice: string) => string;
    closeAria: string;
    startSec: string;
    volume: string;
    volumeForAria: (label: string) => string;
    sfxVolumeAria: string;
    embeddedSfxTitle: string;
    embeddedSfxSubtitle: string;
    zeroSec: string;
    previewError: string;
    previewStop: (sec: string) => string;
    previewMix: string;
    startRender: string;
  };
  toasts: {
    emptySceneAdded: string;
    filterAdded: string;
    wiresBroken: (count: number) => string;
    wireDeleted: string;
    bulkDeleted: (total: number, diskCount?: number) => string;
    fileDeletedFromDisk: string;
    corruptedBackupLoaded: string;
    serverUnreachableBackup: string;
    openFolderError: string;
    folderOpenedPath: (path: string) => string;
    folderOpened: string;
    localServerError: string;
    refSaved: (path: string) => string;
    unsupportedExts: string;
    fileAddedAndSaved: string;
    filesAddedAndSaved: (count: number) => string;
    fileAddedCanvas: string;
    filesAddedCanvas: (count: number) => string;
    missingApiKeyForProvider: (name: string) => string;
    missingApiKeyGeneric: string;
    enableModelFirst: string;
    savedPath: (path: string) => string;
    ttsSavedToFolder: (path: string) => string;
    ttsAddedToCanvas: string;
    renderVideoAudioReady: (audioCount: number, path: string) => string;
    renderVideoReady: (path: string) => string;
    renderVideoFilename: (fileName: string) => string;
    renderCancelled: string;
    newChatCreated: string;
    chatDeleted: string;
    stoppedByUser: string;
    generationErrorFallback: string;
    ttsErrorFallback: string;
    ttsReadySummary: (voice: string, chars: number) => string;
    autoFixPrompt: string;
    newSceneFallback: string;
    newCardFallback: string;
    generatingShort: string;
    localAudioLabel: string;
    localFileLabel: string;
    videoInWorkspaceSummary: string;
    imageSummary: string;
    fileExtSummary: (ext: string) => string;
    ttsVoiceSummary: (voice: string) => string;
    resizePanelsAria: string;
    readFileError: string;
    fileRenamed: (name: string) => string;
    fileRenameError: (msg: string) => string;
    formatChanged: (fmt: string) => string;
  };
}

const EN: StudioTranslations = {
  common: {
    cancel: 'Cancel',
    save: 'Save',
    done: 'Done',
    close: 'Close',
    open: 'Open',
    select: 'Select',
    selected: 'Selected',
    edit: 'Edit',
    stop: 'Stop',
    reset: 'Reset',
    delete: 'Delete',
    copy: 'Copy',
    copied: 'Copied',
    folderNotConnected: 'Folder not connected',
    openFolder: 'Open folder',
    openFolderTooltip: 'Show in Explorer / Open folder',
    dismissNotice: 'Dismiss notice',
    error: 'Error',
    loadingStudio: 'Loading studio...',
  },
  canvas: {
    libraryButton: 'Library',
    libraryOpenTooltip: 'Open Library',
    expandChatTooltip: 'Expand chat panel',
    emptyTitle: 'Canvas is empty',
    emptyDescBeforeAudio: 'Drag video, audio (',
    emptyDescMiddle: '), images, ',
    emptyDescAfterXml: ' files here or send a prompt in the chat on the left.',
    dropFilesOverlay: 'Drop files to add to the canvas and save to workspace',
    bottomHint: 'LMB — selection box · RMB / MMB — pan · Drag files onto canvas',
    textBtn: 'Text',
    textBtnTooltip: 'Add text / heading',
    groupBtn: 'Group',
    groupBtnTooltip: 'Add group / zone frame',
    zoomOut: 'Zoom out',
    zoomIn: 'Zoom in',
    centerAll: 'Center all',
    wireSelectedMany: (count) => `Selected wires: ${count}`,
    wireSingle: (pinLabel) => `Wire: ${pinLabel}`,
    wireLabelPlaceholder: 'Label (Scene 2, Hook A)...',
    breakSelectedWires: (count) => `Break selected (${count})`,
    deleteWire: 'Delete wire',
    pinInput: 'Input',
    pinOutput: 'Output',
    pinWhiteLabel: 'White pin',
    pinLabels: {
      exec: 'Video / Exec',
      audio: 'Audio',
      image: 'Image',
      data: 'File',
    },
    defaultWireLabels: {
      exec: '',
      audio: 'Audio',
      image: 'Image',
      data: 'Data',
    },
    connColors: {
      white: 'White',
      orange: 'Orange (Audio)',
      purple: 'Purple (Media)',
      yellow: 'Yellow (Data)',
      blue: 'Blue',
      emerald: 'Emerald',
      amber: 'Amber',
      rose: 'Rose',
    },
    groupColors: {
      blue: 'Blue',
      emerald: 'Emerald',
      amber: 'Amber',
      violet: 'Violet',
      rose: 'Rose',
      slate: 'Slate',
    },
    newHeadingDefault: 'New heading',
    newGroupDefault: 'New group',
    groupDefaultFallback: 'Group',
    stickerHeadingFallback: 'Heading',
    stickerStyles: { plain: 'Text', glass: 'Glass', badge: 'Badge' },
    groupHeaderTitle: 'Drag header to move group with its cards. Double-click to rename.',
    groupDeleteFrameTitle: 'Delete frame only (cards remain)',
    groupResizeTitle: 'Drag to resize',
    stickerResizeAria: 'Resize text width',
    stickerDeleteAria: 'Delete text',
    ctxAddText: 'Add Text',
    ctxCreateGroup: 'Create Group',
    ctxGroupSelected: (count: number) => `Group Selected (${count})`,
    ctxDeleteNode: 'Delete Node',
    ctxDeleteSelected: (count: number) => `Delete Selected (${count})`,
  },
  nodeLibrary: {
    title: 'Library',
    closeAria: 'Close library',
    searchPlaceholder: 'Search nodes...',
    clearSearchAria: 'Clear search',
    categoriesAria: 'Node categories',
    tabAll: 'All',
    tabFavorites: 'Favorites ★',
    tabScenes: 'Scenes',
    tabInheritance: 'Inheritance',
    tabDataAudio: 'Data & Audio',
    sortAria: 'Sort nodes',
    sortDefault: 'Default',
    sortAlpha: 'A–Z',
    sortFavoritesFirst: 'Favorites first',
    addFavoriteAria: 'Add to favorites',
    removeFavoriteAria: 'Remove from favorites',
    favoritesEmptyTitle: 'No favorites yet',
    favoritesEmptyHint: 'Click the star icon on any node to pin it here',
    emptyTitle: 'Nothing found',
    emptyHint: 'Try a different query or switch category',
    footerHint: 'Click or drag a node onto the canvas',
    presets: {
      promptTitle: 'Prompt (Director)',
      promptDesc:
        'Master prompt starter node. Wire yellow pin to 1 or more Empty Scene / Generator nodes and launch Sequential (Style 1→2→3) or Parallel (×3) generation with optional Auto-Render Sequence.',
      emptyVideoTitle: 'Empty Scene (+ Video)',
      emptyVideoDesc:
        'Blank video scene node for generating a new clip and wiring input pins (audio, images, files, exec).',
      filterTitle: 'Inheritance Filter',
      filterDesc:
        'Placed inline on white Exec wires to selectively toggle inherited images, audio tracks, or files.',
      sequenceTitle: 'Sequence',
      sequenceDesc:
        'Chains multiple scenes in order (Then 0, Then 1...) with Cut, Crossfade, or Whip transitions and optional global music, then renders one combined MP4.',
      styleTitle: 'Style Variables',
      styleDesc:
        'Defines global palette colors, font family, and animation tempo. Wired via yellow pin (or inherited) to lock visual rules across scenes.',
      splitterTitle: 'Script Splitter',
      splitterDesc:
        'Splits a long 30–60s voiceover script (or audio track alone) into balanced scene chunks with timecodes and individual yellow/orange output pins.',
      duckingTitle: 'Audio Ducking',
      duckingDesc:
        'Automatically lowers background music volume whenever voiceover plays in both live preview and FFmpeg sidechain render.',
      generatorTitle: 'Generator',
      generatorDesc:
        'Universal Blueprint generator & director node. Pick Video, Image, Prompt/Script (.txt), or Rule (.md), type a prompt right inside or use Select for chat. Wire Empty Scene nodes to the right yellow pin to batch-generate all scenes at once.',
      subtitlesTitle: 'Subtitles Style',
      subtitlesDesc:
        'Defines unified subtitle rules (Active Word karaoke, Classic phrases, Headline, or None), vertical position, accent color, and size across wired scenes.',
      trimTitle: 'Video Trim / Speed',
      trimDesc:
        'Sets exact Start/End trim seconds, playback speed (0.75x–1.5x), and Mute for a connected media source in both AI context and FFmpeg render.',
      imagePrepTitle: 'Image Prep',
      imagePrepDesc:
        'Applies non-destructive CSS color grading and framing (Editorial B&W, film grain, vignette, rounded frame) to any wired image before passing it to a scene.',
      premiereXmlTitle: 'Premiere XML Cut',
      premiereXmlDesc:
        'Local zero-token silence detector (ffmpeg silencedetect) OR chat-driven timecode cutter producing Final Cut Pro 7 XML (.xml) for Adobe Premiere Pro.',
    },
    extraNodes: {
      promptBadge: 'Prompt',
      promptPlaceholder: 'Describe overall mood, pacing, hooks, or scene direction...',
      promptModeSequential: 'Sequential (Style 1→2→3)',
      promptModeParallel: 'Parallel (3 streams)',
      promptAutoRender: 'Auto-Render Sequence when done',
      promptGenerateBtn: (count) => `⚡ Generate All${count > 0 ? ` (${count})` : ''}`,
      promptNoTargets: 'Wire yellow pin to Scene nodes on the right',
      promptStopProgress: (current, total) => `Stop · ${current} / ${total}`,
      promptTargetsLabel: (count) => `${count} scene${count === 1 ? '' : 's'} linked`,
      sequenceBadge: 'Sequence',
      sequenceTransition: 'Transition',
      transitionCut: 'Cut',
      transitionCrossfade: 'Crossfade (0.3s)',
      transitionWhip: 'Whip / Flash (0.2s)',
      sequenceSlotsLabel: (count) => `${count} scene${count === 1 ? '' : 's'} queued`,
      sequenceNoScenes: 'Wire scenes into Then 0, Then 1...',
      sequenceGlobalAudio: 'Global Audio',
      sequenceRenderBtn: 'Render Sequence',
      sequenceRendering: (pct) => `Rendering ${pct}%`,
      styleBadge: 'Style',
      styleBg: 'Background',
      styleAccent: 'Accent',
      styleText: 'Text',
      styleFont: 'Font',
      styleFontInter: 'Inter / Grotesk',
      styleFontMono: 'JetBrains Mono',
      styleFontSerif: 'Editorial Serif',
      styleTempo: 'Tempo',
      styleTempoCalm: 'Calm',
      styleTempoDynamic: 'Dynamic',
      styleTempoFast: 'Fast Kinetic',
      splitterBadge: 'Splitter',
      splitterPlaceholder: 'Paste a 30–60s script or voiceover text...',
      splitterDurationLabel: 'Chunk',
      splitterSplitBtn: 'Split Script',
      splitterNoChunks: 'Click Split Script to create Scene outputs',
      splitterChunkCount: (count) => `${count} chunk${count === 1 ? '' : 's'}`,
      splitterWordsPerSec: '~2.2 w/s local',
      duckingBadge: 'Ducking',
      duckingVoice: 'Voice',
      duckingMusic: 'Music',
      duckingNotConnected: 'Unconnected',
      duckingLevel: 'Ducking Level',
      duckingPreviewPlay: 'Preview Mix',
      duckingPreviewStop: 'Stop Preview',
      duckingPreviewMissing: 'Connect both Voice and Music pins to preview',
      generatorBadge: 'Generator',
      generatorModeLabel: 'Output Type',
      generatorModeVideo: 'Video',
      generatorModeImage: 'Image',
      generatorModeMarkdown: 'File / Rule (.md)',
      generatorModeTxt: 'Prompt / Script (.txt)',
      generatorStudioArchLabel: '🎯 CRODS STUDIO Node Architecture',
      generatorStudioArchHint: 'Omits hardcoded CSS colors/subtitles (delegated to Style & Subtitles nodes)',
      generatorNamePlaceholder: 'File name (optional)...',
      generatorContextLabel: 'Context',
      generatorNoContext: 'No wired context',
      subtitlesBadge: 'Subtitles',
      subtitlesStyleLabel: 'Style',
      subtitlesModeKaraoke: 'Active Word (Karaoke)',
      subtitlesModeClassic: 'Classic Phrases',
      subtitlesModeHeadline: 'Large Headline',
      subtitlesModeNone: 'No Subtitles',
      subtitlesPosLabel: 'Position',
      subtitlesPosBottom: 'Bottom (above TikTok UI)',
      subtitlesPosCenter: 'Center',
      subtitlesPosTop: 'Top',
      subtitlesAccentLabel: 'Accent',
      subtitlesSizeLabel: 'Size',
      trimBadge: 'Trim',
      trimStartLabel: 'Start (sec)',
      trimEndLabel: 'End (sec)',
      trimSpeedLabel: 'Speed',
      trimMuteLabel: 'Mute source audio',
      trimSourceConnected: (name) => `Source: ${name}`,
      trimSourceMissing: 'Wire a video or image on the left',
      imagePrepBadge: 'Image Prep',
      imagePrepBw: 'Editorial B&W contrast',
      imagePrepGrain: 'Film grain',
      imagePrepVignette: 'Vignette',
      imagePrepFrame: 'Rounded / Frame',
      imagePrepNoImage: 'Wire an image pin on the left',
      xmlBadge: 'XML',
      xmlThresholdLabel: 'Threshold',
      xmlMinPauseLabel: 'Min Pause',
      xmlGenerateBtn: 'Create XML (0 ₽)',
      xmlGenerating: 'Analyzing audio...',
      xmlDownloadBtn: 'Download .xml',
      xmlNoSource: 'Wire video or audio on the left',
      xmlSourceLabel: (name) => `Media: ${name}`,
      xmlScriptLabel: (name) => `Script: ${name}`,
      xmlReadyMeta: (clips, keptSec) => `${clips} clips · ${keptSec}s`,
      xmlGenerateSuccess: (fileName, clips) => `Saved ${fileName} (${clips} clips)`,
    },
  },
  cards: {
    emptyScene: 'Empty Scene',
    awaitingGeneration: 'Awaiting generation',
    emptySceneHint: 'Connect pins (audio, image, file) and send a prompt in chat',
    emptySceneTitleAttr: 'Connect pins (audio, image, file) and enter a prompt in chat',
    filterTitle: 'Inheritance Filter',
    filterBadge: 'Filter',
    filterCategories: {
      images: 'Images',
      audios: 'Audio',
      files: 'Files & Rules',
    },
    filterNoUpstream: 'No incoming assets',
    filterToggleAria: (label) => `Toggle ${label}`,
    generationError: 'Generation error',
    checkApiSettings: 'Check API provider settings',
    zoomForPreview: 'Zoom in for live preview',
    generatingStage: 'Generating scene...',
    cancelRenderTitle: 'Stop / Cancel render',
    previewNoStopHint: 'Click to inspect without stopping render',
    fullscreenRenderHint: 'Click for fullscreen without stopping render',
    fullscreenHint: 'Click for fullscreen preview',
    removeFromCanvasTitle: 'Remove card from canvas',
    audioCountSuffix: 'audio',
    audioShort: 'Audio',
    renameAudioPlaceholder: 'Name (e.g. Intro)...',
    renameAudioTitle: 'Double-click to rename',
    renameAudioBtn: 'Rename audio',
    renameFilePlaceholder: 'File name...',
    renameFileTitle: 'Double-click to rename file on disk',
    renameFileBtn: 'Rename file',
    changeFormatTitle: 'Click to cycle aspect ratio (9:16 → 16:9 → 1:1)',
    audioTrackFallback: 'Audio track',
    audioFileFallback: 'Audio file',
    ttsSynthesizing: 'Synthesizing speech...',
    collapseText: 'Collapse',
    expandTextTitle: 'Click to expand full voiceover text',
    copyVoiceText: 'Copy text',
    showFullText: 'Show full text',
    play: 'Play',
    pause: 'Pause',
    audioScrubAria: 'Seek audio',
    volumeTitle: (pct) => `Volume: ${pct}%`,
    muteAudio: 'Mute audio',
    unmuteAudio: 'Unmute audio',
    volumeAria: 'Volume',
    restartFromZero: 'Restart from 0s',
    safeZonesReels: 'Instagram Reels safe zones',
    renderVideoTooltip: 'Render video (Remotion / FFmpeg) to output/',
    renderVideoAria: 'Render video',
    openFullscreenTooltip: 'Open fullscreen',
    selectedForEdit: 'Selected for editing',
    selectForEdit: 'Select for editing',
    timelineScrubAria: 'Scrub timeline',
    cutSuffix: 'cuts',
    savingToFolder: 'Saving to workspace...',
    expandFilePreview: 'Expand',
    collapseFilePreview: 'Collapse',
    emptyFilePlaceholder: 'Enter or edit text...',
    savedToDisk: 'Saved',
  },
  chat: {
    formatAria: 'Select format',
    workspaceTitle: 'Workspace Folder & Rules',
    workspaceActiveRules: (count) => `Workspace · rules: ${count}`,
    workspaceFolderTooltip: (name) => `Workspace: ${name}`,
    settingsTooltip: 'Studio & API Settings',
    collapseChatTooltip: 'Collapse chat panel',
    newChat: 'New chat',
    newChatTooltip: 'New chat (canvas stays intact)',
    costTooltip: (last, session) => `Last request: ${last} · Session total: ${session}`,
    resetCostTooltip: 'Reset session counter',
    emptyTitle: 'New project',
    emptySubtitle: 'Describe a scene, edit, or voiceover text. All outputs appear on the canvas.',
    steps: {
      analyzeActive: 'Analyzing prompt and connected pins...',
      analyzeDone: 'Analyzing prompt and connected pins',
      designActive: 'Designing composition and timings...',
      designDone: 'Designing composition and timings',
      buildActive: 'Building animation and checking code...',
      buildDone: 'Building animation and checking code',
    },
    doneIn: (sec) => `Done in ${sec}s`,
    done: 'Done',
    rawThinking: 'Raw reasoning output',
    stopped: 'Stopped',
    requestStopped: 'Request stopped.',
    errorLabel: 'Error',
    toCard: 'To card',
    selectChatAria: 'Select chat',
    msgsCount: (count) => `${count} msgs`,
    renameChat: 'Rename chat',
    deleteChat: 'Delete chat',
    voiceLabel: 'Voice',
    voiceModelLabel: 'Voice model',
    modelPlaceholder: 'Model',
    customVoiceIdLabel: 'Custom Voice ID (optional)',
    customVoiceIdPlaceholder: 'ElevenLabs UUID',
    stability: 'Stability',
    similarity: 'Similarity',
    styleEmotion: 'Style',
    speed: 'Speed',
    fillingBadge: 'fill',
    clearSelection: 'Clear selection',
    detachAudio: 'Detach voiceover',
    videoPathFallback: 'path',
    removeAttachment: (name) => `Remove ${name}`,
    promptPlaceholder: 'Enter prompt',
    ttsPlaceholder: 'Enter text for voiceover',
    voiceSettingsTooltip: 'Voice settings',
    charsSuffix: 'chars',
    attachFileTooltip: 'Attach file (video, image, .md)',
    attachFileAria: 'Attach file',
    selectModelAria: 'Select model',
    modeMediaTooltip: 'Mode: Video / File',
    modeTtsTooltip: 'Mode: Voiceover (TTS)',
    stopGenTooltip: 'Stop generation',
    sendTtsTooltip: 'Generate voiceover (Ctrl + Enter)',
    sendTooltip: 'Send',
    dropToAttach: 'Attach file to prompt',
    imgGenMeta: 'Image generation',
    vidGenMeta: 'Video generation',
    defaultRefPrompt: 'Create output based on the attached reference and rules.',
  },
  settings: {
    title: 'API Provider & Studio Settings',
    closeAria: 'Close settings',
    languageLabel: 'Interface language',
    languageHint: 'Applies to menus, panels, nodes, and dialogs',
    langEnglish: 'English',
    langRussian: 'Русский',
    uiEffectsLabel: 'Visual Effects & Glass (Glass & Animations)',
    uiEffectsHint: 'Disable for maximum performance on low-end PCs',
    uiEffectsOn: 'On',
    uiEffectsOff: 'Max Perf',
    providerDefault: 'Provider',
    addProvider: 'Add provider',
    nameLabel: 'Name',
    namePlaceholder: 'Provider name',
    apiKeyLabel: 'API Key',
    apiKeyPlaceholder: 'sk-...',
    baseUrlLabel: 'Base URL',
    baseUrlPlaceholder: 'https://api.example.com/v1',
    routerAiHintPrefix: 'No API key? ',
    routerAiHintLink: 'Register on RouterAI to get a single key for LLMs & voiceover →',
    routerAiHintSuffix: '',
    showKey: 'Show key',
    hideKey: 'Hide key',
    deleteProvider: 'Delete provider',
    fetchModels: 'Fetch model list',
    fetchErrorFallback: 'Failed to load model list.',
    fetchSuccess: (name, count) => `${name}: loaded ${count} models. Check the ones you need.`,
    modelsHeader: (name, currency) => `Models: ${name} (${currency} / 1M)`,
    searchModelsPlaceholder: 'Search model...',
    emptyModelsBefore: 'Model list is empty. Click «Fetch model list» for',
    emptyModelsAfter: '.',
    noModelsFound: (q) => `No models found for «${q}».`,
    colModel: 'Model',
    colType: 'Type',
    colPerUnit: 'Per unit',
    perUnitFallback: 'unit',
    unitPriceTitle: (unit) => `Price per unit (${unit})`,
    loadMore: (shown, total) => `Load more (showing ${shown} of ${total})`,
    ttsSectionTitle: 'Voiceover (TTS · ElevenLabs / OpenAI-compatible)',
    ttsServerKeyActive: 'Using server key',
    ttsApiKeyLabel: 'TTS API Key (optional if set on server)',
    ttsApiKeyPlaceholderServer: 'Using server key (/api/tts)',
    ttsApiKeyPlaceholderLocal: 'sk-... or xi-api-key',
    ttsShowKey: 'Show TTS key',
    ttsHideKey: 'Hide TTS key',
    ttsEndpointLabel: 'TTS Endpoint / Base URL',
    ttsEndpointsHintPrefix: 'Supports ProxyAPI / ElevenLabs (',
    ttsEndpointsHintMid: ') and OpenAI-compatible (',
    ttsRateLabel: 'Rate ₽ / 1K chars',
  },
  welcome: {
    title: 'Welcome to CRODS STUDIO',
    description:
      'To start generating scenes and voiceovers, register on RouterAI, create an API key, and paste it into Studio Settings.',
    primaryCta: 'Get API key on RouterAI',
    secondaryCta: 'Enter key in Settings',
    closeBtn: 'Close',
  },
  workspace: {
    title: 'Workspace Folder & Rules',
    closeAria: 'Close workspace modal',
    pathPlaceholder: 'Folder path on disk (Enter to open)...',
    browseBtn: 'Browse',
    currentLabel: 'Current:',
    resetBtn: 'Reset',
    resetTooltip: 'Reset workspace folder',
    tokensSuffix: 'tokens',
    overLimitLabel: '>25k tokens',
    hiddenCount: (count) => `hidden: ${count}`,
    searchPlaceholder: 'Search by file name or path...',
    clearSearchAria: 'Clear search',
    deselectAll: 'Deselect all',
    selectVisible: 'Select visible',
    selectedOnly: 'Selected only',
    hideRefsAndDupes: 'Hide references/ & duplicates',
    emptyTitle: 'Folder not connected',
    emptyDesc:
      'Enter a project path or select a folder — the studio will scan DESIGN.md, RULES.md, CLAUDE.md and files in skills/. Only root DESIGN.md is enabled by default.',
    noMatches: 'No files match current filters.',
    projectRoot: 'Project root',
    localFolderFallback: 'Local folder',
    readDirError: 'Failed to read files from the selected folder.',
    scanDirError: 'Failed to scan folder.',
    selectFolderAria: (dir) => `Select all files in ${dir}`,
    deselectFolderAria: (dir) => `Deselect folder ${dir}`,
  },
  deleteModal: {
    breakWiresTitle: (count) => `Break selected wires (${count})?`,
    bulkItemsTitle: (count) => `Delete selected items (${count})?`,
    singleCardTitle: 'Remove card from canvas?',
    breakWiresDesc: (count) =>
      `Selected Blueprint wires (${count}) will be removed from the canvas. Cards and their files will remain untouched.`,
    bulkItemsDesc: 'All selected items and their connected wires will be removed from the canvas.',
    singleDeleteDiskDesc: 'The card and its linked file in the workspace folder will be permanently deleted.',
    singleKeepDiskDesc: 'The file in your workspace folder will stay intact so you can drag it onto the canvas again anytime.',
    deleteFromDiskLabel: 'Delete files from disk',
    moreItems: (count) => `and ${count} more`,
    breakAllBtn: 'Break all',
    deleteAllBtn: 'Delete all',
    deleteForeverBtn: 'Delete permanently',
    removeFromCanvasBtn: 'Remove from canvas',
    kindVideo: 'video',
    kindAudio: 'audio',
    kindFilter: 'filter',
    kindFile: 'file',
    kindText: 'text',
  },
  deleteChatModal: {
    title: 'Delete chat?',
    desc: 'Chat history in this session will be permanently deleted. All cards and files on the canvas will remain intact.',
    confirmBtn: 'Delete chat',
  },
  fullscreen: {
    previewTab: 'Preview',
    codeTab: 'Code',
    applyCode: 'Apply code',
    fixBtn: 'Fix',
    renderBtn: 'Render MP4',
    renderShort: 'Render',
    safeZones916: 'Safe zones 9:16',
    restartFromStart: 'From start',
    playSpace: 'Play (Space)',
    pauseSpace: 'Pause (Space)',
    scrubAria: 'Scrub scene',
    interactivePendingHint: 'Interactive player will open as soon as scene code finishes generating.',
  },
  mixer: {
    title: 'Pre-Render Audio Mixer',
    subtitle: (sceneTitle) => `${sceneTitle} · balance audio tracks before MP4 export`,
    sceneFallback: 'Scene',
    voiceoverLabel: 'Voiceover',
    voicePrefix: (voice) => `Voice ${voice}`,
    closeAria: 'Close mixer',
    startSec: 'Start, s',
    volume: 'Volume',
    volumeForAria: (label) => `Volume ${label}`,
    sfxVolumeAria: 'Embedded SFX volume',
    embeddedSfxTitle: 'Embedded Scene SFX (Web Audio)',
    embeddedSfxSubtitle: 'Auto-captured during render · synced with animation',
    zeroSec: '0.0 s',
    previewError: 'Could not start browser audio preview.',
    previewStop: (sec) => `Stop (${sec} / 5.0s)`,
    previewMix: 'Preview mix (5s)',
    startRender: 'Start render',
  },
  toasts: {
    emptySceneAdded: 'Empty Scene added and selected in chat',
    filterAdded: 'Inheritance Filter added to canvas',
    wiresBroken: (count) => `Wires broken: ${count}`,
    wireDeleted: 'Wire deleted',
    bulkDeleted: (total, diskCount = 0) =>
      diskCount > 0 ? `Deleted items: ${total} (disk files: ${diskCount})` : `Deleted items: ${total}`,
    fileDeletedFromDisk: 'File deleted from disk',
    corruptedBackupLoaded: 'data/studio_state.json is corrupted — loaded browser backup',
    serverUnreachableBackup: 'Server unreachable — loaded browser backup',
    openFolderError: 'Failed to open folder on disk',
    folderOpenedPath: (path) => `Opened folder: ${path}`,
    folderOpened: 'Folder opened',
    localServerError: 'Failed to reach local server',
    refSaved: (path) => `Reference saved: ${path}`,
    unsupportedExts: 'Supported: .mp4, .mov, .webm, .mp3, .wav, .ogg, .png, .jpg, .xml, .json, .srt, .md',
    fileAddedAndSaved: 'File added to canvas and saved to workspace',
    filesAddedAndSaved: (count) => `Added ${count} files (saved to workspace)`,
    fileAddedCanvas: 'File added to canvas',
    filesAddedCanvas: (count) => `Added ${count} files to canvas`,
    missingApiKeyForProvider: (name) => `Enter API key for "${name}" in settings`,
    missingApiKeyGeneric: 'Enter API key in provider settings',
    enableModelFirst: 'Fetch and enable at least one model in settings',
    savedPath: (path) => `Saved: ${path}`,
    ttsSavedToFolder: (path) => `Voiceover saved to workspace: ${path}`,
    ttsAddedToCanvas: 'Voiceover added to canvas',
    renderVideoAudioReady: (audioCount, path) => `Video with ${audioCount} audio track(s) ready: ${path}`,
    renderVideoReady: (path) => `Video ready: ${path}`,
    renderVideoFilename: (fileName) => `Video rendered: ${fileName}`,
    renderCancelled: 'Render cancelled',
    newChatCreated: 'New clean chat created — canvas preserved',
    chatDeleted: 'Chat deleted',
    stoppedByUser: 'Stopped by user',
    generationErrorFallback: 'Generation error',
    ttsErrorFallback: 'Speech synthesis error',
    ttsReadySummary: (voice, chars) => `Voiceover ready (${voice}, ${chars} chars).`,
    autoFixPrompt: 'Fix the error in this scene code while preserving its visual style and animation.',
    newSceneFallback: 'New Scene',
    newCardFallback: 'New Card',
    generatingShort: 'Generating...',
    localAudioLabel: 'Local audio',
    localFileLabel: 'Local file',
    videoInWorkspaceSummary: 'Video file in workspace',
    imageSummary: 'Image',
    fileExtSummary: (ext) => `.${ext} file`,
    ttsVoiceSummary: (voice) => `Voiceover (${voice})`,
    resizePanelsAria: 'Resize panels',
    readFileError: 'Failed to read file',
    fileRenamed: (name) => `Renamed on disk: ${name}`,
    fileRenameError: (msg) => `Failed to rename file: ${msg}`,
    formatChanged: (fmt) => `Aspect ratio: ${fmt}`,
  },
};

const RU: StudioTranslations = {
  common: {
    cancel: 'Отмена',
    save: 'Сохранить',
    done: 'Готово',
    close: 'Закрыть',
    open: 'Открыть',
    select: 'Выбрать',
    selected: 'Выбрано',
    edit: 'Править',
    stop: 'Стоп',
    reset: 'Сбросить',
    delete: 'Удалить',
    copy: 'Копия',
    copied: 'Скопировано',
    folderNotConnected: 'Папка не подключена',
    openFolder: 'Открыть папку',
    openFolderTooltip: 'Показать в проводнике / Открыть папку',
    dismissNotice: 'Скрыть уведомление',
    error: 'Ошибка',
    loadingStudio: 'Загрузка студии...',
  },
  canvas: {
    libraryButton: 'Библиотека',
    libraryOpenTooltip: 'Открыть библиотеку',
    expandChatTooltip: 'Развернуть панель чата',
    emptyTitle: 'Холст пуст',
    emptyDescBeforeAudio: 'Перетащите сюда видео, аудио (',
    emptyDescMiddle: '), картинки, ',
    emptyDescAfterXml: ' или отправьте запрос в чат слева.',
    dropFilesOverlay: 'Отпустите файлы для добавления на холст и сохранения в папку',
    bottomHint: 'ЛКМ — рамка выделения · ПКМ / СКМ — панорама · Перетащите файлы на холст',
    textBtn: 'Текст',
    textBtnTooltip: 'Добавить текст / заголовок',
    groupBtn: 'Группа',
    groupBtnTooltip: 'Добавить группу / рамку-зону',
    zoomOut: 'Уменьшить масштаб',
    zoomIn: 'Увеличить масштаб',
    centerAll: 'Центрировать всё',
    wireSelectedMany: (count) => `Выбрано связей: ${count}`,
    wireSingle: (pinLabel) => `Связь: ${pinLabel}`,
    wireLabelPlaceholder: 'Подпись (Сцена 2, Хук А)...',
    breakSelectedWires: (count) => `Разорвать выбранные (${count} шт.)`,
    deleteWire: 'Удалить связь',
    pinInput: 'Вход',
    pinOutput: 'Выход',
    pinWhiteLabel: 'Белый пин',
    pinLabels: {
      exec: 'Видео / Exec',
      audio: 'Аудио',
      image: 'Картинка',
      data: 'Файл',
    },
    defaultWireLabels: {
      exec: '',
      audio: 'Аудио',
      image: 'Картинка',
      data: 'Данные',
    },
    connColors: {
      white: 'Белый',
      orange: 'Оранжевый (Аудио)',
      purple: 'Фиолетовый (Медиа)',
      yellow: 'Жёлтый (Данные)',
      blue: 'Синий',
      emerald: 'Изумрудный',
      amber: 'Янтарный',
      rose: 'Розовый',
    },
    groupColors: {
      blue: 'Синий',
      emerald: 'Изумрудный',
      amber: 'Янтарный',
      violet: 'Фиолетовый',
      rose: 'Розовый',
      slate: 'Графитовый',
    },
    newHeadingDefault: 'Новый заголовок',
    newGroupDefault: 'Новая группа',
    groupDefaultFallback: 'Группа',
    stickerHeadingFallback: 'Заголовок',
    stickerStyles: { plain: 'Текст', glass: 'Плашка', badge: 'Бейдж' },
    groupHeaderTitle:
      'Перетащите заголовок, чтобы переместить группу вместе с карточками. Двойной клик — переименовать.',
    groupDeleteFrameTitle: 'Удалить только рамку (карточки останутся)',
    groupResizeTitle: 'Потяните, чтобы изменить размер',
    stickerResizeAria: 'Изменить ширину текста',
    stickerDeleteAria: 'Удалить текст',
    ctxAddText: 'Добавить текст',
    ctxCreateGroup: 'Создать группу',
    ctxGroupSelected: (count) => `Сгруппировать выбранные (${count})`,
    ctxDeleteNode: 'Удалить ноду',
    ctxDeleteSelected: (count) => `Удалить выбранные (${count})`,
  },
  nodeLibrary: {
    title: 'Библиотека',
    closeAria: 'Закрыть библиотеку',
    searchPlaceholder: 'Поиск нод...',
    clearSearchAria: 'Очистить поиск',
    categoriesAria: 'Категории нод',
    tabAll: 'Все',
    tabFavorites: 'Избранное ★',
    tabScenes: 'Сцены',
    tabInheritance: 'Наследственность',
    tabDataAudio: 'Данные и звук',
    sortAria: 'Сортировка нод',
    sortDefault: 'По умолчанию',
    sortAlpha: 'По алфавиту',
    sortFavoritesFirst: 'Сначала избранные',
    addFavoriteAria: 'Добавить в избранное',
    removeFavoriteAria: 'Убрать из избранного',
    favoritesEmptyTitle: 'В избранном пусто',
    favoritesEmptyHint: 'Нажмите ★ на любой ноде, чтобы закрепить её здесь',
    emptyTitle: 'Ничего не найдено',
    emptyHint: 'Попробуйте другой запрос или переключите категорию',
    footerHint: 'Кликните или перетащите ноду на холст',
    presets: {
      promptTitle: 'Промпт (Режиссёр)',
      promptDesc:
        'Стартовая нода генерации: протяните жёлтый пин к 1 или нескольким Пустым сценам / Генераторам и запустите последовательную (стиль 1→2→3) или параллельную (×3) генерацию с авто-рендером.',
      emptyVideoTitle: 'Пустая сцена (+ Видео)',
      emptyVideoDesc:
        'Заготовка видео-ноды для генерации новой сцены и подключения входящих пинов (аудио, картинки, файлы, exec).',
      filterTitle: 'Фильтр наследования',
      filterDesc:
        'Вставляется в цепь белых проводов и позволяет выборочно отключать унаследованные картинки, аудио или файлы.',
      sequenceTitle: 'Склейка сцен (Sequence)',
      sequenceDesc:
        'Объединяет несколько сцен по порядку (Then 0, Then 1...) с переходами Cut, Crossfade или Whip и общей музыкой в один итоговый MP4.',
      styleTitle: 'Переменные стиля',
      styleDesc:
        'Задаёт глобальные цвета, шрифт и темп анимации. Передаётся жёлтым пином (или по наследству) как жёсткие правила визуального стиля.',
      splitterTitle: 'Нарезчик сценария',
      splitterDesc:
        'Разбивает длинный текст диктора (30–60с) или чистое аудио на сбалансированные части с таймкодами и отдельными жёлтыми/оранжевыми выходами Scene 1, 2...',
      duckingTitle: 'Приглушение музыки',
      duckingDesc:
        'Автоматически приглушает фоновую музыку во время голоса диктора и в живом предпросмотре, и при FFmpeg-рендере через sidechaincompress.',
      generatorTitle: 'Генератор (Generator)',
      generatorDesc:
        'Универсальная нода генерации и режиссёра. Выберите режим (Видео, Картинка, Промпт/Сценарий .txt или Правило .md), введите промпт прямо в карточке или нажмите «Выбрать» для чата. Подключите Empty Scene к правому жёлтому пину для пакетной генерации всех сцен.',
      subtitlesTitle: 'Стиль субтитров',
      subtitlesDesc:
        'Единые правила субтитров (пословный караоке, классические фразы, крупный заголовок или без субтитров), позиция, цвет акцента и размер шрифта для видео-сцен.',
      trimTitle: 'Обрезка и скорость',
      trimDesc:
        'Задаёт точный отрезок Start/End (сек), скорость (0.75x–1.5x) и отключение звука исходника для промпта и рендера в ffmpeg.',
      imagePrepTitle: 'Обработка фото',
      imagePrepDesc:
        'Быстрая цветокоррекция и оформление картинки (ч/б контраст, зерно плёнки, виньетка, скругление/рамка) через CSS-фильтры без Photoshop.',
      premiereXmlTitle: 'Premiere XML Cut',
      premiereXmlDesc:
        'Локальная автонарезка пауз через ffmpeg (0 ₽) ИЛИ нарезка через чат по таймкодам в валидный Final Cut Pro 7 XML (.xml) для Adobe Premiere Pro.',
    },
    extraNodes: {
      promptBadge: 'Промпт',
      promptPlaceholder: 'Общий режиссёрский промпт: темп, подача, переходы, стиль сцен...',
      promptModeSequential: 'Последовательно (стиль 1→2→3)',
      promptModeParallel: 'Параллельно (3 потока)',
      promptAutoRender: 'Auto-Render Sequence по завершении',
      promptGenerateBtn: (count) => `⚡ Сгенерировать все${count > 0 ? ` (${count})` : ''}`,
      promptNoTargets: 'Протяните жёлтый пин к сценам справа',
      promptStopProgress: (current, total) => `Стоп · ${current} / ${total}`,
      promptTargetsLabel: (count) => `Сцен подключено: ${count}`,
      sequenceBadge: 'Склейка',
      sequenceTransition: 'Переход',
      transitionCut: 'Cut',
      transitionCrossfade: 'Crossfade (0.3s)',
      transitionWhip: 'Whip / Flash (0.2s)',
      sequenceSlotsLabel: (count) => `Сцен в очереди: ${count}`,
      sequenceNoScenes: 'Подключите сцены в Then 0, Then 1...',
      sequenceGlobalAudio: 'Общий звук',
      sequenceRenderBtn: 'Склеить в MP4',
      sequenceRendering: (pct) => `Рендер ${pct}%`,
      styleBadge: 'Стиль',
      styleBg: 'Фон',
      styleAccent: 'Акцент',
      styleText: 'Текст',
      styleFont: 'Шрифт',
      styleFontInter: 'Inter / Grotesk',
      styleFontMono: 'JetBrains Mono',
      styleFontSerif: 'Editorial Serif',
      styleTempo: 'Темп',
      styleTempoCalm: 'Спокойный',
      styleTempoDynamic: 'Динамичный',
      styleTempoFast: 'Быстрая кинетика',
      splitterBadge: 'Нарезчик',
      splitterPlaceholder: 'Вставьте сценарий или текст диктора (30–60 сек)...',
      splitterDurationLabel: 'Шаг',
      splitterSplitBtn: 'Разбить сценарий',
      splitterNoChunks: 'Нажмите «Разбить сценарий», чтобы создать выходы',
      splitterChunkCount: (count) => `Частей: ${count}`,
      splitterWordsPerSec: '~2.2 сл/сек локально',
      duckingBadge: 'Дакинг',
      duckingVoice: 'Голос',
      duckingMusic: 'Музыка',
      duckingNotConnected: 'Не подключено',
      duckingLevel: 'Приглушение',
      duckingPreviewPlay: 'Превью микса',
      duckingPreviewStop: 'Стоп превью',
      duckingPreviewMissing: 'Подключите голос и музыку для превью',
      generatorBadge: 'Генератор',
      generatorModeLabel: 'Тип генерации',
      generatorModeVideo: 'Видео',
      generatorModeImage: 'Картинка',
      generatorModeMarkdown: 'Файл / Правило (.md)',
      generatorModeTxt: 'Промпт / Сценарий (.txt)',
      generatorStudioArchLabel: '🎯 Под архитектуру нод CRODS STUDIO',
      generatorStudioArchHint: 'Без лишних цветов/шрифтов — фокус на сюжете, таймингах и привязке медиа',
      generatorNamePlaceholder: 'Имя файла (необязательно)...',
      generatorContextLabel: 'Контекст',
      generatorNoContext: 'Контекст не подключён',
      subtitlesBadge: 'Субтитры',
      subtitlesStyleLabel: 'Стиль',
      subtitlesModeKaraoke: 'Пословный караоке (Active Word)',
      subtitlesModeClassic: 'Классические фразы',
      subtitlesModeHeadline: 'Крупный заголовок',
      subtitlesModeNone: 'Без субтитров',
      subtitlesPosLabel: 'Позиция',
      subtitlesPosBottom: 'Снизу (над UI TikTok)',
      subtitlesPosCenter: 'По центру',
      subtitlesPosTop: 'Сверху',
      subtitlesAccentLabel: 'Акцент',
      subtitlesSizeLabel: 'Размер',
      trimBadge: 'Обрезка',
      trimStartLabel: 'Start (сек)',
      trimEndLabel: 'End (сек)',
      trimSpeedLabel: 'Speed',
      trimMuteLabel: 'Убрать звук исходника (Mute)',
      trimSourceConnected: (name) => `Исходник: ${name}`,
      trimSourceMissing: 'Подключите видео или картинку слева',
      imagePrepBadge: 'Фото',
      imagePrepBw: 'Ч/Б контраст (Editorial B&W)',
      imagePrepGrain: 'Зерно плёнки (Grain)',
      imagePrepVignette: 'Виньетка',
      imagePrepFrame: 'Скругление / Рамка',
      imagePrepNoImage: 'Подключите картинку слева',
      xmlBadge: 'XML',
      xmlThresholdLabel: 'Порог тишины',
      xmlMinPauseLabel: 'Мин. пауза',
      xmlGenerateBtn: 'Создать XML (0 ₽)',
      xmlGenerating: 'Анализ звука...',
      xmlDownloadBtn: 'Скачать .xml',
      xmlNoSource: 'Подключите видео или аудио слева',
      xmlSourceLabel: (name) => `Медиа: ${name}`,
      xmlScriptLabel: (name) => `Сценарий: ${name}`,
      xmlReadyMeta: (clips, keptSec) => `${clips} клип. · ${keptSec}с`,
      xmlGenerateSuccess: (fileName, clips) => `Сохранено: ${fileName} (${clips} клип.)`,
    },
  },
  cards: {
    emptyScene: 'Пустая сцена',
    awaitingGeneration: 'Ожидает генерации',
    emptySceneHint: 'Протяните пины (аудио, картинку, файл) и отправьте промпт в чат',
    emptySceneTitleAttr: 'Подключите пины (аудио, картинка, файл) и введите промпт в чате',
    filterTitle: 'Фильтр наследования',
    filterBadge: 'Фильтр',
    filterCategories: {
      images: 'Картинки',
      audios: 'Аудио',
      files: 'Файлы и правила',
    },
    filterNoUpstream: 'Нет входящих ассетов',
    filterToggleAria: (label) => `Переключить ${label}`,
    generationError: 'Ошибка генерации',
    checkApiSettings: 'Проверьте настройки API-провайдера',
    zoomForPreview: 'Приблизьте для живого превью',
    generatingStage: 'Генерация сцены...',
    cancelRenderTitle: 'Стоп / Отменить рендер',
    previewNoStopHint: 'Нажмите для просмотра без остановки',
    fullscreenRenderHint: 'Нажмите для полного экрана без остановки рендера',
    fullscreenHint: 'Нажмите для полного окна предпросмотра',
    removeFromCanvasTitle: 'Убрать карточку с холста',
    audioCountSuffix: 'аудио',
    audioShort: 'Аудио',
    renameAudioPlaceholder: 'Название (напр. Приветствие)...',
    renameAudioTitle: 'Двойной клик для переименования',
    renameAudioBtn: 'Переименовать аудио',
    renameFilePlaceholder: 'Имя файла...',
    renameFileTitle: 'Двойной клик для переименования файла на диске',
    renameFileBtn: 'Переименовать файл',
    changeFormatTitle: 'Нажмите для смены формата (9:16 → 16:9 → 1:1)',
    audioTrackFallback: 'Аудиодорожка',
    audioFileFallback: 'Аудиофайл',
    ttsSynthesizing: 'Синтез речи...',
    collapseText: 'Свернуть',
    expandTextTitle: 'Нажмите, чтобы развернуть полный текст озвучки',
    copyVoiceText: 'Копировать текст',
    showFullText: 'Показать полный текст',
    play: 'Воспроизвести',
    pause: 'Пауза',
    audioScrubAria: 'Перемотка аудио',
    volumeTitle: (pct) => `Громкость: ${pct}%`,
    muteAudio: 'Выключить звук',
    unmuteAudio: 'Включить звук',
    volumeAria: 'Громкость аудио',
    restartFromZero: 'Перезапустить с 0-й секунды',
    safeZonesReels: 'Безопасные зоны Instagram Reels',
    renderVideoTooltip: 'Рендер видео (Remotion / FFmpeg) в output/',
    renderVideoAria: 'Рендер видео',
    openFullscreenTooltip: 'Открыть на весь экран',
    selectedForEdit: 'Выбрано для правки',
    selectForEdit: 'Выбрать для правки',
    timelineScrubAria: 'Перемотка таймлайна',
    cutSuffix: 'склеек',
    savingToFolder: 'Сохранение в рабочую папку...',
    expandFilePreview: 'Развернуть',
    collapseFilePreview: 'Свернуть',
    emptyFilePlaceholder: 'Введите или отредактируйте текст...',
    savedToDisk: 'Сохранено',
  },
  chat: {
    formatAria: 'Выбор формата',
    workspaceTitle: 'Рабочая папка и правила',
    workspaceActiveRules: (count) => `Рабочая папка · правил: ${count}`,
    workspaceFolderTooltip: (name) => `Рабочая папка: ${name}`,
    settingsTooltip: 'Настройки провайдера и моделей',
    collapseChatTooltip: 'Свернуть панель чата',
    newChat: 'Новый чат',
    newChatTooltip: 'Новый чат (холст сохранится)',
    costTooltip: (last, session) => `Последний запрос: ${last} · За сессию: ${session}`,
    resetCostTooltip: 'Сбросить счётчик сессии',
    emptyTitle: 'Новый проект',
    emptySubtitle: 'Опишите сцену, нарезку или текст для озвучки. Все результаты соберутся на холсте.',
    steps: {
      analyzeActive: 'Анализ запроса и привязанных пинов...',
      analyzeDone: 'Анализ запроса и привязанных пинов',
      designActive: 'Проектирование композиции и таймингов...',
      designDone: 'Проектирование композиции и таймингов',
      buildActive: 'Сборка анимации и проверка кода...',
      buildDone: 'Сборка анимации и проверка кода',
    },
    doneIn: (sec) => `Готово за ${sec} сек`,
    done: 'Готово',
    rawThinking: 'Сырой вывод рассуждений',
    stopped: 'Остановлено',
    requestStopped: 'Запрос остановлен.',
    errorLabel: 'Ошибка',
    toCard: 'К карточке',
    selectChatAria: 'Выбор чата',
    msgsCount: (count) => `${count} сообщ.`,
    renameChat: 'Переименовать чат',
    deleteChat: 'Удалить чат',
    voiceLabel: 'Голос',
    voiceModelLabel: 'Модель синтеза',
    modelPlaceholder: 'Модель',
    customVoiceIdLabel: 'Свой Voice ID (необязательно)',
    customVoiceIdPlaceholder: 'UUID из ElevenLabs',
    stability: 'Стабильность',
    similarity: 'Схожесть',
    styleEmotion: 'Эмоции',
    speed: 'Скорость',
    fillingBadge: 'заполнение',
    clearSelection: 'Снять выделение',
    detachAudio: 'Отвязать озвучку',
    videoPathFallback: 'путь',
    removeAttachment: (name) => `Удалить ${name}`,
    promptPlaceholder: 'Введите запрос',
    ttsPlaceholder: 'Введите текст для озвучки',
    voiceSettingsTooltip: 'Параметры голоса',
    charsSuffix: 'симв.',
    attachFileTooltip: 'Прикрепить файл (видео, фото, .md)',
    attachFileAria: 'Прикрепить файл',
    selectModelAria: 'Выбор модели',
    modeMediaTooltip: 'Режим: Видео / Файл',
    modeTtsTooltip: 'Режим: Озвучка (TTS)',
    stopGenTooltip: 'Остановить генерацию',
    sendTtsTooltip: 'Озвучить текст (Ctrl + Enter)',
    sendTooltip: 'Отправить',
    dropToAttach: 'Прикрепить файл к запросу',
    imgGenMeta: 'Генерация изображений',
    vidGenMeta: 'Генерация видео',
    defaultRefPrompt: 'Создай результат на основе прикреплённого референса и правил.',
  },
  settings: {
    title: 'Настройки API-провайдеров',
    closeAria: 'Закрыть настройки',
    languageLabel: 'Язык интерфейса',
    languageHint: 'Применяется ко всем панелям, нодам и модальным окнам',
    langEnglish: 'English',
    langRussian: 'Русский',
    uiEffectsLabel: 'Визуальные эффекты и стекло (Glass & Animations)',
    uiEffectsHint: 'Отключите для максимальной производительности на слабых ПК',
    uiEffectsOn: 'Вкл',
    uiEffectsOff: 'Макс. скорость',
    providerDefault: 'Провайдер',
    addProvider: 'Добавить поставщика',
    nameLabel: 'Название',
    namePlaceholder: 'Название провайдера',
    apiKeyLabel: 'API-ключ',
    apiKeyPlaceholder: 'sk-...',
    baseUrlLabel: 'Базовый URL',
    baseUrlPlaceholder: 'https://api.example.com/v1',
    routerAiHintPrefix: 'Нет ключа? ',
    routerAiHintLink: 'Зарегистрируйтесь на RouterAI и выпустите единый ключ для нейросетей и озвучки →',
    routerAiHintSuffix: '',
    showKey: 'Показать ключ',
    hideKey: 'Скрыть ключ',
    deleteProvider: 'Удалить поставщика',
    fetchModels: 'Загрузить список моделей',
    fetchErrorFallback: 'Не удалось загрузить список моделей.',
    fetchSuccess: (name, count) => `${name}: загружено моделей — ${count}. Отметьте нужные галочками.`,
    modelsHeader: (name, currency) => `Модели: ${name} (${currency} / 1M)`,
    searchModelsPlaceholder: 'Поиск модели...',
    emptyModelsBefore: 'Список моделей пуст. Нажмите «Загрузить список моделей» для',
    emptyModelsAfter: '.',
    noModelsFound: (q) => `По запросу «${q}» модели не найдены.`,
    colModel: 'Модель',
    colType: 'Тип',
    colPerUnit: 'За шт.',
    perUnitFallback: 'шт.',
    unitPriceTitle: (unit) => `Цена за единицу (${unit})`,
    loadMore: (shown, total) => `Загрузить ещё (показано ${shown} из ${total})`,
    ttsSectionTitle: 'Озвучка (TTS · ElevenLabs / OpenAI-совместимый)',
    ttsServerKeyActive: 'Подхвачен ключ сервера',
    ttsApiKeyLabel: 'TTS API-ключ (опционально, если задан на сервере)',
    ttsApiKeyPlaceholderServer: 'Используется ключ сервера (/api/tts)',
    ttsApiKeyPlaceholderLocal: 'sk-... или xi-api-key',
    ttsShowKey: 'Показать TTS ключ',
    ttsHideKey: 'Скрыть TTS ключ',
    ttsEndpointLabel: 'TTS эндпоинт / Базовый URL',
    ttsEndpointsHintPrefix: 'Поддерживаются ProxyAPI / ElevenLabs (',
    ttsEndpointsHintMid: ') и OpenAI-совм. (',
    ttsRateLabel: 'Тариф ₽ / 1000 симв.',
  },
  welcome: {
    title: 'Добро пожаловать в CRODS STUDIO',
    description:
      'Чтобы начать генерировать сцены и озвучку, зарегистрируйтесь на RouterAI, выпустите API-ключ и вставьте его в настройки студии.',
    primaryCta: 'Получить API-ключ на RouterAI',
    secondaryCta: 'Ввести ключ в Настройках',
    closeBtn: 'Закрыть',
  },
  workspace: {
    title: 'Рабочая папка и правила',
    closeAria: 'Закрыть окно рабочей папки',
    pathPlaceholder: 'Путь к папке на диске (Enter — открыть)...',
    browseBtn: 'Выбрать',
    currentLabel: 'Текущая:',
    resetBtn: 'Сбросить',
    resetTooltip: 'Сбросить рабочую папку',
    tokensSuffix: 'токенов',
    overLimitLabel: '>25k токенов',
    hiddenCount: (count) => `скрыто: ${count}`,
    searchPlaceholder: 'Поиск по имени или пути файла...',
    clearSearchAria: 'Очистить поиск',
    deselectAll: 'Снять все',
    selectVisible: 'Выбрать видимые',
    selectedOnly: 'Только выбранные',
    hideRefsAndDupes: 'Скрывать references/ и дубли',
    emptyTitle: 'Папка не подключена',
    emptyDesc:
      'Укажите путь к проекту или выберите папку — студия найдёт DESIGN.md, RULES.md, CLAUDE.md и файлы в skills/. По умолчанию включается только корневой DESIGN.md.',
    noMatches: 'Ничего не найдено по текущим фильтрам.',
    projectRoot: 'В корне проекта',
    localFolderFallback: 'Локальная папка',
    readDirError: 'Не удалось прочитать файлы выбранной папки.',
    scanDirError: 'Не удалось просканировать папку.',
    selectFolderAria: (dir) => `Выбрать все файлы в папке ${dir}`,
    deselectFolderAria: (dir) => `Снять выбор с папки ${dir}`,
  },
  deleteModal: {
    breakWiresTitle: (count) => `Разорвать выбранные связи (${count} шт.)?`,
    bulkItemsTitle: (count) => `Удалить выбранные элементы (${count} шт.)?`,
    singleCardTitle: 'Убрать карточку с холста?',
    breakWiresDesc: (count) =>
      `Выбранные Blueprint-провода (${count} шт.) будут удалены с холста. Сами карточки и их файлы останутся нетронутыми.`,
    bulkItemsDesc: 'Все выбранные элементы и подключённые к ним провода будут удалены с холста.',
    singleDeleteDiskDesc: 'Карточка и связанный файл в рабочей папке будут удалены без возможности восстановления.',
    singleKeepDiskDesc:
      'Файл в рабочей папке останется нетронутым, при необходимости вы сможете снова перетащить его на холст.',
    deleteFromDiskLabel: 'Удалить файлы с диска',
    moreItems: (count) => `и ещё ${count} шт.`,
    breakAllBtn: 'Разорвать все',
    deleteAllBtn: 'Удалить все',
    deleteForeverBtn: 'Удалить навсегда',
    removeFromCanvasBtn: 'Убрать с холста',
    kindVideo: 'видео',
    kindAudio: 'аудио',
    kindFilter: 'фильтр',
    kindFile: 'файл',
    kindText: 'текст',
  },
  deleteChatModal: {
    title: 'Удалить чат?',
    desc: 'История переписки в этом чате будет удалена безвозвратно. Все карточки и файлы на холсте останутся на месте.',
    confirmBtn: 'Удалить чат',
  },
  fullscreen: {
    previewTab: 'Плеер',
    codeTab: 'Код',
    applyCode: 'Применить код',
    fixBtn: 'Исправить',
    renderBtn: 'Рендер MP4',
    renderShort: 'Рендер',
    safeZones916: 'Безопасные зоны 9:16',
    restartFromStart: 'С начала',
    playSpace: 'Воспроизвести (Space)',
    pauseSpace: 'Пауза (Space)',
    scrubAria: 'Перемотка сцены',
    interactivePendingHint: 'Интерактивный плеер откроется сразу после генерации кода сцены.',
  },
  mixer: {
    title: 'Микшер звука перед рендером',
    subtitle: (sceneTitle) => `${sceneTitle} · настройте баланс дорожек перед экспортом MP4`,
    sceneFallback: 'Сцена',
    voiceoverLabel: 'Озвучка',
    voicePrefix: (voice) => `Голос ${voice}`,
    closeAria: 'Закрыть микшер',
    startSec: 'Старт, с',
    volume: 'Громкость',
    volumeForAria: (label) => `Громкость ${label}`,
    sfxVolumeAria: 'Громкость встроенных SFX',
    embeddedSfxTitle: 'Встроенные SFX сцены (Web Audio)',
    embeddedSfxSubtitle: 'Автозахват при рендере · синхронно с анимацией',
    zeroSec: '0.0 с',
    previewError: 'Не удалось запустить аудио-превью в браузере.',
    previewStop: (sec) => `Стоп (${sec} / 5.0с)`,
    previewMix: 'Послушать микс (5 сек)',
    startRender: 'Запустить рендер',
  },
  toasts: {
    emptySceneAdded: 'Пустая сцена добавлена и выбрана в чате',
    filterAdded: 'Фильтр наследования добавлен на холст',
    wiresBroken: (count) => `Разорвано связей: ${count} шт.`,
    wireDeleted: 'Связь удалена',
    bulkDeleted: (total, diskCount = 0) =>
      diskCount > 0 ? `Удалено элементов: ${total} (файлов с диска: ${diskCount})` : `Удалено элементов: ${total}`,
    fileDeletedFromDisk: 'Файл удалён с диска',
    corruptedBackupLoaded: 'Файл data/studio_state.json повреждён — открыта резервная копия',
    serverUnreachableBackup: 'Сервер недоступен — загружена резервная копия из браузера',
    openFolderError: 'Не удалось открыть папку на диске',
    folderOpenedPath: (path) => `Открыта папка: ${path}`,
    folderOpened: 'Папка открыта',
    localServerError: 'Не удалось связаться с локальным сервером',
    refSaved: (path) => `Референс сохранён: ${path}`,
    unsupportedExts: 'Поддерживаются .mp4, .mov, .webm, .mp3, .wav, .ogg, .png, .jpg, .xml, .json, .srt, .md',
    fileAddedAndSaved: 'Файл добавлен на холст и сохранён в папку',
    filesAddedAndSaved: (count) => `Добавлено файлов: ${count} (сохранены в папку)`,
    fileAddedCanvas: 'Файл добавлен на холст',
    filesAddedCanvas: (count) => `Добавлено файлов на холст: ${count}`,
    missingApiKeyForProvider: (name) => `Укажите API-ключ для «${name}» в настройках`,
    missingApiKeyGeneric: 'Укажите API-ключ в настройках провайдера',
    enableModelFirst: 'Загрузите и включите хотя бы одну модель в настройках',
    savedPath: (path) => `Сохранено: ${path}`,
    ttsSavedToFolder: (path) => `Озвучка сохранена в папку: ${path}`,
    ttsAddedToCanvas: 'Озвучка добавлена на холст',
    renderVideoAudioReady: (audioCount, path) => `Видео со звуком (${audioCount}) готово: ${path}`,
    renderVideoReady: (path) => `Видео готово: ${path}`,
    renderVideoFilename: (fileName) => `Видео отрендерено: ${fileName}`,
    renderCancelled: 'Рендер отменён',
    newChatCreated: 'Создан новый чистый чат — холст сохранён',
    chatDeleted: 'Чат удалён',
    stoppedByUser: 'Остановлено пользователем',
    generationErrorFallback: 'Ошибка генерации',
    ttsErrorFallback: 'Ошибка синтеза речи',
    ttsReadySummary: (voice, chars) => `Озвучка готова (${voice}, ${chars} симв.).`,
    autoFixPrompt: 'Исправь ошибку в коде этой сцены, сохраняя визуальный стиль и анимацию.',
    newSceneFallback: 'Новая сцена',
    newCardFallback: 'Новая карточка',
    generatingShort: 'Генерация...',
    localAudioLabel: 'Локальный звук',
    localFileLabel: 'Локальный файл',
    videoInWorkspaceSummary: 'Видеофайл в рабочей папке',
    imageSummary: 'Изображение',
    fileExtSummary: (ext) => `Файл .${ext}`,
    ttsVoiceSummary: (voice) => `Озвучка (${voice})`,
    resizePanelsAria: 'Изменить ширину панелей',
    readFileError: 'Не удалось прочитать файл',
    fileRenamed: (name) => `Файл переименован на диске: ${name}`,
    fileRenameError: (msg) => `Не удалось переименовать файл: ${msg}`,
    formatChanged: (fmt) => `Формат ноды: ${fmt}`,
  },
};

export const I18N_DICTIONARY: Record<StudioLanguage, StudioTranslations> = {
  en: EN,
  ru: RU,
};

export function getTranslations(lang?: StudioLanguage): StudioTranslations {
  return lang === 'ru' ? RU : EN;
}

interface I18nContextValue {
  lang: StudioLanguage;
  t: StudioTranslations;
}

const I18nContext = createContext<I18nContextValue>({
  lang: 'en',
  t: EN,
});

export const I18nProvider: React.FC<{
  lang: StudioLanguage;
  children: React.ReactNode;
}> = ({ lang, children }) => {
  const t = getTranslations(lang);
  return React.createElement(I18nContext.Provider, { value: { lang, t } }, children);
};

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

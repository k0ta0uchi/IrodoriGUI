import React, { useState, useRef, useEffect } from 'react';
import {
  Play,
  Plus,
  Trash2,
  FileAudio,
  UserCheck,
  Users,
  ChevronUp,
  ChevronDown,
  ChevronRight,
  Scissors,
  Layers,
  CheckCircle2,
  CheckSquare,
  Square,
  Download,
  Volume2,
  Sparkles,
  History,
  X,
  FileText,
  BookOpen,
  Save,
  FolderOpen,
  Copy,
  VolumeX,
  FolderDown,
  GripVertical,
  Dices,
  Search,
  ClipboardPaste,
  Undo2,
  Redo2,
  Wind,
  Hash,
  Combine,
  Quote,
  Filter,
  AlertTriangle,
  BarChart2,
  Clock,
  Wrench,
  Folder,
  MoreHorizontal,
  UserPlus,
} from 'lucide-react';
import { EmojiPalette } from '../components/EmojiPalette';
import { DropZone } from '../components/DropZone';
import { AudioPlayer } from '../components/AudioPlayer';
import { AddToCharacterModal } from '../components/AddToCharacterModal';
import { AutoplayControls } from '../components/AutoplayControls';
import { QuickSettingsBar } from '../components/QuickSettingsBar';
import { DictionaryModal } from '../components/DictionaryModal';
import { SegmentAudioBar } from '../components/SegmentAudioBar';
import { SearchReplaceModal } from '../components/SearchReplaceModal';
import { GotoLineModal } from '../components/GotoLineModal';
import { SpeakerSwapModal } from '../components/SpeakerSwapModal';
import { ScriptAnalyticsModal } from '../components/ScriptAnalyticsModal';
import { TextContextMenu, ContextMenuTarget } from '../components/TextContextMenu';
import { CandidateAudio, Character, GenerationParams, TextSegment } from '../types';
import { openFileDialog, saveFileDialog } from '../utils/dialog';
import { splitTextIntoSegments } from '../utils/textSplitter';
import { loadDictionary, applyDictionary, DictEntry } from '../utils/dictionary';
import { exportProjectSession, importProjectSession } from '../utils/projectSession';
import { parseCsvOrTsvScript, generateSrtSubtitles } from '../utils/scriptExportImport';
import { cleanScriptText } from '../utils/textCleaner';
import { buildBatchExportPlan, generateScriptTextSummary } from '../utils/batchExportAudio';
import { reorderArray } from '../utils/reorder';
import { estimateSpokenDuration } from '../utils/durationEstimator';
import { autoSplitOverlengthSegments } from '../utils/splitOverlength';
import { sanitizeAllSegments } from '../utils/textSanitizer';
import { getPinnedCharacterIds, sortCharactersWithPins } from '../utils/characterFavorites';
import { generatePlainScriptText, generateDialogueScriptText } from '../utils/scriptClipboard';
import { calculateScriptStats } from '../utils/scriptStats';
import { EMOTION_CHIPS, applyEmotionChip, resolveSegmentGenerationParams } from '../utils/emotionChips';
import { parseClipboardTextToSegments } from '../utils/clipboardImport';
import { HistoryStack } from '../utils/historyStack';
import { saveScriptDraft, loadScriptDraft, clearScriptDraft } from '../utils/draftStorage';
import { assistSegmentsPunctuation } from '../utils/punctuationAssist';
import { addPeriodsToSegments, removePeriodsFromSegments } from '../utils/periodNormalizer';
import { swapSpeakerInSegments } from '../utils/speakerSwap';
import { mergeAdjacentSegments } from '../utils/segmentMerge';
import { getApiUrl, getFileUrl } from '../utils/backendUrl';
import { batchExportAudio, ensureAudioFile, saveTextFile } from '../utils/fileIo';
import { createPreviewQueue, PreviewQueue, PreviewQueueState } from '../utils/previewQueue';
import { isSpeechCppV5Model, supportsSpeechCppVoiceCaption } from '../utils/speechCppModels';
import { stripQuotesFromSegments, wrapQuotesOnSegments } from '../utils/quoteNormalizer';
import {
  isSegmentOverlength,
  countOverlengthSegments,
  OVERLENGTH_WARNING_THRESHOLD,
} from '../utils/overlengthFilter';
import {
  SegmentStatusFilterMode,
  matchSegmentStatusFilter,
  countSegmentStatuses,
} from '../utils/segmentStatusFilter';
import { cleanRubyFromSegments, RubyCleanMode } from '../utils/rubyCleaner';
import {
  applyDurationScaleToSegments,
  applyVolumeToSegments,
} from '../utils/batchParamApply';
import { generateSilenceWavDataUrl } from '../utils/silenceWavGenerator';
import {
  getSpeakerCountsInSegments,
  isSegmentMatchingSpeaker,
  SpeakerFilterValue,
} from '../utils/speakerFilter';

const STORAGE_KEY_PROMPT_HISTORY = 'irodori_prompt_history';

interface PromptHistoryEntry {
  id: string;
  text: string;
  timestamp: string;
}

const DEFAULT_PROMPT_HISTORY: PromptHistoryEntry[] = [
  {
    id: 'default_ph_1',
    text: '低く落ち着いた大人の男性の声。低めのトーンで、深みのある穏やかな語り口。',
    timestamp: 'プリセット',
  },
  {
    id: 'default_ph_2',
    text: '深く傷つき、今にも泣き出しそうな様子。声が震えており、悲痛なトーンで弱々しく話す。',
    timestamp: 'プリセット',
  },
  {
    id: 'default_ph_3',
    text: '落ち着いた大人の女性。少し微笑みながら、親しい友人に優しく語りかけるように話す。',
    timestamp: 'プリセット',
  },
  {
    id: 'default_ph_4',
    text: '元気で明るい少女の声。弾むような高めのトーンで、楽しそうに話す。',
    timestamp: 'プリセット',
  },
  {
    id: 'default_ph_5',
    text: 'クールで知的な若い男性の声。低めの落ち着いたトーンで、淡々と語りかける。',
    timestamp: 'プリセット',
  },
  {
    id: 'default_ph_6',
    text: 'アナウンサーのように明瞭で聞き取りやすい、中立的で信頼感のあるナレーションのトーン。',
    timestamp: 'プリセット',
  },
];

interface TTSViewProps {
  onGenerate: (params: Partial<GenerationParams>) => Promise<CandidateAudio[]>;
  isGenerating: boolean;
  characters: Character[];
  setCharacters?: React.Dispatch<React.SetStateAction<Character[]>>;
  onNavigateToCharacters?: () => void;
  params: GenerationParams;
  setParams: React.Dispatch<React.SetStateAction<GenerationParams>>;
  onNavigateToSettings?: () => void;
  restoreData?: { text: string; caption?: string } | null;
  onClearRestoreData?: () => void;
  restoreText?: string | null;
  onClearRestoreText?: () => void;
  appendData?: { text: string; caption?: string; speakerId?: number } | { text: string; caption?: string; speakerId?: number }[] | null;
  onClearAppendData?: () => void;
  targetCharacterId?: string | null;
  onClearTargetCharacterId?: () => void;
}

export const TTSView: React.FC<TTSViewProps> = ({
  onGenerate,
  isGenerating,
  characters,
  setCharacters,
  onNavigateToCharacters,
  params,
  setParams,
  onNavigateToSettings,
  restoreData,
  onClearRestoreData,
  restoreText,
  onClearRestoreText,
  appendData,
  onClearAppendData,
  targetCharacterId,
  onClearTargetCharacterId,
}) => {
  const [selectedCharId, setSelectedCharId] = useState<string>('');
  const [showAddToCharacter, setShowAddToCharacter] = useState(false);
  
  const sortedCharacters = React.useMemo(() => {
    const pinnedIds = getPinnedCharacterIds();
    return sortCharactersWithPins(characters, pinnedIds);
  }, [characters]);
  
  // Multi-segment state
  const [segments, setSegments] = useState<TextSegment[]>([
    {
      id: 'seg_1',
      text: 'こんにちは、私はAIです。これは音声合成のテストです。😊',
      status: 'idle',
    },
  ]);
  const [activeSegmentId, setActiveSegmentId] = useState<string>('seg_1');

  // Undo / Redo History Stack
  const historyStackRef = useRef<HistoryStack<TextSegment[]>>(new HistoryStack<TextSegment[]>(segments, 25));
  const [canUndo, setCanUndo] = useState<boolean>(false);
  const [canRedo, setCanRedo] = useState<boolean>(false);

  const syncHistoryFlags = () => {
    setCanUndo(historyStackRef.current.canUndo());
    setCanRedo(historyStackRef.current.canRedo());
  };

  const pushSegmentsSnapshot = (nextSegments: TextSegment[]) => {
    historyStackRef.current.push(nextSegments);
    syncHistoryFlags();
  };

  const handleUndo = () => {
    const prev = historyStackRef.current.undo();
    if (prev) {
      setSegments(prev);
      syncHistoryFlags();
    }
  };

  const handleRedo = () => {
    const next = historyStackRef.current.redo();
    if (next) {
      setSegments(next);
      syncHistoryFlags();
    }
  };

  // Go to Line Modal State
  const [showGotoLineModal, setShowGotoLineModal] = useState<boolean>(false);
  const [showSpeakerSwapModal, setShowSpeakerSwapModal] = useState<boolean>(false);
  const [filterOverlengthOnly, setFilterOverlengthOnly] = useState<boolean>(false);
  const [statusFilterMode, setStatusFilterMode] = useState<SegmentStatusFilterMode>('all');
  const [speakerFilter, setSpeakerFilter] = useState<SpeakerFilterValue>('all');
  const [showScriptAnalyticsModal, setShowScriptAnalyticsModal] = useState<boolean>(false);
  // Text Context Menu State
  const [contextMenuTarget, setContextMenuTarget] = useState<ContextMenuTarget | null>(null);
  const [dictInitialWord, setDictInitialWord] = useState<string>('');

  // Keyboard shortcut listener for Undo/Redo and Go to line
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      const isInput = activeEl?.tagName === 'INPUT' || activeEl?.tagName === 'TEXTAREA';

      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        if (!isInput) {
          e.preventDefault();
          handleUndo();
        }
      } else if (
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'z')
      ) {
        if (!isInput) {
          e.preventDefault();
          handleRedo();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        setShowGotoLineModal(true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Script Draft Auto-Save & Recovery State
  const [lastSavedTime, setLastSavedTime] = useState<string | null>(null);
  const isInitialMount = useRef<boolean>(true);

  // Restore script draft on mount if available
  useEffect(() => {
    const draft = loadScriptDraft();
    if (draft && Array.isArray(draft.segments) && draft.segments.length > 0) {
      const hasMeaningfulText = draft.segments.some((s) => s.text.trim().length > 0);
      if (hasMeaningfulText) {
        setSegments(draft.segments);
        if (draft.selectedCharId) setSelectedCharId(draft.selectedCharId);
        if (draft.activeSegmentId) setActiveSegmentId(draft.activeSegmentId);
        const timeStr = new Date(draft.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        setLastSavedTime(timeStr);
        historyStackRef.current.clear(draft.segments);
        syncHistoryFlags();
      }
    }
  }, []);

  // Auto-save script draft with 1000ms debounce
  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    const hasMeaningfulText = segments.some((s) => s.text.trim().length > 0);
    if (!hasMeaningfulText) return;

    const timer = setTimeout(() => {
      saveScriptDraft({
        segments,
        selectedCharId,
        activeSegmentId,
      });
      const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      setLastSavedTime(nowStr);
    }, 1000);

    return () => clearTimeout(timer);
  }, [segments, selectedCharId, activeSegmentId]);

  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number; activeText: string } | null>(null);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  // 行のドラッグはハンドルを押したときだけ有効にする（行全体を draggable にすると、
  // 余白からの文字選択が行ドラッグとして扱われ、禁止カーソルになって選択できない）
  const [dragArmedId, setDragArmedId] = useState<string | null>(null);
  useEffect(() => {
    if (dragArmedId === null) return;
    const disarm = () => setDragArmedId(null);
    window.addEventListener('mouseup', disarm);
    return () => window.removeEventListener('mouseup', disarm);
  }, [dragArmedId]);
  const [autoScrollFollow, setAutoScrollFollow] = useState<boolean>(true);

  // Continuous Sequence Playback State
  const [isPlayingSequence, setIsPlayingSequence] = useState<boolean>(false);
  const [sequenceIndex, setSequenceIndex] = useState<number | null>(null);
  const sequenceAudioRef = useRef<HTMLAudioElement | null>(null);

  // Segment-level individual caption & acting instruction accordion state
  const [expandedCaptionSegIds, setExpandedCaptionSegIds] = useState<Set<string>>(new Set());
  const handleToggleSegmentCaption = (id: string) => {
    setExpandedCaptionSegIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  // Acting & Voice Design Caption Prompt State
  const [caption, setCaption] = useState<string>('');
  const [voiceCaption, setVoiceCaption] = useState<string>('');
  const [continueFromPrevious, setContinueFromPrevious] = useState<boolean>(false);
  const [showCaptionSection, setShowCaptionSection] = useState<boolean>(false);
  const isSpeechCppV5 = params.inference_backend === 'speech_cpp' && isSpeechCppV5Model(params.speech_cpp_model);
  const supportsVoiceCaption = params.inference_backend === 'speech_cpp' && supportsSpeechCppVoiceCaption(params.speech_cpp_model);

  // Prompt history state
  const [promptHistory, setPromptHistory] = useState<PromptHistoryEntry[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_PROMPT_HISTORY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {
      console.warn('Failed to load prompt history:', e);
    }
    return DEFAULT_PROMPT_HISTORY;
  });
  const [showHistoryMenu, setShowHistoryMenu] = useState<boolean>(false);
  const historyContainerRef = useRef<HTMLDivElement | null>(null);

  // Close history menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (historyContainerRef.current && !historyContainerRef.current.contains(e.target as Node)) {
        setShowHistoryMenu(false);
      }
    };
    if (showHistoryMenu) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [showHistoryMenu]);

  // Script Toolbar Dropdown Menu State
  const [openToolbarMenu, setOpenToolbarMenu] = useState<'textTools' | 'fileExport' | 'more' | null>(null);
  const toolbarMenusRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (toolbarMenusRef.current && !toolbarMenusRef.current.contains(e.target as Node)) {
        setOpenToolbarMenu(null);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenToolbarMenu(null);
      }
    };
    if (openToolbarMenu) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleEscape);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [openToolbarMenu]);

  const savePromptToHistory = (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed) return;

    setPromptHistory((prev) => {
      const filtered = prev.filter((p) => p.text.trim() !== trimmed);
      const newEntry: PromptHistoryEntry = {
        id: Date.now().toString(),
        text: trimmed,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      const updated = [newEntry, ...filtered].slice(0, 30);
      try {
        localStorage.setItem(STORAGE_KEY_PROMPT_HISTORY, JSON.stringify(updated));
      } catch (e) {
        console.warn('Failed to save prompt history:', e);
      }
      return updated;
    });
  };

  const deletePromptFromHistory = (id: string) => {
    setPromptHistory((prev) => {
      const updated = prev.filter((p) => p.id !== id);
      try {
        localStorage.setItem(STORAGE_KEY_PROMPT_HISTORY, JSON.stringify(updated));
      } catch (e) {
        console.warn('Failed to delete prompt from history:', e);
      }
      return updated;
    });
  };

  const clearPromptHistory = () => {
    setPromptHistory([]);
    try {
      localStorage.removeItem(STORAGE_KEY_PROMPT_HISTORY);
    } catch (e) {
      console.warn('Failed to clear prompt history:', e);
    }
  };

  // Handle history restore (both full restoreData with caption, and restoreText)
  useEffect(() => {
    if (restoreData) {
      setSegments([
        {
          id: 'seg_restored_' + Date.now(),
          text: restoreData.text,
          status: 'idle',
        },
      ]);
      setActiveSegmentId('seg_restored_' + Date.now());
      if (restoreData.caption) {
        setCaption(restoreData.caption);
        setShowCaptionSection(true);
      }
      if (onClearRestoreData) onClearRestoreData();
    } else if (restoreText) {
      setSegments([
        {
          id: 'seg_restored_' + Date.now(),
          text: restoreText,
          status: 'idle',
        },
      ]);
      setActiveSegmentId('seg_restored_' + Date.now());
      if (onClearRestoreText) onClearRestoreText();
    }
  }, [restoreData, restoreText]);

  // Handle appendData from history (add to script end)
  useEffect(() => {
    if (appendData) {
      const items = Array.isArray(appendData) ? appendData : [appendData];
      const newSegments: TextSegment[] = items.map((item, idx) => ({
        id: `seg_${Date.now()}_${idx}_${Math.random().toString(36).substring(2, 6)}`,
        text: item.text,
        caption: item.caption,
        speakerId: item.speakerId,
        status: 'idle',
      }));

      setSegments((prev) => [...prev, ...newSegments]);
      if (newSegments.length > 0) {
        setActiveSegmentId(newSegments[newSegments.length - 1].id);
        const lastWithCaption = [...newSegments].reverse().find((s) => s.caption);
        if (lastWithCaption?.caption) {
          setCaption(lastWithCaption.caption);
          setShowCaptionSection(true);
        }
      }
      if (onClearAppendData) onClearAppendData();
    }
  }, [appendData, onClearAppendData]);

  // Segment Selection & Continuous Playback & Audio Merge
  const [selectedSegmentIds, setSelectedSegmentIds] = useState<Set<string>>(new Set());
  // Selected rows whose generated voice can become a character's reference (not silence / ungenerated)
  const selectedVoiceSegments = React.useMemo(
    () =>
      segments.filter(
        (s) => selectedSegmentIds.has(s.id) && !s.isSilence && s.outputPath && !s.outputPath.startsWith('data:')
      ),
    [segments, selectedSegmentIds]
  );
  const [isPlayingAll, setIsPlayingAll] = useState<boolean>(false);
  const [currentPlayingSegmentId, setCurrentPlayingSegmentId] = useState<string | null>(null);
  const [isMerging, setIsMerging] = useState<boolean>(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // アンマウント時に連続再生を停止
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  // Shared settings
  const [refWavs, setRefWavs] = useState<string[]>([]);
  const [speakerEmbed, setSpeakerEmbed] = useState<string>('');
  const [loraAdapter, setLoraAdapter] = useState<string>('');
  const [noRef, setNoRef] = useState<boolean>(false);
  const [showEmoji, setShowEmoji] = useState<boolean>(true);
  const [autoPreview, setAutoPreview] = useState<boolean>(() => {
    return localStorage.getItem('irodori_auto_preview') === 'true';
  });
  // 自動再生は一度に 1 音声だけ（一括生成中は生成順に順番待ち、単発生成は割り込み再生）
  const previewQueueRef = useRef<PreviewQueue | null>(null);
  if (!previewQueueRef.current) previewQueueRef.current = createPreviewQueue();
  const isBatchSynthesizingRef = useRef<boolean>(false);
  // 一括生成中に停止したら、その一括生成で後から生成される音声も自動再生しない（次の一括生成で解除）
  const isBatchPreviewStoppedRef = useRef<boolean>(false);
  const batchCancelledRef = useRef<boolean>(false);
  const batchRunIdRef = useRef<number>(0);
  const currentPlayingSegVolumeRef = useRef<number>(1.0);
  const [masterVolume, setMasterVolume] = useState<number>(() => {
    const saved = parseFloat(localStorage.getItem('irodori_gui_master_volume') || '1');
    return Number.isFinite(saved) ? Math.max(0, Math.min(1, saved)) : 1.0;
  });
  const [isMasterMuted, setIsMasterMuted] = useState<boolean>(false);
  const effectiveMasterVolume = isMasterMuted ? 0 : masterVolume;
  const effectiveMasterVolumeRef = useRef<number>(effectiveMasterVolume);
  effectiveMasterVolumeRef.current = effectiveMasterVolume;
  const [previewState, setPreviewState] = useState<PreviewQueueState>(() => previewQueueRef.current!.getState());
  useEffect(() => {
    localStorage.setItem('irodori_gui_master_volume', String(masterVolume));
  }, [masterVolume]);
  useEffect(() => {
    previewQueueRef.current?.setMasterVolume(effectiveMasterVolume);
    if (audioRef.current) {
      audioRef.current.volume = Math.max(0, Math.min(1, currentPlayingSegVolumeRef.current * effectiveMasterVolume));
    }
  }, [effectiveMasterVolume]);
  useEffect(() => {
    const queue = previewQueueRef.current!;
    queue.setMasterVolume(effectiveMasterVolumeRef.current);
    const unsubscribe = queue.subscribe(setPreviewState);
    return () => {
      unsubscribe();
      queue.clear();
    };
  }, []);
  const [dictionary, setDictionary] = useState<DictEntry[]>(() => loadDictionary());
  const [showDictModal, setShowDictModal] = useState<boolean>(false);

  // Character selection auto-populates reference wavs, embed, lora, and acting prompt
  const handleSelectCharacter = (charId: string) => {
    setSelectedCharId(charId);
    if (!charId) return;

    const char = characters.find((c) => c.id === charId);
    if (char) {
      setRefWavs(char.ref_wavs || []);
      setSpeakerEmbed(char.speaker_embed || '');
      setLoraAdapter(char.lora_adapter || '');
      setNoRef(false);
      if (char.caption && char.caption.trim()) {
        setCaption(char.caption.trim());
        setShowCaptionSection(true);
      } else {
        setCaption('');
      }
    }
  };

  // Sync targetCharacterId from external trigger (e.g. CharactersView "Create Script")
  useEffect(() => {
    if (targetCharacterId) {
      handleSelectCharacter(targetCharacterId);
      onClearTargetCharacterId?.();
    }
  }, [targetCharacterId]);

  // Synchronize reference audio & settings whenever selectedCharId or characters list updates (e.g. on restore)
  useEffect(() => {
    if (selectedCharId && characters.length > 0) {
      const char = characters.find((c) => c.id === selectedCharId);
      if (char) {
        if (char.ref_wavs && char.ref_wavs.length > 0) {
          setRefWavs(char.ref_wavs);
        }
        if (char.speaker_embed) {
          setSpeakerEmbed(char.speaker_embed);
        }
        if (char.lora_adapter) {
          setLoraAdapter(char.lora_adapter);
        }
        if ((char.ref_wavs && char.ref_wavs.length > 0) || char.speaker_embed) {
          setNoRef(false);
        }
        if (char.caption && char.caption.trim() && !caption) {
          setCaption(char.caption.trim());
          setShowCaptionSection(true);
        }
      }
    }
  }, [selectedCharId, characters]);

  // Quick paste & expand script from clipboard
  const handlePasteScriptFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text || !text.trim()) {
        alert('クリップボードにテキストがありません。');
        return;
      }
      const newSegs = parseClipboardTextToSegments(text);
      if (newSegs.length === 0) {
        alert('読み込める文章が見つかりませんでした。');
        return;
      }
      const isCurrentEmpty = segments.length === 1 && !segments[0].text.trim();
      pushSegmentsSnapshot(segments);
      if (isCurrentEmpty) {
        setSegments(newSegs);
        alert(`クリップボードから ${newSegs.length} 行の台本を展開しました！`);
      } else {
        setSegments((prev) => [...prev, ...newSegs]);
        alert(`クリップボードから ${newSegs.length} 行の台本を追加しました！`);
      }
    } catch (err) {
      alert('クリップボードの読み取りに失敗しました: ' + err);
    }
  };

  // Estimate duration in seconds taking into account speed scale
  const estimateDuration = (text: string): number => {
    return estimateSpokenDuration(text, params.duration_scale);
  };

  // Comprehensive script analytics (total characters, duration, progress)
  const scriptStats = calculateScriptStats(segments, params.duration_scale || 1.0);
  const totalCharacters = scriptStats.totalCharacters;
  const totalEstimatedSeconds = scriptStats.totalEstimatedSeconds.toFixed(1);

  // Stop continuous sequence playback
  const handleStopSequencePlay = () => {
    if (sequenceAudioRef.current) {
      sequenceAudioRef.current.pause();
      sequenceAudioRef.current.currentTime = 0;
    }
    setIsPlayingSequence(false);
    setSequenceIndex(null);
  };

  // Play a specific segment in sequence
  const playSegmentAtSequenceIndex = (index: number) => {
    if (index >= segments.length) {
      handleStopSequencePlay();
      return;
    }

    const seg = segments[index];
    if (seg.muted || seg.skipped || !seg.outputPath) {
      // Find next playable
      let nextIdx = -1;
      for (let i = index + 1; i < segments.length; i++) {
        if (!segments[i].muted && !segments[i].skipped && segments[i].outputPath) {
          nextIdx = i;
          break;
        }
      }
      if (nextIdx !== -1) {
        playSegmentAtSequenceIndex(nextIdx);
      } else {
        handleStopSequencePlay();
      }
      return;
    }

    setSequenceIndex(index);
    setActiveSegmentId(seg.id);
    setIsPlayingSequence(true);

    if (sequenceAudioRef.current) {
      sequenceAudioRef.current.src = seg.outputPath.startsWith('data:')
        ? seg.outputPath
        : getFileUrl(seg.outputPath);
      sequenceAudioRef.current.play().catch((err) => {
        console.warn('Playback error during sequence:', err);
        handleStopSequencePlay();
      });
    }
  };

  // Start or toggle continuous sequence playback
  const handleToggleSequencePlay = () => {
    if (isPlayingSequence) {
      handleStopSequencePlay();
      return;
    }

    // Find the first playable segment
    const firstPlayableIdx = segments.findIndex((s) => !s.muted && !s.skipped && !!s.outputPath);
    if (firstPlayableIdx === -1) {
      alert('連続再生できる生成完了セグメントがありません。先に音声を生成してください。');
      return;
    }

    playSegmentAtSequenceIndex(firstPlayableIdx);
  };

  // Audio onEnded listener for sequence playback
  const handleSequenceAudioEnded = () => {
    if (sequenceIndex === null) return;
    let nextIdx = -1;
    for (let i = sequenceIndex + 1; i < segments.length; i++) {
      if (!segments[i].muted && !segments[i].skipped && segments[i].outputPath) {
        nextIdx = i;
        break;
      }
    }
    if (nextIdx !== -1) {
      playSegmentAtSequenceIndex(nextIdx);
    } else {
      handleStopSequencePlay();
    }
  };

  // Cleanup sequence audio on unmount
  useEffect(() => {
    return () => {
      if (sequenceAudioRef.current) {
        sequenceAudioRef.current.pause();
      }
    };
  }, []);

  // Search & Replace Modal State
  const [showSearchReplaceModal, setShowSearchReplaceModal] = useState<boolean>(false);

  const handleApplySearchReplace = (updated: TextSegment[], count: number) => {
    pushSegmentsSnapshot(segments);
    setSegments(updated);
    alert(`${count} 箇所のテキストを一括置換しました。`);
  };

  const hasOverlengthSegments = segments.some((s) => s.text.length > 256);
  const overlengthWarningCount = countOverlengthSegments(segments, OVERLENGTH_WARNING_THRESHOLD);
  const statusCounts = countSegmentStatuses(segments);
  const speakerStats = getSpeakerCountsInSegments(segments);
  const speakerIdsInScript = Object.keys(speakerStats.bySpeaker).map((k) => Number(k)).sort((a, b) => a - b);
  const hasMultipleSpeakers =
    speakerIdsInScript.length > 1 || (speakerIdsInScript.length === 1 && speakerStats.unassigned > 0);

  const handleAutoSplitOverlength = () => {
    const { updatedSegments, splitCount } = autoSplitOverlengthSegments(segments, 250);
    if (splitCount > 0) {
      pushSegmentsSnapshot(segments);
      setSegments(updatedSegments);
      alert(`${splitCount} 件の長文セグメントを自然な文章単位に自動分割しました。`);
    } else {
      alert('256文字を超えているセグメントはありません。');
    }
  };

  // Copy Full Script to Clipboard (with or without speaker names)
  const handleCopyScriptText = (includeSpeakers: boolean = false) => {
    const text = includeSpeakers
      ? generateDialogueScriptText(segments, characters)
      : generatePlainScriptText(segments);
    if (!text) {
      alert('コピーする台本テキストがありません。');
      return;
    }
    navigator.clipboard.writeText(text);
    alert(
      includeSpeakers
        ? `話者名付き台本 (${segments.length} 行) をクリップボードにコピーしました！`
        : `プレーン台本 (${segments.length} 行) をクリップボードにコピーしました！`
    );
  };

  // Import script from .txt, .md, .csv, .tsv
  const handleImportTextFile = async () => {
    const paths = await openFileDialog({
      title: '台本ファイル (.txt / .md / .csv / .tsv) をインポート',
      filterName: 'Script Files',
      extensions: ['txt', 'md', 'csv', 'tsv', 'text'],
      multiple: false,
    });
    if (paths.length > 0) {
      try {
        const filePath = paths[0];
        const res = await fetch(getFileUrl(filePath));
        const content = await res.text();
        if (content && content.trim()) {
          const isCsvOrTsv = filePath.endsWith('.csv') || filePath.endsWith('.tsv');
          let newSegs: TextSegment[] = [];

          if (isCsvOrTsv) {
            const parsedRows = parseCsvOrTsvScript(content);
            newSegs = parsedRows.map((row, idx) => ({
              id: `seg_imported_${Date.now()}_${idx}`,
              text: row.text,
              status: 'idle',
            }));
            if (parsedRows[0]?.caption) {
              setCaption(parsedRows[0].caption);
              setShowCaptionSection(true);
            }
          } else {
            const splitStrings = splitTextIntoSegments(content);
            newSegs = splitStrings.map((txt, idx) => ({
              id: `seg_imported_${Date.now()}_${idx}`,
              text: txt,
              status: 'idle',
            }));
          }

          if (newSegs.length > 0) {
            setSegments(newSegs);
            setSelectedSegmentIds(new Set());
            alert(`台本をインポートしました！ (${newSegs.length} 行)`);
          }
        }
      } catch (err: any) {
        console.error('Failed reading text file:', err);
        alert('テキストファイルの読み込みに失敗しました: ' + (err.message || err));
      }
    }
  };

  // Save project session (.irodori)
  const handleSaveProject = async () => {
    if (segments.length === 0) return;
    const jsonStr = exportProjectSession(segments, caption, selectedCharId);
    const savePath = await saveFileDialog({
      title: 'Irodori プロジェクトを保存',
      defaultName: `project_${new Date().toISOString().slice(0, 10)}.irodori`,
      filterName: 'Irodori Project (*.irodori, *.json)',
      extensions: ['irodori', 'json'],
    });
    if (!savePath) return;

    try {
      const data = await saveTextFile(savePath, jsonStr);
      if (data.status === 'success') {
        alert(`プロジェクトを保存しました！\n${data.path}`);
      } else {
        alert(`保存エラー: ${data.error || '不明なエラー'}`);
      }
    } catch (e: any) {
      alert(`保存エラー: ${e.message || e}`);
    }
  };

  // Load project session (.irodori)
  const handleLoadProject = async () => {
    const paths = await openFileDialog({
      title: 'Irodori プロジェクトファイルを開く',
      filterName: 'Irodori Project (*.irodori, *.json)',
      extensions: ['irodori', 'json'],
      multiple: false,
    });
    if (paths.length === 0) return;

    try {
      const res = await fetch(getFileUrl(paths[0]));
      const content = await res.text();
      const session = importProjectSession(content);
      if (session && session.segments.length > 0) {
        setSegments(session.segments);
        if (session.caption) {
          setCaption(session.caption);
          setShowCaptionSection(true);
        }
        if (session.selectedCharId) {
          handleSelectCharacter(session.selectedCharId);
        }
        alert(`プロジェクト「${session.projectName}」を復元しました (${session.segments.length} 行)`);
      } else {
        alert('有効なプロジェクトデータが見つかりませんでした。');
      }
    } catch (e: any) {
      alert(`プロジェクト読込エラー: ${e.message || e}`);
    }
  };

  // Export SRT Subtitles
  const handleExportSrt = async () => {
    const generatedSegs = segments.filter((s) => s.outputPath);
    if (generatedSegs.length === 0) {
      alert('書き出す音声がありません。音声を生成してから実行してください。');
      return;
    }

    const srtItems = generatedSegs.map((s) => ({
      text: s.text,
      durationSec: estimateDuration(s.text),
    }));

    const srtContent = generateSrtSubtitles(srtItems, 0.15);
    const savePath = await saveFileDialog({
      title: 'SRT 字幕ファイルを保存',
      defaultName: `subtitles_${new Date().toISOString().slice(0, 10)}.srt`,
      filterName: 'SRT Subtitle File (*.srt)',
      extensions: ['srt'],
    });
    if (!savePath) return;

    try {
      const data = await saveTextFile(savePath, srtContent);
      if (data.status === 'success') {
        alert(`SRT 字幕ファイルを保存しました！ (${generatedSegs.length} 件)\n${data.path}`);
      } else {
        alert(`保存エラー: ${data.error || '不明なエラー'}`);
      }
    } catch (e: any) {
      alert(`保存エラー: ${e.message || e}`);
    }
  };

  // Segment Selection Handlers
  const handleToggleSelect = (id: string) => {
    setSelectedSegmentIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleSelectAll = () => {
    setSelectedSegmentIds(new Set(segments.map((s) => s.id)));
  };

  const handleDeselectAll = () => {
    setSelectedSegmentIds(new Set());
  };

  // Delete all selected segments (keep at least 1)
  const handleDeleteSelectedSegments = () => {
    if (selectedSegmentIds.size === 0) return;
    if (segments.length <= selectedSegmentIds.size) {
      if (window.confirm(`選択した ${selectedSegmentIds.size} 件のセグメントを削除して初期化しますか？`)) {
        handleClearAllSegments();
      }
      return;
    }
    if (window.confirm(`選択した ${selectedSegmentIds.size} 件のセグメントを一括削除しますか？`)) {
      pushSegmentsSnapshot(segments);
      setSegments((prev) => prev.filter((s) => !selectedSegmentIds.has(s.id)));
      setSelectedSegmentIds(new Set());
    }
  };

  // Toggle mute on all selected segments
  const handleToggleMuteSelectedSegments = () => {
    if (selectedSegmentIds.size === 0) return;
    // Check if any selected segment is unmuted
    const hasUnmuted = segments.some((s) => selectedSegmentIds.has(s.id) && !s.muted);
    pushSegmentsSnapshot(segments);
    setSegments((prev) =>
      prev.map((s) => (selectedSegmentIds.has(s.id) ? { ...s, muted: hasUnmuted } : s))
    );
  };

  // Sanitize all segments (full-width to half-width, strip invisible chars)
  const handleSanitizeScript = () => {
    const { updatedSegments, modifiedCount } = sanitizeAllSegments(segments);
    if (modifiedCount > 0) {
      pushSegmentsSnapshot(segments);
      setSegments(updatedSegments);
      alert(`${modifiedCount} 件のセグメントの全角英数・不要空白をクリーンアップしました！`);
    } else {
      alert('台本テキストはすでに最適化されています。修正対象の全角英数や不要空白は見つかりませんでした。');
    }
  };

  // Natural phrasing and breath punctuation assist
  const handleAssistPunctuation = () => {
    const { updatedSegments, totalInserted, modifiedCount } = assistSegmentsPunctuation(segments);
    if (totalInserted > 0) {
      pushSegmentsSnapshot(segments);
      setSegments(updatedSegments);
      alert(`${modifiedCount} 件のセグメントに合計 ${totalInserted} 箇所の読点（、）を補正挿入しました。\n発話の息継ぎとリズムが向上します。`);
    } else {
      alert('すべてのセグメントで適切な読点・区切りが設定されています。');
    }
  };

  // Jump to specific line (0-indexed)
  const handleJumpToLine = (lineIndex: number) => {
    const target = segments[lineIndex];
    if (target) {
      setActiveSegmentId(target.id);
      setTimeout(() => {
        const elem = document.getElementById(`tts-seg-${target.id}`);
        if (elem) {
          elem.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 50);
    }
  };

  // Add trailing period ('。') to segments
  const handleAddPeriods = () => {
    const { updatedSegments, modifiedCount } = addPeriodsToSegments(segments);
    if (modifiedCount > 0) {
      pushSegmentsSnapshot(segments);
      setSegments(updatedSegments);
      alert(`${modifiedCount} 件のセグメント末尾に句点（。）を付与しました！\n文末の落ち着いたイントネーションになります。`);
    } else {
      alert('すべてのセグメントの末尾に既に句読点（。！？等）が設定されています。');
    }
  };

  // Remove trailing period ('。') from segments
  const handleRemovePeriods = () => {
    const { updatedSegments, modifiedCount } = removePeriodsFromSegments(segments);
    if (modifiedCount > 0) {
      pushSegmentsSnapshot(segments);
      setSegments(updatedSegments);
      alert(`${modifiedCount} 件のセグメント末尾の句点（。）を除去しました！`);
    } else {
      alert('末尾に句点（。）があるセグメントはありませんでした。');
    }
  };

  // Bulk swap speaker in script
  const handleApplySpeakerSwap = (fromSpeakerId: number | undefined, toSpeakerId: number | undefined) => {
    const { updatedSegments, swappedCount } = swapSpeakerInSegments(segments, fromSpeakerId, toSpeakerId);
    if (swappedCount > 0) {
      pushSegmentsSnapshot(segments);
      setSegments(updatedSegments);
      alert(`${swappedCount} 件のセグメントの話者を一括置換しました！`);
    }
  };

  // Merge segment with adjacent next segment
  const handleMergeSegmentWithNext = (index: number) => {
    if (index >= segments.length - 1) return;
    pushSegmentsSnapshot(segments);
    const { updatedSegments, success } = mergeAdjacentSegments(segments, index);
    if (success) {
      setSegments(updatedSegments);
    }
  };

  // Strip outer quotes from segments
  const handleStripQuotes = () => {
    const { updatedSegments, modifiedCount } = stripQuotesFromSegments(segments);
    if (modifiedCount > 0) {
      pushSegmentsSnapshot(segments);
      setSegments(updatedSegments);
      alert(`${modifiedCount} 件のセグメントから外側の括弧（「」『』等）を除去しました！\nTTSの読み上げ精度が向上します。`);
    } else {
      alert('外側に括弧が付いているセグメントはありませんでした。');
    }
  };

  // Wrap segments in Japanese quotes
  const handleWrapQuotes = () => {
    const { updatedSegments, modifiedCount } = wrapQuotesOnSegments(segments);
    if (modifiedCount > 0) {
      pushSegmentsSnapshot(segments);
      setSegments(updatedSegments);
      alert(`${modifiedCount} 件のセグメントをかぎ括弧（「」）で囲みました！`);
    } else {
      alert('すべてのセグメントが既にかぎ括弧等で囲まれています。');
    }
  };

  // Clean furigana / ruby annotations from segments
  const handleCleanRuby = (mode: RubyCleanMode = 'keep_kanji') => {
    const isTargeted = selectedSegmentIds.size > 0;
    const { updatedSegments, modifiedCount } = cleanRubyFromSegments(
      segments,
      mode,
      isTargeted ? selectedSegmentIds : undefined
    );
    if (modifiedCount > 0) {
      pushSegmentsSnapshot(segments);
      setSegments(updatedSegments);
      alert(
        mode === 'keep_kanji'
          ? `${modifiedCount} 件のセグメントからルビ・読み仮名記号を除去し、漢字表記に統一しました！`
          : `${modifiedCount} 件のセグメントの漢字をルビ（読み仮名）に置き換えました！`
      );
    } else {
      alert('整形対象となるルビ記法（青空文庫形式《》や丸括弧（）など）は見つかりませんでした。');
    }
  };

  // Bulk apply durationScale override to selected segments
  const handleBulkApplyDurationScale = (durationScale: number) => {
    if (selectedSegmentIds.size === 0) return;
    const { updatedSegments, modifiedCount } = applyDurationScaleToSegments(
      segments,
      durationScale,
      selectedSegmentIds
    );
    if (modifiedCount > 0) {
      pushSegmentsSnapshot(segments);
      setSegments(updatedSegments);
      alert(`選択した ${modifiedCount} 行の話速を ${durationScale}x に一括変更しました。`);
    }
  };

  // Bulk apply volume override to selected segments
  const handleBulkApplyVolume = (volume: number) => {
    if (selectedSegmentIds.size === 0) return;
    const { updatedSegments, modifiedCount } = applyVolumeToSegments(
      segments,
      volume,
      selectedSegmentIds
    );
    if (modifiedCount > 0) {
      pushSegmentsSnapshot(segments);
      setSegments(updatedSegments);
      alert(`選択した ${modifiedCount} 行の音量を ${Math.round(volume * 100)}% に一括変更しました。`);
    }
  };

  // Continuous Sequential Playback
  const handlePlayAll = () => {
    const generatedSegs = segments.filter((s) => s.outputPath);
    if (generatedSegs.length === 0) {
      alert('再生可能な音声がありません。先に音声を生成してください。');
      return;
    }

    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    previewQueueRef.current?.clear();

    setIsPlayingAll(true);
    let currentIndex = 0;

    const playNext = () => {
      if (currentIndex >= generatedSegs.length) {
        setIsPlayingAll(false);
        setCurrentPlayingSegmentId(null);
        audioRef.current = null;
        return;
      }

      const currentSeg = generatedSegs[currentIndex];
      setCurrentPlayingSegmentId(currentSeg.id);

      // 自動スクロール
      const elem = document.getElementById(`tts-seg-${currentSeg.id}`);
      if (elem) {
        elem.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }

      const url = currentSeg.outputPath!.startsWith('data:')
        ? currentSeg.outputPath!
        : getFileUrl(currentSeg.outputPath!);
      const audio = new Audio(url);
      const segVol = Math.min(1.0, currentSeg.volume ?? 1.0);
      currentPlayingSegVolumeRef.current = segVol;
      audio.volume = Math.max(0, Math.min(1, segVol * effectiveMasterVolumeRef.current));
      audioRef.current = audio;

      audio.onended = () => {
        currentIndex++;
        playNext();
      };

      audio.onerror = (e) => {
        console.error('Playback error for segment:', currentSeg.id, e);
        currentIndex++;
        playNext();
      };

      audio.play().catch((err) => {
        console.warn('Play prevented or interrupted:', err);
        currentIndex++;
        playNext();
      });
    };

    playNext();
  };

  const handleStopAll = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    setIsPlayingAll(false);
    setCurrentPlayingSegmentId(null);
  };

  // Export Selected Segments Merged to Single WAV
  const handleExportMergedWav = async () => {
    const selectedPaths = segments
      .filter((s) => selectedSegmentIds.has(s.id) && s.outputPath)
      .map((s) => s.outputPath!);

    if (selectedPaths.length === 0) {
      alert('結合する音声が選択されていません。');
      return;
    }

    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const timestamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const defaultFileName = `irodori_merged_${timestamp}.wav`;

    const savePath = await saveFileDialog({
      title: '結合したWAVファイルの保存先を選択',
      defaultName: defaultFileName,
      filterName: 'WAV Audio File',
      extensions: ['wav'],
    });

    if (!savePath) return;

    setIsMerging(true);
    try {
      // Silence segments hold data URLs; write them out so the merge keeps the pauses.
      const mergePaths = await Promise.all(selectedPaths.map(ensureAudioFile));
      const res = await fetch(getApiUrl('/api/merge_wavs'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paths: mergePaths,
          output_path: savePath,
          silence_ms: 150,
        }),
      });

      const data = await res.json();
      if (data.status === 'success') {
        alert(`選択した ${selectedPaths.length} 件の音声を結合・保存しました！\n保存先: ${data.output_path}`);
      } else {
        alert(`結合エラー: ${data.error || '不明なエラーが発生しました'}`);
      }
    } catch (err: any) {
      alert(`通信エラー: ${err.message || err}`);
    } finally {
      setIsMerging(false);
    }
  };

  // Segment Management
  const handleAddSegment = (initialText: string = '') => {
    pushSegmentsSnapshot(segments);
    const newSeg: TextSegment = {
      id: Math.random().toString(36).substring(2, 9),
      text: initialText,
      status: 'idle',
    };
    setSegments((prev) => [...prev, newSeg]);
    setActiveSegmentId(newSeg.id);
  };

  const handleRemoveSegment = (id: string) => {
    if (segments.length <= 1) return;
    pushSegmentsSnapshot(segments);
    setSegments((prev) => prev.filter((s) => s.id !== id));
    setSelectedSegmentIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const handleUpdateSegment = (id: string, text: string) => {
    setSegments((prev) =>
      prev.map((s) => (s.id === id ? { ...s, text } : s))
    );
  };

  const handleMoveSegmentUp = (index: number) => {
    if (index <= 0) return;
    pushSegmentsSnapshot(segments);
    setSegments((prev) => {
      const next = [...prev];
      const temp = next[index - 1];
      next[index - 1] = next[index];
      next[index] = temp;
      return next;
    });
  };

  const handleMoveSegmentDown = (index: number) => {
    if (index >= segments.length - 1) return;
    pushSegmentsSnapshot(segments);
    setSegments((prev) => {
      const next = [...prev];
      const temp = next[index + 1];
      next[index + 1] = next[index];
      next[index] = temp;
      return next;
    });
  };

  const handleDuplicateSegment = (index: number) => {
    const src = segments[index];
    if (!src) return;
    pushSegmentsSnapshot(segments);
    const newSeg: TextSegment = {
      ...src,
      id: Math.random().toString(36).substring(2, 9),
      outputPath: undefined,
      status: 'idle',
    };
    setSegments((prev) => {
      const next = [...prev];
      next.splice(index + 1, 0, newSeg);
      return next;
    });
    setActiveSegmentId(newSeg.id);
  };

  const handleInsertSegmentBelow = (index: number) => {
    const current = segments[index];
    pushSegmentsSnapshot(segments);
    const newSeg: TextSegment = {
      id: Math.random().toString(36).substring(2, 9),
      text: '',
      speakerId: current?.speakerId,
      status: 'idle',
    };
    setSegments((prev) => {
      const next = [...prev];
      next.splice(index + 1, 0, newSeg);
      return next;
    });
    setActiveSegmentId(newSeg.id);
  };

  const handleInsertSilenceSegmentBelow = (index: number, duration: number = 0.5) => {
    pushSegmentsSnapshot(segments);
    const dataUrl = generateSilenceWavDataUrl(duration);
    const newSeg: TextSegment = {
      id: `silence_${Math.random().toString(36).substring(2, 9)}`,
      text: `[無音: ${duration}秒]`,
      isSilence: true,
      silenceDuration: duration,
      outputPath: dataUrl,
      status: 'done',
    };
    setSegments((prev) => {
      const next = [...prev];
      next.splice(index + 1, 0, newSeg);
      return next;
    });
    setActiveSegmentId(newSeg.id);
  };

  const handleUpdateSilenceDuration = (id: string, duration: number) => {
    const dataUrl = generateSilenceWavDataUrl(duration);
    setSegments((prev) =>
      prev.map((s) =>
        s.id === id
          ? {
              ...s,
              text: `[無音: ${duration}秒]`,
              silenceDuration: duration,
              outputPath: dataUrl,
            }
          : s
      )
    );
  };

  const handleCleanSegmentText = (id: string) => {
    const seg = segments.find((s) => s.id === id);
    if (!seg || !seg.text) return;
    pushSegmentsSnapshot(segments);
    const cleaned = cleanScriptText(seg.text);
    handleUpdateSegment(id, cleaned);
  };

  const handleBulkSetSpeaker = (speakerId: number | undefined) => {
    if (selectedSegmentIds.size === 0) return;
    pushSegmentsSnapshot(segments);
    setSegments((prev) =>
      prev.map((s) => (selectedSegmentIds.has(s.id) ? { ...s, speakerId } : s))
    );
  };

  // Smart Split
  const handleAutoSplitSegment = (id: string) => {
    const target = segments.find((s) => s.id === id);
    if (!target || !target.text.trim()) return;

    const splitTexts = splitTextIntoSegments(target.text);
    if (splitTexts.length <= 1) return;

    pushSegmentsSnapshot(segments);
    const targetIdx = segments.findIndex((s) => s.id === id);
    const newSegs: TextSegment[] = splitTexts.map((txt) => ({
      id: Math.random().toString(36).substring(2, 9),
      text: txt,
      status: 'idle',
    }));

    setSegments((prev) => [
      ...prev.slice(0, targetIdx),
      ...newSegs,
      ...prev.slice(targetIdx + 1),
    ]);
  };

  const handlePasteOnSegment = (id: string, e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const pastedText = e.clipboardData.getData('text');
    if (pastedText) {
      // 貼り付けられたテキストを感情表現を含む発話単位で自動分割
      const splitTexts = splitTextIntoSegments(pastedText);
      if (splitTexts.length > 1) {
        e.preventDefault();
        const targetIdx = segments.findIndex((s) => s.id === id);
        const newSegs: TextSegment[] = splitTexts.map((txt) => ({
          id: Math.random().toString(36).substring(2, 9),
          text: txt,
          status: 'idle',
        }));

        setSegments((prev) => [
          ...prev.slice(0, targetIdx),
          ...newSegs,
          ...prev.slice(targetIdx + 1),
        ]);
      }
    }
  };

  const handleInsertEmoji = (emoji: string) => {
    if (!activeSegmentId) return;
    setSegments((prev) =>
      prev.map((s) => (s.id === activeSegmentId ? { ...s, text: s.text + emoji } : s))
    );
  };

  // Reference Audio Handlers
  const handleAddRefWav = async () => {
    const paths = await openFileDialog({
      title: '参照音声ファイルを選択',
      filterName: 'Audio Files',
      extensions: ['wav', 'mp3', 'flac'],
      multiple: true,
    });
    if (paths.length > 0) {
      setRefWavs((prev) => [...prev, ...paths]);
      setNoRef(false);
    }
  };

  const handleSelectSpeakerEmbed = async () => {
    const paths = await openFileDialog({
      title: 'Speaker Embedding を選択',
      filterName: 'Speaker Embedding',
      extensions: ['safetensors', 'pt'],
      multiple: false,
    });
    if (paths.length > 0) {
      setSpeakerEmbed(paths[0]);
      setNoRef(false);
    }
  };

  const handleRefWavsDropped = (files: string[]) => {
    setRefWavs((prev) => [...prev, ...files]);
    setNoRef(false);
  };

  const handleSpeakerEmbedDropped = (files: string[]) => {
    if (files.length > 0) {
      setSpeakerEmbed(files[0]);
      setNoRef(false);
    }
  };

  const handleRemoveWav = (index: number) => {
    setRefWavs((prev) => prev.filter((_, i) => i !== index));
  };

  const handleMoveWavUp = (index: number) => {
    if (index <= 0) return;
    setRefWavs((prev) => {
      const next = [...prev];
      const temp = next[index - 1];
      next[index - 1] = next[index];
      next[index] = temp;
      return next;
    });
  };

  const handleMoveWavDown = (index: number) => {
    if (index >= refWavs.length - 1) return;
    setRefWavs((prev) => {
      const next = [...prev];
      const temp = next[index + 1];
      next[index + 1] = next[index];
      next[index] = temp;
      return next;
    });
  };

  // Single Segment Synthesis
  const handleSynthesizeSingle = async (segId: string, options?: { batchRunId?: number }) => {
    const seg = segments.find((s) => s.id === segId);
    if (!seg || !seg.text.trim()) return;

    // Save prompt to history if caption is used
    if (caption.trim()) {
      savePromptToHistory(caption);
    }

    setSegments((prev) =>
      prev.map((s) => (s.id === segId ? { ...s, status: 'generating' } : s))
    );

    // 単語読み替え辞書を適用（台本の文字は保持したまま、推論入力のみ変換）
    const textToSynthesize = applyDictionary(seg.text, dictionary);

    // セグメントまたは選択中キャラクターの参照音声・プロンプトを優先解決
    const activeChar = (seg.speakerId !== undefined && seg.speakerId !== null)
      ? characters.find((c) => c.speaker_id === seg.speakerId)
      : (selectedCharId ? characters.find((c) => c.id === selectedCharId) : undefined);

    const targetRefWavs = (activeChar && activeChar.ref_wavs && activeChar.ref_wavs.length > 0)
      ? activeChar.ref_wavs
      : refWavs;
    const targetSpeakerEmbed = (activeChar && activeChar.speaker_embed)
      ? activeChar.speaker_embed
      : speakerEmbed;
    const targetLoraAdapter = (activeChar && activeChar.lora_adapter)
      ? activeChar.lora_adapter
      : loraAdapter;

    // セグメント固有の指示プロンプトおよび話速スケールの優先解決
    let finalCaption = (seg.caption && seg.caption.trim()) ? seg.caption.trim() : (caption.trim() ? caption.trim() : undefined);
    if (!finalCaption && activeChar && activeChar.caption && activeChar.caption.trim()) {
      finalCaption = activeChar.caption.trim();
    }
    const finalDurationScale = (typeof seg.durationScale === 'number' && seg.durationScale > 0) ? seg.durationScale : params.duration_scale;

    const hasReferenceVoice = targetRefWavs.length > 0 || Boolean(targetSpeakerEmbed);
    let origAudio: string | undefined;
    let origText: string | undefined;
    if (isSpeechCppV5 && continueFromPrevious) {
      const idx = segments.findIndex((s) => s.id === segId);
      const prevDone = idx > 0
        ? [...segments.slice(0, idx)].reverse().find((s) => s.status === 'done' && s.outputPath && s.text.trim())
        : undefined;
      if (prevDone?.outputPath) {
        origAudio = prevDone.outputPath;
        origText = applyDictionary(prevDone.text, dictionary);
      }
    }

    const candidates = await onGenerate({
      text: textToSynthesize,
      caption: finalCaption,
      voice_caption: supportsVoiceCaption && !hasReferenceVoice && voiceCaption.trim() ? voiceCaption.trim() : undefined,
      original_audio: origAudio,
      original_text: origText,
      duration_scale: finalDurationScale,
      ref_wavs: targetRefWavs.length > 0 ? targetRefWavs : undefined,
      speaker_embed: targetSpeakerEmbed ? targetSpeakerEmbed : undefined,
      lora_adapter: targetLoraAdapter ? targetLoraAdapter : undefined,
      no_ref: !hasReferenceVoice,
      character_id: activeChar?.id,
      speaker_id: activeChar?.speaker_id,
    } as any);

    if (candidates && candidates.length > 0) {
      const generatedAudioPath = candidates[0].path;
      setSegments((prev) =>
        prev.map((s) =>
          s.id === segId ? { ...s, status: 'done', outputPath: generatedAudioPath } : s
        )
      );
      setSelectedSegmentIds((prev) => new Set([...prev, segId]));

      // 一括生成が停止済みなら自動再生キューに積まない
      const batchStopped =
        options?.batchRunId !== undefined &&
        (batchCancelledRef.current || batchRunIdRef.current !== options.batchRunId);
      const previewStopped = batchStopped || (isBatchSynthesizingRef.current && isBatchPreviewStoppedRef.current);
      if (autoPreview && previewQueueRef.current && !previewStopped) {
        try {
          const audioUrl = getFileUrl(generatedAudioPath);
          const volume = seg.volume ?? 1.0;
          const label = `#${segments.findIndex((s) => s.id === segId) + 1}`;
          if (isBatchSynthesizingRef.current) {
            previewQueueRef.current.enqueue(audioUrl, volume, label);
          } else {
            previewQueueRef.current.playNow(audioUrl, volume, label);
          }
        } catch (err) {
          console.warn('Auto preview error:', err);
        }
      }
    } else {
      setSegments((prev) =>
        prev.map((s) => (s.id === segId ? { ...s, status: 'error' } : s))
      );
    }
  };

  // Clear all segments to clean state
  const handleClearAllSegments = () => {
    if (segments.length === 1 && !segments[0].text.trim() && !segments[0].outputPath) return;
    if (window.confirm('すべての台本セグメントを初期状態（1行）にリセットしますか？\n（入力した文章と生成結果はクリアされます）')) {
      pushSegmentsSnapshot(segments);
      clearScriptDraft();
      setLastSavedTime(null);
      setSegments([
        {
          id: Math.random().toString(36).substring(2, 9),
          text: '',
          status: 'idle',
        },
      ]);
      setSelectedSegmentIds(new Set());
    }
  };

  // Toggle segment mute (skip generation)
  const handleToggleMuteSegment = (id: string) => {
    setSegments((prev) =>
      prev.map((s) => (s.id === id ? { ...s, muted: !s.muted } : s))
    );
  };

  // Batch Export all generated WAVs sequentially into chosen folder
  const handleBatchExportWavs = async () => {
    const validItems = buildBatchExportPlan(segments);
    if (validItems.length === 0) {
      alert('書き出し可能な生成済み音声がありません。');
      return;
    }

    const targetDir = await openFileDialog({
      title: '連番音声の保存先フォルダを選択',
      directory: true,
      multiple: false,
    });
    if (!targetDir || targetDir.length === 0) return;

    const destDir = targetDir[0];
    const scriptSummary = generateScriptTextSummary(validItems);

    try {
      // Silence segments hold data URLs; write them out so the numbering has no gaps.
      const sourcePaths = await Promise.all(validItems.map((item) => ensureAudioFile(item.sourcePath)));
      const payload = {
        destination_dir: destDir,
        items: validItems.map((item, i) => ({
          source_path: sourcePaths[i],
          target_name: item.targetFileName,
        })),
        script_text: scriptSummary,
      };

      const data = await batchExportAudio(payload.destination_dir, payload.items, payload.script_text);
      if (data.status === 'success') {
        const missing = validItems.length - (data.copied_count ?? 0);
        alert(
          `全 ${data.copied_count} 件の連番WAVと台本リストを保存しました！\n保存先: ${destDir}` +
            (missing > 0 ? `\n※ 元の音声ファイルが見つからなかった ${missing} 件は書き出せませんでした。` : '')
        );
      } else {
        alert('書き出しエラー: ' + (data.error || '不明なエラー'));
      }
    } catch (e: any) {
      alert('通信エラー: ' + e);
    }
  };

  // Stop Batch Synthesis & Playback immediately
  const handleStopBatchSynthesis = () => {
    batchCancelledRef.current = true;
    batchRunIdRef.current += 1;
    isBatchPreviewStoppedRef.current = true;
    isBatchSynthesizingRef.current = false;
    previewQueueRef.current?.clear();
    handleStopAll();
    setBatchProgress(null);
    setSegments((prev) =>
      prev.map((s) =>
        s.status === 'generating' ? { ...s, status: s.outputPath ? 'done' : 'idle' } : s
      )
    );
  };

  // Batch Synthesis All Segments with Realtime Progress
  const handleSynthesizeAll = async () => {
    const validSegs = segments.filter((s) => s.text.trim() && !s.muted && !s.isSilence);
    if (validSegs.length === 0) return;

    previewQueueRef.current?.clear();
    batchCancelledRef.current = false;
    const runId = ++batchRunIdRef.current;
    isBatchPreviewStoppedRef.current = false;
    isBatchSynthesizingRef.current = true;
    try {
      for (let i = 0; i < validSegs.length; i++) {
        if (batchCancelledRef.current || batchRunIdRef.current !== runId) break;
        const seg = validSegs[i];
        setBatchProgress({
          current: i + 1,
          total: validSegs.length,
          activeText: seg.text.slice(0, 24) + (seg.text.length > 24 ? '...' : ''),
        });
        await handleSynthesizeSingle(seg.id, { batchRunId: runId });
        if (batchCancelledRef.current || batchRunIdRef.current !== runId) break;
      }
    } finally {
      if (batchRunIdRef.current === runId) {
        isBatchSynthesizingRef.current = false;
        isBatchPreviewStoppedRef.current = false;
        setBatchProgress(null);
      }
    }
  };

  const handleSynthesizeSingleWithNewSeed = async (segId: string) => {
    const newSeed = Math.floor(Math.random() * 1000000);
    setParams((prev) => ({ ...prev, seed: newSeed }));
    await handleSynthesizeSingle(segId);
  };

  // Auto-scroll to active or generating segment if enabled
  useEffect(() => {
    if (!autoScrollFollow) return;
    const targetId = batchProgress
      ? segments[batchProgress.current - 1]?.id
      : activeSegmentId;
    if (targetId) {
      const el = document.getElementById(`tts-seg-${targetId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }
  }, [batchProgress?.current, activeSegmentId, autoScrollFollow]);

  return (
    <div className="glass-panel" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* キャラクター選択 Dropdown */}
      {characters.length > 0 && (
        <div style={{ background: 'var(--color-obsidian)', padding: '12px 16px', borderRadius: 'var(--radius-inputs)', border: '1px solid var(--color-graphite)' }}>
          <div className="input-label" style={{ color: 'var(--color-mist)', marginBottom: '6px' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Users size={14} style={{ color: 'var(--color-fog)' }} />
              話者キャラクターを選択
            </span>
          </div>
          <select
            className="styled-select"
            value={selectedCharId}
            onChange={(e) => handleSelectCharacter(e.target.value)}
          >
            <option value="">-- 手動指定 または キャラクターを選択 --</option>
            {sortedCharacters.map((c) => {
              const isPinned = getPinnedCharacterIds().includes(c.id);
              return (
                <option key={c.id} value={c.id}>
                  {isPinned ? '⭐ ' : ''}[ID: {c.speaker_id ?? 0}] {c.name} {c.ref_wavs.length > 0 ? `(${c.ref_wavs.length} 音声)` : ''} {c.speaker_embed ? '[Embed]' : ''} {c.lora_adapter ? '[LoRA]' : ''}
                </option>
              );
            })}
          </select>
        </div>
      )}

      {/* 🎭 声質・演技の指示プロンプト（統合アコーディオン／トグル） */}
      <div style={{ background: 'var(--color-obsidian)', borderRadius: 'var(--radius-inputs)', border: '1px solid var(--color-graphite)', overflow: 'hidden' }}>
        <button
          type="button"
          onClick={() => setShowCaptionSection(!showCaptionSection)}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            width: '100%',
            padding: '10px 14px',
            background: 'transparent',
            border: 'none',
            color: 'var(--color-paper)',
            cursor: 'pointer',
            textAlign: 'left',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <Sparkles size={14} style={{ color: caption.trim() ? 'var(--color-acid-lime)' : 'var(--color-fog)' }} />
            <span style={{ fontSize: '12.5px', fontWeight: 590, color: 'var(--color-paper)' }}>
              声質・演技の指示プロンプト
            </span>
            <span style={{ fontSize: '11px', color: 'var(--color-fog)' }}>
              （どう話してほしいかを言葉で指定・空欄時は通常読み上げ）
            </span>
            {caption.trim() && (
              <span
                style={{
                  fontSize: '10px',
                  padding: '1px 8px',
                  borderRadius: '10px',
                  background: 'rgba(228, 242, 34, 0.15)',
                  color: 'var(--color-acid-lime)',
                  border: '1px solid rgba(228, 242, 34, 0.3)',
                  fontWeight: 600,
                }}
              >
                🎭 演技指定中
              </span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', color: 'var(--color-fog)' }}>
            <span>{showCaptionSection ? '閉じる' : caption.trim() ? '指示を確認・編集' : '指示を追加'}</span>
            {showCaptionSection ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </div>
        </button>

        {showCaptionSection && (
          <div style={{ padding: '0 14px 14px 14px', borderTop: '1px solid rgba(255, 255, 255, 0.05)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {/* ヘッダーツールバー: 履歴ボタン ＆ 感情プリセット */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '10px', flexWrap: 'wrap', gap: '8px' }}>
              {/* 履歴ドロップダウン */}
              <div style={{ position: 'relative' }} ref={historyContainerRef}>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{
                    fontSize: '11px',
                    padding: '3px 8px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    background: showHistoryMenu ? 'var(--color-carbon)' : undefined,
                    borderColor: showHistoryMenu ? 'var(--accent-purple)' : undefined,
                    color: promptHistory.length > 0 ? 'var(--color-paper)' : 'var(--color-fog)',
                  }}
                  onClick={() => setShowHistoryMenu(!showHistoryMenu)}
                  title="プロンプト履歴を表示"
                >
                  <History size={12} style={{ color: 'var(--accent-purple)' }} />
                  <span>履歴</span>
                  {promptHistory.length > 0 && (
                    <span
                      style={{
                        fontSize: '10px',
                        padding: '0 5px',
                        borderRadius: '8px',
                        background: 'rgba(192, 132, 252, 0.18)',
                        color: 'var(--accent-purple)',
                        fontWeight: 600,
                      }}
                    >
                      {promptHistory.length}
                    </span>
                  )}
                  <ChevronDown
                    size={11}
                    style={{
                      opacity: 0.7,
                      transform: showHistoryMenu ? 'rotate(180deg)' : 'none',
                      transition: 'transform 0.15s ease',
                    }}
                  />
                </button>

                {/* 履歴ポップオーバーメニュー */}
                {showHistoryMenu && (
                  <div
                    style={{
                      position: 'absolute',
                      top: 'calc(100% + 6px)',
                      left: 0,
                      width: '380px',
                      maxWidth: '85vw',
                      background: 'var(--color-obsidian)',
                      border: '1px solid var(--color-graphite)',
                      borderRadius: 'var(--radius-cards)',
                      boxShadow: '0 12px 32px rgba(0, 0, 0, 0.75)',
                      zIndex: 1000,
                      display: 'flex',
                      flexDirection: 'column',
                      overflow: 'hidden',
                      animation: 'fadeIn 0.15s ease',
                    }}
                  >
                    {/* メニューヘッダー */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '8px 12px',
                        borderBottom: '1px solid var(--color-graphite)',
                        background: 'rgba(0, 0, 0, 0.25)',
                      }}
                    >
                      <span style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--color-paper)' }}>
                        指示プロンプト履歴 ({promptHistory.length}件)
                      </span>
                      {caption.trim() && (
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ fontSize: '10.5px', padding: '2px 8px', display: 'flex', alignItems: 'center', gap: '4px' }}
                          onClick={() => {
                            savePromptToHistory(caption);
                          }}
                          title="現在の入力内容を履歴に追加"
                        >
                          <Plus size={11} />
                          <span>現在値を保存</span>
                        </button>
                      )}
                    </div>

                    {/* 履歴リスト */}
                    <div style={{ maxHeight: '240px', overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
                      {promptHistory.length === 0 ? (
                        <div style={{ padding: '24px 16px', textAlign: 'center', fontSize: '12px', color: 'var(--color-ash)' }}>
                          履歴はまだありません。<br />音声合成時に自動的に記録されます。
                        </div>
                      ) : (
                        promptHistory.map((item) => {
                          const isCurrent = item.text.trim() === caption.trim();
                          return (
                            <div
                              key={item.id}
                              className="prompt-history-item"
                              onClick={() => {
                                setCaption(item.text);
                                setShowHistoryMenu(false);
                              }}
                              style={{
                                display: 'flex',
                                alignItems: 'flex-start',
                                justifyContent: 'space-between',
                                padding: '8px 12px',
                                gap: '8px',
                                borderBottom: '1px solid rgba(255, 255, 255, 0.04)',
                                background: isCurrent ? 'rgba(192, 132, 252, 0.08)' : 'transparent',
                                cursor: 'pointer',
                                transition: 'background 0.12s ease',
                              }}
                            >
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '2px' }}>
                                  {item.timestamp && (
                                    <span style={{ fontSize: '10px', color: 'var(--color-ash)', fontFamily: 'var(--font-mono)' }}>
                                      {item.timestamp}
                                    </span>
                                  )}
                                  {isCurrent && (
                                    <span style={{ fontSize: '9.5px', color: 'var(--accent-purple)', fontWeight: 600 }}>
                                      [使用中]
                                    </span>
                                  )}
                                </div>
                                <div
                                  style={{
                                    fontSize: '11.5px',
                                    color: isCurrent ? 'var(--color-paper)' : 'var(--color-mist)',
                                    lineHeight: 1.45,
                                    display: '-webkit-box',
                                    WebkitLineClamp: 2,
                                    WebkitBoxOrient: 'vertical',
                                    overflow: 'hidden',
                                  }}
                                  title={item.text}
                                >
                                  {item.text}
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  deletePromptFromHistory(item.id);
                                }}
                                style={{
                                  background: 'transparent',
                                  border: 'none',
                                  color: 'var(--color-fog)',
                                  cursor: 'pointer',
                                  padding: '2px',
                                  opacity: 0.6,
                                  borderRadius: '4px',
                                  flexShrink: 0,
                                }}
                                title="この履歴を削除"
                                onMouseEnter={(e) => ((e.currentTarget as HTMLElement).style.opacity = '1')}
                                onMouseLeave={(e) => ((e.currentTarget as HTMLElement).style.opacity = '0.6')}
                              >
                                <X size={12} />
                              </button>
                            </div>
                          );
                        })
                      )}
                    </div>

                    {/* メニューフッター */}
                    {promptHistory.length > 0 && (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'flex-end',
                          padding: '6px 12px',
                          borderTop: '1px solid var(--color-graphite)',
                          background: 'rgba(0, 0, 0, 0.15)',
                        }}
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (confirm('指示プロンプトの履歴をすべて消去しますか？')) {
                              clearPromptHistory();
                            }
                          }}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: 'var(--color-ash)',
                            fontSize: '10.5px',
                            cursor: 'pointer',
                            padding: '2px 4px',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                          }}
                        >
                          <Trash2 size={11} />
                          <span>履歴をすべてクリア</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 感情・声質プリセットピル */}
              <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ fontSize: '11px', padding: '2px 8px' }}
                  onClick={() => setCaption('低く落ち着いた大人の男性の声。低めのトーンで、深みのある穏やかな語り口。')}
                >
                  低音男性（大人）
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ fontSize: '11px', padding: '2px 8px' }}
                  onClick={() => setCaption('クールで知的な若い男性の声。低めの落ち着いたトーンで、淡々と語りかける。')}
                >
                  クール青年
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ fontSize: '11px', padding: '2px 8px' }}
                  onClick={() => setCaption('落ち着いた大人の女性。少し微笑みながら、親しい友人に優しく語りかけるように話す。')}
                >
                  落ち着いた女性
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ fontSize: '11px', padding: '2px 8px' }}
                  onClick={() => setCaption('元気で明るい少女の声。弾むような高めのトーンで、楽しそうに話す。')}
                >
                  元気な少女
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ fontSize: '11px', padding: '2px 8px' }}
                  onClick={() => setCaption('アナウンサーのように明瞭で聞き取りやすい、中立的で信頼感のあるナレーションのトーン。')}
                >
                  ナレーション
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ fontSize: '11px', padding: '2px 8px' }}
                  onClick={() => setCaption('深く傷つき、今にも泣き出しそうな様子。声が震えており、悲痛なトーンで弱々しく話す。')}
                >
                  悲痛・泣き
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ fontSize: '11px', padding: '2px 8px' }}
                  onClick={() => setCaption('誰にも聞かれないように耳元でそっと囁くような、息の成分が多いひそひそ声。')}
                >
                  囁き
                </button>
                {caption.trim() && (
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ fontSize: '10.5px', padding: '2px 6px', color: 'var(--color-coral-red)' }}
                    onClick={() => setCaption('')}
                    title="プロンプトを消去して通常読み上げに戻す"
                  >
                    クリア
                  </button>
                )}
              </div>
            </div>

            {/* テキストエリア */}
            <textarea
              className="text-textarea"
              style={{ minHeight: '65px', fontSize: '12.5px' }}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              onContextMenu={(e) => {
                e.preventDefault();
                const textarea = e.currentTarget;
                const start = textarea.selectionStart;
                const end = textarea.selectionEnd;
                const selected = textarea.value.substring(start, end);
                setContextMenuTarget({
                  x: e.clientX,
                  y: e.clientY,
                  field: 'globalCaption',
                  selectedText: selected,
                  selectionStart: start,
                  selectionEnd: end,
                  fullText: caption,
                  textareaRef: textarea,
                });
              }}
              placeholder="例: 低く落ち着いた大人の男性の声。深みのあるトーンで、穏やかに語りかける。（空欄の場合は通常のTTS読み上げになります）"
            />

            {isSpeechCppV5 && (
              <div style={{ marginTop: '4px', padding: '10px', borderRadius: 'var(--radius-inputs)', background: 'rgba(0, 245, 212, 0.04)', border: '1px solid rgba(0, 245, 212, 0.2)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                  <span style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--color-signal-teal)' }}>
                    {supportsVoiceCaption
                      ? 'Irodori-TTS v5 機能（声質説明・継続発話・タグ記法）'
                      : 'Irodori-TTS v5-MF 機能（継続発話・タグ記法 ※声質説明は非対応）'}
                  </span>
                  <span style={{ fontSize: '10.5px', color: 'var(--color-ash)' }}>
                    タグ例: [calm] / [pause] / &lt;whisper&gt;...&lt;/whisper&gt; / &lt;emphasis&gt;...&lt;/emphasis&gt;
                  </span>
                </div>
                <div>
                  <label className="input-label" style={{ fontSize: '11px' }}>
                    声質説明 (voice_caption ※v5 通常版・参照音声なし時のみ有効)
                  </label>
                  <input
                    type="text"
                    className="styled-input"
                    disabled={!supportsVoiceCaption || Boolean(selectedCharId || refWavs.length > 0 || speakerEmbed)}
                    value={voiceCaption}
                    onChange={(e) => setVoiceCaption(e.target.value)}
                    placeholder={
                      !supportsVoiceCaption
                        ? 'v5-MF モデルは voice_caption 非対応です（参照音声を使用するか v5 通常版を選択）'
                        : selectedCharId || refWavs.length > 0 || speakerEmbed
                          ? '参照音声・キャラクター選択中は無効（話し方は上の指示欄に入力）'
                          : '例: 落ち着いた低い声の中年男性（上の欄には話し方を入力）'
                    }
                    style={{ width: '100%', fontSize: '11.5px', opacity: !supportsVoiceCaption || selectedCharId || refWavs.length > 0 || speakerEmbed ? 0.55 : 1 }}
                  />
                </div>
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', color: 'var(--color-mist)', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={continueFromPrevious}
                    onChange={(e) => setContinueFromPrevious(e.target.checked)}
                  />
                  <span>直前の完了済み行の音声に続けて発話する（Continuing speech）</span>
                </label>
              </div>
            )}
          </div>
        )}
      </div>

      {/* クイック音声調整バー (話速・話者類似度・ステップ数・シード等のインライン調整) */}
      <QuickSettingsBar
        params={params}
        setParams={setParams}
        showCaptionControl={caption.trim().length > 0}
        onNavigateToSettings={onNavigateToSettings}
      />

      {/* Segments Header & Controls */}
      {/* Segments Header & Controls */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '12px' }}>
        {/* 上段: 台本ステータス & メインアクション */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          {/* 左: 台本タイトル・行数・文字数・推定尺・進捗 */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13.5px', color: 'var(--color-paper)', fontWeight: 600 }}>
              <Layers size={15} style={{ color: 'var(--color-signal-teal)' }} />
              <span>台本</span>
            </span>
            <span style={{ fontSize: '12px', color: 'var(--color-fog)', fontFamily: 'var(--font-mono)' }}>
              ({scriptStats.activeSegments}行 / {scriptStats.totalCharacters}文字 / 尺 {scriptStats.formattedDuration})
            </span>
            {scriptStats.completedSegments > 0 && (
              <span
                style={{
                  fontSize: '11px',
                  padding: '1px 7px',
                  borderRadius: 'var(--radius-badges)',
                  background: scriptStats.progressPercent === 100 ? 'rgba(0, 245, 212, 0.12)' : 'rgba(255, 255, 255, 0.06)',
                  color: scriptStats.progressPercent === 100 ? 'var(--color-signal-teal)' : 'var(--color-fog)',
                  border: `1px solid ${scriptStats.progressPercent === 100 ? 'rgba(0, 245, 212, 0.3)' : 'var(--color-graphite)'}`,
                  fontFamily: 'var(--font-mono)',
                }}
              >
                生成 {scriptStats.completedSegments}/{scriptStats.activeSegments} ({scriptStats.progressPercent}%)
              </span>
            )}
            {lastSavedTime && (
              <span
                style={{
                  fontSize: '10.5px',
                  color: 'var(--color-ash)',
                  fontFamily: 'var(--font-mono)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '3px',
                }}
                title={`台本は自動保存されています（最終保存: ${lastSavedTime}）`}
              >
                💾 {lastSavedTime}
              </span>
            )}
          </div>

          {/* 右: プライマリアクション (通し再生, 自動再生, Undo/Redo, +行追加) */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            {/* 通しプレビュー連続再生ボタン */}
            <button
              type="button"
              className={isPlayingSequence ? 'btn-primary' : 'btn-secondary'}
              style={{
                fontSize: '12px',
                padding: '4px 10px',
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                borderColor: isPlayingSequence ? 'var(--color-acid-lime)' : undefined,
                color: isPlayingSequence ? 'var(--color-void)' : undefined,
                background: isPlayingSequence ? 'var(--color-acid-lime)' : undefined,
                fontWeight: isPlayingSequence ? 600 : undefined,
              }}
              onClick={handleToggleSequencePlay}
              title="生成完了しているセグメントを上から順番に通し再生します（もう一度押すと停止）"
            >
              {isPlayingSequence ? <Square size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
              <span>{isPlayingSequence ? `通し再生中 (#${(sequenceIndex ?? 0) + 1})` : '通し再生'}</span>
            </button>

            {/* 自動再生トグル */}
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                fontSize: '11.5px',
                color: autoPreview ? 'var(--color-acid-lime)' : 'var(--color-mist)',
                cursor: 'pointer',
                userSelect: 'none',
                padding: '3px 8px',
                borderRadius: 'var(--radius-buttons)',
                border: `1px solid ${autoPreview ? 'rgba(228, 242, 34, 0.4)' : 'var(--color-graphite)'}`,
                background: autoPreview ? 'rgba(228, 242, 34, 0.08)' : 'transparent',
              }}
              title="生成が完了した瞬間に自動で音声をプレビュー再生します"
            >
              <input
                type="checkbox"
                checked={autoPreview}
                onChange={(e) => {
                  setAutoPreview(e.target.checked);
                  if (!e.target.checked) previewQueueRef.current?.clear();
                  localStorage.setItem('irodori_auto_preview', String(e.target.checked));
                }}
                style={{ accentColor: 'var(--color-acid-lime)', cursor: 'pointer' }}
              />
              <span>⚡ 自動再生</span>
            </label>

            {/* Undo / Redo ミニグループ */}
            <div style={{ display: 'inline-flex', borderRadius: 'var(--radius-buttons)', border: '1px solid var(--color-graphite)', overflow: 'hidden' }}>
              <button
                type="button"
                disabled={!canUndo}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: canUndo ? 'var(--color-fog)' : 'rgba(255, 255, 255, 0.2)',
                  padding: '4px 7px',
                  cursor: canUndo ? 'pointer' : 'not-allowed',
                  display: 'flex',
                  alignItems: 'center',
                }}
                onClick={handleUndo}
                title="台本操作を元に戻す (Ctrl+Z)"
              >
                <Undo2 size={13} />
              </button>
              <button
                type="button"
                disabled={!canRedo}
                style={{
                  background: 'transparent',
                  border: 'none',
                  borderLeft: '1px solid var(--color-graphite)',
                  color: canRedo ? 'var(--color-fog)' : 'rgba(255, 255, 255, 0.2)',
                  padding: '4px 7px',
                  cursor: canRedo ? 'pointer' : 'not-allowed',
                  display: 'flex',
                  alignItems: 'center',
                }}
                onClick={handleRedo}
                title="台本操作をやり直す (Ctrl+Y / Ctrl+Shift+Z)"
              >
                <Redo2 size={13} />
              </button>
            </div>

            {/* 行追加ボタン */}
            <button
              type="button"
              className="btn-secondary"
              style={{
                fontSize: '12px',
                padding: '4px 10px',
                borderColor: 'rgba(0, 245, 212, 0.35)',
                color: 'var(--color-signal-teal)',
                background: 'rgba(0, 245, 212, 0.08)',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                fontWeight: 600,
              }}
              onClick={() => handleAddSegment('')}
              title="台本の末尾に新しい行を追加"
            >
              <Plus size={13} />
              <span>行追加</span>
            </button>
          </div>
        </div>

        {/* 下段: フィルタリング & ドロップダウンメニューバー */}
        <div
          ref={toolbarMenusRef}
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '8px',
            padding: '4px 0',
            borderTop: '1px solid rgba(255, 255, 255, 0.05)',
          }}
        >
          {/* 左: フィルター群 (状態, 話者, 長文) */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            {/* 生成ステータスフィルター */}
            {segments.length > 0 && (
              <div
                style={{
                  display: 'inline-flex',
                  background: 'var(--color-obsidian)',
                  borderRadius: 'var(--radius-inputs)',
                  padding: '2px',
                  border: '1px solid var(--color-graphite)',
                  alignItems: 'center',
                }}
              >
                <button
                  type="button"
                  onClick={() => setStatusFilterMode('all')}
                  style={{
                    padding: '2px 8px',
                    fontSize: '11px',
                    borderRadius: '4px',
                    border: 'none',
                    cursor: 'pointer',
                    background: statusFilterMode === 'all' ? 'var(--color-surface)' : 'transparent',
                    color: statusFilterMode === 'all' ? 'var(--color-paper)' : 'var(--color-fog)',
                    fontWeight: statusFilterMode === 'all' ? 600 : 400,
                  }}
                  title="すべてのセグメントを表示"
                >
                  全行 ({statusCounts.total})
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilterMode('completed')}
                  style={{
                    padding: '2px 8px',
                    fontSize: '11px',
                    borderRadius: '4px',
                    border: 'none',
                    cursor: 'pointer',
                    background: statusFilterMode === 'completed' ? 'rgba(0, 245, 212, 0.15)' : 'transparent',
                    color: statusFilterMode === 'completed' ? 'var(--color-signal-teal)' : 'var(--color-fog)',
                    fontWeight: statusFilterMode === 'completed' ? 600 : 400,
                  }}
                  title="生成完了しているセグメントのみを表示"
                >
                  完了 ({statusCounts.completed})
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilterMode('pending')}
                  style={{
                    padding: '2px 8px',
                    fontSize: '11px',
                    borderRadius: '4px',
                    border: 'none',
                    cursor: 'pointer',
                    background: statusFilterMode === 'pending' ? 'rgba(228, 242, 34, 0.15)' : 'transparent',
                    color: statusFilterMode === 'pending' ? 'var(--color-acid-lime)' : 'var(--color-fog)',
                    fontWeight: statusFilterMode === 'pending' ? 600 : 400,
                  }}
                  title="未生成・エラーのセグメントのみを表示"
                >
                  未生成 ({statusCounts.pending})
                </button>
              </div>
            )}

            {/* 話者フィルター */}
            {hasMultipleSpeakers && (
              <div
                style={{
                  display: 'inline-flex',
                  background: 'var(--color-obsidian)',
                  borderRadius: 'var(--radius-inputs)',
                  padding: '2px',
                  border: '1px solid var(--color-graphite)',
                  alignItems: 'center',
                  gap: '2px',
                }}
              >
                <span style={{ fontSize: '11px', color: 'var(--color-ash)', padding: '0 6px', display: 'flex', alignItems: 'center', gap: '3px' }}>
                  <Users size={12} />
                  <span>話者:</span>
                </span>
                <button
                  type="button"
                  onClick={() => setSpeakerFilter('all')}
                  style={{
                    padding: '2px 8px',
                    fontSize: '11px',
                    borderRadius: '4px',
                    border: 'none',
                    cursor: 'pointer',
                    background: speakerFilter === 'all' ? 'var(--color-surface)' : 'transparent',
                    color: speakerFilter === 'all' ? 'var(--color-paper)' : 'var(--color-fog)',
                    fontWeight: speakerFilter === 'all' ? 600 : 400,
                  }}
                  title="すべての話者のセグメントを表示"
                >
                  全員 ({speakerStats.all})
                </button>
                {speakerStats.unassigned > 0 && (
                  <button
                    type="button"
                    onClick={() => setSpeakerFilter('unassigned')}
                    style={{
                      padding: '2px 8px',
                      fontSize: '11px',
                      borderRadius: '4px',
                      border: 'none',
                      cursor: 'pointer',
                      background: speakerFilter === 'unassigned' ? 'rgba(255, 255, 255, 0.15)' : 'transparent',
                      color: speakerFilter === 'unassigned' ? 'var(--color-paper)' : 'var(--color-fog)',
                      fontWeight: speakerFilter === 'unassigned' ? 600 : 400,
                    }}
                    title="話者が未割り当てのセグメントを表示"
                  >
                    未割当 ({speakerStats.unassigned})
                  </button>
                )}
                {speakerIdsInScript.map((spId) => {
                  const char = characters.find((c) => c.speaker_id === spId);
                  const name = char?.name || `話者 ${spId}`;
                  const count = speakerStats.bySpeaker[spId];
                  const isSelected = speakerFilter === spId;
                  return (
                    <button
                      key={spId}
                      type="button"
                      onClick={() => setSpeakerFilter(spId)}
                      style={{
                        padding: '2px 8px',
                        fontSize: '11px',
                        borderRadius: '4px',
                        border: 'none',
                        cursor: 'pointer',
                        background: isSelected ? 'rgba(0, 245, 212, 0.18)' : 'transparent',
                        color: isSelected ? 'var(--color-signal-teal)' : 'var(--color-fog)',
                        fontWeight: isSelected ? 600 : 400,
                      }}
                      title={`${name} のセグメントのみを表示`}
                    >
                      {name} ({count})
                    </button>
                  );
                })}
              </div>
            )}

            {/* 長文警告絞込 */}
            {overlengthWarningCount > 0 && (
              <button
                type="button"
                className="btn-secondary"
                style={{
                  fontSize: '11.5px',
                  padding: '2px 8px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  borderColor: filterOverlengthOnly ? 'var(--color-acid-lime)' : '#f59e0b',
                  color: filterOverlengthOnly ? 'var(--color-void)' : '#f59e0b',
                  background: filterOverlengthOnly ? 'var(--color-acid-lime)' : 'rgba(245, 158, 11, 0.12)',
                  fontWeight: filterOverlengthOnly ? 600 : 500,
                }}
                onClick={() => setFilterOverlengthOnly((prev) => !prev)}
                title={
                  filterOverlengthOnly
                    ? '長文フィルターを解除して全セグメントを表示'
                    : `200文字以上の長文セグメント (${overlengthWarningCount}件) を絞り込み表示`
                }
              >
                <Filter size={12} />
                <span>{filterOverlengthOnly ? `長文表示中 (${overlengthWarningCount})` : `長文絞込 (${overlengthWarningCount})`}</span>
              </button>
            )}
          </div>

          {/* 右: カテゴリ別ドロップダウン & 検索 */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            {/* 検索・置換ボタン */}
            <button
              type="button"
              className="btn-secondary"
              style={{ fontSize: '11.5px', padding: '3px 9px', display: 'flex', alignItems: 'center', gap: '4px' }}
              onClick={() => setShowSearchReplaceModal(true)}
              title="台本テキストの一括検索・置換 (Ctrl+F)"
            >
              <Search size={12} />
              <span>検索・置換</span>
            </button>

            {/* 🛠️ テキスト整形ドロップダウン */}
            <div style={{ position: 'relative' }}>
              <button
                type="button"
                className="btn-secondary"
                style={{
                  fontSize: '11.5px',
                  padding: '3px 8px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  borderColor: openToolbarMenu === 'textTools' ? 'var(--color-signal-teal)' : undefined,
                  color: openToolbarMenu === 'textTools' ? 'var(--color-signal-teal)' : undefined,
                  background: openToolbarMenu === 'textTools' ? 'rgba(0, 245, 212, 0.1)' : undefined,
                }}
                onClick={() => setOpenToolbarMenu(openToolbarMenu === 'textTools' ? null : 'textTools')}
                title="全角半角正規化、句読点、括弧、ルビ整形など"
              >
                <Sparkles size={12} />
                <span>テキスト整形</span>
                <ChevronDown size={11} style={{ opacity: 0.7 }} />
              </button>

              {openToolbarMenu === 'textTools' && (
                <div
                  style={{
                    position: 'absolute',
                    top: 'calc(100% + 4px)',
                    right: 0,
                    zIndex: 60,
                    minWidth: '220px',
                    background: 'var(--color-obsidian)',
                    border: '1px solid var(--color-graphite)',
                    borderRadius: 'var(--radius-inputs)',
                    boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
                    padding: '4px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '2px',
                  }}
                >
                  <button
                    type="button"
                    className="menu-item-btn"
                    onClick={() => { setOpenToolbarMenu(null); handleSanitizeScript(); }}
                    title="台本全体の全角英数を半角化、不要空白・不可視文字を除去"
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Sparkles size={12} style={{ color: 'var(--color-signal-teal)' }} />
                      <span>表記クリーン (英数半角化)</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="menu-item-btn"
                    onClick={() => { setOpenToolbarMenu(null); handleAssistPunctuation(); }}
                    title="助詞や接続詞に応じた自然な読点（、）を自動補正挿入"
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Wind size={12} style={{ color: 'var(--color-signal-teal)' }} />
                      <span>読点補正 (息継ぎアシスト)</span>
                    </span>
                  </button>
                  <div style={{ height: '1px', background: 'rgba(255,255,255,0.06)', margin: '2px 0' }} />
                  <button
                    type="button"
                    className="menu-item-btn"
                    onClick={() => { setOpenToolbarMenu(null); handleAddPeriods(); }}
                    title="文末に句点（。）を一括付与"
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{ fontWeight: 700 }}>。</span>
                      <span>文末に句点（。）を付与</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="menu-item-btn"
                    onClick={() => { setOpenToolbarMenu(null); handleRemovePeriods(); }}
                    title="文末の句点（。）を一括除去"
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{ opacity: 0.5 }}>。</span>
                      <span>文末の句点（。）を除去</span>
                    </span>
                  </button>
                  <div style={{ height: '1px', background: 'rgba(255,255,255,0.06)', margin: '2px 0' }} />
                  <button
                    type="button"
                    className="menu-item-btn"
                    onClick={() => { setOpenToolbarMenu(null); handleWrapQuotes(); }}
                    title="各セグメントを「」かぎ括弧で囲む"
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Quote size={12} style={{ color: 'var(--color-signal-teal)' }} />
                      <span>「」 かぎ括弧で囲む</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="menu-item-btn"
                    onClick={() => { setOpenToolbarMenu(null); handleStripQuotes(); }}
                    title="セリフ外側の括弧（「」『』等）を除去"
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Quote size={12} style={{ opacity: 0.5 }} />
                      <span>「」 かぎ括弧を除去</span>
                    </span>
                  </button>
                  <div style={{ height: '1px', background: 'rgba(255,255,255,0.06)', margin: '2px 0' }} />
                  <button
                    type="button"
                    className="menu-item-btn"
                    onClick={() => { setOpenToolbarMenu(null); handleCleanRuby('keep_kanji'); }}
                    title="ルビ記法を除去して漢字表記を残す"
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <BookOpen size={12} style={{ color: 'var(--color-signal-teal)' }} />
                      <span>ルビ除去 (漢字を残す)</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="menu-item-btn"
                    onClick={() => { setOpenToolbarMenu(null); handleCleanRuby('keep_reading'); }}
                    title="漢字をルビ（読み仮名）に置き換える"
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <BookOpen size={12} style={{ opacity: 0.7 }} />
                      <span>漢字をルビ(読み仮名)に置換</span>
                    </span>
                  </button>
                  {hasOverlengthSegments && (
                    <>
                      <div style={{ height: '1px', background: 'rgba(255,255,255,0.06)', margin: '2px 0' }} />
                      <button
                        type="button"
                        className="menu-item-btn"
                        onClick={() => { setOpenToolbarMenu(null); handleAutoSplitOverlength(); }}
                        style={{ color: '#f59e0b' }}
                        title="256文字超過セグメントを文境界で自動分割"
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <Scissors size={12} />
                          <span>長文セグメントを自動分割</span>
                        </span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* 📁 ファイル・入出力ドロップダウン */}
            <div style={{ position: 'relative' }}>
              <button
                type="button"
                className="btn-secondary"
                style={{
                  fontSize: '11.5px',
                  padding: '3px 8px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  borderColor: openToolbarMenu === 'fileExport' ? 'var(--color-signal-teal)' : undefined,
                  color: openToolbarMenu === 'fileExport' ? 'var(--color-signal-teal)' : undefined,
                  background: openToolbarMenu === 'fileExport' ? 'rgba(0, 245, 212, 0.1)' : undefined,
                }}
                onClick={() => setOpenToolbarMenu(openToolbarMenu === 'fileExport' ? null : 'fileExport')}
                title="台本の読込・貼付、プロジェクト保存、WAV/SRT一括出力、コピー"
              >
                <Folder size={12} />
                <span>ファイル・出力</span>
                <ChevronDown size={11} style={{ opacity: 0.7 }} />
              </button>

              {openToolbarMenu === 'fileExport' && (
                <div
                  style={{
                    position: 'absolute',
                    top: 'calc(100% + 4px)',
                    right: 0,
                    zIndex: 60,
                    minWidth: '220px',
                    background: 'var(--color-obsidian)',
                    border: '1px solid var(--color-graphite)',
                    borderRadius: 'var(--radius-inputs)',
                    boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
                    padding: '4px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '2px',
                  }}
                >
                  <button
                    type="button"
                    className="menu-item-btn"
                    onClick={() => { setOpenToolbarMenu(null); handleImportTextFile(); }}
                    title="テキスト・CSV・TSVファイルから台本を読込"
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <FileText size={12} />
                      <span>台本ファイルを読込 (.txt/.csv)</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="menu-item-btn"
                    onClick={() => { setOpenToolbarMenu(null); handlePasteScriptFromClipboard(); }}
                    title="クリップボードから台本を展開"
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <ClipboardPaste size={12} style={{ color: 'var(--color-signal-teal)' }} />
                      <span>クリップボードから展開</span>
                    </span>
                  </button>
                  <div style={{ height: '1px', background: 'rgba(255,255,255,0.06)', margin: '2px 0' }} />
                  <button
                    type="button"
                    className="menu-item-btn"
                    onClick={() => { setOpenToolbarMenu(null); handleSaveProject(); }}
                    title="プロジェクト (.irodori) として保存"
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Save size={12} />
                      <span>プロジェクト保存 (.irodori)</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="menu-item-btn"
                    onClick={() => { setOpenToolbarMenu(null); handleLoadProject(); }}
                    title="プロジェクト (.irodori) を開く"
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <FolderOpen size={12} />
                      <span>プロジェクトを開く</span>
                    </span>
                  </button>
                  <div style={{ height: '1px', background: 'rgba(255,255,255,0.06)', margin: '2px 0' }} />
                  <button
                    type="button"
                    className="menu-item-btn"
                    onClick={() => { setOpenToolbarMenu(null); handleCopyScriptText(false); }}
                    title="台本テキストをコピー"
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Copy size={12} />
                      <span>台本テキストをコピー</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="menu-item-btn"
                    onClick={() => { setOpenToolbarMenu(null); handleCopyScriptText(true); }}
                    title="話者名付きで台本をコピー"
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Copy size={12} style={{ color: 'var(--color-signal-teal)' }} />
                      <span>話者名付きでコピー</span>
                    </span>
                  </button>
                  {segments.some((s) => s.outputPath) && (
                    <>
                      <div style={{ height: '1px', background: 'rgba(255,255,255,0.06)', margin: '2px 0' }} />
                      <button
                        type="button"
                        className="menu-item-btn"
                        onClick={() => { setOpenToolbarMenu(null); handleBatchExportWavs(); }}
                        style={{ color: 'var(--color-acid-lime)' }}
                        title="連番WAVファイルとして一括保存"
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <FolderDown size={12} />
                          <span>連番WAV一括出力 (001_〜)</span>
                        </span>
                      </button>
                      <button
                        type="button"
                        className="menu-item-btn"
                        onClick={() => { setOpenToolbarMenu(null); handleExportSrt(); }}
                        style={{ color: 'var(--color-signal-teal)' }}
                        title="SRT字幕ファイルを生成して保存"
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <Download size={12} />
                          <span>SRT字幕ファイル出力</span>
                        </span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* ⋯ その他のツール ドロップダウン */}
            <div style={{ position: 'relative' }}>
              <button
                type="button"
                className="btn-secondary"
                style={{
                  fontSize: '11.5px',
                  padding: '3px 8px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  borderColor: openToolbarMenu === 'more' ? 'var(--color-signal-teal)' : undefined,
                  color: openToolbarMenu === 'more' ? 'var(--color-signal-teal)' : undefined,
                  background: openToolbarMenu === 'more' ? 'rgba(0, 245, 212, 0.1)' : undefined,
                }}
                onClick={() => setOpenToolbarMenu(openToolbarMenu === 'more' ? null : 'more')}
                title="行ジャンプ、話者置換、台本分析、辞書、絵文字、クリア"
              >
                <MoreHorizontal size={13} />
                <span>ツール</span>
                <ChevronDown size={11} style={{ opacity: 0.7 }} />
              </button>

              {openToolbarMenu === 'more' && (
                <div
                  style={{
                    position: 'absolute',
                    top: 'calc(100% + 4px)',
                    right: 0,
                    zIndex: 60,
                    minWidth: '200px',
                    background: 'var(--color-obsidian)',
                    border: '1px solid var(--color-graphite)',
                    borderRadius: 'var(--radius-inputs)',
                    boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
                    padding: '4px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '2px',
                  }}
                >
                  <button
                    type="button"
                    className="menu-item-btn"
                    onClick={() => { setOpenToolbarMenu(null); setShowGotoLineModal(true); }}
                    title="指定した行番号へジャンプ"
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Hash size={12} style={{ color: 'var(--color-acid-lime)' }} />
                      <span>指定行ジャンプ</span>
                    </span>
                    <span style={{ fontSize: '10px', color: 'var(--color-ash)', fontFamily: 'var(--font-mono)' }}>Ctrl+G</span>
                  </button>
                  <button
                    type="button"
                    className="menu-item-btn"
                    onClick={() => { setOpenToolbarMenu(null); setShowSpeakerSwapModal(true); }}
                    title="話者を別キャラクターへ一括置換"
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Users size={12} style={{ color: 'var(--color-signal-teal)' }} />
                      <span>話者一括置換 (配役変更)</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="menu-item-btn"
                    onClick={() => { setOpenToolbarMenu(null); setShowScriptAnalyticsModal(true); }}
                    title="台本の配役比率・文字数・推定尺の詳細アナリティクス"
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <BarChart2 size={12} style={{ color: 'var(--color-acid-lime)' }} />
                      <span>台本アナリティクス</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="menu-item-btn"
                    onClick={() => { setOpenToolbarMenu(null); setShowDictModal(true); }}
                    title="固有名詞や略語の読み替え辞書"
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <BookOpen size={12} style={{ color: dictionary.some((d) => d.enabled) ? 'var(--color-acid-lime)' : undefined }} />
                      <span>単語辞書 ({dictionary.filter((d) => d.enabled).length})</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="menu-item-btn"
                    onClick={() => { setOpenToolbarMenu(null); setShowEmoji(!showEmoji); }}
                    title="感情表現絵文字パレットの表示/非表示"
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span>😀</span>
                      <span>絵文字パレット {showEmoji ? '非表示' : '表示'}</span>
                    </span>
                  </button>
                  <div style={{ height: '1px', background: 'rgba(255,255,255,0.06)', margin: '2px 0' }} />
                  <button
                    type="button"
                    className="menu-item-btn"
                    onClick={() => { setOpenToolbarMenu(null); handleClearAllSegments(); }}
                    style={{ color: 'var(--color-coral-red)' }}
                    title="台本を初期化（全セグメントをクリア）"
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Trash2 size={12} />
                      <span>台本を全クリア</span>
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {showEmoji && <EmojiPalette onInsertEmoji={handleInsertEmoji} />}

        {/* セグメントが2個以上ある時の操作ツールバー（選択、全再生、結合保存） */}
        {segments.length >= 2 && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '8px 12px',
              background: 'var(--color-obsidian)',
              border: '1px solid var(--color-graphite)',
              borderRadius: 'var(--radius-inputs)',
              marginTop: '10px',
              flexWrap: 'wrap',
              gap: '8px',
            }}
          >
            {/* 左側: 選択ステータス & 選択ボタン */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '11.5px', color: 'var(--color-fog)' }}>
                選択: <strong style={{ color: selectedSegmentIds.size > 0 ? 'var(--color-acid-lime)' : 'var(--color-mist)' }}>{selectedSegmentIds.size}</strong> / {segments.length} 行
              </span>
              <button
                type="button"
                className="btn-secondary"
                style={{ fontSize: '11px', padding: '3px 8px' }}
                onClick={handleSelectAll}
                title="すべてのセグメントを選択"
              >
                <CheckSquare size={12} />
                <span>全選択</span>
              </button>
              <button
                type="button"
                className="btn-secondary"
                style={{ fontSize: '11px', padding: '3px 8px' }}
                onClick={handleDeselectAll}
                disabled={selectedSegmentIds.size === 0}
                title="選択を解除"
              >
                <Square size={12} />
                <span>解除</span>
              </button>

              {/* 選択行に対する一括操作 */}
              {selectedSegmentIds.size > 0 && (
                <>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ fontSize: '11px', padding: '3px 8px', color: 'var(--color-fog)' }}
                    onClick={handleToggleMuteSelectedSegments}
                    title="選択した行のスキップ(ミュート)状態を一括で切り替えます"
                  >
                    <VolumeX size={12} />
                    <span>ミュート切替</span>
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ fontSize: '11px', padding: '3px 8px', color: 'var(--color-coral-red)', borderColor: 'rgba(239, 68, 68, 0.3)' }}
                    onClick={handleDeleteSelectedSegments}
                    title="選択した行を一括削除します"
                  >
                    <Trash2 size={12} />
                    <span>一括削除</span>
                  </button>

                  {/* 話速一括設定 */}
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', marginLeft: '6px' }}>
                    <span style={{ fontSize: '10.5px', color: 'var(--color-fog)' }}>話速:</span>
                    {[0.8, 1.0, 1.2].map((spd) => (
                      <button
                        key={spd}
                        type="button"
                        className="btn-ghost"
                        style={{
                          fontSize: '10px',
                          padding: '1px 5px',
                          borderRadius: '3px',
                          border: '1px solid var(--color-graphite)',
                          background: 'rgba(0, 245, 212, 0.08)',
                          color: 'var(--color-signal-teal)',
                          cursor: 'pointer',
                        }}
                        onClick={() => handleBulkApplyDurationScale(spd)}
                        title={`選択した${selectedSegmentIds.size}行の話速を ${spd}x に一括変更`}
                      >
                        {spd}x
                      </button>
                    ))}
                  </div>

                  {/* 音量一括設定 */}
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', marginLeft: '4px' }}>
                    <span style={{ fontSize: '10.5px', color: 'var(--color-fog)' }}>音量:</span>
                    {[
                      { val: 0.8, label: '80%' },
                      { val: 1.0, label: '100%' },
                      { val: 1.2, label: '120%' },
                      { val: 1.5, label: '150%' },
                    ].map((item) => (
                      <button
                        key={item.val}
                        type="button"
                        className="btn-ghost"
                        style={{
                          fontSize: '10px',
                          padding: '1px 5px',
                          borderRadius: '3px',
                          border: '1px solid var(--color-graphite)',
                          background: 'rgba(228, 242, 34, 0.08)',
                          color: 'var(--color-acid-lime)',
                          cursor: 'pointer',
                        }}
                        onClick={() => handleBulkApplyVolume(item.val)}
                        title={`選択した${selectedSegmentIds.size}行の音量を ${item.label} に一括変更`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* 右側: 順番に再生 & 1つのWAVとして保存 */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn-secondary"
                style={{
                  fontSize: '11.5px',
                  padding: '4px 10px',
                  borderColor: isPlayingAll ? 'var(--color-acid-lime)' : 'var(--color-graphite)',
                  color: isPlayingAll ? 'var(--color-acid-lime)' : 'var(--color-mist)',
                }}
                onClick={isPlayingAll ? handleStopAll : handlePlayAll}
                disabled={segments.filter((s) => s.outputPath).length === 0}
                title={isPlayingAll ? '連続再生を停止' : '生成済みのセグメントを上から順番に再生'}
              >
                {isPlayingAll ? (
                  <>
                    <Square size={12} style={{ fill: 'currentColor' }} />
                    <span>再生を停止</span>
                  </>
                ) : (
                  <>
                    <Play size={12} style={{ fill: 'currentColor' }} />
                    <span>順番に再生 ({segments.filter((s) => s.outputPath).length} 件)</span>
                  </>
                )}
              </button>

              <button
                type="button"
                className="btn-primary"
                style={{
                  fontSize: '11.5px',
                  padding: '4px 12px',
                }}
                onClick={handleExportMergedWav}
                disabled={segments.filter((s) => selectedSegmentIds.has(s.id) && s.outputPath).length === 0 || isMerging}
                title="選択したセグメントの音声を結合して1つのWAVファイルとして保存"
              >
                <Download size={13} />
                <span>{isMerging ? '結合保存中...' : `1つのWAVとして保存 (${segments.filter((s) => selectedSegmentIds.has(s.id) && s.outputPath).length} 件)`}</span>
              </button>
            </div>
          </div>
        )}

        {/* Segment Cards List */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '10px' }}>
          {filterOverlengthOnly && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '8px 14px',
                background: 'rgba(245, 158, 11, 0.1)',
                border: '1px solid rgba(245, 158, 11, 0.3)',
                borderRadius: 'var(--radius-inputs)',
                color: '#f59e0b',
                fontSize: '12px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <AlertTriangle size={14} />
                <span>
                  長文フィルター適用中: 200文字以上のセグメントのみを表示しています（全 {segments.length} 行中 {overlengthWarningCount} 行）
                </span>
              </div>
              <button
                type="button"
                className="btn-ghost"
                style={{ fontSize: '11.5px', color: 'var(--color-paper)', textDecoration: 'underline', cursor: 'pointer' }}
                onClick={() => setFilterOverlengthOnly(false)}
              >
                すべての行を表示
              </button>
            </div>
          )}

          {filterOverlengthOnly && overlengthWarningCount === 0 && (
            <div
              style={{
                textAlign: 'center',
                padding: '32px 16px',
                background: 'var(--color-obsidian)',
                border: '1px dashed var(--color-graphite)',
                borderRadius: 'var(--radius-inputs)',
                color: 'var(--color-fog)',
                fontSize: '13px',
              }}
            >
              🎉 200文字以上の長文セグメントはありません。すべてのセリフが安全な長さに収まっています。
            </div>
          )}

          {statusFilterMode === 'completed' && statusCounts.completed === 0 && (
            <div
              style={{
                textAlign: 'center',
                padding: '32px 16px',
                background: 'var(--color-obsidian)',
                border: '1px dashed var(--color-graphite)',
                borderRadius: 'var(--radius-inputs)',
                color: 'var(--color-fog)',
                fontSize: '13px',
              }}
            >
              🎙️ まだ生成完了したセグメントがありません。「すべて生成」または各行の生成ボタンを押して音声を生成してください。
            </div>
          )}

          {statusFilterMode === 'pending' && statusCounts.pending === 0 && (
            <div
              style={{
                textAlign: 'center',
                padding: '32px 16px',
                background: 'var(--color-obsidian)',
                border: '1px dashed var(--color-graphite)',
                borderRadius: 'var(--radius-inputs)',
                color: 'var(--color-signal-teal)',
                fontSize: '13px',
              }}
            >
              🎉 すべてのセグメントの音声生成が完了しています！通し試聴再生や一括エクスポートが可能です。
            </div>
          )}

          {speakerFilter !== 'all' && (speakerFilter === 'unassigned' ? speakerStats.unassigned === 0 : (speakerStats.bySpeaker[speakerFilter] || 0) === 0) && (
            <div
              style={{
                textAlign: 'center',
                padding: '32px 16px',
                background: 'var(--color-obsidian)',
                border: '1px dashed var(--color-graphite)',
                borderRadius: 'var(--radius-inputs)',
                color: 'var(--color-fog)',
                fontSize: '13px',
              }}
            >
              🔍 該当する話者のセグメントはありません。「全員」を選択して台本全体を表示してください。
            </div>
          )}

          {segments.map((seg, idx) => {
            if (filterOverlengthOnly && !isSegmentOverlength(seg, OVERLENGTH_WARNING_THRESHOLD)) {
              return null;
            }
            if (!matchSegmentStatusFilter(seg, statusFilterMode)) {
              return null;
            }
            if (!isSegmentMatchingSpeaker(seg, speakerFilter)) {
              return null;
            }

            const isCurrentPlaying = currentPlayingSegmentId === seg.id;
            const isSequencePlayingThis = isPlayingSequence && sequenceIndex === idx;
            const isAnyPlaying = isCurrentPlaying || isSequencePlayingThis;
            const isSelected = selectedSegmentIds.has(seg.id);

            return (
              <div
                key={seg.id}
                id={`tts-seg-${seg.id}`}
                onClick={() => setActiveSegmentId(seg.id)}
                draggable={dragArmedId === seg.id}
                onDragStart={(e) => {
                  if (dragArmedId !== seg.id) return;
                  setDraggedIndex(idx);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverIndex(idx);
                }}
                onDragEnd={() => {
                  setDraggedIndex(null);
                  setDragOverIndex(null);
                  setDragArmedId(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (draggedIndex !== null && draggedIndex !== idx) {
                    pushSegmentsSnapshot(segments);
                    setSegments((prev) => reorderArray(prev, draggedIndex, idx));
                  }
                  setDraggedIndex(null);
                  setDragOverIndex(null);
                }}
                style={{
                  background: isAnyPlaying
                    ? 'rgba(228, 242, 34, 0.05)'
                    : isSelected
                    ? 'rgba(255, 255, 255, 0.03)'
                    : activeSegmentId === seg.id
                    ? 'var(--color-obsidian)'
                    : 'rgba(255, 255, 255, 0.015)',
                  border: isAnyPlaying
                    ? '1px solid var(--color-acid-lime)'
                    : isSelected
                    ? '1px solid var(--color-smoke)'
                    : activeSegmentId === seg.id
                    ? '1px solid var(--color-smoke)'
                    : '1px solid var(--color-graphite)',
                  borderTop: dragOverIndex === idx ? '2px solid var(--color-acid-lime)' : undefined,
                  boxShadow: isAnyPlaying
                    ? '0 0 14px rgba(228, 242, 34, 0.25)'
                    : activeSegmentId === seg.id
                    ? 'var(--shadow-inset-border)'
                    : 'none',
                  borderRadius: 'var(--radius-inputs)',
                  padding: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  opacity: seg.muted ? 0.55 : draggedIndex === idx ? 0.4 : 1,
                  transition: 'all var(--transition-fast)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    {/* ドラッグハンドル */}
                    <div
                      onMouseDown={() => setDragArmedId(seg.id)}
                      style={{
                        cursor: 'grab',
                        color: 'var(--color-ash)',
                        display: 'flex',
                        alignItems: 'center',
                        padding: '2px',
                      }}
                      title="ドラッグして行順を並び替え"
                    >
                      <GripVertical size={14} />
                    </div>

                    {/* 選択チェックボックス (2個以上のとき表示) */}
                    {segments.length >= 2 && (
                      <label
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          cursor: 'pointer',
                        }}
                        title="この行を選択（一括話者設定・削除・ミュート・結合対象）"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => handleToggleSelect(seg.id)}
                          style={{
                            width: '15px',
                            height: '15px',
                            accentColor: 'var(--color-acid-lime)',
                            cursor: 'pointer',
                          }}
                        />
                      </label>
                    )}

                    <span
                      style={{
                        fontWeight: 510,
                        fontSize: '12px',
                        color: isAnyPlaying ? 'var(--color-acid-lime)' : activeSegmentId === seg.id ? 'var(--color-paper)' : 'var(--color-fog)',
                        fontFamily: 'var(--font-mono)',
                      }}
                    >
                      行 #{idx + 1}
                    </span>

                    {/* 話者バッジ */}
                    {(() => {
                      const segChar =
                        characters.find((c) => c.speaker_id === seg.speakerId) ||
                        (selectedCharId ? characters.find((c) => c.id === selectedCharId) : undefined);
                      return segChar ? (
                        <span
                          style={{
                            fontSize: '11px',
                            padding: '1px 7px',
                            borderRadius: 'var(--radius-badges)',
                            background: 'rgba(0, 245, 212, 0.12)',
                            color: 'var(--color-signal-teal)',
                            border: '1px solid rgba(0, 245, 212, 0.25)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            maxWidth: '130px',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                          title={`話者: ${segChar.name} (ID: ${segChar.speaker_id})`}
                        >
                          <UserCheck size={11} />
                          <span>{segChar.name}</span>
                        </span>
                      ) : null;
                    })()}

                    {(() => {
                      if (seg.isSilence) {
                        return (
                          <span
                            style={{
                              fontSize: '11px',
                              fontFamily: 'var(--font-mono)',
                              color: 'var(--color-signal-teal)',
                              background: 'rgba(0, 245, 212, 0.12)',
                              padding: '2px 8px',
                              borderRadius: '4px',
                              fontWeight: 600,
                            }}
                          >
                            ⏸️ 無音 {seg.silenceDuration ?? 0.5} 秒
                          </span>
                        );
                      }
                      const charLen = seg.text.replace(/[\s\n\r]/g, '').length;
                      const isOver256 = charLen > 256;
                      const isWarning = charLen >= 200 && charLen <= 256;
                      return (
                        <span
                          style={{
                            fontSize: '10.5px',
                            fontFamily: 'var(--font-mono)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '3px',
                            padding: isOver256 || isWarning ? '1px 6px' : undefined,
                            borderRadius: isOver256 || isWarning ? 'var(--radius-badges)' : undefined,
                            background: isOver256 ? 'rgba(235, 87, 87, 0.15)' : isWarning ? 'rgba(245, 158, 11, 0.12)' : 'transparent',
                            color: isOver256 ? 'var(--color-coral-red)' : isWarning ? '#f59e0b' : 'var(--color-ash)',
                            border: isOver256 ? '1px solid rgba(235, 87, 87, 0.3)' : isWarning ? '1px solid rgba(245, 158, 11, 0.3)' : 'none',
                          }}
                          title={isOver256 ? '256文字を超過しています。音声生成が途切れる可能性があるため長文分割を推奨します' : undefined}
                        >
                          <span>{charLen} 文字 / 約 {estimateDuration(seg.text)} 秒</span>
                          {isOver256 && <span style={{ fontWeight: 600 }}>[256字超過!]</span>}
                        </span>
                      );
                    })()}

                    {isCurrentPlaying && (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '2px 6px',
                          borderRadius: 'var(--radius-badges)',
                          background: 'rgba(228, 242, 34, 0.15)',
                          color: 'var(--color-acid-lime)',
                          fontSize: '10.5px',
                          fontWeight: 600,
                          animation: 'pulse 1.5s infinite',
                        }}
                      >
                        <Volume2 size={12} />
                        <span>再生中</span>
                      </span>
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{
                        padding: '2px 8px',
                        fontSize: '11px',
                        color: seg.muted ? 'var(--color-coral-red)' : 'var(--color-fog)',
                        borderColor: seg.muted ? 'rgba(235, 87, 87, 0.4)' : undefined,
                        background: seg.muted ? 'rgba(235, 87, 87, 0.12)' : undefined,
                      }}
                      onClick={() => handleToggleMuteSegment(seg.id)}
                      title={seg.muted ? 'この行はスキップ中（クリックで解除）' : '一括生成から一時スキップ'}
                    >
                      <VolumeX size={12} />
                      <span>{seg.muted ? 'スキップ中' : 'スキップ'}</span>
                    </button>

                    {!seg.isSilence && (
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ padding: '2px 8px', fontSize: '11px' }}
                        onClick={() => handleCleanSegmentText(seg.id)}
                        title="英数半角化や記号を音声合成向けに自然整形"
                      >
                        <Sparkles size={12} />
                        <span>整形</span>
                      </button>
                    )}

                    {!seg.isSilence && (
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{
                          padding: '2px 8px',
                          fontSize: '11px',
                          color: (seg.caption || seg.durationScale) ? 'var(--color-signal-teal)' : undefined,
                          borderColor: (seg.caption || seg.durationScale) ? 'rgba(0, 245, 212, 0.4)' : undefined,
                          background: (seg.caption || seg.durationScale) ? 'rgba(0, 245, 212, 0.1)' : undefined,
                        }}
                        onClick={() => handleToggleSegmentCaption(seg.id)}
                        title="この行固有の演技指示・感情チップ・話速を設定"
                      >
                        <span>🎭 {seg.caption ? '演技指定' : '演技指示'}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: '2px 8px', fontSize: '11px' }}
                      onClick={() => handleDuplicateSegment(idx)}
                      title="この行を複製"
                    >
                      <Copy size={12} />
                      <span>複製</span>
                    </button>

                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: '2px 8px', fontSize: '11px' }}
                      onClick={() => handleInsertSegmentBelow(idx)}
                      title="下に新しい行を追加"
                    >
                      <Plus size={12} />
                      <span>行追加</span>
                    </button>

                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: '2px 8px', fontSize: '11px', color: 'var(--color-signal-teal)' }}
                      onClick={() => handleInsertSilenceSegmentBelow(idx, 0.5)}
                      title="下に無音・ポーズ（間）セグメントを挿入"
                    >
                      <Clock size={12} />
                      <span>間を追加</span>
                    </button>

                    {!seg.isSilence && (
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ padding: '2px 8px', fontSize: '11px' }}
                        onClick={() => handleAutoSplitSegment(seg.id)}
                        title="句点や改行でこの行を分割"
                      >
                        <Scissors size={13} />
                        <span>文末で区切る</span>
                      </button>
                    )}

                    {idx < segments.length - 1 && (
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ padding: '2px 8px', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '3px' }}
                        onClick={() => handleMergeSegmentWithNext(idx)}
                        title="下の行と文章を結合して1つの行にまとめます"
                      >
                        <Combine size={12} />
                        <span>結合</span>
                      </button>
                    )}

                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: '2px 6px' }}
                      disabled={idx === 0}
                      onClick={() => handleMoveSegmentUp(idx)}
                    >
                      <ChevronUp size={13} />
                    </button>

                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: '2px 6px' }}
                      disabled={idx === segments.length - 1}
                      onClick={() => handleMoveSegmentDown(idx)}
                    >
                      <ChevronDown size={13} />
                    </button>

                    {segments.length > 1 && (
                      <button
                        type="button"
                        style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', padding: '2px' }}
                        onClick={() => handleRemoveSegment(seg.id)}
                        title="この行を削除"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>

                {seg.isSilence ? (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      padding: '14px 18px',
                      background: 'rgba(0, 245, 212, 0.04)',
                      border: '1px dashed rgba(0, 245, 212, 0.3)',
                      borderRadius: 'var(--radius-controls)',
                      gap: '12px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <Clock size={18} style={{ color: 'var(--color-signal-teal)' }} />
                      <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-cloud)' }}>
                        ⏸️ セリフの間（ポーズ）:
                      </span>
                      <span
                        style={{
                          fontSize: '13px',
                          fontWeight: 700,
                          fontFamily: 'var(--font-mono)',
                          color: 'var(--color-signal-teal)',
                          background: 'rgba(0, 245, 212, 0.12)',
                          padding: '3px 10px',
                          borderRadius: '4px',
                        }}
                      >
                        {seg.silenceDuration ?? 0.5} 秒
                      </span>
                      <span style={{ fontSize: '11px', color: 'var(--color-ash)', marginLeft: '4px' }}>
                        （通しプレビューや音声結合時に自然な沈黙・余白を生成します）
                      </span>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{ fontSize: '11.5px', color: 'var(--color-fog)', marginRight: '4px' }}>長さ変更:</span>
                      {[0.2, 0.3, 0.5, 1.0, 1.5, 2.0, 3.0].map((sec) => {
                        const isCurrent = (seg.silenceDuration ?? 0.5) === sec;
                        return (
                          <button
                            key={sec}
                            type="button"
                            className="btn-secondary"
                            style={{
                              padding: '3px 8px',
                              fontSize: '11.5px',
                              fontFamily: 'var(--font-mono)',
                              borderColor: isCurrent ? 'var(--color-signal-teal)' : 'var(--color-graphite)',
                              background: isCurrent ? 'rgba(0, 245, 212, 0.18)' : 'transparent',
                              color: isCurrent ? 'var(--color-signal-teal)' : 'var(--color-fog)',
                              fontWeight: isCurrent ? 700 : 400,
                            }}
                            onClick={() => handleUpdateSilenceDuration(seg.id, sec)}
                          >
                            {sec}s
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div style={{ position: 'relative' }}>
                    <textarea
                      className="text-textarea"
                      style={{
                        minHeight: '65px',
                        borderColor: seg.text.length >= 256 ? 'var(--color-coral-red)' : seg.text.length >= 200 ? '#f59e0b' : undefined,
                      }}
                      value={seg.text}
                      onChange={(e) => handleUpdateSegment(seg.id, e.target.value)}
                      onPaste={(e) => handlePasteOnSegment(seg.id, e)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        const textarea = e.currentTarget;
                        const start = textarea.selectionStart;
                        const end = textarea.selectionEnd;
                        const selected = textarea.value.substring(start, end);
                        setContextMenuTarget({
                          x: e.clientX,
                          y: e.clientY,
                          field: 'text',
                          segmentId: seg.id,
                          segmentIndex: idx,
                          selectedText: selected,
                          selectionStart: start,
                          selectionEnd: end,
                          fullText: seg.text,
                          textareaRef: textarea,
                          hasAudio: !!seg.outputPath,
                          isMuted: !!seg.muted,
                          isLastSegment: idx === segments.length - 1,
                        });
                      }}
                      onKeyDown={(e) => {
                        if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'Enter') {
                          e.preventDefault();
                          if (!isGenerating) handleSynthesizeAll();
                        } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key === 'Enter') {
                          e.preventDefault();
                          if (!isGenerating && seg.text.trim()) handleSynthesizeSingle(seg.id);
                        }
                      }}
                      placeholder="読み上げさせたい文章を入力（句点や改行で自動で区切られます）..."
                      rows={2}
                    />

                    {/* Character Length Indicator & Warning */}
                    <div
                      style={{
                        position: 'absolute',
                        right: '12px',
                        bottom: '8px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        pointerEvents: 'none',
                        fontSize: '11px',
                        fontFamily: 'var(--font-mono)',
                      }}
                    >
                      {seg.text.length >= 256 ? (
                        <span style={{ color: 'var(--color-coral-red)', fontWeight: 600, background: 'rgba(235, 87, 87, 0.15)', padding: '1px 6px', borderRadius: '4px' }}>
                          ⚠ 256文字超過 ({seg.text.length}字): 長文は分割を推奨
                        </span>
                      ) : seg.text.length >= 200 ? (
                        <span style={{ color: '#f59e0b', fontWeight: 500, background: 'rgba(245, 158, 11, 0.15)', padding: '1px 6px', borderRadius: '4px' }}>
                          {seg.text.length}字 (200文字超過)
                        </span>
                      ) : (
                        <span style={{ color: 'var(--color-ash)', opacity: 0.8 }}>
                          {seg.text.length} 字
                        </span>
                      )}
                      <kbd style={{ background: 'rgba(255,255,255,0.06)', padding: '1px 4px', borderRadius: '3px', border: '1px solid rgba(255,255,255,0.1)' }}>Ctrl+Enter</kbd> で生成
                    </div>
                  </div>
                )}

                {/* Individual Acting & Voice Design Accordion Panel */}
                {!seg.isSilence && expandedCaptionSegIds.has(seg.id) && (
                  <div
                    style={{
                      background: 'rgba(168, 85, 247, 0.04)',
                      border: '1px solid rgba(168, 85, 247, 0.25)',
                      borderRadius: 'var(--radius-inputs)',
                      padding: '10px 12px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                      animation: 'fadeIn 0.15s ease-out',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '11.5px', color: 'var(--color-signal-teal)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '5px' }}>
                        🎭 この行固有の演技・声質指示プロンプト
                      </span>
                      {(seg.caption || seg.durationScale || seg.volume) && (
                        <button
                          type="button"
                          style={{ background: 'none', border: 'none', color: 'var(--color-ash)', fontSize: '11px', cursor: 'pointer', padding: '1px 4px' }}
                          onClick={() => {
                            setSegments((prev) =>
                              prev.map((s) => (s.id === seg.id ? { ...s, caption: undefined, durationScale: undefined, volume: undefined } : s))
                            );
                          }}
                          title="この行の個別演技指示・話速・音量をリセット"
                        >
                          クリア
                        </button>
                      )}
                    </div>

                    {/* クイック感情チップ */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                      {EMOTION_CHIPS.map((chip, cIdx) => (
                        <button
                          key={cIdx}
                          type="button"
                          className="btn-secondary"
                          style={{
                            fontSize: '10.5px',
                            padding: '2px 7px',
                            borderRadius: '12px',
                            background: seg.caption?.includes(chip.prompt) ? 'rgba(0, 245, 212, 0.15)' : 'rgba(255, 255, 255, 0.03)',
                            borderColor: seg.caption?.includes(chip.prompt) ? 'var(--color-signal-teal)' : 'var(--color-graphite)',
                            color: seg.caption?.includes(chip.prompt) ? 'var(--color-signal-teal)' : 'var(--color-mist)',
                          }}
                          onClick={() => {
                            const nextCaption = applyEmotionChip(seg.caption || '', chip.prompt);
                            setSegments((prev) =>
                              prev.map((s) => (s.id === seg.id ? { ...s, caption: nextCaption } : s))
                            );
                          }}
                        >
                          {chip.label}
                        </button>
                      ))}
                    </div>

                    {/* 個別プロンプト入力欄 */}
                    <input
                      type="text"
                      className="styled-input"
                      style={{ fontSize: '12px', padding: '6px 10px' }}
                      placeholder="例: 明るく元気な声で、嬉しそうに微笑みながら（空欄時は全体指示を使用）"
                      value={seg.caption || ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSegments((prev) =>
                          prev.map((s) => (s.id === seg.id ? { ...s, caption: val } : s))
                        );
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        const inputEl = e.currentTarget;
                        const start = inputEl.selectionStart || 0;
                        const end = inputEl.selectionEnd || 0;
                        const selected = inputEl.value.substring(start, end);
                        setContextMenuTarget({
                          x: e.clientX,
                          y: e.clientY,
                          field: 'caption',
                          segmentId: seg.id,
                          segmentIndex: idx,
                          selectedText: selected,
                          selectionStart: start,
                          selectionEnd: end,
                          fullText: seg.caption || '',
                          textareaRef: inputEl,
                        });
                      }}
                    />

                    {/* 個別話速スケール調整 */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '11px', color: 'var(--color-fog)' }}>
                      <span>話速微調整:</span>
                      {[
                        { label: '標準 (全体に従う)', scale: undefined },
                        { label: '早口 (x0.75)', scale: 0.75 },
                        { label: '少し速め (x0.88)', scale: 0.88 },
                        { label: '少し遅め (x1.12)', scale: 1.12 },
                        { label: 'ゆったり (x1.25)', scale: 1.25 },
                      ].map((opt, oIdx) => {
                        const isSelected = seg.durationScale === opt.scale;
                        return (
                          <button
                            key={oIdx}
                            type="button"
                            className="btn-secondary"
                            style={{
                              fontSize: '10px',
                              padding: '1px 6px',
                              background: isSelected ? 'rgba(0, 245, 212, 0.15)' : 'transparent',
                              borderColor: isSelected ? 'var(--color-signal-teal)' : 'var(--color-graphite)',
                              color: isSelected ? 'var(--color-signal-teal)' : 'var(--color-fog)',
                            }}
                            onClick={() => {
                              setSegments((prev) =>
                                prev.map((s) => (s.id === seg.id ? { ...s, durationScale: opt.scale } : s))
                              );
                            }}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>

                    {/* 個別音量ゲイン調整 */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '11px', color: 'var(--color-fog)' }}>
                      <span>音量微調整:</span>
                      {[
                        { label: '小声 (50%)', vol: 0.5 },
                        { label: '控えめ (80%)', vol: 0.8 },
                        { label: '標準 (100%)', vol: undefined },
                        { label: '大きめ (120%)', vol: 1.2 },
                        { label: '大声 (150%)', vol: 1.5 },
                      ].map((opt, vIdx) => {
                        const isSelected = (seg.volume === undefined && opt.vol === undefined) || seg.volume === opt.vol;
                        return (
                          <button
                            key={vIdx}
                            type="button"
                            className="btn-secondary"
                            style={{
                              fontSize: '10px',
                              padding: '1px 6px',
                              background: isSelected ? 'rgba(228, 242, 34, 0.15)' : 'transparent',
                              borderColor: isSelected ? 'var(--color-acid-lime)' : 'var(--color-graphite)',
                              color: isSelected ? 'var(--color-acid-lime)' : 'var(--color-fog)',
                            }}
                            onClick={() => {
                              setSegments((prev) =>
                                prev.map((s) => (s.id === seg.id ? { ...s, volume: opt.vol } : s))
                              );
                            }}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Segment Result / Single Synthesize Action */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  {seg.outputPath ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--accent-emerald)' }}>
                      <CheckCircle2 size={15} />
                      <span>生成完了</span>
                      <SegmentAudioBar
                        filePath={seg.outputPath}
                        masterVolume={effectiveMasterVolume}
                        defaultFileName={`${String(idx + 1).padStart(3, '0')}_${((characters.find((c) => c.speaker_id === seg.speakerId) || (selectedCharId ? characters.find((c) => c.id === selectedCharId) : undefined))?.name || '話者').replace(/[/\\?%*:|"<>]/g, '')}_${(seg.text.slice(0, 10)).replace(/[/\\?%*:|"<>]/g, '').trim() || 'audio'}.wav`}
                        onNormalized={(newPath) => {
                          setSegments((prev) =>
                            prev.map((s) => (s.id === seg.id ? { ...s, outputPath: newPath } : s))
                          );
                        }}
                      />
                    </div>
                  ) : (
                    <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                      {seg.status === 'generating' ? '音声を生成中...' : '未生成'}
                    </span>
                  )}

                  {!seg.isSilence && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      {seg.outputPath && (
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ fontSize: '12px', padding: '4px 10px', color: 'var(--accent-purple)', borderColor: 'rgba(168, 85, 247, 0.3)' }}
                          disabled={isGenerating || !seg.text.trim()}
                          onClick={() => handleSynthesizeSingleWithNewSeed(seg.id)}
                          title="シード値をランダムに変更して別テイクを生成"
                        >
                          <Dices size={13} />
                          <span>別テイク</span>
                        </button>
                      )}

                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ fontSize: '12px', padding: '4px 12px' }}
                        disabled={isGenerating || !seg.text.trim()}
                        onClick={() => handleSynthesizeSingle(seg.id)}
                        title="この行を生成 (Ctrl+Enter)"
                      >
                        <Play size={13} />
                        <span>この行を生成</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 参照音声 (Voice Cloning) 設定 */}
      <div style={{ borderTop: '1px solid var(--color-graphite)', paddingTop: '16px' }}>
        <div className="input-label">
          <span style={{ color: 'var(--color-paper)', fontWeight: 510 }}>真似したい声（参照音声 / 声クローン）</span>
          <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontSize: '12px', color: 'var(--color-fog)' }}>
            <input
              type="checkbox"
              checked={noRef}
              onChange={(e) => setNoRef(e.target.checked)}
            />
            参照音声なし（モデル標準の声）
          </label>
        </div>

        {!noRef && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '8px' }}>
            {/* DropZone for Reference Audio */}
            <div>
              <div style={{ fontSize: '12px', fontWeight: 510, color: 'var(--color-fog)', marginBottom: '4px' }}>
                ① 参照音声ファイル（WAV / MP3）- 複数指定で自然にブレンド
              </div>
              <DropZone
                onFilesDropped={handleRefWavsDropped}
                acceptLabel="真似したい音声ファイルをドラッグ＆ドロップ"
                acceptExtensions={['wav', 'mp3', 'flac', 'm4a', 'ogg']}
                multiple={true}
              >
                <button type="button" className="btn-secondary" onClick={handleAddRefWav}>
                  <Plus size={14} />
                  <span>音声ファイルを選択</span>
                </button>
              </DropZone>

              {refWavs.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '8px' }}>
                  {refWavs.map((wav, i) => (
                    <div
                      key={i}
                      style={{
                        fontSize: '12px',
                        background: 'var(--color-obsidian)',
                        border: '1px solid var(--color-graphite)',
                        padding: '6px 12px',
                        borderRadius: 'var(--radius-buttons)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', overflow: 'hidden' }}>
                        <FileAudio size={14} style={{ color: 'var(--color-acid-lime)', flexShrink: 0 }} />
                        <span style={{ color: 'var(--color-mist)', fontFamily: 'var(--font-mono)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {wav}
                        </span>
                      </div>
                      
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ padding: '2px 6px' }}
                          disabled={i === 0}
                          onClick={() => handleMoveWavUp(i)}
                        >
                          <ChevronUp size={12} />
                        </button>
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ padding: '2px 6px' }}
                          disabled={i === refWavs.length - 1}
                          onClick={() => handleMoveWavDown(i)}
                        >
                          <ChevronDown size={12} />
                        </button>
                        <button
                          type="button"
                          style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', padding: '2px' }}
                          onClick={() => handleRemoveWav(i)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* DropZone for Speaker Embedding */}
            <div>
              <div style={{ fontSize: '12px', fontWeight: 510, color: 'var(--color-fog)', marginBottom: '4px' }}>
                ② 学習済み話者ファイル（.safetensors / 任意）
              </div>
              <DropZone
                onFilesDropped={handleSpeakerEmbedDropped}
                acceptLabel="学習済み話者ファイルをドラッグ＆ドロップ"
                acceptExtensions={['safetensors', 'pt']}
                multiple={false}
              >
                <button type="button" className="btn-secondary" onClick={handleSelectSpeakerEmbed}>
                  <UserCheck size={14} />
                  <span>話者ファイルを選択 (.safetensors)</span>
                </button>
              </DropZone>

              {speakerEmbed && (
                <div style={{ fontSize: '12px', background: 'var(--color-obsidian)', border: '1px solid var(--color-graphite)', padding: '6px 12px', borderRadius: 'var(--radius-buttons)', marginTop: '6px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ color: 'var(--color-mist)', fontFamily: 'var(--font-mono)' }}>Embedding: {speakerEmbed}</span>
                  <button
                    type="button"
                    style={{ background: 'none', border: 'none', color: 'var(--color-coral-red)', cursor: 'pointer', fontWeight: 510 }}
                    onClick={() => setSpeakerEmbed('')}
                  >
                    削除
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Sticky Action Footer (Floating Generation Bar) */}
      <div
        style={{
          position: 'sticky',
          // .content-area has 24px padding: stick to its scroll edge, not 24px above it,
          // so rows never scroll through a gap below the bar
          bottom: '-24px',
          zIndex: 90,
          background: 'var(--color-obsidian)',
          borderTop: `1px solid ${batchProgress || previewState.isPlaying ? 'rgba(228, 242, 34, 0.55)' : 'var(--color-smoke)'}`,
          boxShadow: '0 -10px 28px rgba(0, 0, 0, 0.75)',
          padding: '12px 16px 14px',
          margin: '12px -16px -16px -16px',
          borderRadius: '0 0 var(--radius-cards) var(--radius-cards)',
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          columnGap: '16px',
          rowGap: '10px',
        }}
      >
        {/* 一括生成の進捗ライン */}
        {batchProgress && (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              top: '-1px',
              left: 0,
              height: '3px',
              width: `${Math.round((batchProgress.current / Math.max(1, batchProgress.total)) * 100)}%`,
              background: 'var(--color-acid-lime)',
              boxShadow: '0 0 8px rgba(228, 242, 34, 0.6)',
              transition: 'width 0.3s ease',
            }}
          />
        )}

        {/* 左: 統計サマリー */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13px', color: 'var(--color-mist)', flexShrink: 0, whiteSpace: 'nowrap' }}>
          <span>
            有効 <strong style={{ color: 'var(--color-paper)' }}>{scriptStats.activeSegments}</strong> 行
            {scriptStats.totalSegments !== scriptStats.activeSegments ? `（全 ${scriptStats.totalSegments}）` : ''}
            <span style={{ color: 'var(--color-smoke)', margin: '0 6px' }}>│</span>
            <strong style={{ color: 'var(--color-paper)' }}>{scriptStats.totalCharacters}</strong> 文字
            <span style={{ color: 'var(--color-smoke)', margin: '0 6px' }}>│</span>
            推定 <strong style={{ color: 'var(--color-acid-lime)' }}>{scriptStats.formattedDuration}</strong>
          </span>
          {scriptStats.completedSegments > 0 && (
            <span className="badge badge-green" style={{ fontSize: '11.5px' }}>
              ✓ 生成済み {scriptStats.completedSegments}/{scriptStats.activeSegments}（{scriptStats.progressPercent}%）
            </span>
          )}
        </div>

        {/* 中央: いま進行中のこと（一括生成・自動再生） */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flex: '1 1 260px', minWidth: 0 }}>
          {batchProgress && (
            <div
              style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: '1 1 auto' }}
              title={`一括生成中 ${batchProgress.current} / ${batchProgress.total}: ${batchProgress.activeText}`}
            >
              <span className="animate-spin" style={{ display: 'inline-block', width: '10px', height: '10px', flexShrink: 0, borderRadius: '50%', border: '2px solid var(--color-acid-lime)', borderTopColor: 'transparent' }} />
              <span style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--color-acid-lime)', whiteSpace: 'nowrap', flexShrink: 0 }}>
                生成 {batchProgress.current}/{batchProgress.total}
              </span>
              <span style={{ fontSize: '12px', color: 'var(--color-mist)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
                「{batchProgress.activeText}」
              </span>
            </div>
          )}
          <AutoplayControls
            state={previewState}
            onTogglePause={() => (previewState.isPaused ? previewQueueRef.current?.resume() : previewQueueRef.current?.pause())}
            onSkip={() => previewQueueRef.current?.skip()}
            onStop={() => {
              if (isBatchSynthesizingRef.current) {
                handleStopBatchSynthesis();
              } else {
                previewQueueRef.current?.clear();
              }
            }}
          />
        </div>

        {/* 右: アクションボタン群 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0, marginLeft: 'auto' }}>
          {selectedSegmentIds.size > 0 && characters.length > 0 && (
            <div
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap', flexShrink: 0 }}
              title={`選択中の ${selectedSegmentIds.size} 行の話者を一括設定`}
            >
              <Users size={13} style={{ color: 'var(--color-mist)' }} />
              <select
                style={{
                  background: 'var(--color-carbon)',
                  color: 'var(--color-paper)',
                  border: '1px solid var(--color-smoke)',
                  fontSize: '12px',
                  padding: '5px 6px',
                  borderRadius: '4px',
                  outline: 'none',
                  cursor: 'pointer',
                  maxWidth: '170px',
                }}
                onChange={(e) => {
                  const val = e.target.value;
                  handleBulkSetSpeaker(val === '' ? undefined : parseInt(val));
                }}
                defaultValue=""
                aria-label={`選択中の ${selectedSegmentIds.size} 行の話者を一括設定`}
              >
                <option value="" disabled>選択 {selectedSegmentIds.size} 行の話者…</option>
                {sortedCharacters.map((c) => {
                  const isPinned = getPinnedCharacterIds().includes(c.id);
                  return (
                    <option key={c.id} value={c.speaker_id}>
                      {isPinned ? '⭐ ' : ''}{c.name} (ID: {c.speaker_id})
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          {selectedSegmentIds.size > 0 && setCharacters && (
            <button
              type="button"
              className="btn-secondary"
              style={{ fontSize: '12px', padding: '5px 10px', whiteSpace: 'nowrap', flexShrink: 0 }}
              onClick={() => setShowAddToCharacter(true)}
              disabled={selectedVoiceSegments.length === 0}
              title={
                selectedVoiceSegments.length === 0
                  ? '選択中の行に生成済みの音声がありません'
                  : `選択中の行の生成済み音声 ${selectedVoiceSegments.length} 件をキャラクターの参照音声に登録`
              }
            >
              <UserPlus size={13} />
              <span>キャラクターに追加</span>
            </button>
          )}

          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              fontSize: '12.5px',
              color: autoScrollFollow ? 'var(--color-acid-lime)' : 'var(--color-mist)',
              cursor: 'pointer',
              userSelect: 'none',
              whiteSpace: 'nowrap',
            }}
            title="生成や再生に合わせて現在行を画面内に自動スクロール"
          >
            <input
              type="checkbox"
              checked={autoScrollFollow}
              onChange={(e) => setAutoScrollFollow(e.target.checked)}
              style={{ accentColor: 'var(--color-acid-lime)', cursor: 'pointer' }}
            />
            <span>行追従</span>
          </label>

          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '4px 8px',
              borderRadius: 'var(--radius-inputs)',
              background: 'var(--color-obsidian)',
              border: '1px solid var(--color-graphite)',
              flexShrink: 0,
            }}
            title={`再生音量: ${Math.round(effectiveMasterVolume * 100)}%`}
          >
            <button
              type="button"
              onClick={() => setIsMasterMuted((m) => !m)}
              aria-label={isMasterMuted ? 'ミュート解除' : 'ミュート'}
              title={isMasterMuted ? 'ミュート解除' : 'ミュート'}
              style={{
                background: 'transparent',
                border: 'none',
                padding: 0,
                display: 'inline-flex',
                alignItems: 'center',
                color: isMasterMuted || masterVolume === 0 ? 'var(--color-coral-red)' : 'var(--color-acid-lime)',
                cursor: 'pointer',
              }}
            >
              {isMasterMuted || masterVolume === 0 ? <VolumeX size={14} /> : <Volume2 size={14} />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={effectiveMasterVolume}
              aria-label="再生音量"
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (isMasterMuted && v > 0) setIsMasterMuted(false);
                setMasterVolume(v);
              }}
              style={{ width: '72px', accentColor: 'var(--color-acid-lime)', cursor: 'pointer' }}
            />
            <span style={{ fontSize: '11px', color: 'var(--color-mist)', fontFamily: 'var(--font-mono)', minWidth: '32px', textAlign: 'right' }}>
              {Math.round(effectiveMasterVolume * 100)}%
            </span>
          </div>

          {segments.some((s) => s.outputPath) && (
            <button
              type="button"
              className="btn-secondary"
              style={{ fontSize: '12.5px', padding: '7px 12px', whiteSpace: 'nowrap' }}
              onClick={isPlayingAll ? handleStopAll : handlePlayAll}
            >
              <Play size={13} />
              <span>{isPlayingAll ? '再生停止' : '順番に再生'}</span>
            </button>
          )}

          {batchProgress ? (
            <button
              type="button"
              className="btn-secondary"
              style={{
                padding: '8px 16px',
                fontSize: '13px',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                whiteSpace: 'nowrap',
                background: 'rgba(235, 87, 87, 0.16)',
                border: '1px solid rgba(235, 87, 87, 0.6)',
                color: 'var(--color-coral-red)',
              }}
              onClick={handleStopBatchSynthesis}
              title="一括生成と自動再生を即座に停止します"
            >
              <Square size={13} fill="currentColor" />
              <span>生成と再生を停止</span>
            </button>
          ) : (
            <button
              type="button"
              className="btn-primary"
              style={{ padding: '8px 18px', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap' }}
              disabled={isGenerating || segments.every((s) => !s.text.trim())}
              onClick={handleSynthesizeAll}
              title="すべての行を一括生成 (Ctrl+Shift+Enter)"
            >
              <Play size={14} />
              <span>⚡ すべての行を一括生成</span>
            </button>
          )}
        </div>
      </div>

      {/* 単語読み替え辞書モーダル */}
      <DictionaryModal
        isOpen={showDictModal}
        onClose={() => {
          setShowDictModal(false);
          setDictInitialWord('');
        }}
        entries={dictionary}
        setEntries={setDictionary}
        initialWord={dictInitialWord}
      />

      {/* 右クリック テキストコンテキストメニュー */}
      <TextContextMenu
        target={contextMenuTarget}
        onClose={() => setContextMenuTarget(null)}
        onUpdateText={(newText, t) => {
          if (t.field === 'text' && t.segmentId) {
            handleUpdateSegment(t.segmentId, newText);
          } else if (t.field === 'caption' && t.segmentId) {
            setSegments((prev) =>
              prev.map((s) => (s.id === t.segmentId ? { ...s, caption: newText } : s))
            );
          } else if (t.field === 'globalCaption') {
            setCaption(newText);
          } else if (t.segmentId) {
            handleUpdateSegment(t.segmentId, newText);
          }
        }}
        onSynthesize={(id) => handleSynthesizeSingle(id)}
        onSynthesizeNewSeed={(id) => handleSynthesizeSingleWithNewSeed(id)}
        onSplitSegment={(id) => handleAutoSplitSegment(id)}
        onMergeWithNext={(idx) => handleMergeSegmentWithNext(idx)}
        onDuplicateSegment={(idx) => handleDuplicateSegment(idx)}
        onInsertSegmentBelow={(idx) => handleInsertSegmentBelow(idx)}
        onInsertSilenceBelow={(idx) => handleInsertSilenceSegmentBelow(idx, 0.5)}
        onToggleMute={(id) => handleToggleMuteSegment(id)}
        onRemoveSegment={(id) => handleRemoveSegment(id)}
        onOpenDictionaryWithWord={(word) => {
          setDictInitialWord(word);
          setShowDictModal(true);
        }}
      />

      {/* 台本一括検索・置換モーダル */}
      <SearchReplaceModal
        isOpen={showSearchReplaceModal}
        onClose={() => setShowSearchReplaceModal(false)}
        segments={segments}
        onApplyReplace={handleApplySearchReplace}
      />

      {/* 指定行へジャンプモーダル */}
      <GotoLineModal
        isOpen={showGotoLineModal}
        totalLines={segments.length}
        currentLineIndex={segments.findIndex((s) => s.id === activeSegmentId) >= 0 ? segments.findIndex((s) => s.id === activeSegmentId) : 0}
        onJump={handleJumpToLine}
        onClose={() => setShowGotoLineModal(false)}
      />

      {/* 話者一括置換モーダル */}
      <SpeakerSwapModal
        isOpen={showSpeakerSwapModal}
        onClose={() => setShowSpeakerSwapModal(false)}
        segments={segments}
        characters={characters}
        onApplySwap={handleApplySpeakerSwap}
      />

      {/* 台本アナリティクス・配役構成モーダル */}
      <ScriptAnalyticsModal
        isOpen={showScriptAnalyticsModal}
        onClose={() => setShowScriptAnalyticsModal(false)}
        segments={segments}
        characters={characters}
        durationScale={params.duration_scale || 1.0}
      />

      {/* 選択行の音声をキャラクターの参照音声に登録 */}
      {showAddToCharacter && setCharacters && (
        <AddToCharacterModal
          characters={characters}
          setCharacters={setCharacters}
          wavPaths={selectedVoiceSegments.map((s) => s.outputPath!)}
          caption={selectedVoiceSegments[0]?.caption || ''}
          description={
            <>
              選択中の行のうち、生成済みの音声 {selectedVoiceSegments.length} 件を話者の参照音声（ボイスクローン元）として登録します。
              {selectedSegmentIds.size > selectedVoiceSegments.length &&
                `（未生成・無音の ${selectedSegmentIds.size - selectedVoiceSegments.length} 行は登録しません）`}
            </>
          }
          onClose={() => setShowAddToCharacter(false)}
          onNavigateToCharacters={onNavigateToCharacters}
        />
      )}

      {/* 連続通し再生用オーディオ要素 */}
      <audio
        ref={sequenceAudioRef}
        onEnded={handleSequenceAudioEnded}
        style={{ display: 'none' }}
      />
    </div>
  );
};

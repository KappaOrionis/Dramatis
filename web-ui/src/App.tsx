import React, { useState, useEffect, useRef } from 'react';
import {
  BookOpen,
  Dices,
  Sparkles,
  RotateCcw,
  Send,
  ArrowRight,
  FileText,
  Search,
  Compass,
  Plus,
  Trash2,
  Upload,
  MoreVertical,
  Pin,
  Edit2,
  ExternalLink,
  Bot,
  HardDrive,
  CheckCircle2,
  FileCode,
  FileType,
  ArrowUpDown,
  ChevronUp,
  ChevronDown,
  Eye,
  Terminal,
  X,
  Grid,
  List,
  Zap,
  Users,
  Swords,
  Shield,
  Globe,
  Settings,
  Volume2,
  PanelLeftClose,
  PanelLeftOpen,
  ArrowLeft,
  Library,
  Tag,
  Copy,
  Check,
  Square,
  Skull,
  Pencil,
  AlertTriangle,
} from 'lucide-react';
import { WorkflowStudioModal } from './components/WorkflowStudioModal';
import { WikiGraphView } from './components/WikiGraphView';
import { ObsidianWikiWorkspace } from './components/ObsidianWikiWorkspace';
import { PersonaeWorkspace, isCreatureOrNpcPersona } from './components/PersonaeWorkspace';
import { ArchivistEntityCard, type AttachedEntityCardDto } from './components/ArchivistEntityCard';
import {
  type UiLocale,
  SUPPORTED_LOCALES,
  type TagDefinition,
  TAG_COLOR_STYLES,
  getTagLabel,
  getTagStyle,
  toEnglishSnakeCase,
  t,
} from './i18n';

// Logo officiel Dramatis : Le Masque Dual (Narration vs Machina & Étoile Céleste)
function DramatisLogo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" style={{ flexShrink: 0 }}>
      <circle cx="32" cy="32" r="30" fill="rgba(212, 175, 55, 0.12)" />
      {/* Arcade / Masque Or Ancien */}
      <path
        d="M32 6C17.64 6 6 17.64 6 32c0 10.45 6.16 19.46 15.08 23.59C22.4 54.34 23 52.75 23 51c0-4.42-3.58-8-8-8-1.66 0-3.2.51-4.48 1.38C8.36 40.59 7.2 36.44 7.2 32c0-13.7 11.1-24.8 24.8-24.8s24.8 11.1 24.8 24.8c0 4.44-1.16 8.59-3.32 12.38-1.28-.87-2.82-1.38-4.48-1.38-4.42 0-8 3.58-8 8 0 1.75.6 3.34 1.92 4.59C41.84 51.46 48 42.45 48 32c0-14.36-11.64-26-16-26z"
        fill="url(#goldGradient)"
      />
      {/* Œil gauche : Plume poétique */}
      <circle cx="26" cy="24" r="2.4" fill="#0B0C10" />
      <circle cx="26" cy="24" r="1.2" fill="#E5C158" />
      {/* Œil droit : Réticule Machina déterministe (Ambre chaud) */}
      <circle cx="43" cy="24" r="3.2" stroke="#FF9F1C" strokeWidth="1.8" fill="#0B0C10" />
      <path d="M43 19v10M38 24h10" stroke="#FF9F1C" strokeWidth="1.2" strokeLinecap="round" />
      {/* Étoile Stellaire centrale */}
      <path d="M32 13l2.8 7.2L42 23l-7.2 2.8L32 33l-2.8-7.2L22 23l7.2-2.8z" fill="#FFFFFF" opacity="0.95" />
      {/* Sourire théâtral */}
      <path d="M22 41c3 4 7 6 10 6s7-2 10-6" stroke="url(#goldGradient)" strokeWidth="2.6" strokeLinecap="round" />
      <defs>
        <linearGradient id="goldGradient" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#E5C158" />
          <stop offset="50%" stopColor="#D4AF37" />
          <stop offset="100%" stopColor="#A88926" />
        </linearGradient>
      </defs>
    </svg>
  );
}

interface TheaterSnapshot {
  commit_hash: string;
  message: string;
}

interface TheaterSummary {
  theater_id: string;
  name: string;
  system_preset: string;
  description: string;
  sources_count: number;
  wiki_count: number;
  personae_count: number;
  last_modified?: string;
  icon_emoji: string;
}

interface SourceFileEntry {
  file_name: string;
  relative_path: string;
  size_bytes: number;
  file_type: string;
  tags?: string[];
  page_count?: number | null;
  document_type?: string;
  thumbnail_url?: string | null;
  ocr_processed?: boolean;
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${Math.max(0, Math.round(bytes || 0))} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} Go`;
}

function SourceCoverThumb({
  src,
  width,
  height,
  fallback,
}: {
  src: SourceFileEntry;
  width: number;
  height: number;
  fallback: React.ReactNode;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  useEffect(() => {
    setImgFailed(false);
  }, [src.thumbnail_url, src.file_name]);

  if (src.thumbnail_url && !imgFailed) {
    return (
      <img
        src={src.thumbnail_url}
        alt={`Couverture ${src.file_name}`}
        loading="lazy"
        onError={() => setImgFailed(true)}
        style={{
          width: `${width}px`,
          height: `${height}px`,
          objectFit: 'cover',
          borderRadius: '6px',
          border: '1px solid rgba(255, 255, 255, 0.14)',
          background: 'var(--surface-container-high)',
          flexShrink: 0,
          boxShadow: '0 2px 8px rgba(0, 0, 0, 0.35)',
        }}
      />
    );
  }
  return <>{fallback}</>;
}

interface TheaterSignalSheet {
  theater_id: string;
  name: string;
  system_preset: string;
  privacy_mode: string;
  default_language: string;
  sources_count: number;
  wiki_count: number;
  personae_count: number;
  tables_count: number;
  plays_count: number;
  current_season: string;
  aura_or_matrix: string;
  agent_curator_summary: string;
  summary_generated_by_archivist?: boolean;
  summary_model_used?: string | null;
  summary_generated_at?: string | null;
  summary_stale?: boolean;
  hero_background?: string | null;
  proposed_hero_background?: string | null;
  proposed_hero_label?: string | null;
}

const HERO_BG_PRESETS: Array<{ id: string; label: string; css: string }> = [
  {
    id: 'hermetic_gold',
    label: 'Hermétique — Or & Cobalt',
    css: 'linear-gradient(135deg, rgba(16, 20, 26, 0.94) 0%, rgba(30, 58, 138, 0.42) 55%, rgba(212, 175, 55, 0.22) 100%)',
  },
  {
    id: 'gothic_mist',
    label: 'Brumes Gothiques — Sang & Or',
    css: 'linear-gradient(135deg, rgba(14, 12, 18, 0.96) 0%, rgba(127, 29, 29, 0.38) 55%, rgba(212, 175, 55, 0.18) 100%)',
  },
  {
    id: 'neon_matrix',
    label: 'Matrice Néon — Cyan & Magenta',
    css: 'linear-gradient(135deg, rgba(10, 12, 18, 0.96) 0%, rgba(6, 182, 212, 0.28) 55%, rgba(236, 72, 153, 0.22) 100%)',
  },
  {
    id: 'parchment_night',
    label: 'Parchemin Nocturne — Ambre',
    css: 'linear-gradient(135deg, rgba(15, 13, 10, 0.96) 0%, rgba(120, 53, 15, 0.38) 55%, rgba(212, 175, 55, 0.22) 100%)',
  },
];

interface WikiNoteEntry {
  slug: string;
  category: string;
  relative_path: string;
  content: string;
}

interface CitationItem {
  source_file: string;
  page_number?: number;
  line_number?: number;
  snippet: string;
}

interface ArchivistVerdictResponse {
  query: string;
  found_facts: boolean;
  answer: string;
  citations: CitationItem[];
  documentary_silence: boolean;
  conversation_id?: string;
  model_used?: string;
  prompt_used?: string;
  tools_used?: string[];
  response_time_ms?: number | null;
  fallback_reason?: string | null;
  attached_entities?: AttachedEntityCardDto[];
}

type UserRole = 'gm' | 'co_gm' | 'player' | 'observer';

interface UserProfile {
  user_id: string;
  username: string;
  display_name: string;
  avatar_color: string;
  default_role: UserRole;
  created_at: number;
}

interface UserPreferences {
  ui_locale: UiLocale;
  sidebar_collapsed: boolean;
  pinned_theater_id: string | null;
  active_theater_id?: string | null;
  wiki_default_view: string;
  archivist_default_model: string;
  archivist_deep_mode?: boolean;
  archivist_reasoning_mode?: 'fast' | 'deep' | 'expert';
  archivist_history_turns: number;
  audio_enabled: boolean;
}

interface ArchivistConversation {
  id: string;
  user_id: string;
  title: string;
  pinned: boolean;
  created_at: number;
  updated_at: number;
  message_count: number;
}

function renderInlineMarkdown(line: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let partIdx = 0;
  while ((match = tokenRegex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(line.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-${partIdx++}`;
    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      nodes.push(
        <strong key={key} style={{ color: '#f8fafc', fontWeight: 700 }}>
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      nodes.push(
        <code
          key={key}
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: '0.82em',
            padding: '1px 5px',
            borderRadius: '4px',
            background: 'rgba(148, 163, 184, 0.16)',
            color: 'var(--cobalt-light)',
          }}
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('*') && token.endsWith('*') && token.length > 2) {
      nodes.push(
        <em key={key} style={{ color: 'var(--gold)', fontStyle: 'italic' }}>
          {token.slice(1, -1)}
        </em>
      );
    } else {
      nodes.push(token);
    }
    lastIndex = tokenRegex.lastIndex;
  }
  if (lastIndex < line.length) {
    nodes.push(line.slice(lastIndex));
  }
  return nodes;
}

function renderArchivistMarkdown(text: string): React.ReactNode {
  const lines = text.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    if (trimmed.startsWith('### ')) {
      blocks.push(
        <h4
          key={`h3-${i}`}
          style={{ margin: '10px 0 4px 0', fontSize: '0.96rem', fontWeight: 700, color: 'var(--gold)' }}
        >
          {renderInlineMarkdown(trimmed.slice(4), `h3-${i}`)}
        </h4>
      );
      i++;
      continue;
    }
    if (trimmed.startsWith('## ')) {
      blocks.push(
        <h3
          key={`h2-${i}`}
          style={{ margin: '12px 0 4px 0', fontSize: '1.04rem', fontWeight: 700, color: 'var(--gold)' }}
        >
          {renderInlineMarkdown(trimmed.slice(3), `h2-${i}`)}
        </h3>
      );
      i++;
      continue;
    }
    if (trimmed.startsWith('# ')) {
      blocks.push(
        <h2
          key={`h1-${i}`}
          style={{ margin: '12px 0 6px 0', fontSize: '1.12rem', fontWeight: 700, color: 'var(--gold)' }}
        >
          {renderInlineMarkdown(trimmed.slice(2), `h1-${i}`)}
        </h2>
      );
      i++;
      continue;
    }

    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      const items: React.ReactNode[] = [];
      const startIdx = i;
      while (i < lines.length) {
        const lt = lines[i].trim();
        if (lt.startsWith('- ') || lt.startsWith('* ')) {
          items.push(
            <li key={`ul-${i}`} style={{ marginBottom: '4px' }}>
              {renderInlineMarkdown(lt.slice(2), `ul-${i}`)}
            </li>
          );
          i++;
        } else {
          break;
        }
      }
      blocks.push(
        <ul key={`ul-blk-${startIdx}`} style={{ margin: '4px 0 8px 0', paddingLeft: '20px' }}>
          {items}
        </ul>
      );
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const firstMatch = trimmed.match(/^(\d+)\.\s+/);
      const startNum = firstMatch ? parseInt(firstMatch[1], 10) : 1;
      const items: React.ReactNode[] = [];
      const startIdx = i;
      while (i < lines.length) {
        const lt = lines[i].trim();
        const m = lt.match(/^\d+\.\s+(.*)$/);
        if (m) {
          items.push(
            <li key={`ol-${i}`} style={{ marginBottom: '4px' }}>
              {renderInlineMarkdown(m[1], `ol-${i}`)}
            </li>
          );
          i++;
        } else {
          break;
        }
      }
      blocks.push(
        <ol key={`ol-blk-${startIdx}`} start={startNum} style={{ margin: '4px 0 8px 0', paddingLeft: '22px' }}>
          {items}
        </ol>
      );
      continue;
    }

    blocks.push(
      <p key={`p-${i}`} style={{ margin: '0 0 8px 0', lineHeight: 1.6 }}>
        {renderInlineMarkdown(trimmed, `p-${i}`)}
      </p>
    );
    i++;
  }

  return <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>{blocks}</div>;
}

interface TheaterDetails {
  name: string;
  version: string;
  system_id: string;
  description: string;
  privacy_mode: string;
  agent_routing?: Record<string, string>;
}

export default function App() {
  // Navigation principale : Bibliothèque d'Univers, Fiche Univers (Studio) ou Paramètres Workflows & Évaluations
  const [currentView, setCurrentView] = useState<'landing' | 'studio' | 'settings'>('landing');
  const [previousView, setPreviousView] = useState<'landing' | 'studio'>('landing');
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState<number>(0);

  // Filtre et recherche sur la Landing Page
  const [landingSearch, setLandingSearch] = useState('');
  const [landingViewMode, setLandingViewMode] = useState<'grid' | 'list'>('grid');

  // Parcours progressif : 1 = Présentation, 2 = Sources, 3 = Carnet / Encyclopédie, 4 = Table de Jeu
  const [activeStep, setActiveStep] = useState<'signal' | 'sources' | 'wiki' | 'personae' | 'bestiary' | 'stage' | 'archivist'>('signal');
  const [theaters, setTheaters] = useState<string[]>(['ArsMagica.dramatis', 'Shadowrun.dramatis']);
  const [theatersSummaries, setTheatersSummaries] = useState<TheaterSummary[]>([]);
  const [selectedTheater, setSelectedTheater] = useState<string>('ArsMagica.dramatis');
  const [pinnedTheaters, setPinnedTheaters] = useState<string[]>(['ArsMagica.dramatis']);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  // Menu contextuel NotebookLM (3 petits points)
  const [openMenuTheater, setOpenMenuTheater] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // Modale de Création d'un Univers
  const [isWorkspaceModalOpen, setIsWorkspaceModalOpen] = useState(false);
  const [newWorkspaceName, setNewWorkspaceName] = useState('');
  const [newWorkspaceSystemId, setNewWorkspaceSystemId] = useState('ars_magica_5e');

  // Modale de Renommage
  const [renamingTheater, setRenamingTheater] = useState<string | null>(null);
  const [renamedTitle, setRenamedTitle] = useState('');

  const [theaterDetails, setTheaterDetails] = useState<TheaterDetails | null>(null);

  const [settingsInitialTab, setSettingsInitialTab] = useState<'providers' | 'config' | 'playground' | 'approvals' | 'evals' | 'users'>('config');

  const openSettingsScreen = () => {
    setSettingsInitialTab('config');
    if (currentView !== 'settings') {
      setPreviousView(currentView);
    }
    setCurrentView('settings');
  };

  const openUsersManagementScreen = () => {
    setSettingsInitialTab('users');
    if (currentView !== 'settings') {
      setPreviousView(currentView);
    }
    setCurrentView('settings');
  };

  // Données de l'univers actif
  const [signalSheet, setSignalSheet] = useState<TheaterSignalSheet | null>(null);
  const [isGeneratingSummary, setIsGeneratingSummary] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [isEditingPresentation, setIsEditingPresentation] = useState(false);
  const [presentationDraft, setPresentationDraft] = useState('');
  const [isSavingPresentation, setIsSavingPresentation] = useState(false);
  const [isBgPickerOpen, setIsBgPickerOpen] = useState(false);
  const [proposedHeroBg, setProposedHeroBg] = useState<{ background: string; label: string } | null>(null);
  const autoSummaryRequestedRef = useRef<Set<string>>(new Set());
  const [sourcesList, setSourcesList] = useState<SourceFileEntry[]>([]);
  const [wikiNotes, setWikiNotes] = useState<WikiNoteEntry[]>([]);
  const [selectedWikiNote, setSelectedWikiNote] = useState<WikiNoteEntry | null>(null);
  const [, setSnapshots] = useState<TheaterSnapshot[]>([]);
  const [personae, setPersonae] = useState<any[]>([]);
  const pcPersonae = personae.filter((p) => !isCreatureOrNpcPersona(p, p?.sheet_data));
  const npcPersonae = personae.filter((p) => isCreatureOrNpcPersona(p, p?.sheet_data));
  const [stageLogs, setStageLogs] = useState<any[]>([]);
  const [isUniverseSettingsOpen, setIsUniverseSettingsOpen] = useState(false);
  const [universeSettingsForm, setUniverseSettingsForm] = useState<{
    name: string;
    description: string;
    system_id: string;
    privacy_mode: 'strict_local' | 'hybrid';
  }>({
    name: '',
    description: '',
    system_id: 'generic',
    privacy_mode: 'strict_local',
  });
  const [originalUniverseSystemId, setOriginalUniverseSystemId] = useState('generic');
  const [originalUniversePrivacyMode, setOriginalUniversePrivacyMode] = useState<'strict_local' | 'hybrid'>('strict_local');
  const [confirmSystemChange, setConfirmSystemChange] = useState(false);
  const [isSavingUniverseSettings, setIsSavingUniverseSettings] = useState(false);
  const [universeSettingsFeedback, setUniverseSettingsFeedback] = useState<{
    kind: 'ok' | 'err';
    text: string;
  } | null>(null);

  // Injection & Upload de source (Drag & Drop + Explorateur HDD)
  const [isAddingSource, setIsAddingSource] = useState(false);
  const [newSourceFileName, setNewSourceFileName] = useState('');
  const [newSourceContent, setNewSourceContent] = useState('');
  const [isDraggingSource, setIsDraggingSource] = useState(false);
  const [isUploadingSource, setIsUploadingSource] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{
    current: number;
    total: number;
    currentFileName: string;
    fileSizeBytes?: number;
    phase: 'reading' | 'uploading' | 'indexing';
    percent: number | null;
  } | null>(null);
  const [uploadElapsedSec, setUploadElapsedSec] = useState(0);
  const [serverImportStatus, setServerImportStatus] = useState<{
    stage: string;
    detail: string;
    page_current?: number;
    page_total?: number;
  } | null>(null);
  const [importToast, setImportToast] = useState<{
    fileName: string;
    sections: number;
    elapsedSec: number;
  } | null>(null);
  const uploadAbortRef = useRef<{ aborted: boolean; reader?: FileReader; xhr?: XMLHttpRequest } | null>(null);
  const [sourceUploadFeedback, setSourceUploadFeedback] = useState<string | null>(null);
  const [isReindexing, setIsReindexing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Tri, filtrage, tags sémantiques multi-langues et consultation des sources
  const [uiLocale, setUiLocale] = useState<UiLocale>('fr');
  const [sourceTagDefinitions, setSourceTagDefinitions] = useState<TagDefinition[]>([]);
  const [sourceTagFilter, setSourceTagFilter] = useState<string>('all');
  const [editingTagsFileName, setEditingTagsFileName] = useState<string | null>(null);
  const [isTagManagerOpen, setIsTagManagerOpen] = useState(false);
  const [newTagLabel, setNewTagLabel] = useState('');
  const [newTagId, setNewTagId] = useState('');
  const [newTagColor, setNewTagColor] = useState<string>('cobalt');
  const [newTagGmOnly, setNewTagGmOnly] = useState(false);
  const [newTagWorkflows, setNewTagWorkflows] = useState<string[]>(['WF-01']);
  const [tagManagerError, setTagManagerError] = useState<string | null>(null);
  const [sourceSortOrder, setSourceSortOrder] = useState<'custom' | 'name-asc' | 'name-desc' | 'type-asc' | 'size-desc' | 'size-asc'>('custom');
  const [customSourceOrder, setCustomSourceOrder] = useState<string[]>([]);
  const [draggedSourceName, setDraggedSourceName] = useState<string | null>(null);
  const [dragOverSourceName, setDragOverSourceName] = useState<string | null>(null);
  const [sourceTypeFilter, setSourceTypeFilter] = useState<string>('all');
  const [viewingSource, setViewingSource] = useState<{ file_name: string; relative_path: string; content: string; file_type: string; size_bytes: number; is_binary: boolean; target_line?: number; target_page?: number } | null>(null);
  const [, setIsLoadingSourceContent] = useState(false);
  // Recherche & Encyclopédie structurée
  const [wikiSearchQuery, setWikiSearchQuery] = useState('');
  const [wikiSearchResults, setWikiSearchResults] = useState<any[]>([]);
  const [archivistVerdict, setArchivistVerdict] = useState<ArchivistVerdictResponse | null>(null);
  const [isCreatingWikiNote, setIsCreatingWikiNote] = useState(false);
  const [newWikiTitle, setNewWikiTitle] = useState('');
  const [newWikiCategory, setNewWikiCategory] = useState('lieux');
  const [newWikiBody, setNewWikiBody] = useState('');
  const [wikiViewMode, setWikiViewMode] = useState<'editor' | 'graph'>('editor');
  const [ingestFeedback, setIngestFeedback] = useState<string | null>(null);

  // Table de jeu
  const [omniInput, setOmniInput] = useState('');
  const [activeAgentEngine, setActiveAgentEngine] = useState<'director' | 'arbiter' | 'archivist'>('director');
  const [physicalDiceOverride] = useState<string>('');
  const [stageVerdict, setStageVerdict] = useState<string | null>(null);
  const [rollResult, setRollResult] = useState<any | null>(null);

  // Studio "L'Archiviste" (zone principale)
  const [archivistSelectedSources, setArchivistSelectedSources] = useState<string[]>([]);
  const [archivistChatInput, setArchivistChatInput] = useState('');
  const [isArchivistThinking, setIsArchivistThinking] = useState(false);
  const [archivistMessages, setArchivistMessages] = useState<{
    role: 'user' | 'archivist';
    text: string;
    citations?: CitationItem[];
    documentarySilence?: boolean;
    timestamp: string;
    modelUsed?: string;
    promptUsed?: string;
    toolsUsed?: string[];
    responseTimeMs?: number;
    deepMode?: boolean;
    reasoningMode?: 'fast' | 'deep' | 'expert';
    fallbackReason?: string;
    attachedEntities?: AttachedEntityCardDto[];
  }[]>([]);
  const [, setArchivistPreviewCitation] = useState<CitationItem | null>(null);
  const [archivistSelectedModel, setArchivistSelectedModel] = useState<string>('');
  const [archivistReasoningMode, setArchivistReasoningMode] = useState<'fast' | 'deep' | 'expert'>('deep');
  const [availableLlmModels, setAvailableLlmModels] = useState<string[]>([]);
  const [copiedArchivistMsgIdx, setCopiedArchivistMsgIdx] = useState<number | null>(null);
  const [exportedArchivistMsgIdx, setExportedArchivistMsgIdx] = useState<number | null>(null);
  const archivistAbortRef = useRef<AbortController | null>(null);
  const archivistChatScrollRef = useRef<HTMLDivElement | null>(null);
  const [showArchivistScrollBottom, setShowArchivistScrollBottom] = useState(false);

  useEffect(() => {
    const el = archivistChatScrollRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    }
  }, [archivistMessages.length, isArchivistThinking]);

  // Utilisateurs (RBAC/ABAC), Préférences & Historique Archiviste
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [activeUser, setActiveUser] = useState<UserProfile>({
    user_id: 'default_gm',
    username: 'mj',
    display_name: 'Maître de Jeu',
    avatar_color: '#d4af37',
    default_role: 'gm',
    created_at: 0,
  });
  const [userPreferences, setUserPreferences] = useState<UserPreferences>({
    ui_locale: 'fr',
    sidebar_collapsed: false,
    pinned_theater_id: null,
    active_theater_id: null,
    wiki_default_view: 'editor',
    archivist_default_model: '',
    archivist_deep_mode: true,
    archivist_reasoning_mode: 'deep',
    archivist_history_turns: 4,
    audio_enabled: true,
  });
  const prefsLoadedForUserRef = useRef<string | null>(null);
  const loadTheaterSeqRef = useRef(0);
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const [newUserDisplayName, setNewUserDisplayName] = useState('');
  const [newUserRole, setNewUserRole] = useState<UserRole>('player');
  const [archivistLeftTab, setArchivistLeftTab] = useState<'sources' | 'history'>('history');
  const [archivistConversations, setArchivistConversations] = useState<ArchivistConversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [renamingConvId, setRenamingConvId] = useState<string | null>(null);
  const [renamingConvTitle, setRenamingConvTitle] = useState<string>('');
  const [inspectingPrompt, setInspectingPrompt] = useState<{ prompt: string; tools?: string[]; model?: string } | null>(null);

  const saveUserPreferences = async (patch: Partial<UserPreferences>, targetUserId?: string) => {
    const uid = targetUserId || activeUser.user_id || 'default_gm';
    let payloadToSave: UserPreferences | null = null;
    setUserPreferences((prev) => {
      const next = { ...prev, ...patch };
      payloadToSave = next;
      return next;
    });
    const bodyObj = payloadToSave || { ...userPreferences, ...patch };
    try {
      await fetch(`/api/users/${encodeURIComponent(uid)}/preferences`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyObj),
      });
    } catch (e) {
      console.error('Failed to save user preferences:', e);
    }
  };

  const loadUserPreferences = async (uid: string): Promise<UserPreferences | null> => {
    try {
      const res = await fetch(`/api/users/${encodeURIComponent(uid)}/preferences`);
      if (res.ok) {
        const prefs: UserPreferences = await res.json();
        setUserPreferences(prefs);
        if (prefs.ui_locale) setUiLocale(prefs.ui_locale);
        setIsSidebarCollapsed(Boolean(prefs.sidebar_collapsed));
        if (typeof prefs.archivist_default_model === 'string') {
          setArchivistSelectedModel(prefs.archivist_default_model);
        }
        if (prefs.archivist_reasoning_mode === 'fast' || prefs.archivist_reasoning_mode === 'deep' || prefs.archivist_reasoning_mode === 'expert') {
          setArchivistReasoningMode(prefs.archivist_reasoning_mode);
        } else if (typeof prefs.archivist_deep_mode === 'boolean') {
          setArchivistReasoningMode(prefs.archivist_deep_mode ? 'deep' : 'fast');
        }
        if (prefs.active_theater_id && prefs.active_theater_id.trim()) {
          setSelectedTheater(prefs.active_theater_id);
        }
        prefsLoadedForUserRef.current = uid;
        return prefs;
      }
    } catch (e) {
      console.error('Failed to load user preferences:', e);
    }
    prefsLoadedForUserRef.current = uid;
    return null;
  };

  const loadUsers = async (preferUserId?: string) => {
    try {
      const res = await fetch('/api/users');
      if (res.ok) {
        const list: UserProfile[] = await res.json();
        setUsersList(list);
        if (list.length > 0) {
          const chosen = (preferUserId && list.find((u) => u.user_id === preferUserId)) || list[0];
          prefsLoadedForUserRef.current = null;
          setActiveUser(chosen);
          try {
            window.localStorage.setItem('dramatis_active_user_id', chosen.user_id);
          } catch {}
          await loadUserPreferences(chosen.user_id);
        }
      }
    } catch (e) {
      console.error('Failed to load users:', e);
    }
  };

  const loadArchivistConversations = async (theaterIdParam?: string, uidParam?: string) => {
    const th = theaterIdParam || selectedTheater;
    const uid = uidParam || activeUser.user_id;
    if (!th || !uid) return;
    try {
      const res = await fetch(
        `/api/theaters/${encodeURIComponent(th)}/archivist/conversations?user_id=${encodeURIComponent(uid)}`
      );
      if (res.ok) {
        const list: ArchivistConversation[] = await res.json();
        setArchivistConversations(list);
      }
    } catch (e) {
      console.error('Failed to load archivist conversations:', e);
    }
  };

  const handleSelectConversation = async (convId: string) => {
    if (!selectedTheater) return;
    try {
      const res = await fetch(
        `/api/theaters/${encodeURIComponent(selectedTheater)}/archivist/conversations/${encodeURIComponent(convId)}/messages`
      );
      if (res.ok) {
        const rows: {
          id: string;
          role: string;
          content: string;
          model_used?: string | null;
          citations_json: string;
          documentary_silence: boolean;
          created_at: number;
          response_time_ms?: number | null;
        }[] = await res.json();
        setActiveConversationId(convId);
        setArchivistMessages(
          rows.map((r) => {
            let parsedCitations: CitationItem[] = [];
            try {
              parsedCitations = JSON.parse(r.citations_json || '[]');
            } catch {
              parsedCitations = [];
            }
            const ts = r.created_at
              ? new Date(r.created_at * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
              : '';
            return {
              role: r.role === 'user' ? 'user' : 'archivist',
              text: r.content,
              citations: parsedCitations,
              documentarySilence: r.documentary_silence,
              timestamp: ts,
              modelUsed: r.model_used || undefined,
              responseTimeMs: r.response_time_ms ?? undefined,
            };
          })
        );
      }
    } catch (e) {
      console.error('Failed to load conversation messages:', e);
    }
  };

  const refreshLlmModels = () => {
    fetch('/api/llm/models')
      .then((r) => r.json())
      .then((models: string[]) => {
        if (Array.isArray(models) && models.length > 0) {
          setAvailableLlmModels(models);
          if (archivistSelectedModel && !models.includes(archivistSelectedModel)) {
            const nonEmbed = models.find((m) => !m.includes('embed'));
            if (nonEmbed) setArchivistSelectedModel(nonEmbed);
          }
        }
      })
      .catch((e) => console.error('Failed to load LLM models:', e));
  };

  useEffect(() => {
    let savedUid: string | undefined;
    try {
      savedUid = window.localStorage.getItem('dramatis_active_user_id') || undefined;
    } catch {}
    loadTheaters();
    loadUsers(savedUid);
    refreshLlmModels();
  }, []);

  useEffect(() => {
    if (activeStep === 'archivist' || currentView === 'settings') {
      refreshLlmModels();
    }
  }, [activeStep, currentView]);

  useEffect(() => {
    if (currentView === 'landing') {
      loadTheaters();
    }
  }, [currentView]);

  useEffect(() => {
    if (!selectedTheater || prefsLoadedForUserRef.current !== activeUser.user_id) {
      return;
    }
    if (selectedTheater !== (userPreferences.active_theater_id || '')) {
      saveUserPreferences({ active_theater_id: selectedTheater }, activeUser.user_id);
    }
  }, [selectedTheater, activeUser.user_id, userPreferences.active_theater_id]);

  useEffect(() => {
    if (selectedTheater) {
      loadTheaterAll(selectedTheater);
      setActiveConversationId(null);
      setArchivistMessages([]);
      loadArchivistConversations(selectedTheater, activeUser.user_id);
    }
  }, [selectedTheater, activeUser.user_id]);

  useEffect(() => {
    if (!isUploadingSource) {
      setUploadElapsedSec(0);
      return;
    }
    const timer = window.setInterval(() => {
      setUploadElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isUploadingSource]);

  useEffect(() => {
    if (!isUploadingSource || uploadProgress?.phase !== 'indexing' || !selectedTheater) {
      setServerImportStatus(null);
      return;
    }
    let cancelled = false;
    const poll = () => {
      fetch(`/api/theaters/${encodeURIComponent(selectedTheater)}/import-status`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!cancelled && data && data.stage && data.stage !== 'idle') {
            setServerImportStatus(data);
          }
        })
        .catch(() => {});
    };
    poll();
    const timer = window.setInterval(poll, 1500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isUploadingSource, uploadProgress?.phase, selectedTheater]);

  // Fermer le menu popover NotebookLM au clic externe
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpenMenuTheater(null);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const loadTheaters = async () => {
    try {
      const res = await fetch('/api/theaters');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) {
          // Si le backend renvoie des TheaterSummary
          if (typeof data[0] === 'object' && data[0] !== null) {
            const summaries = data as TheaterSummary[];
            setTheatersSummaries(summaries);
            const ids = summaries.map((s) => s.theater_id);
            setTheaters(ids);
            if (!ids.includes(selectedTheater)) {
              setSelectedTheater(ids[0]);
            }
          } else {
            // Rétrocompatibilité avec chaînes simples
            const ids = data as string[];
            setTheaters(ids);
            if (!ids.includes(selectedTheater)) {
              setSelectedTheater(ids[0]);
            }
          }
        }
      }
    } catch (e) {
      console.error(e);
    }
  };

  const loadTheaterAll = async (theaterId: string) => {
    const reqSeq = ++loadTheaterSeqRef.current;
    try {
      const [sigRes, srcRes, wikiRes, snapRes, persRes, logsRes, detailsRes, aprRes, tagsRes] = await Promise.all([
        fetch(`/api/theaters/${theaterId}/signal-sheet`),
        fetch(`/api/theaters/${theaterId}/sources`),
        fetch(`/api/theaters/${theaterId}/wiki`),
        fetch(`/api/theaters/${theaterId}/snapshots`),
        fetch(`/api/theaters/${theaterId}/personae`),
        fetch(`/api/theaters/${theaterId}/stage/logs`),
        fetch(`/api/theaters/${theaterId}`),
        fetch(`/api/theaters/${theaterId}/orchestrator/approvals?status=pending`).catch(() => null),
        fetch(`/api/theaters/${theaterId}/source-tags`).catch(() => null),
      ]);
      if (reqSeq !== loadTheaterSeqRef.current) return;

      const [nextSig, tagPayload, fetchedSources, notes, snapData, persList, logsData, detData, pendingData] = await Promise.all([
        sigRes.ok ? sigRes.json() : Promise.resolve(null),
        tagsRes && tagsRes.ok ? tagsRes.json() : Promise.resolve(null),
        srcRes.ok ? srcRes.json() : Promise.resolve(null),
        wikiRes.ok ? wikiRes.json() : Promise.resolve(null),
        snapRes.ok ? snapRes.json() : Promise.resolve(null),
        persRes.ok ? persRes.json() : Promise.resolve(null),
        logsRes.ok ? logsRes.json() : Promise.resolve(null),
        detailsRes.ok ? detailsRes.json() : Promise.resolve(null),
        aprRes && aprRes.ok ? aprRes.json() : Promise.resolve(null),
      ]);
      if (reqSeq !== loadTheaterSeqRef.current) return;

      if (nextSig) {
        setSignalSheet(nextSig as TheaterSignalSheet);
      }
      if (Array.isArray(tagPayload?.tags)) {
        setSourceTagDefinitions(tagPayload.tags);
      }
      if (Array.isArray(fetchedSources)) {
        const srcs = fetchedSources as SourceFileEntry[];
        setSourcesList(srcs);
        setArchivistSelectedSources(srcs.map((s) => s.file_name));
        let savedOrder: string[] | null = null;
        try {
          const rawOrder = window.localStorage.getItem(`dramatis_source_order_${theaterId}`);
          if (rawOrder) {
            const parsed = JSON.parse(rawOrder);
            if (Array.isArray(parsed)) savedOrder = parsed.map(String);
          }
          const rawSort = window.localStorage.getItem(`dramatis_source_sort_${theaterId}`);
          if (rawSort && ['custom', 'name-asc', 'name-desc', 'type-asc', 'size-desc', 'size-asc'].includes(rawSort)) {
            setSourceSortOrder(rawSort as typeof sourceSortOrder);
          }
        } catch {}
        setCustomSourceOrder((prev) => {
          const fetchedNames = srcs.map((s) => s.file_name);
          const seed = savedOrder && savedOrder.length > 0 ? savedOrder : prev;
          const existing = seed.filter((name) => fetchedNames.includes(name));
          const newOnes = fetchedNames.filter((name) => !existing.includes(name));
          return [...existing, ...newOnes];
        });
      }
      if (Array.isArray(notes)) {
        setWikiNotes(notes);
        if (notes.length > 0) setSelectedWikiNote(notes[0]);
        else setSelectedWikiNote(null);
      }
      if (snapData) setSnapshots(snapData);
      if (Array.isArray(persList)) {
        setPersonae(persList);
      }
      if (logsData) setStageLogs(logsData);
      if (detData) {
        setTheaterDetails(detData as TheaterDetails);
      }
      setPendingApprovalsCount(Array.isArray(pendingData) ? pendingData.length : 0);

      const nextSourcesCount = Array.isArray(fetchedSources) ? fetchedSources.length : undefined;
      const nextWikiCount = Array.isArray(notes) ? notes.length : undefined;
      const nextPersonaeCount = Array.isArray(persList) ? persList.length : undefined;

      setTheatersSummaries((prev) =>
        prev.map((t) =>
          t.theater_id === theaterId
            ? {
                ...t,
                name: nextSig?.name || t.name,
                description: nextSig?.agent_curator_summary || t.description,
                sources_count: nextSourcesCount ?? nextSig?.sources_count ?? t.sources_count,
                wiki_count: nextWikiCount ?? nextSig?.wiki_count ?? t.wiki_count,
                personae_count: nextPersonaeCount ?? nextSig?.personae_count ?? t.personae_count,
              }
            : t
        )
      );
      loadTheaters();
    } catch (e) {
      console.error(e);
    }
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWorkspaceName.trim()) return;

    // L'identifiant technique est dérivé automatiquement sans solliciter l'utilisateur
    const autoId = newWorkspaceName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_');

    try {
      const res = await fetch('/api/theaters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: autoId,
          manifest: {
            name: newWorkspaceName.trim(),
            version: '2.1.0',
            system_id: newWorkspaceSystemId,
            description: `Univers ${newWorkspaceName.trim()}`,
            privacy_mode: 'strict_local'
          }
        })
      });

      if (res.ok) {
        setIsWorkspaceModalOpen(false);
        setNewWorkspaceName('');
        setNewWorkspaceSystemId('ars_magica_5e');
        await loadTheaters();
        const targetId = autoId.includes('.dramatis') ? autoId : `${autoId}.dramatis`;
        setSelectedTheater(targetId);
        setActiveStep('signal');
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleRenameWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renamingTheater || !renamedTitle.trim()) return;

    try {
      const res = await fetch(`/api/theaters/${renamingTheater}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: renamedTitle.trim() })
      });
      if (res.ok) {
        const renamedId = renamingTheater;
        setRenamingTheater(null);
        setRenamedTitle('');
        await loadTheaters();
        if (renamedId === selectedTheater) {
          await loadTheaterAll(renamedId);
        }
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteWorkspace = async (theaterId: string) => {
    setOpenMenuTheater(null);
    if (!confirm(`Supprimer définitivement cet univers et tous ses documents ?`)) return;
    try {
      const res = await fetch(`/api/theaters/${theaterId}`, { method: 'DELETE' });
      if (res.ok) {
        await loadTheaters();
      }
    } catch (err) {
      console.error(err);
    }
  };

  const uploadSingleFile = async (
    file: File,
    onPhase?: (phase: 'reading' | 'uploading' | 'indexing', percent: number | null) => void
  ): Promise<{ ok: boolean; sections: number; cancelled?: boolean }> => {
    return new Promise((resolve) => {
      if (uploadAbortRef.current?.aborted) {
        resolve({ ok: false, sections: 0, cancelled: true });
        return;
      }

      const isBinary = file.name.toLowerCase().endsWith('.pdf') ||
        file.name.toLowerCase().endsWith('.png') ||
        file.name.toLowerCase().endsWith('.jpg') ||
        file.name.toLowerCase().endsWith('.webp');

      const reader = new FileReader();
      if (uploadAbortRef.current) {
        uploadAbortRef.current.reader = reader;
      }
      onPhase?.('reading', null);
      reader.onabort = () => resolve({ ok: false, sections: 0, cancelled: true });
      reader.onload = (event) => {
        if (uploadAbortRef.current?.aborted) {
          resolve({ ok: false, sections: 0, cancelled: true });
          return;
        }
        try {
          let payloadContent: string;
          let isBase64 = false;

          if (isBinary) {
            const buffer = event.target?.result as ArrayBuffer;
            if (!buffer) {
              resolve({ ok: false, sections: 0 });
              return;
            }
            // Convert ArrayBuffer to base64 safely
            const bytes = new Uint8Array(buffer);
            const chunks: string[] = [];
            const chunkSize = 0x8000;
            for (let i = 0; i < bytes.byteLength; i += chunkSize) {
              chunks.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
            }
            payloadContent = btoa(chunks.join(''));
            isBase64 = true;
          } else {
            const text = event.target?.result;
            if (typeof text !== 'string') {
              resolve({ ok: false, sections: 0 });
              return;
            }
            payloadContent = text;
          }

          const xhr = new XMLHttpRequest();
          if (uploadAbortRef.current) {
            uploadAbortRef.current.xhr = xhr;
          }
          xhr.open('POST', `/api/theaters/${selectedTheater}/sources`);
          xhr.setRequestHeader('Content-Type', 'application/json');

          xhr.upload.onprogress = (ev) => {
            if (ev.lengthComputable && ev.total > 0) {
              const pct = Math.min(100, Math.round((ev.loaded / ev.total) * 100));
              onPhase?.(pct >= 100 ? 'indexing' : 'uploading', pct >= 100 ? null : pct);
            } else {
              onPhase?.('uploading', null);
            }
          };

          xhr.upload.onload = () => {
            onPhase?.('indexing', null);
          };

          xhr.onabort = () => resolve({ ok: false, sections: 0, cancelled: true });
          xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
              let sections = 0;
              try {
                const parsed = JSON.parse(xhr.responseText);
                sections = Number(parsed?.sections_indexed || 0);
              } catch {
                sections = 0;
              }
              resolve({ ok: true, sections });
            } else {
              resolve({ ok: false, sections: 0 });
            }
          };
          xhr.onerror = () => resolve({ ok: false, sections: 0 });

          onPhase?.('uploading', 0);
          xhr.send(JSON.stringify({
            file_name: file.name,
            content: payloadContent,
            is_base64: isBase64
          }));
        } catch (e) {
          console.error(e);
          resolve({ ok: false, sections: 0 });
        }
      };
      reader.onerror = () => resolve({ ok: false, sections: 0 });

      if (isBinary) {
        reader.readAsArrayBuffer(file);
      } else {
        reader.readAsText(file);
      }
    });
  };

  const handleCancelUpload = () => {
    if (uploadAbortRef.current) {
      uploadAbortRef.current.aborted = true;
      try { uploadAbortRef.current.reader?.abort(); } catch {}
      try { uploadAbortRef.current.xhr?.abort(); } catch {}
    }
    setUploadProgress(null);
    setServerImportStatus(null);
    setIsUploadingSource(false);
    setSourceUploadFeedback('Importation annulée.');
    setTimeout(() => setSourceUploadFeedback(null), 4000);
  };

  const handleFilesUpload = async (files: FileList | File[]) => {
    if (isUploadingSource || !files || files.length === 0 || !selectedTheater) return;
    setIsUploadingSource(true);
    setSourceUploadFeedback(null);
    setImportToast(null);
    uploadAbortRef.current = { aborted: false };
    const startedAt = Date.now();

    let successCount = 0;
    let totalSections = 0;
    let lastFileName = '';
    let wasCancelled = false;
    const fileArray = Array.from(files);

    for (let i = 0; i < fileArray.length; i++) {
      if (uploadAbortRef.current?.aborted) {
        wasCancelled = true;
        break;
      }
      const file = fileArray[i];
      setUploadProgress({
        current: i + 1,
        total: fileArray.length,
        currentFileName: file.name,
        fileSizeBytes: file.size,
        phase: 'reading',
        percent: null
      });
      const res = await uploadSingleFile(file, (phase, percent) => {
        if (!uploadAbortRef.current?.aborted) {
          setUploadProgress({
            current: i + 1,
            total: fileArray.length,
            currentFileName: file.name,
            fileSizeBytes: file.size,
            phase,
            percent
          });
        }
      });
      if (res.cancelled || uploadAbortRef.current?.aborted) {
        wasCancelled = true;
        break;
      }
      if (res.ok) {
        successCount++;
        totalSections += res.sections || 0;
        lastFileName = file.name;
      }
    }

    uploadAbortRef.current = null;
    setUploadProgress(null);
    setServerImportStatus(null);
    setIsUploadingSource(false);
    if (wasCancelled) {
      if (successCount > 0) {
        await loadTheaterAll(selectedTheater);
      }
      return;
    }
    if (successCount > 0) {
      const elapsedSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
      const toastPayload = {
        fileName: successCount > 1 ? `${successCount} documents` : lastFileName,
        sections: totalSections,
        elapsedSec,
      };
      setImportToast(toastPayload);
      setTimeout(() => {
        setImportToast((cur) => (cur === toastPayload ? null : cur));
      }, 6500);
      setIsAddingSource(false);
      await loadTheaterAll(selectedTheater);
    } else {
      setSourceUploadFeedback(`Erreur lors de l'importation des documents.`);
      setTimeout(() => setSourceUploadFeedback(null), 4000);
    }
  };

  const handleDropFiles = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingSource(false);
    if (isUploadingSource) return;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFilesUpload(e.dataTransfer.files);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (isUploadingSource) {
      e.target.value = '';
      return;
    }
    if (e.target.files && e.target.files.length > 0) {
      handleFilesUpload(e.target.files);
      e.target.value = '';
    }
  };

  const handleViewSource = async (fileName: string) => {
    if (!selectedTheater) return;
    setIsLoadingSourceContent(true);
    try {
      const res = await fetch(`/api/theaters/${selectedTheater}/sources/content?file_name=${encodeURIComponent(fileName)}`);
      if (res.ok) {
        const data = await res.json();
        setViewingSource(data);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoadingSourceContent(false);
    }
  };

  const getSourceTypeBadge = (ext: string) => {
    const clean = ext.toLowerCase().replace('.', '');
    if (clean === 'pdf') {
      return {
        label: 'PDF',
        color: '#FF6B6B',
        bg: 'rgba(255, 107, 107, 0.12)',
        border: 'rgba(255, 107, 107, 0.35)',
        icon: <FileType size={12} color="#FF6B6B" />
      };
    }
    if (clean === 'md' || clean === 'markdown') {
      return {
        label: 'Markdown',
        color: 'var(--gold)',
        bg: 'var(--gold-surface)',
        border: 'var(--border-gold)',
        icon: <FileText size={12} color="var(--gold)" />
      };
    }
    if (clean === 'json' || clean === 'yaml' || clean === 'yml') {
      return {
        label: clean.toUpperCase(),
        color: '#FF9F1C',
        bg: 'rgba(255, 159, 28, 0.12)',
        border: 'rgba(255, 159, 28, 0.35)',
        icon: <FileCode size={12} color="#FF9F1C" />
      };
    }
    return {
      label: clean.toUpperCase(),
      color: 'var(--text-muted)',
      bg: 'rgba(255, 255, 255, 0.05)',
      border: 'var(--border-subtle)',
      icon: <FileText size={12} color="var(--text-muted)" />
    };
  };

  const persistSourceOrder = (theaterId: string, order: string[], sortMode?: typeof sourceSortOrder) => {
    try {
      if (theaterId) {
        window.localStorage.setItem(`dramatis_source_order_${theaterId}`, JSON.stringify(order));
        if (sortMode) {
          window.localStorage.setItem(`dramatis_source_sort_${theaterId}`, sortMode);
        }
      }
    } catch {}
  };

  const handleMoveSource = (fileName: string, direction: 'up' | 'down') => {
    setSourceSortOrder('custom');
    setCustomSourceOrder((prevOrder) => {
      const allNames = sourcesList.map((s) => s.file_name);
      const baseOrder = [...prevOrder.filter((n) => allNames.includes(n))];
      for (const n of allNames) {
        if (!baseOrder.includes(n)) baseOrder.push(n);
      }

      const index = baseOrder.indexOf(fileName);
      if (index === -1) return baseOrder;

      const newOrder = [...baseOrder];
      if (direction === 'up' && index > 0) {
        const temp = newOrder[index - 1];
        newOrder[index - 1] = newOrder[index];
        newOrder[index] = temp;
      } else if (direction === 'down' && index < newOrder.length - 1) {
        const temp = newOrder[index + 1];
        newOrder[index + 1] = newOrder[index];
        newOrder[index] = temp;
      }
      persistSourceOrder(selectedTheater, newOrder, 'custom');
      return newOrder;
    });
  };

  const handleReorderSourceDrop = (draggedName: string, targetName: string) => {
    if (!draggedName || !targetName || draggedName === targetName) return;
    setSourceSortOrder('custom');
    setCustomSourceOrder((prevOrder) => {
      const allNames = sourcesList.map((s) => s.file_name);
      const baseOrder = [...prevOrder.filter((n) => allNames.includes(n))];
      for (const n of allNames) {
        if (!baseOrder.includes(n)) baseOrder.push(n);
      }
      const fromIdx = baseOrder.indexOf(draggedName);
      const toIdx = baseOrder.indexOf(targetName);
      if (fromIdx === -1 || toIdx === -1) return baseOrder;
      const newOrder = [...baseOrder];
      const [moved] = newOrder.splice(fromIdx, 1);
      newOrder.splice(toIdx, 0, moved);
      persistSourceOrder(selectedTheater, newOrder, 'custom');
      return newOrder;
    });
  };

  const handleToggleSourceTag = async (fileName: string, tagId: string) => {
    const targetSrc = sourcesList.find((s) => s.file_name === fileName);
    const currentTags = targetSrc?.tags || [];
    const nextTags = currentTags.includes(tagId)
      ? currentTags.filter((x) => x !== tagId)
      : [...currentTags, tagId];

    // Optimistic update
    setSourcesList((prev) =>
      prev.map((s) => (s.file_name === fileName ? { ...s, tags: nextTags } : s)),
    );

    try {
      const res = await fetch(
        `/api/theaters/${selectedTheater}/sources/${encodeURIComponent(fileName)}/tags`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tags: nextTags }),
        },
      );
      if (res.ok) {
        const data = await res.json();
        setSourcesList((prev) =>
          prev.map((s) => (s.file_name === fileName ? { ...s, tags: data.tags } : s)),
        );
      }
    } catch (e) {
      console.error('Failed updating document tags:', e);
    }
  };

  const handleSaveCustomTag = async (e: React.FormEvent) => {
    e.preventDefault();
    setTagManagerError(null);
    const trimmedLabel = newTagLabel.trim();
    const rawId = (newTagId.trim() || toEnglishSnakeCase(trimmedLabel)).trim();
    const normalizedId = toEnglishSnakeCase(rawId);
    if (!trimmedLabel || !normalizedId) {
      setTagManagerError('Veuillez saisir un nom et un identifiant technique valide.');
      return;
    }

    const payload: TagDefinition = {
      id: normalizedId,
      is_builtin: false,
      color: newTagColor,
      labels: {
        [uiLocale]: trimmedLabel,
        en: trimmedLabel,
        fr: trimmedLabel,
      },
      target_workflows: newTagWorkflows.length > 0 ? newTagWorkflows : ['WF-01'],
      gm_only: newTagGmOnly,
    };

    try {
      const res = await fetch(`/api/theaters/${selectedTheater}/source-tags`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.tags)) {
          setSourceTagDefinitions(data.tags);
        }
        setNewTagLabel('');
        setNewTagId('');
        setNewTagGmOnly(false);
        setNewTagWorkflows(['WF-01']);
      } else {
        setTagManagerError(await res.text());
      }
    } catch {
      setTagManagerError('Erreur réseau lors de la création du tag.');
    }
  };

  const handleDeleteCustomTag = async (tagId: string) => {
    try {
      const res = await fetch(
        `/api/theaters/${selectedTheater}/source-tags/${encodeURIComponent(tagId)}`,
        { method: 'DELETE' },
      );
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.tags)) {
          setSourceTagDefinitions(data.tags);
        }
        setSourcesList((prev) =>
          prev.map((s) => ({
            ...s,
            tags: (s.tags || []).filter((id) => id !== tagId),
          })),
        );
        if (sourceTagFilter === tagId) setSourceTagFilter('all');
      }
    } catch (e) {
      console.error('Failed deleting custom tag:', e);
    }
  };

  const compareSources = (a: SourceFileEntry, b: SourceFileEntry) => {
    switch (sourceSortOrder) {
      case 'custom': {
        const indexA = customSourceOrder.indexOf(a.file_name);
        const indexB = customSourceOrder.indexOf(b.file_name);
        if (indexA === -1 && indexB === -1) return 0;
        if (indexA === -1) return 1;
        if (indexB === -1) return -1;
        return indexA - indexB;
      }
      case 'name-asc':
        return a.file_name.localeCompare(b.file_name);
      case 'name-desc':
        return b.file_name.localeCompare(a.file_name);
      case 'type-asc':
        return a.file_type.localeCompare(b.file_type) || a.file_name.localeCompare(b.file_name);
      case 'size-desc':
        return b.size_bytes - a.size_bytes;
      case 'size-asc':
        return a.size_bytes - b.size_bytes;
      default:
        return 0;
    }
  };

  const sortedSources = [...sourcesList].sort(compareSources);

  const sortedAndFilteredSources = sortedSources.filter((src) => {
    const typeOk =
      sourceTypeFilter === 'all' ||
      src.file_type.toLowerCase() === sourceTypeFilter.toLowerCase();
    const tagOk =
      sourceTagFilter === 'all' || (src.tags || []).includes(sourceTagFilter);
    return typeOk && tagOk;
  });

  const handleSaveDirectSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSourceFileName.trim() || !newSourceContent.trim()) return;

    try {
      const res = await fetch(`/api/theaters/${selectedTheater}/sources`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          file_name: newSourceFileName.trim(),
          content: newSourceContent
        })
      });

      if (res.ok) {
        setIsAddingSource(false);
        setNewSourceFileName('');
        setNewSourceContent('');
        setSourceUploadFeedback(`Source "${newSourceFileName}" indexée avec succès.`);
        setTimeout(() => setSourceUploadFeedback(null), 3000);
        loadTheaterAll(selectedTheater);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleWikiSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wikiSearchQuery.trim()) return;

    try {
      const res = await fetch(`/api/theaters/${selectedTheater}/search/hybrid`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: wikiSearchQuery.trim(), limit: 4 })
      });
      if (res.ok) {
        setWikiSearchResults(await res.json());
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleOmniSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!omniInput.trim()) return;

    const query = omniInput;
    setOmniInput('');

    if (activeAgentEngine === 'director') {
      try {
        const overrideVal = physicalDiceOverride.trim() !== '' ? Number(physicalDiceOverride) : null;
        const res = await fetch(`/api/theaters/${selectedTheater}/stage/resolve`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            intention: {
              actor_id: personae[0]?.id || 'Personnage',
              action_type: query,
              target_id: 'Cible',
              skill_expression: '1d10+12',
              situational_modifiers: [['Contexte', 2]]
            },
            target_defense: 14,
            physical_dice_override: overrideVal
          })
        });
        if (res.ok) {
          const data = await res.json();
          setStageVerdict(data.deterministic_verdict);
          loadTheaterAll(selectedTheater);
        }
      } catch (err) {
        console.error(err);
      }
    } else if (activeAgentEngine === 'arbiter') {
      try {
        const res = await fetch('/api/machina/roll/expression', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ expression: query })
        });
        if (res.ok) {
          setRollResult(await res.json());
        }
      } catch (err) {
        console.error(err);
      }
    } else if (activeAgentEngine === 'archivist') {
      try {
        const res = await fetch(`/api/theaters/${selectedTheater}/agents/archivist`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query })
        });
        if (res.ok) {
          const data: ArchivistVerdictResponse = await res.json();
          setArchivistVerdict(data);
          loadTheaterAll(selectedTheater);
        }
      } catch (err) {
        console.error(err);
      }
    }
  };

  const handleStageRewind = async () => {
    try {
      const res = await fetch(`/api/theaters/${selectedTheater}/stage/rewind`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ turns_to_rewind: 1 })
      });
      if (res.ok) {
        setStageLogs(await res.json());
      }
    } catch (e) {
      console.error(e);
    }
  };

  // Fermeture / génération automatique du résumé de présentation du jeu par L'Archiviste
  const handleGenerateGameSummary = async (theaterId?: string) => {
    const tid = theaterId || selectedTheater;
    if (!tid || isGeneratingSummary) return;
    setIsGeneratingSummary(true);
    setSummaryError(null);
    try {
      const res = await fetch(`/api/theaters/${encodeURIComponent(tid)}/signal-sheet/generate-summary`, {
        method: 'POST',
      });
      if (res.ok) {
        const updated: TheaterSignalSheet = await res.json();
        setSignalSheet(updated);
        setIsEditingPresentation(false);
        if (updated.proposed_hero_background) {
          setProposedHeroBg({
            background: updated.proposed_hero_background,
            label: updated.proposed_hero_label || 'Ambiance proposée par L’Archiviste',
          });
        }
      } else {
        setSummaryError(`Erreur lors de la génération du résumé (HTTP ${res.status}).`);
      }
    } catch (e) {
      console.error(e);
      setSummaryError("Impossible de contacter L'Archiviste pour rédiger la présentation.");
    } finally {
      setIsGeneratingSummary(false);
    }
  };

  const savePresentationPatch = async (patch: {
    summary?: string;
    hero_background?: string;
    hero_image_data_url?: string;
  }) => {
    if (!selectedTheater) return;
    setIsSavingPresentation(true);
    setSummaryError(null);
    try {
      const res = await fetch(
        `/api/theaters/${encodeURIComponent(selectedTheater)}/signal-sheet/presentation`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        }
      );
      if (!res.ok) {
        setSummaryError(`Impossible d’enregistrer la présentation (HTTP ${res.status}).`);
        return;
      }
      const data: { summary?: string | null; hero_background?: string | null } = await res.json();
      setSignalSheet((prev) =>
        prev
          ? {
              ...prev,
              agent_curator_summary:
                typeof data.summary === 'string' ? data.summary : prev.agent_curator_summary,
              summary_stale:
                typeof data.summary === 'string' ? false : prev.summary_stale,
              hero_background:
                data.hero_background !== undefined ? data.hero_background : prev.hero_background,
            }
          : prev
      );
      if (patch.summary !== undefined) {
        setIsEditingPresentation(false);
      }
      if (patch.hero_background !== undefined || patch.hero_image_data_url !== undefined) {
        setIsBgPickerOpen(false);
      }
    } catch (e) {
      console.error(e);
      setSummaryError("Erreur lors de l'enregistrement de la présentation.");
    } finally {
      setIsSavingPresentation(false);
    }
  };

  const getSystemFamily = (sysId: string): 'shadowrun' | 'dnd_5e' | 'ars_magica' | 'generic' => {
    const s = sysId.trim().toLowerCase();
    if (s.includes('shadowrun')) return 'shadowrun';
    if (s.includes('dnd') || s.includes('d&d')) return 'dnd_5e';
    if (s.includes('ars')) return 'ars_magica';
    return 'generic';
  };

  const normalizeSystemIdFromPreset = (preset?: string | null): string => {
    const p = String(preset || '').toLowerCase();
    if (p.includes('anarchy')) return 'shadowrun_anarchy';
    if (p.includes('shadowrun')) return 'shadowrun_6e';
    if (p.includes('2024')) return 'dnd_5e_2024';
    if (p.includes('dnd') || p.includes('d&d')) return 'dnd_5e_2014';
    if (p.includes('ars')) return 'ars_magica_5e';
    return 'generic';
  };

  const openUniverseSettings = async () => {
    if (!selectedTheater) return;
    setConfirmSystemChange(false);
    setUniverseSettingsFeedback(null);
    const fallbackSys = normalizeSystemIdFromPreset(signalSheet?.system_preset);
    const fallbackPriv: 'strict_local' | 'hybrid' =
      signalSheet?.privacy_mode === 'hybrid' ? 'hybrid' : 'strict_local';
    setUniverseSettingsForm({
      name: signalSheet?.name || getDisplayName(selectedTheater),
      description: '',
      system_id: fallbackSys,
      privacy_mode: fallbackPriv,
    });
    setOriginalUniverseSystemId(fallbackSys);
    setOriginalUniversePrivacyMode(fallbackPriv);
    setIsUniverseSettingsOpen(true);

    try {
      const res = await fetch(`/api/theaters/${encodeURIComponent(selectedTheater)}`);
      if (res.ok) {
        const manifest = await res.json();
        const sysId = manifest.system_id
          ? normalizeSystemIdFromPreset(manifest.system_id)
          : fallbackSys;
        const privMode: 'strict_local' | 'hybrid' =
          manifest.privacy_mode === 'hybrid' ? 'hybrid' : 'strict_local';
        setUniverseSettingsForm({
          name: manifest.name || signalSheet?.name || getDisplayName(selectedTheater),
          description: manifest.description || '',
          system_id: sysId,
          privacy_mode: privMode,
        });
        setOriginalUniverseSystemId(sysId);
        setOriginalUniversePrivacyMode(privMode);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleSaveUniverseSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTheater) return;
    const isMajorSystemChange =
      getSystemFamily(originalUniverseSystemId) !==
      getSystemFamily(universeSettingsForm.system_id);
    if (isMajorSystemChange && !confirmSystemChange) {
      setUniverseSettingsFeedback({
        kind: 'err',
        text: 'Veuillez confirmer le changement de système de règles avant d’enregistrer.',
      });
      return;
    }

    setIsSavingUniverseSettings(true);
    setUniverseSettingsFeedback(null);
    try {
      const res = await fetch(`/api/theaters/${encodeURIComponent(selectedTheater)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: universeSettingsForm.name.trim() || getDisplayName(selectedTheater),
          description: universeSettingsForm.description.trim(),
          system_id: universeSettingsForm.system_id,
          privacy_mode: universeSettingsForm.privacy_mode,
        }),
      });
      if (!res.ok) {
        setUniverseSettingsFeedback({
          kind: 'err',
          text: `Échec de la mise à jour (HTTP ${res.status}).`,
        });
        return;
      }
      const updatedManifest = await res.json();
      setTheatersSummaries((prev) =>
        prev.map((item) =>
          item.theater_id === selectedTheater
            ? {
                ...item,
                name: updatedManifest.name || item.name,
                description: updatedManifest.description ?? item.description,
              }
            : item
        )
      );
      await loadTheaterAll(selectedTheater);
      setIsUniverseSettingsOpen(false);
    } catch (err) {
      console.error(err);
      setUniverseSettingsFeedback({
        kind: 'err',
        text: "Erreur réseau lors de l'enregistrement des paramètres.",
      });
    } finally {
      setIsSavingUniverseSettings(false);
    }
  };

  useEffect(() => {
    if (
      activeStep !== 'signal' ||
      !selectedTheater ||
      !signalSheet ||
      signalSheet.theater_id !== selectedTheater ||
      signalSheet.sources_count === 0 ||
      signalSheet.summary_generated_by_archivist ||
      autoSummaryRequestedRef.current.has(selectedTheater)
    ) {
      return;
    }
    autoSummaryRequestedRef.current.add(selectedTheater);
    let cancelled = false;
    const targetTheater = selectedTheater;
    Promise.resolve().then(async () => {
      if (cancelled) return;
      setIsGeneratingSummary(true);
      setSummaryError(null);
      try {
        const res = await fetch(`/api/theaters/${encodeURIComponent(targetTheater)}/signal-sheet/generate-summary`, {
          method: 'POST',
        });
        if (!cancelled && res.ok) {
          const updated: TheaterSignalSheet = await res.json();
          setSignalSheet(updated);
        }
      } catch (e) {
        if (!cancelled) console.error(e);
      } finally {
        if (!cancelled) setIsGeneratingSummary(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeStep, selectedTheater, signalSheet]);

  const handleAbortArchivist = () => {
    archivistAbortRef.current?.abort();
    archivistAbortRef.current = null;
    setIsArchivistThinking(false);
  };

  // Interrogation NotebookLM-like de L'Archiviste
  const handleAskArchivistTool = async (customQuery?: string) => {
    const queryText = (customQuery ?? archivistChatInput).trim();
    if (!queryText) return;

    archivistAbortRef.current?.abort();
    const controller = new AbortController();
    archivistAbortRef.current = controller;

    const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setArchivistMessages((prev) => [
      ...prev,
      { role: 'user', text: queryText, timestamp: nowTime }
    ]);
    if (!customQuery) setArchivistChatInput('');
    setIsArchivistThinking(true);

    try {
      const res = await fetch(`/api/theaters/${selectedTheater}/agents/archivist`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          query: queryText,
          selected_sources: archivistSelectedSources,
          preferred_model: archivistSelectedModel,
          user_id: activeUser.user_id,
          conversation_id: activeConversationId,
          history_turns: userPreferences.archivist_history_turns,
          deep_mode: archivistReasoningMode !== 'fast',
          reasoning_mode: archivistReasoningMode,
        })
      });

      if (res.ok) {
        const data: ArchivistVerdictResponse = await res.json();
        if (data.conversation_id) {
          setActiveConversationId(data.conversation_id);
        }
        setArchivistMessages((prev) => [
          ...prev,
          {
            role: 'archivist',
            text: data.answer,
            citations: data.citations,
            documentarySilence: data.documentary_silence,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            modelUsed: data.model_used,
            promptUsed: data.prompt_used,
            toolsUsed: data.tools_used,
            responseTimeMs: data.response_time_ms ?? undefined,
            deepMode: archivistReasoningMode !== 'fast',
            reasoningMode: archivistReasoningMode,
            fallbackReason: data.fallback_reason || undefined,
            attachedEntities: data.attached_entities || []
          }
        ]);
        if (data.citations && data.citations.length > 0) {
          setArchivistPreviewCitation(data.citations[0]);
        }
        loadArchivistConversations(selectedTheater, activeUser.user_id);
      }
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') {
        setArchivistMessages((prev) => [
          ...prev,
          {
            role: 'archivist',
            text: 'Requête interrompue par l’utilisateur.',
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          }
        ]);
      } else {
        console.error(e);
      }
    } finally {
      if (archivistAbortRef.current === controller) {
        archivistAbortRef.current = null;
      }
      setIsArchivistThinking(false);
    }
  };

  const toggleArchivistSource = (fileName: string) => {
    setArchivistSelectedSources((prev) =>
      prev.includes(fileName) ? prev.filter((f) => f !== fileName) : [...prev, fileName]
    );
  };

  // Nom d'affichage épuré de carnet
  const getDisplayName = (th: string) => {
    const summary = theatersSummaries.find((s) => s.theater_id === th);
    if (summary?.name) return summary.name;
    if (th === selectedTheater && signalSheet?.name) {
      return signalSheet.name;
    }
    return th.replace('.dramatis', '');
  };

  const getTheaterIcon = (th: string) => {
    const summary = theatersSummaries.find((s) => s.theater_id === th);
    return summary?.icon_emoji || '🎲';
  };

  // Analyse et structuration d'une fiche Wiki (extraction frontmatter YAML, blocs secrets MJ, titre humain)
  const parseWikiMarkdown = (note: WikiNoteEntry) => {
    let raw = note.content || '';
    let title = note.slug.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());
    let category = note.category;
    let tags: string[] = [];
    let secrets: string[] = [];

    // 1. Extraire le frontmatter YAML (--- ... ---)
    const fmRegex = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;
    const fmMatch = raw.match(fmRegex);
    if (fmMatch) {
      const fmContent = fmMatch[1];
      raw = raw.slice(fmMatch[0].length);

      const titleMatch = fmContent.match(/title:\s*["']?([^"'\r\n]+)["']?/i);
      if (titleMatch) title = titleMatch[1].trim();

      const catMatch = fmContent.match(/category:\s*["']?([^"'\r\n]+)["']?/i);
      if (catMatch) category = catMatch[1].trim();

      const tagsMatch = fmContent.match(/tags:\s*\[([^\]]*)\]/i);
      if (tagsMatch) {
        tags = tagsMatch[1]
          .split(',')
          .map((t) => t.trim().replace(/^["']|["']$/g, ''))
          .filter(Boolean);
      }
    }

    // 2. Extraire un éventuel titre H1 en tête de corps s'il duplique le titre
    const h1Match = raw.match(/^\s*#\s+([^\r\n]+)\r?\n+/);
    if (h1Match) {
      if (!fmMatch) {
        title = h1Match[1].trim();
      }
      raw = raw.slice(h1Match[0].length);
    }

    // 3. Extraire les blocs :::secret[gm_only] ... :::
    const secretRegex = /:::secret(?:\[[^\]]*\])?\r?\n([\s\S]*?)(?:\r?\n:::|$)/g;
    let bodyWithoutSecrets = raw.replace(secretRegex, (_, secretBody) => {
      secrets.push(secretBody.trim());
      return '';
    });

    return {
      title,
      category,
      tags,
      body: bodyWithoutSecrets.trim(),
      secrets
    };
  };

  const WIKI_CATEGORIES = [
    { id: 'all', label: 'Toutes les fiches' },
    { id: 'lieux', label: 'Lieux & Sanctuaires' },
    { id: 'pnj', label: 'Personnages & Figures' },
    { id: 'factions', label: 'Factions & Alliances' },
    { id: 'concepts', label: 'Règles & Concepts' },
    { id: 'histoire', label: 'Histoire & Chroniques' },
    { id: 'objets', label: 'Artefacts & Objets' },
    { id: 'bestiaire', label: 'Bestiaire & Créatures' },
    { id: 'lore', label: 'Notes générales' }
  ];

  const getCategoryLabel = (catId: string) => {
    const found = WIKI_CATEGORIES.find((c) => c.id === catId.toLowerCase());
    return found ? found.label : catId.toUpperCase();
  };

  // Naviguer et ouvrir directement la visionneuse pour une source ou note (avec ligne/page cible optionnelle)
  const handleNavigateToSource = async (sourcePath: string, targetLine?: number, targetPage?: number) => {
    if (!sourcePath || !selectedTheater) return;

    // Si c'est un fichier spécifique (avec extension)
    if (sourcePath.includes('.')) {
      try {
        const res = await fetch(`/api/theaters/${selectedTheater}/sources/content?path=${encodeURIComponent(sourcePath)}`);
        if (res.ok) {
          const data = await res.json();
          setViewingSource({ ...data, target_line: targetLine, target_page: targetPage });
          return;
        }
      } catch (e) {
        console.error(e);
      }
    }

    // Fallback de navigation par étape
    if (sourcePath.startsWith('00_sources') || sourcePath.endsWith('.pdf') || sourcePath.endsWith('.md') || sourcePath.endsWith('.txt')) {
      setActiveStep('sources');
    } else if (sourcePath.startsWith('01_wiki') || sourcePath.includes('/wiki/')) {
      setActiveStep('wiki');
      const found = wikiNotes.find(n => sourcePath.includes(n.slug) || sourcePath.includes(n.relative_path));
      if (found) setSelectedWikiNote(found);
    } else if (sourcePath.startsWith('03_personae')) {
      setActiveStep('stage');
    } else {
      setActiveStep('sources');
    }
  };

  return (
    <div style={{ display: 'flex', height: '100vh', width: '100vw', background: 'var(--canvas)', overflow: 'hidden' }}>

      {/* =========================================================================
          SHARED COMPONENT: SideNavBar (Barre Latérale Tactique Adaptative - Prop. 2)
         ========================================================================= */}
      <aside style={{
        width: isSidebarCollapsed ? '68px' : '272px',
        background: 'var(--surface-container-lowest)',
        borderRight: '1px solid rgba(255, 255, 255, 0.08)',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        transition: 'width 0.2s ease',
        flexShrink: 0,
        zIndex: 20,
        boxShadow: '8px 0 24px rgba(0, 0, 0, 0.65)'
      }}>
        {/* Zone Haut : Marque & Repliage unique */}
        <div style={{
          padding: isSidebarCollapsed ? '14px 8px' : '16px 16px',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: isSidebarCollapsed ? 'center' : 'space-between',
          gap: '10px'
        }}>
          <div
            onClick={() => setCurrentView('landing')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '11px',
              cursor: 'pointer',
              minWidth: 0
            }}
            title="Retour à la Bibliothèque d'Univers"
          >
            <div style={{
              width: '38px',
              height: '38px',
              borderRadius: '8px',
              border: '1px solid rgba(245, 158, 11, 0.45)',
              background: 'var(--surface-container-high)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              boxShadow: 'inset 0 0 10px rgba(245, 158, 11, 0.12)'
            }}>
              <DramatisLogo size={24} />
            </div>
            {!isSidebarCollapsed && (
              <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                <span style={{
                  fontFamily: 'var(--font-title)',
                  fontSize: '1.12rem',
                  fontWeight: 700,
                  letterSpacing: '-0.02em',
                  color: 'var(--gold)',
                  lineHeight: 1.1
                }}>
                  Dramatis
                </span>
                <span style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: '0.66rem',
                  color: 'var(--text-dim)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  marginTop: '2px',
                  whiteSpace: 'nowrap'
                }}>
                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#10b981', flexShrink: 0 }} />
                  <span>Gestionnaire d'Univers JdR</span>
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Navigation Contextuelle (Global vs Univers Actif) */}
        <nav style={{
          flex: 1,
          padding: '14px 10px',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: '4px'
        }}>
          {currentView !== 'studio' ? (
            <>
              {!isSidebarCollapsed && (
                <div style={{
                  padding: '0 8px 6px 8px',
                  fontSize: '0.66rem',
                  fontFamily: 'var(--font-mono)',
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  color: 'var(--text-dim)',
                  fontWeight: 600
                }}>
                  Bibliothèque
                </div>
              )}

              {/* Mes Univers */}
              <button
                onClick={() => setCurrentView('landing')}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: isSidebarCollapsed ? 'center' : 'flex-start',
                  gap: '12px',
                  padding: isSidebarCollapsed ? '10px 0' : '9px 12px',
                  borderRadius: '6px',
                  background: currentView === 'landing' ? 'var(--surface-container-high)' : 'transparent',
                  borderLeft: currentView === 'landing' ? '3px solid var(--gold)' : '3px solid transparent',
                  borderTop: 'none',
                  borderRight: 'none',
                  borderBottom: 'none',
                  color: currentView === 'landing' ? 'var(--gold)' : 'var(--text-muted)',
                  fontSize: '0.88rem',
                  fontWeight: currentView === 'landing' ? 600 : 400,
                  cursor: 'pointer',
                  textAlign: 'left',
                  transition: 'all 0.15s ease'
                }}
                title="Mes Univers"
              >
                <Library size={18} color={currentView === 'landing' ? 'var(--gold)' : 'var(--text-dim)'} />
                {!isSidebarCollapsed && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                    <span>Mes Univers</span>
                    <span style={{ fontSize: '0.7rem', fontFamily: 'var(--font-mono)', color: 'var(--gold)', background: 'var(--surface-container-high)', padding: '1px 6px', borderRadius: '4px', border: '1px solid rgba(245, 158, 11, 0.25)' }}>
                      {theaters.length}
                    </span>
                  </div>
                )}
              </button>

              {/* Créer / Importer */}
              <button
                onClick={() => setIsWorkspaceModalOpen(true)}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: isSidebarCollapsed ? 'center' : 'flex-start',
                  gap: '12px',
                  padding: isSidebarCollapsed ? '10px 0' : '9px 12px',
                  borderRadius: '6px',
                  background: 'transparent',
                  borderLeft: '3px solid transparent',
                  borderTop: 'none',
                  borderRight: 'none',
                  borderBottom: 'none',
                  color: 'var(--text-muted)',
                  fontSize: '0.88rem',
                  fontWeight: 400,
                  cursor: 'pointer',
                  textAlign: 'left',
                  transition: 'all 0.15s ease'
                }}
                title="Créer / Importer un univers"
              >
                <Plus size={18} color="var(--gold)" />
                {!isSidebarCollapsed && <span>Créer / Importer</span>}
              </button>

              <div style={{ borderTop: '1px solid rgba(255, 255, 255, 0.08)', margin: '10px 4px' }} />

              {/* Entrée unique Paramètres (Workflows, Agents & Évaluations) */}
              <button
                onClick={openSettingsScreen}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: isSidebarCollapsed ? 'center' : 'flex-start',
                  gap: '12px',
                  padding: isSidebarCollapsed ? '10px 0' : '9px 12px',
                  borderRadius: '6px',
                  background: currentView === 'settings' ? 'var(--surface-container-high)' : 'transparent',
                  borderLeft: currentView === 'settings' ? '3px solid var(--cobalt-core)' : '3px solid transparent',
                  borderTop: 'none',
                  borderRight: 'none',
                  borderBottom: 'none',
                  color: currentView === 'settings' ? 'var(--cobalt-light)' : 'var(--text-muted)',
                  fontSize: '0.88rem',
                  fontWeight: currentView === 'settings' ? 600 : 400,
                  cursor: 'pointer',
                  textAlign: 'left',
                  transition: 'all 0.15s ease',
                  position: 'relative'
                }}
                title="Paramètres — Workflows, Agents & Évaluations"
              >
                <Settings size={18} color={currentView === 'settings' ? 'var(--cobalt-light)' : 'var(--text-dim)'} />
                {!isSidebarCollapsed && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                    <span>Paramètres</span>
                    {pendingApprovalsCount > 0 && (
                      <span style={{
                        fontSize: '0.68rem',
                        fontFamily: 'var(--font-mono)',
                        fontWeight: 700,
                        color: '#fbbf24',
                        background: 'rgba(245, 158, 11, 0.18)',
                        border: '1px solid rgba(245, 158, 11, 0.45)',
                        padding: '1px 6px',
                        borderRadius: '9999px'
                      }}>
                        {pendingApprovalsCount}
                      </span>
                    )}
                  </div>
                )}
                {isSidebarCollapsed && pendingApprovalsCount > 0 && (
                  <span style={{ position: 'absolute', top: '8px', right: '14px', width: '7px', height: '7px', borderRadius: '50%', background: '#fbbf24' }} />
                )}
              </button>

              {/* Accès Rapide aux Univers */}
              {!isSidebarCollapsed && (
                <div style={{ marginTop: '12px', paddingTop: '12px', borderTop: '1px solid rgba(255, 255, 255, 0.08)' }}>
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '0 8px 8px 8px',
                    fontSize: '0.66rem',
                    fontFamily: 'var(--font-mono)',
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase',
                    color: 'var(--text-dim)',
                    fontWeight: 600
                  }}>
                    <span>Accès Rapide ({theaters.length})</span>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', maxHeight: '220px', overflowY: 'auto' }}>
                    {theaters.map((th) => {
                      const isSelected = th === selectedTheater;
                      return (
                        <button
                          key={th}
                          onClick={() => {
                            setSelectedTheater(th);
                            setActiveStep('signal');
                            setCurrentView('studio');
                          }}
                          style={{
                            width: '100%',
                            padding: '7px 10px',
                            borderRadius: '6px',
                            background: isSelected ? 'rgba(245, 158, 11, 0.08)' : 'transparent',
                            border: isSelected ? '1px solid rgba(245, 158, 11, 0.28)' : '1px solid transparent',
                            color: isSelected ? 'var(--text-main)' : 'var(--text-muted)',
                            fontSize: '0.8rem',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '8px',
                            textAlign: 'left'
                          }}
                          title={`Ouvrir ${getDisplayName(th)}`}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                            <span style={{ width: '6px', height: '6px', borderRadius: '50%', flexShrink: 0, background: isSelected ? 'var(--gold)' : 'var(--text-dim)' }} />
                            <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {getDisplayName(th)}
                            </span>
                          </div>
                          {isSelected && (
                            <span style={{ fontSize: '0.64rem', fontFamily: 'var(--font-mono)', color: 'var(--gold)', flexShrink: 0 }}>
                              Actif
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              {/* Retour vers la bibliothèque */}
              <button
                onClick={() => setCurrentView('landing')}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: isSidebarCollapsed ? 'center' : 'flex-start',
                  gap: '10px',
                  padding: isSidebarCollapsed ? '9px 0' : '8px 12px',
                  borderRadius: '6px',
                  background: 'rgba(255, 255, 255, 0.03)',
                  border: '1px solid rgba(255, 255, 255, 0.08)',
                  color: 'var(--text-muted)',
                  fontSize: '0.82rem',
                  fontWeight: 500,
                  cursor: 'pointer',
                  textAlign: 'left'
                }}
                title="Retour à Tous les Univers"
              >
                <ArrowLeft size={15} color="var(--text-dim)" />
                {!isSidebarCollapsed && <span>Tous les Univers</span>}
              </button>

              <div style={{ borderTop: '1px solid rgba(255, 255, 255, 0.08)', margin: '10px 4px' }} />

              {!isSidebarCollapsed && (
                <>
                  <div style={{
                    padding: '0 8px 6px 8px',
                    fontSize: '0.66rem',
                    fontFamily: 'var(--font-mono)',
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase',
                    color: 'var(--text-dim)',
                    fontWeight: 600
                  }}>
                    Univers Actif
                  </div>

                  {/* Sélecteur rapide d'univers */}
                  <div style={{ padding: '0 4px 10px 4px' }}>
                    <select
                      className="dramatis-select"
                      aria-label="Univers actif"
                      value={selectedTheater}
                      onChange={(e) => {
                        setSelectedTheater(e.target.value);
                        setActiveStep('signal');
                        setCurrentView('studio');
                      }}
                    >
                      {theaters.map((th) => (
                        <option key={th} value={th} style={{ background: '#10141a', color: '#dfe2eb' }}>
                          {getDisplayName(th)}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}

              {/* Vue d'ensemble */}
              <button
                onClick={() => {
                  setActiveStep('signal');
                  setCurrentView('studio');
                }}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: isSidebarCollapsed ? 'center' : 'flex-start',
                  gap: '12px',
                  padding: isSidebarCollapsed ? '10px 0' : '9px 12px',
                  borderRadius: '6px',
                  background: activeStep === 'signal' ? 'var(--surface-container-high)' : 'transparent',
                  borderLeft: activeStep === 'signal' ? '3px solid var(--gold)' : '3px solid transparent',
                  borderTop: 'none',
                  borderRight: 'none',
                  borderBottom: 'none',
                  color: activeStep === 'signal' ? 'var(--gold)' : 'var(--text-muted)',
                  fontSize: '0.88rem',
                  fontWeight: activeStep === 'signal' ? 600 : 400,
                  cursor: 'pointer',
                  textAlign: 'left',
                  transition: 'all 0.15s ease'
                }}
                title="Vue d'ensemble"
              >
                <Globe size={18} color={activeStep === 'signal' ? 'var(--gold)' : 'var(--text-dim)'} />
                {!isSidebarCollapsed && <span>Vue d'ensemble</span>}
              </button>

              {/* Sources & Corpus */}
              <button
                onClick={() => {
                  setActiveStep('sources');
                  setCurrentView('studio');
                }}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: isSidebarCollapsed ? 'center' : 'flex-start',
                  gap: '12px',
                  padding: isSidebarCollapsed ? '10px 0' : '9px 12px',
                  borderRadius: '6px',
                  background: activeStep === 'sources' ? 'var(--surface-container-high)' : 'transparent',
                  borderLeft: activeStep === 'sources' ? '3px solid var(--cobalt-core)' : '3px solid transparent',
                  borderTop: 'none',
                  borderRight: 'none',
                  borderBottom: 'none',
                  color: activeStep === 'sources' ? 'var(--cobalt-light)' : 'var(--text-muted)',
                  fontSize: '0.88rem',
                  fontWeight: activeStep === 'sources' ? 600 : 400,
                  cursor: 'pointer',
                  textAlign: 'left',
                  transition: 'all 0.15s ease'
                }}
                title="Sources & Corpus"
              >
                <FileText size={18} color={activeStep === 'sources' ? 'var(--cobalt-light)' : 'var(--cobalt-core)'} />
                {!isSidebarCollapsed && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                    <span>Sources & Corpus</span>
                    <span style={{ fontSize: '0.7rem', fontFamily: 'var(--font-mono)', color: 'var(--cobalt-light)', background: 'rgba(37, 99, 235, 0.2)', padding: '1px 6px', borderRadius: '4px' }}>
                      {sourcesList.length}
                    </span>
                  </div>
                )}
              </button>

              {/* Codex & Lore */}
              <button
                onClick={() => {
                  setActiveStep('wiki');
                  setCurrentView('studio');
                }}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: isSidebarCollapsed ? 'center' : 'flex-start',
                  gap: '12px',
                  padding: isSidebarCollapsed ? '10px 0' : '9px 12px',
                  borderRadius: '6px',
                  background: activeStep === 'wiki' ? 'var(--surface-container-high)' : 'transparent',
                  borderLeft: activeStep === 'wiki' ? '3px solid #10b981' : '3px solid transparent',
                  borderTop: 'none',
                  borderRight: 'none',
                  borderBottom: 'none',
                  color: activeStep === 'wiki' ? '#34d399' : 'var(--text-muted)',
                  fontSize: '0.88rem',
                  fontWeight: activeStep === 'wiki' ? 600 : 400,
                  cursor: 'pointer',
                  textAlign: 'left',
                  transition: 'all 0.15s ease'
                }}
                title="Codex & Lore"
              >
                <BookOpen size={18} color={activeStep === 'wiki' ? '#34d399' : 'var(--text-dim)'} />
                {!isSidebarCollapsed && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                    <span>Codex & Lore</span>
                    <span style={{ fontSize: '0.7rem', fontFamily: 'var(--font-mono)', color: '#34d399', background: 'rgba(16, 185, 129, 0.15)', padding: '1px 6px', borderRadius: '4px' }}>
                      {wikiNotes.length}
                    </span>
                  </div>
                )}
              </button>

              {/* Personnages */}
              <button
                onClick={() => {
                  setActiveStep('personae');
                  setCurrentView('studio');
                }}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: isSidebarCollapsed ? 'center' : 'flex-start',
                  gap: '12px',
                  padding: isSidebarCollapsed ? '10px 0' : '9px 12px',
                  borderRadius: '6px',
                  background: activeStep === 'personae' ? 'var(--surface-container-high)' : 'transparent',
                  borderLeft: activeStep === 'personae' ? '3px solid var(--gold)' : '3px solid transparent',
                  borderTop: 'none',
                  borderRight: 'none',
                  borderBottom: 'none',
                  color: activeStep === 'personae' ? 'var(--gold)' : 'var(--text-muted)',
                  fontSize: '0.88rem',
                  fontWeight: activeStep === 'personae' ? 600 : 400,
                  cursor: 'pointer',
                  textAlign: 'left',
                  transition: 'all 0.15s ease'
                }}
                title="Personnages"
              >
                <Users size={18} color={activeStep === 'personae' ? 'var(--gold)' : 'var(--text-dim)'} />
                {!isSidebarCollapsed && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                    <span>Personnages</span>
                    <span style={{ fontSize: '0.7rem', fontFamily: 'var(--font-mono)', color: 'var(--gold)', background: 'var(--surface-container-high)', padding: '1px 6px', borderRadius: '4px' }}>
                      {pcPersonae.length}
                    </span>
                  </div>
                )}
              </button>

              {/* PNJ & Créatures */}
              <button
                onClick={() => {
                  setActiveStep('bestiary');
                  setCurrentView('studio');
                }}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: isSidebarCollapsed ? 'center' : 'flex-start',
                  gap: '12px',
                  padding: isSidebarCollapsed ? '10px 0' : '9px 12px',
                  borderRadius: '6px',
                  background: activeStep === 'bestiary' ? 'var(--surface-container-high)' : 'transparent',
                  borderLeft: activeStep === 'bestiary' ? '3px solid var(--gold)' : '3px solid transparent',
                  borderTop: 'none',
                  borderRight: 'none',
                  borderBottom: 'none',
                  color: activeStep === 'bestiary' ? 'var(--gold)' : 'var(--text-muted)',
                  fontSize: '0.88rem',
                  fontWeight: activeStep === 'bestiary' ? 600 : 400,
                  cursor: 'pointer',
                  textAlign: 'left',
                  transition: 'all 0.15s ease'
                }}
                title="PNJ & Créatures"
              >
                <Skull size={18} color={activeStep === 'bestiary' ? 'var(--gold)' : 'var(--text-dim)'} />
                {!isSidebarCollapsed && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                    <span>PNJ &amp; Créatures</span>
                    <span style={{ fontSize: '0.7rem', fontFamily: 'var(--font-mono)', color: 'var(--gold)', background: 'var(--surface-container-high)', padding: '1px 6px', borderRadius: '4px' }}>
                      {npcPersonae.length}
                    </span>
                  </div>
                )}
              </button>

              {/* Table Virtuelle */}
              <button
                onClick={() => {
                  setActiveStep('stage');
                  setCurrentView('studio');
                }}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: isSidebarCollapsed ? 'center' : 'flex-start',
                  gap: '12px',
                  padding: isSidebarCollapsed ? '10px 0' : '9px 12px',
                  borderRadius: '6px',
                  background: activeStep === 'stage' ? 'var(--surface-container-high)' : 'transparent',
                  borderLeft: activeStep === 'stage' ? '3px solid var(--gold)' : '3px solid transparent',
                  borderTop: 'none',
                  borderRight: 'none',
                  borderBottom: 'none',
                  color: activeStep === 'stage' ? 'var(--gold)' : 'var(--text-muted)',
                  fontSize: '0.88rem',
                  fontWeight: activeStep === 'stage' ? 600 : 400,
                  cursor: 'pointer',
                  textAlign: 'left',
                  transition: 'all 0.15s ease'
                }}
                title="Table Virtuelle"
              >
                <Swords size={18} color={activeStep === 'stage' ? 'var(--gold)' : 'var(--text-dim)'} />
                {!isSidebarCollapsed && <span>Table Virtuelle</span>}
              </button>

              {/* L'Archiviste */}
              <button
                type="button"
                onClick={() => {
                  setActiveStep('archivist');
                  setCurrentView('studio');
                }}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: isSidebarCollapsed ? 'center' : 'flex-start',
                  gap: '12px',
                  padding: isSidebarCollapsed ? '10px 0' : '9px 12px',
                  borderRadius: '6px',
                  background: activeStep === 'archivist' ? 'rgba(37, 99, 235, 0.18)' : 'transparent',
                  borderLeft: activeStep === 'archivist' ? '3px solid var(--cobalt-core)' : '3px solid transparent',
                  borderTop: 'none',
                  borderRight: 'none',
                  borderBottom: 'none',
                  color: activeStep === 'archivist' ? 'var(--cobalt-light)' : 'var(--text-muted)',
                  fontSize: '0.88rem',
                  fontWeight: activeStep === 'archivist' ? 600 : 400,
                  cursor: 'pointer',
                  textAlign: 'left',
                  transition: 'all 0.15s ease'
                }}
                title="L'Archiviste"
              >
                <Bot size={18} color={activeStep === 'archivist' ? 'var(--cobalt-light)' : 'var(--cobalt-core)'} />
                {!isSidebarCollapsed && <span>L'Archiviste</span>}
              </button>

              <div style={{ borderTop: '1px solid rgba(255, 255, 255, 0.08)', margin: '10px 4px' }} />

              {/* Entrée unique Paramètres (Workflows, Agents & Évaluations) */}
              <button
                onClick={openSettingsScreen}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: isSidebarCollapsed ? 'center' : 'flex-start',
                  gap: '12px',
                  padding: isSidebarCollapsed ? '10px 0' : '9px 12px',
                  borderRadius: '6px',
                  background: 'transparent',
                  borderLeft: '3px solid transparent',
                  borderTop: 'none',
                  borderRight: 'none',
                  borderBottom: 'none',
                  color: 'var(--text-muted)',
                  fontSize: '0.88rem',
                  fontWeight: 400,
                  cursor: 'pointer',
                  textAlign: 'left',
                  transition: 'all 0.15s ease',
                  position: 'relative'
                }}
                title="Paramètres — Workflows, Agents & Évaluations"
              >
                <Settings size={18} color="var(--text-dim)" />
                {!isSidebarCollapsed && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                    <span>Paramètres</span>
                    {pendingApprovalsCount > 0 && (
                      <span style={{
                        fontSize: '0.68rem',
                        fontFamily: 'var(--font-mono)',
                        fontWeight: 700,
                        color: '#fbbf24',
                        background: 'rgba(245, 158, 11, 0.18)',
                        border: '1px solid rgba(245, 158, 11, 0.45)',
                        padding: '1px 6px',
                        borderRadius: '9999px'
                      }}>
                        {pendingApprovalsCount}
                      </span>
                    )}
                  </div>
                )}
                {isSidebarCollapsed && pendingApprovalsCount > 0 && (
                  <span style={{ position: 'absolute', top: '8px', right: '14px', width: '7px', height: '7px', borderRadius: '50%', background: '#fbbf24' }} />
                )}
              </button>
            </>
          )}
        </nav>

        {/* Pied de Sidebar minimal : Statut moteur local (sans doublon profil MJ) */}
        <div style={{
          padding: isSidebarCollapsed ? '12px 6px' : '12px 16px',
          borderTop: '1px solid rgba(255, 255, 255, 0.08)',
          background: 'rgba(0, 0, 0, 0.25)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: isSidebarCollapsed ? 'center' : 'space-between'
        }}
          title="Dramatis v2.1 — Moteur Local Strict"
        >
          {!isSidebarCollapsed ? (
            <>
              <span style={{ fontSize: '0.72rem', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '7px' }}>
                <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#10b981', boxShadow: '0 0 6px rgba(16, 185, 129, 0.6)' }} />
                <span>{signalSheet?.privacy_mode === 'strict_local' ? 'Local Strict' : 'Mode Hybride'}</span>
              </span>
              <span style={{ fontSize: '0.68rem', fontFamily: 'var(--font-mono)', color: 'var(--text-dim)' }}>
                v2.1
              </span>
            </>
          ) : (
            <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#10b981', boxShadow: '0 0 8px rgba(16, 185, 129, 0.7)' }} />
          )}
        </div>
      </aside>


      {/* =========================================================================
          2. CANEVAS PRINCIPAL (TopNavBar Global & Zone Principale Dynamique)
         ========================================================================= */}
      <main style={{ flex: 1, display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden', background: '#0B0C10' }}>
        {/* SHARED COMPONENT: TopNavBar Stitch Dark UI (Global) */}
        <header style={{
          height: '56px',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 24px',
          background: 'rgba(11, 12, 16, 0.92)',
          backdropFilter: 'blur(12px)',
          boxShadow: '0 4px 16px rgba(0, 0, 0, 0.5)',
          zIndex: 15,
          flexShrink: 0
        }}>
          {/* Breadcrumb tactique Stitch */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <button
              type="button"
              onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
              style={{
                padding: '5px',
                borderRadius: '6px',
                background: 'var(--surface-container-high)',
                border: '1px solid var(--border)',
                color: 'var(--text-muted)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                marginRight: '4px'
              }}
              title={isSidebarCollapsed ? 'Déplier la barre latérale' : 'Replier la barre latérale'}
              aria-label={isSidebarCollapsed ? 'Déplier la barre latérale' : 'Replier la barre latérale'}
            >
              {isSidebarCollapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
            </button>
            <div
              onClick={() => setCurrentView('landing')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                cursor: 'pointer',
                fontFamily: 'var(--font-mono)',
                fontSize: '0.78rem',
                color: 'var(--text-dim)',
                textTransform: 'uppercase',
                letterSpacing: '0.06em'
              }}
              title="Retour à la Bibliothèque d'Univers"
            >
              <DramatisLogo size={18} />
              <span style={{ fontWeight: 700, color: 'var(--text-main)' }}>DRAMATIS</span>
            </div>
            <span style={{ color: 'var(--border)' }}>/</span>
            {currentView === 'landing' ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ color: 'var(--cobalt-light)', fontWeight: 600, fontSize: '0.85rem' }}>
                  BIBLIOTHÈQUE DES UNIVERS
                </span>
                <span style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: '0.68rem',
                  background: 'rgba(37, 99, 235, 0.18)',
                  border: '1px solid rgba(59, 130, 246, 0.35)',
                  color: 'var(--cobalt-light)',
                  padding: '1px 6px',
                  borderRadius: '4px'
                }}>
                  {theaters.length} Univers
                </span>
              </div>
            ) : currentView === 'settings' ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ color: 'var(--text-main)', fontWeight: 600, fontSize: '0.85rem' }}>
                  PARAMÈTRES
                </span>
                <span style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: '0.68rem',
                  background: 'rgba(37, 99, 235, 0.18)',
                  border: '1px solid rgba(59, 130, 246, 0.35)',
                  color: 'var(--cobalt-light)',
                  padding: '1px 7px',
                  borderRadius: '4px'
                }}>
                  WORKFLOWS & ÉVALUATIONS
                </span>
              </div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, whiteSpace: 'nowrap' }}>
                <span style={{ color: 'var(--text-main)', fontWeight: 600, fontSize: '0.88rem', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '340px' }}>
                  {signalSheet?.name || getDisplayName(selectedTheater)}
                </span>
                <span style={{ color: 'var(--border)' }}>/</span>
                <span style={{ color: 'var(--gold)', fontFamily: 'var(--font-mono)', fontSize: '0.78rem', fontWeight: 600 }}>
                  {activeStep === 'signal'
                    ? "Vue d'ensemble"
                    : activeStep === 'sources'
                      ? 'Sources & Corpus'
                      : activeStep === 'wiki'
                        ? 'Codex & Lore'
                        : activeStep === 'personae'
                          ? 'Personnages'
                          : activeStep === 'bestiary'
                            ? 'PNJ & Créatures'
                            : activeStep === 'archivist'
                              ? "L'Archiviste"
                              : 'Table Virtuelle'}
                </span>
              </div>
            )}
          </div>

          {/* Droite : Contexte de vue + Contrôle Son + Login / Préférences */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            {currentView === 'landing' ? (
              <>
                {/* Barre de Recherche centrale */}
                <div style={{
                  position: 'relative',
                  display: 'flex',
                  alignItems: 'center',
                  width: '240px'
                }}>
                  <Search size={14} color="var(--text-dim)" style={{ position: 'absolute', left: '12px' }} />
                  <input
                    type="text"
                    placeholder="Rechercher des univers..."
                    value={landingSearch}
                    onChange={(e) => setLandingSearch(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '6px 12px 6px 34px',
                      borderRadius: '20px',
                      background: 'var(--surface-container-high)',
                      border: '1px solid var(--border)',
                      color: 'var(--text-main)',
                      fontSize: '0.8rem',
                      outline: 'none'
                    }}
                  />
                  {landingSearch && (
                    <button
                      onClick={() => setLandingSearch('')}
                      style={{ position: 'absolute', right: '10px', color: 'var(--text-dim)', padding: '2px', background: 'transparent', border: 'none', cursor: 'pointer' }}
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                {/* Sélecteur Vue Grille / Liste */}
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  background: 'var(--surface-container-high)',
                  border: '1px solid var(--border)',
                  borderRadius: '6px',
                  padding: '2px'
                }}>
                  <button
                    onClick={() => setLandingViewMode('grid')}
                    style={{
                      padding: '4px 7px',
                      borderRadius: '4px',
                      background: landingViewMode === 'grid' ? 'rgba(59, 130, 246, 0.2)' : 'transparent',
                      color: landingViewMode === 'grid' ? 'var(--cobalt-light)' : 'var(--text-dim)',
                      border: 'none',
                      display: 'flex',
                      alignItems: 'center',
                      cursor: 'pointer'
                    }}
                    title="Vue Grille"
                  >
                    <Grid size={13} />
                  </button>
                  <button
                    onClick={() => setLandingViewMode('list')}
                    style={{
                      padding: '4px 7px',
                      borderRadius: '4px',
                      background: landingViewMode === 'list' ? 'rgba(59, 130, 246, 0.2)' : 'transparent',
                      color: landingViewMode === 'list' ? 'var(--cobalt-light)' : 'var(--text-dim)',
                      border: 'none',
                      display: 'flex',
                      alignItems: 'center',
                      cursor: 'pointer'
                    }}
                    title="Vue Liste"
                  >
                    <List size={13} />
                  </button>
                </div>
              </>
            ) : null}

            {/* Sélecteur i18n (FR / EN / ES / DE / PT) */}
            <select
              value={uiLocale}
              onChange={(e) => {
                const next = e.target.value as UiLocale;
                setUiLocale(next);
                saveUserPreferences({ ui_locale: next });
              }}
              style={{
                padding: '5px 8px',
                borderRadius: '6px',
                background: 'var(--surface-container-high)',
                border: '1px solid var(--border)',
                color: 'var(--text-main)',
                fontFamily: 'var(--font-mono)',
                fontSize: '0.74rem',
                fontWeight: 600,
                cursor: 'pointer'
              }}
              title="Langue de l'interface & des tags"
            >
              {SUPPORTED_LOCALES.map((loc) => (
                <option key={loc.code} value={loc.code} style={{ background: '#10141a', color: '#f1f5f9' }}>
                  {loc.label}
                </option>
              ))}
            </select>

            {/* Contrôle du Son : Ambiance active */}
            <button
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '6px 14px',
                borderRadius: '6px',
                background: 'var(--surface-container-high)',
                border: '1px solid rgba(59, 130, 246, 0.3)',
                color: 'var(--text-main)',
                fontFamily: 'var(--font-mono)',
                fontSize: '0.76rem',
                whiteSpace: 'nowrap',
                cursor: 'pointer',
                transition: 'all 0.15s ease'
              }}
              title="Ambiance sonore active"
            >
              <Volume2 size={15} color="var(--cobalt-core)" />
              <span>Ambiance active</span>
              <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: 'var(--cobalt-core)' }} />
            </button>

            {/* Section Profil Utilisateur, RBAC/ABAC & Préférences */}
            <div style={{ position: 'relative' }}>
              <button
                type="button"
                onClick={() => setIsProfileMenuOpen(!isProfileMenuOpen)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '4px 10px 4px 12px',
                  borderRadius: '8px',
                  borderLeft: '1px solid rgba(255, 255, 255, 0.1)',
                  background: isProfileMenuOpen ? 'rgba(59, 130, 246, 0.14)' : 'transparent',
                  borderTop: isProfileMenuOpen ? '1px solid rgba(59, 130, 246, 0.35)' : '1px solid transparent',
                  borderRight: isProfileMenuOpen ? '1px solid rgba(59, 130, 246, 0.35)' : '1px solid transparent',
                  borderBottom: isProfileMenuOpen ? '1px solid rgba(59, 130, 246, 0.35)' : '1px solid transparent',
                  cursor: 'pointer'
                }}
                title="Changer d'utilisateur, préférences & RBAC"
              >
                <div style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '6px',
                  border: `1px solid ${activeUser.avatar_color || 'var(--gold)'}`,
                  background: 'var(--surface-container-high)',
                  color: activeUser.avatar_color || 'var(--gold)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 700,
                  fontSize: '0.85rem',
                  flexShrink: 0,
                }}>
                  {(activeUser.display_name || 'M').charAt(0).toUpperCase()}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', textAlign: 'left' }}>
                  <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-main)', lineHeight: 1.1 }}>
                    {activeUser.display_name}
                  </span>
                  <span style={{
                    fontSize: '0.68rem',
                    fontFamily: 'var(--font-mono)',
                    color: activeUser.default_role === 'gm' || activeUser.default_role === 'co_gm' ? 'var(--gold)' : 'var(--cobalt-light)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    marginTop: '2px'
                  }}>
                    <span style={{ width: '5px', height: '5px', borderRadius: '50%', background: activeUser.default_role === 'gm' || activeUser.default_role === 'co_gm' ? 'var(--gold)' : 'var(--cobalt-core)' }} />
                    <span>{activeUser.default_role.toUpperCase()}</span>
                  </span>
                </div>
                <ChevronDown size={13} color="var(--text-dim)" />
              </button>

              {isProfileMenuOpen && (
                <div style={{
                  position: 'absolute',
                  top: 'calc(100% + 8px)',
                  right: 0,
                  width: '310px',
                  background: 'var(--surface-elevated)',
                  border: '1px solid var(--border-gold)',
                  borderRadius: '12px',
                  padding: '14px',
                  zIndex: 1000,
                  boxShadow: '0 16px 40px rgba(0,0,0,0.55)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--gold)', textTransform: 'uppercase', letterSpacing: '0.05em', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Users size={13} />
                      <span>Profils &amp; Rôles (RBAC)</span>
                    </span>
                    <button type="button" onClick={() => setIsProfileMenuOpen(false)} style={{ background: 'transparent', border: 'none', color: 'var(--text-dim)', cursor: 'pointer' }}>
                      <X size={14} />
                    </button>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '150px', overflowY: 'auto' }}>
                    {usersList.map((u) => {
                      const isCurrent = u.user_id === activeUser.user_id;
                      return (
                        <div key={u.user_id} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <button
                            type="button"
                            onClick={async () => {
                              prefsLoadedForUserRef.current = null;
                              try {
                                window.localStorage.setItem('dramatis_active_user_id', u.user_id);
                              } catch {}
                              setActiveUser(u);
                              setActiveConversationId(null);
                              setArchivistMessages([]);
                              const loadedPrefs = await loadUserPreferences(u.user_id);
                              const targetTheater =
                                (loadedPrefs?.active_theater_id && loadedPrefs.active_theater_id.trim()) ||
                                selectedTheater;
                              if (targetTheater) await loadArchivistConversations(targetTheater, u.user_id);
                              setIsProfileMenuOpen(false);
                            }}
                            style={{
                              flex: 1,
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              padding: '6px 9px',
                              borderRadius: '7px',
                              background: isCurrent ? 'rgba(212, 175, 55, 0.14)' : 'var(--canvas)',
                              border: isCurrent ? '1px solid var(--border-gold)' : '1px solid var(--border)',
                              color: isCurrent ? 'var(--gold)' : 'var(--text-main)',
                              fontSize: '0.78rem',
                              cursor: 'pointer',
                            }}
                          >
                            <span>{u.display_name}</span>
                            <span style={{ fontSize: '0.66rem', fontFamily: 'var(--font-mono)', opacity: 0.8 }}>{u.default_role}</span>
                          </button>
                          {u.user_id !== 'default_gm' && (
                            <button
                              type="button"
                              onClick={async () => {
                                await fetch(`/api/users/${encodeURIComponent(u.user_id)}`, { method: 'DELETE' });
                                await loadUsers(activeUser.user_id === u.user_id ? 'default_gm' : activeUser.user_id);
                              }}
                              style={{ padding: '5px', borderRadius: '6px', background: 'transparent', border: '1px solid rgba(239,68,68,0.35)', color: '#f87171', cursor: 'pointer' }}
                              title="Supprimer cet utilisateur"
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Nouveau profil rapide */}
                  <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <span style={{ fontSize: '0.7rem', color: 'var(--text-dim)', fontWeight: 600 }}>Ajouter un profil</span>
                    <div style={{ display: 'flex', gap: '5px' }}>
                      <input
                        type="text"
                        placeholder="Nom (ex: Alice)"
                        value={newUserDisplayName}
                        onChange={(e) => setNewUserDisplayName(e.target.value)}
                        style={{ flex: 1, padding: '5px 8px', borderRadius: '6px', background: 'var(--canvas)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.75rem' }}
                      />
                      <select
                        value={newUserRole}
                        onChange={(e) => setNewUserRole(e.target.value as UserRole)}
                        style={{ padding: '5px 6px', borderRadius: '6px', background: 'var(--canvas)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.72rem' }}
                      >
                        <option value="player">player</option>
                        <option value="co_gm">co_gm</option>
                        <option value="gm">gm</option>
                        <option value="observer">observer</option>
                      </select>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!newUserDisplayName.trim()) return;
                          const res = await fetch('/api/users', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ display_name: newUserDisplayName.trim(), default_role: newUserRole }),
                          });
                          if (res.ok) {
                            const created: UserProfile = await res.json();
                            setNewUserDisplayName('');
                            await loadUsers(created.user_id);
                          }
                        }}
                        style={{ padding: '5px 8px', borderRadius: '6px', background: 'var(--gold)', border: 'none', color: '#0B0C10', fontWeight: 700, cursor: 'pointer' }}
                        title="Créer le profil"
                      >
                        <Plus size={13} />
                      </button>
                    </div>
                  </div>

                  {/* Préférences personnelles */}
                  <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                      <span>Mémoire Archiviste (tours) :</span>
                      <select
                        value={userPreferences.archivist_history_turns}
                        onChange={(e) => saveUserPreferences({ archivist_history_turns: Number(e.target.value) })}
                        style={{ padding: '3px 7px', borderRadius: '5px', background: 'var(--canvas)', border: '1px solid var(--border)', color: 'var(--gold)', fontSize: '0.74rem', fontFamily: 'var(--font-mono)' }}
                      >
                        {[0, 2, 4, 6, 8].map((n) => (
                          <option key={n} value={n}>{n} tours</option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setIsProfileMenuOpen(false);
                        openUsersManagementScreen();
                      }}
                      style={{ padding: '7px 10px', borderRadius: '7px', background: 'rgba(212, 175, 55, 0.12)', border: '1px solid var(--border-gold)', color: 'var(--gold)', fontSize: '0.76rem', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                    >
                      <Users size={13} />
                      <span>Gérer utilisateurs &amp; tables</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsProfileMenuOpen(false);
                        openSettingsScreen();
                      }}
                      style={{ padding: '7px 10px', borderRadius: '7px', background: 'var(--surface-container-high)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.76rem', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                    >
                      <Settings size={13} />
                      <span>Paramètres Agents &amp; Presets</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Zone Principale : Bibliothèque d'Univers, Paramètres Workflows/Évals ou Univers Actif */}
        <div style={{ flex: 1, minHeight: 0, overflowY: currentView === 'settings' ? 'hidden' : 'auto', padding: currentView === 'studio' ? '32px 36px' : '0', display: 'flex', flexDirection: 'column', alignItems: 'stretch' }}>
          {currentView === 'landing' ? (
            <>
              {/* Corps de la Landing Page Hub & Bibliothèque d'Univers (Bleu Cobalt & Or) */}
              <div style={{ maxWidth: '1440px', width: '100%', margin: '0 auto', padding: '32px 32px 48px 32px', display: 'flex', flexDirection: 'column', gap: '32px' }}>

                {/* 1. GRAND BANDEAU IMMERSIF 'À LA UNE' : ANASTASIUS SUR BRAHAHEÏM (OU L'UNIVERS ACTIF) */}
                <section style={{
                  position: 'relative',
                  borderRadius: '12px',
                  overflow: 'hidden',
                  border: '1px solid rgba(245, 158, 11, 0.45)',
                  background: 'var(--surface-low)',
                  boxShadow: '0 20px 40px rgba(0,0,0,0.6)'
                }}>
                  {/* Overlay Décoratif Ambiance Arcanique & Cybernétique */}
                  <div style={{
                    position: 'absolute',
                    inset: 0,
                    background: 'linear-gradient(135deg, rgba(27, 21, 40, 0.95) 0%, rgba(16, 20, 26, 0.98) 50%, rgba(10, 21, 32, 0.95) 100%)',
                    zIndex: 0
                  }}>
                    <div style={{ position: 'absolute', inset: 0, background: 'radial-gradient(ellipse at top right, rgba(189, 162, 255, 0.15), transparent 60%)' }} />
                    <div style={{ position: 'absolute', inset: 0, background: 'radial-gradient(circle at bottom left, rgba(245, 158, 11, 0.12), transparent 50%)' }} />
                    <div style={{
                      position: 'absolute',
                      inset: 0,
                      opacity: 0.08,
                      backgroundImage: 'linear-gradient(to right, #808080 1px, transparent 1px), linear-gradient(to bottom, #808080 1px, transparent 1px)',
                      backgroundSize: '24px 24px'
                    }} />
                  </div>

                  <div style={{
                    position: 'relative',
                    zIndex: 1,
                    padding: '32px 36px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    minHeight: '320px',
                    gap: '20px'
                  }}>
                    <div>
                      {/* Badges d'état supérieurs */}
                      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px', marginBottom: '14px' }}>
                        <span style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '8px',
                          padding: '4px 12px',
                          borderRadius: '4px',
                          fontFamily: 'var(--font-mono)',
                          fontSize: '0.72rem',
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          letterSpacing: '0.06em',
                          background: 'rgba(245, 158, 11, 0.15)',
                          color: 'var(--primary)',
                          border: '1px solid rgba(245, 158, 11, 0.4)'
                        }}>
                          <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: 'var(--gold)', boxShadow: '0 0 8px var(--gold)' }} />
                          Univers Actif • Mis à l'Honneur
                        </span>

                        <span style={{
                          fontFamily: 'var(--font-mono)',
                          fontSize: '0.72rem',
                          color: 'var(--text-muted)',
                          padding: '4px 10px',
                          borderRadius: '4px',
                          background: 'rgba(28, 32, 38, 0.8)',
                          border: '1px solid rgba(83, 68, 52, 0.4)'
                        }}>
                          {sourcesList.length} Source(s) • {signalSheet?.personae_count ?? personae.length} Personnage(s)
                        </span>
                      </div>

                      {/* Titre & Description de l'univers mis en vedette */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '10px' }}>
                        <div style={{
                          width: '44px',
                          height: '44px',
                          borderRadius: '8px',
                          border: '1px solid rgba(245, 158, 11, 0.5)',
                          background: 'rgba(245, 158, 11, 0.12)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: 'var(--gold)'
                        }}>
                          <Sparkles size={24} />
                        </div>
                        <h2 style={{
                          fontFamily: 'var(--font-display)',
                          fontSize: '2.4rem',
                          color: 'var(--text-main)',
                          fontWeight: 700,
                          letterSpacing: '-0.02em',
                          lineHeight: 1.1
                        }}>
                          {getDisplayName(selectedTheater)}
                        </h2>
                      </div>

                      <p style={{
                        fontSize: '1rem',
                        color: 'var(--text-muted)',
                        maxWidth: '920px',
                        lineHeight: '1.65',
                        marginBottom: '18px'
                      }}>
                        {signalSheet?.agent_curator_summary || "Explorez cet univers hermétique : règles déduites de vos sources, codex indexés, personnages cloisonnés et Archiviste dédié."}
                      </p>

                      {/* Badge Système de Règles */}
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                        <span style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '5px 12px',
                          borderRadius: '4px',
                          background: 'rgba(30, 58, 138, 0.6)',
                          color: 'var(--cobalt-400)',
                          border: '1px solid rgba(59, 130, 246, 0.45)',
                          fontFamily: 'var(--font-mono)',
                          fontSize: '0.74rem',
                          fontWeight: 500,
                          boxShadow: '0 0 12px rgba(59, 130, 246, 0.2)'
                        }}>
                          <Shield size={13} color="var(--cobalt-400)" />
                          <span>{signalSheet?.system_preset || 'Système Déduit'}</span>
                        </span>
                      </div>
                    </div>

                    {/* Boutons d'Action Principaux du Bandeau */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '12px', borderTop: '1px solid rgba(255, 255, 255, 0.08)', paddingTop: '18px' }}>
                      <button
                        onClick={() => {
                          setCurrentView('studio');
                          setActiveStep('signal');
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          padding: '10px 22px',
                          borderRadius: '6px',
                          background: 'var(--gold)',
                          color: '#0B0C10',
                          fontWeight: 700,
                          fontSize: '0.9rem',
                          boxShadow: '0 4px 16px rgba(245, 158, 11, 0.3)',
                          cursor: 'pointer'
                        }}
                      >
                        <span>Ouvrir la Fiche Univers</span>
                        <ArrowRight size={16} />
                      </button>

                      <button
                        onClick={() => {
                          setCurrentView('studio');
                          setActiveStep('stage');
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          padding: '10px 18px',
                          borderRadius: '6px',
                          background: 'rgba(30, 58, 138, 0.4)',
                          border: '1px solid var(--border-cobalt)',
                          color: 'var(--cobalt-400)',
                          fontWeight: 600,
                          fontSize: '0.86rem'
                        }}
                      >
                        <Swords size={15} color="var(--cobalt-400)" />
                        <span>Lancer Session VTT</span>
                      </button>

                      <button
                        onClick={() => {
                          setActiveStep('archivist');
                          setCurrentView('studio');
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          padding: '10px 18px',
                          borderRadius: '6px',
                          background: 'var(--surface-container)',
                          border: '1px solid var(--border)',
                          color: 'var(--text-main)',
                          fontWeight: 600,
                          fontSize: '0.86rem'
                        }}
                      >
                        <Bot size={15} color="var(--gold)" />
                        <span>Interroger l'Archiviste</span>
                      </button>
                    </div>
                  </div>
                </section>

                {/* 2. SECTION BIBLIOTHÈQUE DES UNIVERS (GRILLE DE CARTES GLASSMORPHISM & ACTION RAPIDE) */}
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: '20px' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <h3 style={{
                          fontFamily: 'var(--font-display)',
                          fontSize: '1.5rem',
                          fontWeight: 600,
                          color: 'var(--text-main)',
                          letterSpacing: '-0.015em'
                        }}>
                          Bibliothèque des Univers
                        </h3>
                        <span style={{
                          padding: '3px 10px',
                          borderRadius: '4px',
                          fontFamily: 'var(--font-mono)',
                          fontSize: '0.74rem',
                          background: 'var(--surface-container-high)',
                          border: '1px solid var(--border)',
                          color: 'var(--primary)'
                        }}>
                          {theaters.length} Univers Définis
                        </span>
                      </div>
                      <p style={{ fontSize: '0.85rem', color: 'var(--text-dim)', marginTop: '4px' }}>
                        Chaque univers cloisonne ses règles, son corpus de documents, son Archiviste dédié, ses personnages et ses tables VTT.
                      </p>
                    </div>
                  </div>

                  {/* Grille des Cartes d'Univers */}
                  {landingViewMode === 'grid' ? (
                    <div style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
                      gap: '20px'
                    }}>
                      {/* Carte Action Rapide : Créer un Nouvel Univers */}
                      <div
                        onClick={() => setIsWorkspaceModalOpen(true)}
                        style={{
                          border: '2px dashed rgba(245, 158, 11, 0.4)',
                          borderRadius: '12px',
                          padding: '24px',
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between',
                          textAlign: 'center',
                          background: 'rgba(10, 14, 20, 0.6)',
                          cursor: 'pointer',
                          minHeight: '220px',
                          transition: 'all 0.2s ease'
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.borderColor = 'var(--gold)';
                          e.currentTarget.style.background = 'rgba(245, 158, 11, 0.04)';
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.borderColor = 'rgba(245, 158, 11, 0.4)';
                          e.currentTarget.style.background = 'rgba(10, 14, 20, 0.6)';
                        }}
                      >
                        <div>
                          <div style={{
                            width: '48px',
                            height: '48px',
                            borderRadius: '50%',
                            background: 'rgba(245, 158, 11, 0.1)',
                            border: '1px solid rgba(245, 158, 11, 0.35)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            margin: '0 auto 14px auto',
                            color: 'var(--gold)'
                          }}>
                            <Plus size={24} />
                          </div>
                          <h4 style={{ fontFamily: 'var(--font-display)', fontSize: '1.05rem', fontWeight: 600, color: 'var(--text-main)', marginBottom: '6px' }}>
                            Créer un Nouvel Univers
                          </h4>
                          <p style={{ fontSize: '0.8rem', color: 'var(--text-dim)', lineHeight: 1.5 }}>
                            Téléversez un manuel de jeu, un scénario complet ou déployez un cadre de campagne sur-mesure assisté par l'IA.
                          </p>
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '16px' }}>
                          <button style={{
                            padding: '7px 12px',
                            borderRadius: '6px',
                            background: 'var(--gold)',
                            color: '#0B0C10',
                            fontSize: '0.78rem',
                            fontWeight: 700,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '6px'
                          }}>
                            <Upload size={13} />
                            <span>Importer Manuel / Sources</span>
                          </button>
                        </div>
                      </div>

                      {/* Cartes des Univers Définis */}
                      {theaters
                        .filter((th) => {
                          if (!landingSearch) return true;
                          const searchLower = landingSearch.toLowerCase();
                          const name = getDisplayName(th).toLowerCase();
                          return name.includes(searchLower) || th.toLowerCase().includes(searchLower);
                        })
                        .map((th) => {
                          const isPinned = pinnedTheaters.includes(th);
                          const isSelected = th === selectedTheater;
                          const summary = theatersSummaries.find((s) => s.theater_id === th);
                          const displayName = getDisplayName(th);
                          const icon = getTheaterIcon(th);
                          const sourcesCount = summary?.sources_count ?? 0;
                          const personaeCount = summary?.personae_count ?? 0;
                          const lastDate = summary?.last_modified || 'Récemment';

                          return (
                            <div
                              key={th}
                              onClick={() => {
                                setSelectedTheater(th);
                                setCurrentView('studio');
                                setActiveStep('signal');
                              }}
                              style={{
                                background: 'var(--surface-low)',
                                border: isSelected ? '1px solid rgba(245, 158, 11, 0.7)' : '1px solid rgba(160, 142, 122, 0.2)',
                                borderRadius: '12px',
                                padding: '20px',
                                display: 'flex',
                                flexDirection: 'column',
                                justifyContent: 'space-between',
                                minHeight: '220px',
                                cursor: 'pointer',
                                position: 'relative',
                                transition: 'all 0.2s ease',
                                boxShadow: isSelected ? '0 8px 24px rgba(245, 158, 11, 0.12)' : '0 4px 16px rgba(0,0,0,0.4)'
                              }}
                              onMouseEnter={(e) => {
                                e.currentTarget.style.transform = 'translateY(-2px)';
                                e.currentTarget.style.borderColor = 'var(--gold)';
                              }}
                              onMouseLeave={(e) => {
                                e.currentTarget.style.transform = 'translateY(0)';
                                e.currentTarget.style.borderColor = isSelected ? 'rgba(245, 158, 11, 0.7)' : 'rgba(160, 142, 122, 0.2)';
                              }}
                            >
                              <div>
                                {/* Header carte */}
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                    <span style={{ fontSize: '1.8rem', lineHeight: 1 }}>{icon}</span>
                                    <div>
                                      <h4 style={{
                                        fontFamily: 'var(--font-display)',
                                        fontSize: '1.02rem',
                                        fontWeight: 600,
                                        color: 'var(--text-main)',
                                        lineHeight: 1.25,
                                        display: '-webkit-box',
                                        WebkitLineClamp: 2,
                                        WebkitBoxOrient: 'vertical',
                                        lineClamp: 2,
                                        overflow: 'clip'
                                      }}>
                                        {displayName}
                                      </h4>
                                      <span style={{ fontSize: '0.74rem', fontFamily: 'var(--font-mono)', color: 'var(--cobalt-400)' }}>
                                        {summary?.system_preset || 'Règles Déduites'}
                                      </span>
                                    </div>
                                  </div>

                                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                    {isPinned && <Pin size={12} color="var(--gold)" />}
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setOpenMenuTheater(openMenuTheater === th ? null : th);
                                      }}
                                      style={{
                                        padding: '4px',
                                        borderRadius: '50%',
                                        color: 'var(--text-dim)',
                                        background: 'transparent'
                                      }}
                                    >
                                      <MoreVertical size={14} />
                                    </button>
                                  </div>
                                </div>

                                {/* Menu contextuel popover de carte */}
                                {openMenuTheater === th && (
                                  <div
                                    ref={menuRef}
                                    onClick={(e) => e.stopPropagation()}
                                    style={{
                                      position: 'absolute',
                                      right: '12px',
                                      top: '46px',
                                      background: 'var(--surface-container)',
                                      border: '1px solid var(--border)',
                                      borderRadius: '8px',
                                      padding: '4px',
                                      width: '140px',
                                      boxShadow: '0 8px 24px rgba(0,0,0,0.7)',
                                      zIndex: 100,
                                      display: 'flex',
                                      flexDirection: 'column',
                                      gap: '2px'
                                    }}
                                  >
                                    <button
                                      onClick={() => {
                                        if (isPinned) setPinnedTheaters(pinnedTheaters.filter(p => p !== th));
                                        else setPinnedTheaters([...pinnedTheaters, th]);
                                        setOpenMenuTheater(null);
                                      }}
                                      style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '10px',
                                        padding: '8px 12px',
                                        borderRadius: '6px',
                                        fontSize: '0.8rem',
                                        color: 'var(--text-main)',
                                        width: '100%'
                                      }}
                                    >
                                      <Pin size={13} color="var(--gold)" />
                                      <span>{isPinned ? 'Désépingler' : 'Épingler'}</span>
                                    </button>
                                    <button
                                      onClick={() => {
                                        setRenamingTheater(th);
                                        setRenamedTitle(getDisplayName(th));
                                        setOpenMenuTheater(null);
                                      }}
                                      style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '10px',
                                        padding: '8px 12px',
                                        borderRadius: '6px',
                                        fontSize: '0.8rem',
                                        color: 'var(--text-main)',
                                        width: '100%'
                                      }}
                                    >
                                      <Edit2 size={13} color="var(--gold)" />
                                      <span>Renommer</span>
                                    </button>
                                    <button
                                      onClick={() => handleDeleteWorkspace(th)}
                                      style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '10px',
                                        padding: '8px 12px',
                                        borderRadius: '6px',
                                        fontSize: '0.8rem',
                                        color: 'var(--red)',
                                        width: '100%'
                                      }}
                                    >
                                      <Trash2 size={13} color="var(--red)" />
                                      <span>Supprimer</span>
                                    </button>
                                  </div>
                                )}

                                {/* Description sommaire */}
                                <p style={{
                                  fontSize: '0.82rem',
                                  color: 'var(--text-muted)',
                                  lineHeight: 1.5,
                                  marginBottom: '14px',
                                  display: '-webkit-box',
                                  WebkitLineClamp: 3,
                                  WebkitBoxOrient: 'vertical',
                                  lineClamp: 3,
                                  overflow: 'clip'
                                }}>
                                  {summary?.description || `Univers cloisonné avec ses règles, fiches et secrets propres.`}
                                </p>
                              </div>

                              {/* Footer de Carte avec métadonnées chiffrées & bouton ouvrir */}
                              <div style={{
                                borderTop: '1px solid rgba(255, 255, 255, 0.05)',
                                paddingTop: '12px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between'
                              }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.74rem', fontFamily: 'var(--font-mono)', color: 'var(--text-dim)' }}>
                                  <span style={{ color: 'var(--cobalt-400)' }}>{sourcesCount} doc(s)</span>
                                  <span>•</span>
                                  <span>{personaeCount} PJ</span>
                                </div>

                                <span style={{
                                  fontSize: '0.74rem',
                                  fontFamily: 'var(--font-mono)',
                                  color: isSelected ? 'var(--gold)' : 'var(--text-dim)',
                                  fontWeight: isSelected ? 700 : 400
                                }}>
                                  {isSelected ? 'Actif' : lastDate}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  ) : (
                    /* Vue Liste style Cobalt Lorekeeper */
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {theaters
                        .filter((th) => {
                          if (!landingSearch) return true;
                          const searchLower = landingSearch.toLowerCase();
                          const name = getDisplayName(th).toLowerCase();
                          return name.includes(searchLower) || th.toLowerCase().includes(searchLower);
                        })
                        .map((th) => {
                          const summary = theatersSummaries.find((s) => s.theater_id === th);
                          const displayName = getDisplayName(th);
                          const icon = getTheaterIcon(th);
                          const sourcesCount = summary?.sources_count ?? 0;
                          const lastDate = summary?.last_modified || 'Récemment';

                          return (
                            <div
                              key={th}
                              onClick={() => {
                                setSelectedTheater(th);
                                setCurrentView('studio');
                                setActiveStep('signal');
                              }}
                              style={{
                                background: 'var(--surface-low)',
                                border: '1px solid var(--border-subtle)',
                                borderRadius: '8px',
                                padding: '12px 20px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                cursor: 'pointer'
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                                <span style={{ fontSize: '1.4rem' }}>{icon}</span>
                                <div>
                                  <div style={{ fontSize: '0.94rem', fontWeight: 600, color: 'var(--text-main)' }}>{displayName}</div>
                                  <div style={{ fontSize: '0.76rem', color: 'var(--text-dim)', fontFamily: 'var(--font-mono)' }}>
                                    {summary?.system_preset || 'Système Déduit'} • {sourcesCount} document(s) canonique(s)
                                  </div>
                                </div>
                              </div>

                              <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                                <span style={{ fontSize: '0.76rem', fontFamily: 'var(--font-mono)', color: 'var(--text-dim)' }}>{lastDate}</span>
                                <button
                                  style={{
                                    padding: '6px 14px',
                                    borderRadius: '6px',
                                    background: 'rgba(30, 58, 138, 0.4)',
                                    border: '1px solid var(--border-cobalt)',
                                    color: 'var(--cobalt-400)',
                                    fontSize: '0.78rem',
                                    fontWeight: 600
                                  }}
                                >
                                  Ouvrir
                                </button>
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </div>

              </div>

            </>
          ) : currentView === 'settings' ? (
            <WorkflowStudioModal
              displayMode="page"
              isOpen={true}
              initialTab={settingsInitialTab}
              onClose={() => setCurrentView(previousView)}
              theaterId={selectedTheater}
              theaterName={getDisplayName(selectedTheater)}
              theaters={theaters.map((id) => ({ id, name: getDisplayName(id) }))}
              onSelectTheater={(th) => setSelectedTheater(th)}
              availableModels={availableLlmModels}
              onConfigSaved={() => loadTheaterAll(selectedTheater)}
              onPendingApprovalsChange={setPendingApprovalsCount}
              activeUserId={activeUser.user_id}
              onUsersChanged={() => loadUsers(activeUser.user_id)}
            />
          ) : (
            <>


              {/* ÉTAPE 1 : FICHE DE PRÉSENTATION UNIVERS — RÉSUMÉ ARCHIVISTE & 4 SECTIONS EMPILÉES */}
              {activeStep === 'signal' && signalSheet && (
                <div style={{ width: '100%', maxWidth: '100%', margin: 0, display: 'flex', flexDirection: 'column', gap: '24px' }}>

                  {/* HERO BANNER TACTIQUE : PRÉSENTATION DU JEU PAR L'ARCHIVISTE */}
                  <section
                    aria-labelledby="universe-hero-title"
                    style={{
                      position: 'relative',
                      borderRadius: '16px',
                      border: '1px solid rgba(59, 130, 246, 0.4)',
                      background:
                        signalSheet.hero_background &&
                        (signalSheet.hero_background.startsWith('/api/') ||
                          signalSheet.hero_background.startsWith('http'))
                          ? `linear-gradient(135deg, rgba(11, 14, 20, 0.80), rgba(16, 20, 28, 0.88)), url("${signalSheet.hero_background}") center / cover no-repeat`
                          : signalSheet.hero_background || 'var(--surface-container-lowest)',
                      overflow: 'hidden',
                      boxShadow: '0 20px 40px rgba(0, 0, 0, 0.75)',
                      padding: '28px 32px'
                    }}
                  >
                    <div
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        top: '-80px',
                        right: '-60px',
                        width: '320px',
                        height: '320px',
                        background: 'radial-gradient(circle, rgba(37, 99, 235, 0.22) 0%, rgba(0,0,0,0) 70%)',
                        borderRadius: '50%',
                        pointerEvents: 'none'
                      }}
                    />

                    <div style={{ position: 'relative', zIndex: 2, display: 'flex', flexDirection: 'column', gap: '18px' }}>
                      {/* Top Bar : Système & Compteurs synthétiques */}
                      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                          <span style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '4px 12px',
                            borderRadius: '6px',
                            background: 'rgba(245, 158, 11, 0.14)',
                            border: '1px solid rgba(245, 158, 11, 0.4)',
                            fontFamily: 'var(--font-mono)',
                            fontSize: '0.78rem',
                            fontWeight: 600,
                            color: 'var(--gold)'
                          }}>
                            <Zap size={13} color="var(--gold)" aria-hidden="true" />
                            <span>{signalSheet.system_preset || 'Système de règles'}</span>
                          </span>
                          <span style={{ fontSize: '0.84rem', color: 'var(--text-dim)', fontFamily: 'var(--font-mono)' }}>
                            {sourcesList.length} source(s) • {wikiNotes.length} note(s) • {personae.length} personnage(s)
                          </span>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <div style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '4px 12px',
                            borderRadius: '6px',
                            background: 'rgba(16, 185, 129, 0.12)',
                            border: '1px solid rgba(16, 185, 129, 0.35)',
                            fontFamily: 'var(--font-mono)',
                            fontSize: '0.76rem',
                            color: '#34d399'
                          }}>
                            <span aria-hidden="true" style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#10b981' }} />
                            <span>Univers Cloisonné</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setIsBgPickerOpen((v) => !v)}
                            title="Modifier l'image de fond"
                            aria-label="Modifier l'image de fond"
                            style={{
                              padding: '6px',
                              borderRadius: '6px',
                              background: isBgPickerOpen ? 'rgba(212, 175, 55, 0.18)' : 'var(--surface-container-high)',
                              border: isBgPickerOpen ? '1px solid var(--border-gold)' : '1px solid var(--border)',
                              color: isBgPickerOpen ? 'var(--gold)' : 'var(--text-muted)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: 'pointer',
                            }}
                          >
                            <Edit2 size={13} />
                          </button>
                        </div>
                      </div>

                      {isBgPickerOpen && (
                        <div
                          style={{
                            padding: '12px 14px',
                            borderRadius: '10px',
                            background: 'rgba(11, 14, 20, 0.88)',
                            border: '1px solid var(--border-gold)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '10px',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                            <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--gold)' }}>
                              Arrière-plan de la fiche de présentation
                            </span>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <label
                                style={{
                                  padding: '5px 10px',
                                  borderRadius: '6px',
                                  background: 'var(--surface-container-high)',
                                  border: '1px solid rgba(59, 130, 246, 0.45)',
                                  color: 'var(--cobalt-light)',
                                  fontSize: '0.75rem',
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                }}
                              >
                                <Upload size={12} />
                                <span>Importer une image…</span>
                                <input
                                  type="file"
                                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                                  style={{ display: 'none' }}
                                  onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    if (!file) return;
                                    const reader = new FileReader();
                                    reader.onload = () => {
                                      if (typeof reader.result === 'string') {
                                        savePresentationPatch({ hero_image_data_url: reader.result });
                                      }
                                    };
                                    reader.readAsDataURL(file);
                                    e.target.value = '';
                                  }}
                                />
                              </label>
                              <button
                                type="button"
                                onClick={() => savePresentationPatch({ hero_background: '' })}
                                style={{
                                  padding: '5px 10px',
                                  borderRadius: '6px',
                                  background: 'transparent',
                                  border: '1px solid var(--border)',
                                  color: 'var(--text-muted)',
                                  fontSize: '0.74rem',
                                  cursor: 'pointer',
                                }}
                              >
                                Réinitialiser
                              </button>
                            </div>
                          </div>

                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: '8px' }}>
                            {HERO_BG_PRESETS.map((preset) => (
                              <button
                                key={preset.id}
                                type="button"
                                disabled={isSavingPresentation}
                                onClick={() => savePresentationPatch({ hero_background: preset.css })}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '8px',
                                  padding: '6px 10px',
                                  borderRadius: '7px',
                                  background: 'var(--canvas)',
                                  border:
                                    signalSheet.hero_background === preset.css
                                      ? '1px solid var(--gold)'
                                      : '1px solid var(--border)',
                                  color: 'var(--text-main)',
                                  fontSize: '0.74rem',
                                  cursor: 'pointer',
                                  textAlign: 'left',
                                }}
                              >
                                <span
                                  style={{
                                    width: '26px',
                                    height: '18px',
                                    borderRadius: '4px',
                                    background: preset.css,
                                    border: '1px solid rgba(255,255,255,0.2)',
                                    flexShrink: 0,
                                  }}
                                />
                                <span>{preset.label}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Titre & Résumé généré par L'Archiviste */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', maxWidth: '980px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                          <div
                            aria-hidden="true"
                            style={{
                              width: '44px',
                              height: '44px',
                              borderRadius: '10px',
                              background: 'rgba(59, 130, 246, 0.14)',
                              border: '1px solid rgba(59, 130, 246, 0.4)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: 'var(--cobalt-light)',
                              flexShrink: 0
                            }}
                          >
                            <Compass size={22} aria-hidden="true" />
                          </div>
                          <h1
                            id="universe-hero-title"
                            style={{ fontFamily: 'var(--font-title)', fontSize: '2.15rem', color: 'var(--text-main)', margin: 0, letterSpacing: '-0.02em', lineHeight: 1.15 }}
                          >
                            {signalSheet.name}
                          </h1>
                        </div>

                        {isGeneratingSummary ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '10px 14px', borderRadius: '8px', background: 'rgba(37, 99, 235, 0.08)', border: '1px solid rgba(59, 130, 246, 0.28)' }}>
                            <span style={{ fontSize: '0.92rem', color: 'var(--cobalt-light)' }}>
                              {t(uiLocale, 'generatingSummary')}
                            </span>
                            <progress
                              aria-label={t(uiLocale, 'generatingSummary')}
                              style={{ width: '260px', accentColor: 'var(--cobalt-light)' }}
                            />
                          </div>
                        ) : isEditingPresentation ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxWidth: '920px' }}>
                            <textarea
                              rows={5}
                              value={presentationDraft}
                              onChange={(e) => setPresentationDraft(e.target.value)}
                              style={{
                                width: '100%',
                                padding: '10px 12px',
                                borderRadius: '8px',
                                background: 'rgba(11, 14, 20, 0.9)',
                                border: '1px solid var(--border-gold)',
                                color: 'var(--text-main)',
                                fontFamily: 'var(--font-ui)',
                                fontSize: '0.92rem',
                                lineHeight: 1.6,
                                resize: 'vertical',
                              }}
                            />
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <button
                                type="button"
                                disabled={isSavingPresentation || !presentationDraft.trim()}
                                onClick={() => savePresentationPatch({ summary: presentationDraft })}
                                style={{
                                  padding: '6px 14px',
                                  borderRadius: '6px',
                                  background: 'var(--gold)',
                                  border: 'none',
                                  color: '#0B0C10',
                                  fontWeight: 700,
                                  fontSize: '0.8rem',
                                  cursor: 'pointer',
                                }}
                              >
                                {isSavingPresentation ? 'Enregistrement…' : 'Enregistrer'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setIsEditingPresentation(false)}
                                style={{
                                  padding: '6px 12px',
                                  borderRadius: '6px',
                                  background: 'transparent',
                                  border: '1px solid var(--border)',
                                  color: 'var(--text-muted)',
                                  fontSize: '0.8rem',
                                  cursor: 'pointer',
                                }}
                              >
                                Annuler
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div style={{
                            fontFamily: 'var(--font-ui)',
                            fontSize: '1rem',
                            lineHeight: '1.7',
                            color: 'var(--text-muted)',
                            margin: 0,
                            maxWidth: '920px',
                          }}>
                            {signalSheet.agent_curator_summary
                              ? renderArchivistMarkdown(signalSheet.agent_curator_summary)
                              : (signalSheet.sources_count > 0 ? t(uiLocale, 'generatingSummary') : '')}
                          </div>
                        )}

                        {summaryError && (
                          <p role="alert" style={{ color: '#fca5a5', fontSize: '0.84rem', margin: 0 }}>
                            {summaryError}
                          </p>
                        )}

                        {/* Barre d'attribution & régénération du résumé par L'Archiviste */}
                        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
                          <span style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '3px 10px',
                            borderRadius: '9999px',
                            background: 'rgba(59, 130, 246, 0.14)',
                            border: '1px solid rgba(59, 130, 246, 0.35)',
                            fontFamily: 'var(--font-mono)',
                            fontSize: '0.73rem',
                            color: 'var(--cobalt-light)'
                          }}>
                            <Sparkles size={12} aria-hidden="true" />
                            <span>
                              {t(uiLocale, 'archivistSummaryBadge')}
                            </span>
                          </span>

                          {signalSheet.summary_stale && signalSheet.sources_count > 0 && (
                            <span style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              padding: '3px 10px',
                              borderRadius: '9999px',
                              background: 'rgba(245, 158, 11, 0.14)',
                              border: '1px solid rgba(245, 158, 11, 0.45)',
                              fontFamily: 'var(--font-mono)',
                              fontSize: '0.72rem',
                              color: '#fbbf24'
                            }}>
                              {t(uiLocale, 'summaryStaleHint')}
                            </span>
                          )}

                          <button
                            type="button"
                            onClick={() => handleGenerateGameSummary()}
                            disabled={isGeneratingSummary || signalSheet.sources_count === 0}
                            aria-busy={isGeneratingSummary}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                              padding: '4px 12px',
                              borderRadius: '6px',
                              background: 'var(--surface-container-high)',
                              border: '1px solid rgba(59, 130, 246, 0.38)',
                              color: 'var(--text-main)',
                              fontSize: '0.78rem',
                              fontWeight: 500,
                              cursor: isGeneratingSummary || signalSheet.sources_count === 0 ? 'not-allowed' : 'pointer',
                              opacity: isGeneratingSummary || signalSheet.sources_count === 0 ? 0.55 : 1
                            }}
                          >
                            <RotateCcw size={12} aria-hidden="true" />
                            <span>
                              {signalSheet.summary_generated_by_archivist
                                ? t(uiLocale, 'regenerateSummary')
                                : t(uiLocale, 'generateSummary')}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setPresentationDraft(signalSheet.agent_curator_summary || '');
                              setIsEditingPresentation((v) => !v);
                            }}
                            title="Éditer la présentation"
                            aria-label="Éditer la présentation"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              padding: '5px 8px',
                              borderRadius: '6px',
                              background: isEditingPresentation ? 'rgba(212, 175, 55, 0.16)' : 'var(--surface-container-high)',
                              border: isEditingPresentation ? '1px solid var(--border-gold)' : '1px solid var(--border)',
                              color: isEditingPresentation ? 'var(--gold)' : 'var(--text-muted)',
                              cursor: 'pointer',
                            }}
                          >
                            <Edit2 size={12} aria-hidden="true" />
                          </button>
                        </div>

                        {proposedHeroBg && (
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              flexWrap: 'wrap',
                              gap: '10px',
                              padding: '10px 14px',
                              borderRadius: '10px',
                              background: 'rgba(11, 14, 20, 0.85)',
                              border: '1px solid rgba(59, 130, 246, 0.45)',
                              maxWidth: '920px',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                              <span
                                style={{
                                  width: '48px',
                                  height: '28px',
                                  borderRadius: '6px',
                                  background: proposedHeroBg.background,
                                  border: '1px solid rgba(255,255,255,0.25)',
                                  flexShrink: 0,
                                }}
                              />
                              <div style={{ display: 'flex', flexDirection: 'column' }}>
                                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--cobalt-light)' }}>
                                  Fond proposé suite à la régénération : {proposedHeroBg.label}
                                </span>
                                <span style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>
                                  Validez pour remplacer le fond actuel, ou conservez l’existant.
                                </span>
                              </div>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <button
                                type="button"
                                disabled={isSavingPresentation}
                                onClick={async () => {
                                  await savePresentationPatch({ hero_background: proposedHeroBg.background });
                                  setProposedHeroBg(null);
                                }}
                                style={{
                                  padding: '5px 12px',
                                  borderRadius: '6px',
                                  background: 'var(--gold)',
                                  border: 'none',
                                  color: '#0B0C10',
                                  fontWeight: 700,
                                  fontSize: '0.76rem',
                                  cursor: 'pointer',
                                }}
                              >
                                Valider ce fond
                              </button>
                              <button
                                type="button"
                                onClick={() => setProposedHeroBg(null)}
                                style={{
                                  padding: '5px 10px',
                                  borderRadius: '6px',
                                  background: 'transparent',
                                  border: '1px solid var(--border)',
                                  color: 'var(--text-muted)',
                                  fontSize: '0.76rem',
                                  cursor: 'pointer',
                                }}
                              >
                                Conserver l’actuel
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Actions Rapides du Hero */}
                      <div style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        gap: '12px',
                        paddingTop: '16px',
                        borderTop: '1px solid rgba(255, 255, 255, 0.08)'
                      }}>
                        <button
                          type="button"
                          onClick={() => setActiveStep('stage')}
                          style={{
                            padding: '10px 20px',
                            borderRadius: '8px',
                            background: 'linear-gradient(135deg, var(--gold) 0%, #b45309 100%)',
                            color: '#0B0C10',
                            fontWeight: 700,
                            fontSize: '0.88rem',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            boxShadow: '0 4px 16px rgba(245, 158, 11, 0.3)',
                            border: 'none',
                            cursor: 'pointer'
                          }}
                        >
                          <Swords size={16} aria-hidden="true" />
                          <span>Lancer la Table Virtuelle</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setActiveStep('archivist');
                          }}
                          style={{
                            padding: '10px 18px',
                            borderRadius: '8px',
                            border: '1px solid rgba(59, 130, 246, 0.5)',
                            background: 'rgba(37, 99, 235, 0.2)',
                            color: 'var(--cobalt-light)',
                            fontWeight: 600,
                            fontSize: '0.88rem',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            cursor: 'pointer'
                          }}
                        >
                          <Bot size={16} color="var(--cobalt-light)" aria-hidden="true" />
                          <span>Interroger l'Archiviste IA</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setActiveStep('sources')}
                          style={{
                            padding: '10px 16px',
                            borderRadius: '8px',
                            border: '1px solid var(--border)',
                            background: 'var(--surface-container-high)',
                            color: 'var(--text-main)',
                            fontWeight: 500,
                            fontSize: '0.88rem',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            cursor: 'pointer'
                          }}
                        >
                          <FileText size={16} color="var(--cobalt-light)" aria-hidden="true" />
                          <span>Gérer les Sources ({sourcesList.length})</span>
                        </button>

                        <button
                          type="button"
                          onClick={openUniverseSettings}
                          style={{
                            padding: '10px 16px',
                            borderRadius: '8px',
                            border: '1px solid var(--border)',
                            background: 'var(--surface-container-high)',
                            color: 'var(--text-main)',
                            fontWeight: 500,
                            fontSize: '0.88rem',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            cursor: 'pointer'
                          }}
                        >
                          <Settings size={16} color="var(--gold)" aria-hidden="true" />
                          <span>Paramètres de l&apos;univers</span>
                        </button>

                      </div>
                    </div>
                  </section>

                  {/* 4 SECTIONS CLAIRES EMPILÉES LES UNES AU-DESSUS DES AUTRES */}

                  {/* SECTION 1 : BIBLIOTHÈQUE (ENSEMBLE DES SOURCES) */}
                  <section
                    aria-labelledby="section-library-heading"
                    style={{
                      borderRadius: '12px',
                      border: '1px solid var(--border)',
                      background: 'var(--surface-container-low)',
                      backdropFilter: 'blur(8px)',
                      padding: '22px 24px',
                      boxShadow: '0 8px 24px rgba(0, 0, 0, 0.4)'
                    }}
                  >
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px', paddingBottom: '12px', borderBottom: '1px solid rgba(255, 255, 255, 0.08)' }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
                        <Library size={18} color="var(--cobalt-light)" aria-hidden="true" />
                        <h2 id="section-library-heading" style={{ fontFamily: 'var(--font-title)', fontSize: '1.15rem', color: 'var(--text-main)', margin: 0 }}>
                          {t(uiLocale, 'sectionLibrary')} ({sourcesList.length})
                        </h2>
                        {sourcesList.length > 0 && (() => {
                          const totalSize = sourcesList.reduce((acc, s) => acc + (s.size_bytes || 0), 0);
                          const totalPages = sourcesList.reduce((acc, s) => acc + (s.page_count || 0), 0);
                          const ocrCount = sourcesList.filter((s) => Boolean(s.ocr_processed)).length;
                          const typeCounts = sourcesList.reduce<Record<string, number>>((acc, s) => {
                            const k = (s.file_type || 'raw').toUpperCase();
                            acc[k] = (acc[k] || 0) + 1;
                            return acc;
                          }, {});
                          const typeSummary = Object.entries(typeCounts)
                            .map(([k, v]) => `${v} ${k}`)
                            .join(' • ');
                          return (
                            <div
                              style={{
                                display: 'inline-flex',
                                flexWrap: 'wrap',
                                alignItems: 'center',
                                gap: '8px',
                                fontSize: '0.75rem',
                                fontFamily: 'var(--font-mono)',
                                color: 'var(--text-dim)',
                                padding: '3px 10px',
                                borderRadius: '9999px',
                                background: 'rgba(255, 255, 255, 0.04)',
                                border: '1px solid rgba(255, 255, 255, 0.08)'
                              }}
                            >
                              <span>{typeSummary}</span>
                              {totalPages > 0 && (
                                <>
                                  <span aria-hidden="true">•</span>
                                  <span>{totalPages.toLocaleString('fr-FR')} pages</span>
                                </>
                              )}
                              <span aria-hidden="true">•</span>
                              <span>{formatFileSize(totalSize)}</span>
                              {ocrCount > 0 && (
                                <>
                                  <span aria-hidden="true">•</span>
                                  <span style={{ color: '#fbbf24', fontWeight: 600 }}>
                                    {ocrCount} OCR
                                  </span>
                                </>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveStep('sources')}
                        style={{
                          padding: '6px 14px',
                          borderRadius: '6px',
                          background: 'var(--surface-container-high)',
                          border: '1px solid var(--border)',
                          color: 'var(--text-main)',
                          fontSize: '0.82rem',
                          fontWeight: 500,
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          cursor: 'pointer'
                        }}
                      >
                        <Plus size={14} color="var(--gold)" aria-hidden="true" />
                        <span>Ajouter / Gérer</span>
                      </button>
                    </div>

                    {sourcesList.length > 0 ? (
                      <ul
                        role="list"
                        style={{
                          listStyle: 'none',
                          margin: 0,
                          padding: '16px 0 0 0',
                          display: 'grid',
                          gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))',
                          gap: '14px'
                        }}
                      >
                        {sortedSources.map((src, i) => (
                          <li key={src.relative_path || i} style={{ display: 'flex' }}>
                            <button
                              type="button"
                              onClick={() => handleViewSource(src.file_name)}
                              style={{
                                width: '100%',
                                textAlign: 'left',
                                padding: '14px 16px',
                                borderRadius: '8px',
                                background: 'var(--surface-container-lowest)',
                                border: '1px solid var(--border)',
                                display: 'flex',
                                alignItems: 'flex-start',
                                gap: '12px',
                                cursor: 'pointer',
                                transition: 'border-color 0.2s ease'
                              }}
                            >
                              <SourceCoverThumb
                                src={src}
                                width={56}
                                height={76}
                                fallback={
                                  <div
                                    aria-hidden="true"
                                    style={{
                                      width: '56px',
                                      height: '76px',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      borderRadius: '6px',
                                      background: 'var(--surface-container-high)',
                                      color: src.file_type === 'pdf' ? '#f87171' : 'var(--cobalt-light)',
                                      flexShrink: 0
                                    }}
                                  >
                                    <FileText size={20} aria-hidden="true" />
                                  </div>
                                }
                              />
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <h3
                                  style={{
                                    margin: 0,
                                    fontSize: '0.92rem',
                                    color: 'var(--text-main)',
                                    fontWeight: 600,
                                    lineHeight: 1.35,
                                    wordBreak: 'break-word',
                                    display: '-webkit-box',
                                    WebkitLineClamp: 2,
                                    WebkitBoxOrient: 'vertical',
                                    lineClamp: 2,
                                    overflow: 'clip'
                                  }}
                                >
                                  {src.file_name}
                                </h3>
                                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', color: 'var(--text-dim)', fontSize: '0.76rem', fontFamily: 'var(--font-mono)', marginTop: '5px' }}>
                                  <span>{src.file_type.toUpperCase()}</span>
                                  <span aria-hidden="true">•</span>
                                  <span>{formatFileSize(src.size_bytes)}</span>
                                  {typeof src.page_count === 'number' && src.page_count > 0 && (
                                    <>
                                      <span aria-hidden="true">•</span>
                                      <span>{src.page_count} p.</span>
                                    </>
                                  )}
                                </div>
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginTop: '8px', alignItems: 'center' }}>
                                  {src.document_type && (
                                    <span
                                      style={{
                                        fontSize: '0.7rem',
                                        fontWeight: 600,
                                        padding: '2px 8px',
                                        borderRadius: '9999px',
                                        background: 'rgba(99, 102, 241, 0.14)',
                                        border: '1px solid rgba(129, 140, 248, 0.35)',
                                        color: '#c7d2fe',
                                        whiteSpace: 'nowrap'
                                      }}
                                    >
                                      {src.document_type}
                                    </span>
                                  )}
                                  {src.ocr_processed && (
                                    <span
                                      title="Texte extrait par reconnaissance optique (OCR)"
                                      style={{
                                        fontSize: '0.7rem',
                                        fontWeight: 600,
                                        padding: '2px 7px',
                                        borderRadius: '9999px',
                                        background: 'rgba(245, 158, 11, 0.14)',
                                        border: '1px solid rgba(251, 191, 36, 0.38)',
                                        color: '#fcd34d',
                                        whiteSpace: 'nowrap'
                                      }}
                                    >
                                      OCR
                                    </span>
                                  )}
                                  {src.tags && src.tags.map((tid) => {
                                    const def = sourceTagDefinitions.find((d) => d.id === tid);
                                    const st = getTagStyle(def);
                                    return (
                                      <span
                                        key={tid}
                                        style={{
                                          fontSize: '0.7rem',
                                          fontWeight: 600,
                                          padding: '2px 7px',
                                          borderRadius: '9999px',
                                          background: st.bg,
                                          border: `1px solid ${st.border}`,
                                          color: st.text,
                                          whiteSpace: 'nowrap'
                                        }}
                                      >
                                        {getTagLabel(def, tid, uiLocale)}
                                      </span>
                                    );
                                  })}
                                </div>
                              </div>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <div style={{ marginTop: '16px', padding: '24px', textAlign: 'center', color: 'var(--text-dim)', background: 'var(--surface-container-lowest)', borderRadius: '8px' }}>
                        Aucun document déposé dans <code>00_sources/</code>. Ajoutez vos livres de règles, suppléments ou aides de jeu pour alimenter la bibliothèque.
                      </div>
                    )}
                  </section>

                  {/* SECTION 2 : NOTES DU MJ (CODEX & NOTES D'UNIVERS) */}
                  <section
                    aria-labelledby="section-gm-notes-heading"
                    style={{
                      borderRadius: '12px',
                      border: '1px solid var(--border)',
                      background: 'var(--surface-container-low)',
                      backdropFilter: 'blur(8px)',
                      padding: '22px 24px',
                      boxShadow: '0 8px 24px rgba(0, 0, 0, 0.4)'
                    }}
                  >
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px', paddingBottom: '12px', borderBottom: '1px solid rgba(255, 255, 255, 0.08)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <BookOpen size={18} color="#34d399" aria-hidden="true" />
                        <h2 id="section-gm-notes-heading" style={{ fontFamily: 'var(--font-title)', fontSize: '1.15rem', color: 'var(--text-main)', margin: 0 }}>
                          {t(uiLocale, 'sectionGmNotes')} ({wikiNotes.length})
                        </h2>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveStep('wiki')}
                        style={{
                          padding: '6px 14px',
                          borderRadius: '6px',
                          background: 'var(--surface-container-high)',
                          border: '1px solid var(--border)',
                          color: 'var(--text-main)',
                          fontSize: '0.82rem',
                          fontWeight: 500,
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          cursor: 'pointer'
                        }}
                      >
                        <Plus size={14} color="#34d399" aria-hidden="true" />
                        <span>Nouvelle note / Codex</span>
                      </button>
                    </div>

                    {wikiNotes.length > 0 ? (
                      <ul
                        role="list"
                        style={{
                          listStyle: 'none',
                          margin: 0,
                          padding: '16px 0 0 0',
                          display: 'grid',
                          gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))',
                          gap: '14px'
                        }}
                      >
                        {wikiNotes.map((note, idx) => {
                          const displayNoteTitle = note.slug.replace(/[_-]+/g, ' ');
                          const previewBody = note.content
                            .replace(/^---[\s\S]*?---/, '')
                            .replace(/[#*`>[\]]/g, '')
                            .trim();
                          return (
                            <li key={note.relative_path || `${note.category}-${note.slug}-${idx}`} style={{ display: 'flex' }}>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedWikiNote(note);
                                  setActiveStep('wiki');
                                }}
                                style={{
                                  width: '100%',
                                  textAlign: 'left',
                                  padding: '14px 16px',
                                  borderRadius: '8px',
                                  background: 'var(--surface-container-lowest)',
                                  border: '1px solid var(--border)',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: '8px',
                                  cursor: 'pointer'
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', width: '100%' }}>
                                  <h3 style={{ margin: 0, fontSize: '0.94rem', color: 'var(--text-main)', fontWeight: 600, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textTransform: 'capitalize' }}>
                                    {displayNoteTitle}
                                  </h3>
                                  <span style={{
                                    fontSize: '0.68rem',
                                    fontFamily: 'var(--font-mono)',
                                    padding: '2px 7px',
                                    borderRadius: '4px',
                                    background: 'rgba(16, 185, 129, 0.14)',
                                    border: '1px solid rgba(16, 185, 129, 0.35)',
                                    color: '#34d399',
                                    flexShrink: 0
                                  }}>
                                    {note.category}
                                  </span>
                                </div>
                                <p style={{
                                  margin: 0,
                                  fontSize: '0.82rem',
                                  color: 'var(--text-dim)',
                                  lineHeight: 1.45,
                                  display: '-webkit-box',
                                  WebkitLineClamp: 2,
                                  WebkitBoxOrient: 'vertical',
                                  lineClamp: 2,
                                  overflow: 'clip'
                                }}>
                                  {previewBody || note.relative_path}
                                </p>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    ) : (
                      <div style={{ marginTop: '16px', padding: '22px', textAlign: 'center', color: 'var(--text-dim)', background: 'var(--surface-container-lowest)', borderRadius: '8px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px' }}>
                        <span>Aucune note MJ enregistrée dans <code>01_wiki/</code>. Consignez vos lieux, factions, PNJ ou préparations de séance.</span>
                        <button
                          type="button"
                          onClick={() => setActiveStep('wiki')}
                          style={{
                            padding: '6px 14px',
                            borderRadius: '6px',
                            background: 'rgba(16, 185, 129, 0.14)',
                            border: '1px solid rgba(16, 185, 129, 0.38)',
                            color: '#34d399',
                            fontSize: '0.82rem',
                            fontWeight: 600,
                            cursor: 'pointer'
                          }}
                        >
                          Ouvrir les Notes du MJ
                        </button>
                      </div>
                    )}
                  </section>

                  {/* SECTION 3 : PERSONNAGES JOUEURS / PNJ & CONTACTS / CRÉATURES */}
                  {(() => {
                    const overviewPcs = pcPersonae;
                    const overviewCreatures = npcPersonae.filter(
                      (p) => String(p?.sheet_data?.persona_category || '') === 'creature'
                    );
                    const overviewNpcsContacts = npcPersonae.filter(
                      (p) => String(p?.sheet_data?.persona_category || '') !== 'creature'
                    );

                    const renderOverviewCard = (
                      perso: any,
                      idx: number,
                      sectionKind: 'pc' | 'npc' | 'creature'
                    ) => {
                      const sData = (perso?.sheet_data || {}) as Record<string, any>;
                      const pCat = String(
                        sData.persona_category || (sectionKind === 'pc' ? 'pc' : sectionKind)
                      );
                      const idObj = (sData.identity || {}) as Record<string, any>;
                      const chars = (sData.characteristics || {}) as Record<string, any>;
                      const metatype = String(idObj.metatype || '').trim();
                      const rawArch = String(
                        perso.archetype || perso.concept || perso.role || ''
                      ).trim();
                      const nameClean = String(perso.name || '').trim();
                      const subTitle =
                        rawArch && rawArch.toLowerCase() !== nameClean.toLowerCase()
                          ? rawArch
                          : metatype;

                      const badge =
                        pCat === 'contact'
                          ? {
                              label: 'Contact',
                              bg: 'rgba(56, 189, 248, 0.16)',
                              border: 'rgba(56, 189, 248, 0.45)',
                              color: '#7dd3fc',
                            }
                          : pCat === 'npc' || (sectionKind === 'npc' && pCat !== 'contact')
                            ? {
                                label: 'PNJ',
                                bg: 'rgba(245, 158, 11, 0.16)',
                                border: 'rgba(245, 158, 11, 0.45)',
                                color: '#fcd34d',
                              }
                            : pCat === 'creature' || sectionKind === 'creature'
                              ? {
                                  label: 'Créature',
                                  bg: 'rgba(248, 113, 113, 0.16)',
                                  border: 'rgba(248, 113, 113, 0.45)',
                                  color: '#fca5a5',
                                }
                              : {
                                  label: 'PJ',
                                  bg: 'rgba(16, 185, 129, 0.16)',
                                  border: 'rgba(16, 185, 129, 0.45)',
                                  color: '#6ee7b7',
                                };

                      const isSr = String(
                        perso.theater_system || signalSheet.system_preset || ''
                      )
                        .toLowerCase()
                        .includes('shadowrun');
                      let metric = '';
                      if (pCat === 'contact') {
                        const loy = idObj.loyalty ?? idObj.loyaute;
                        const conn = idObj.connection ?? idObj.network ?? idObj.reseau;
                        metric =
                          loy || conn ? `L${loy ?? '?'} / R${conn ?? '?'}` : 'Contact';
                      } else if (sectionKind === 'npc' || pCat === 'npc') {
                        const prof = idObj.professionalism ?? idObj.professionnalisme;
                        const sd = idObj.defense_rating ?? idObj.sd;
                        metric = prof ? `Prof. ${prof}` : sd ? `SD ${sd}` : 'PNJ';
                      } else if (sectionKind === 'creature' || pCat === 'creature') {
                        const sd = idObj.defense_rating ?? idObj.sd;
                        const mag =
                          chars.Magie ?? chars['Magie_Résonance'] ?? idObj.magic;
                        metric = sd ? `SD ${sd}` : mag ? `Magie ${mag}` : 'Créature';
                      } else if (isSr) {
                        const karma = idObj.karma ?? perso.karma_or_vis ?? 0;
                        metric = `${karma} Karma`;
                      } else {
                        metric =
                          typeof perso.experience_points === 'number'
                            ? `${perso.experience_points} XP`
                            : 'PJ actif';
                      }

                      const targetStep = sectionKind === 'pc' ? 'personae' : 'bestiary';

                      return (
                        <li key={perso.id || idx} style={{ display: 'flex' }}>
                          <button
                            type="button"
                            onClick={() => setActiveStep(targetStep)}
                            style={{
                              width: '100%',
                              textAlign: 'left',
                              padding: '14px 16px',
                              borderRadius: '8px',
                              background: 'var(--surface-container-lowest)',
                              border: '1px solid var(--border)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '10px',
                              cursor: 'pointer',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                              <div
                                aria-hidden="true"
                                style={{
                                  width: '38px',
                                  height: '38px',
                                  borderRadius: '6px',
                                  background: 'var(--surface-container-high)',
                                  border: '1px solid var(--border)',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  color: badge.color,
                                  fontWeight: 700,
                                  flexShrink: 0,
                                }}
                              >
                                {perso.name ? perso.name[0] : 'P'}
                              </div>
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <h3
                                  style={{
                                    margin: 0,
                                    fontSize: '0.92rem',
                                    color: 'var(--text-main)',
                                    fontWeight: 600,
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  {perso.name || `Personnage #${idx + 1}`}
                                </h3>
                                {subTitle && (
                                  <span
                                    style={{
                                      fontSize: '0.74rem',
                                      color: 'var(--text-dim)',
                                      fontFamily: 'var(--font-mono)',
                                    }}
                                  >
                                    {subTitle}
                                  </span>
                                )}
                              </div>
                            </div>
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                fontSize: '0.73rem',
                                fontFamily: 'var(--font-mono)',
                                borderTop: '1px solid rgba(255,255,255,0.05)',
                                paddingTop: '8px',
                                gap: '6px',
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                                <span
                                  style={{
                                    fontSize: '0.65rem',
                                    padding: '1px 7px',
                                    borderRadius: '999px',
                                    background: badge.bg,
                                    border: `1px solid ${badge.border}`,
                                    color: badge.color,
                                    fontWeight: 700,
                                  }}
                                >
                                  {badge.label}
                                </span>
                                {metatype && subTitle !== metatype && (
                                  <span
                                    style={{
                                      color: 'var(--text-dim)',
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      whiteSpace: 'nowrap',
                                    }}
                                  >
                                    {metatype}
                                  </span>
                                )}
                              </div>
                              <span style={{ color: 'var(--gold)', fontWeight: 700, flexShrink: 0 }}>
                                {metric}
                              </span>
                            </div>
                          </button>
                        </li>
                      );
                    };

                    const sysLower = String(signalSheet.system_preset || '').toLowerCase();
                    const labels = sysLower.includes('shadowrun')
                      ? {
                          pcTitle: 'Runners & Archétypes PJ',
                          pcBtn: 'Gérer / Nouveau Runner',
                          npcTitle: 'Figurants, PNJ & Contacts',
                          npcBtn: 'Gérer / Nouveau PNJ',
                          creatureTitle: 'Paracréatures & Esprits',
                          creatureBtn: 'Gérer / Nouvelle Créature',
                        }
                      : sysLower.includes('ars')
                        ? {
                            pcTitle: 'Mages & Compagnons',
                            pcBtn: 'Gérer / Nouveau Mage',
                            npcTitle: "Grogs & Habitants de l'Alliance",
                            npcBtn: 'Gérer / Nouveau Grog',
                            creatureTitle: 'Créatures & Royaumes Surnaturels',
                            creatureBtn: 'Gérer / Nouvelle Créature',
                          }
                        : sysLower.includes('d&d') || sysLower.includes('dnd')
                          ? {
                              pcTitle: 'Aventuriers (PJ)',
                              pcBtn: 'Gérer / Nouveau PJ',
                              npcTitle: 'PNJ & Alliés',
                              npcBtn: 'Gérer / Nouveau PNJ',
                              creatureTitle: 'Bestiaire & Monstres',
                              creatureBtn: 'Gérer / Nouveau Monstre',
                            }
                          : {
                              pcTitle: 'Personnages Joueurs',
                              pcBtn: 'Gérer / Nouveau PJ',
                              npcTitle: 'PNJ & Contacts',
                              npcBtn: 'Gérer / Nouveau PNJ',
                              creatureTitle: 'Créatures & Esprits',
                              creatureBtn: 'Gérer / Nouvelle Créature',
                            };

                    const sections: Array<{
                      id: string;
                      headingId: string;
                      title: string;
                      icon: React.ReactNode;
                      items: any[];
                      kind: 'pc' | 'npc' | 'creature';
                      buttonLabel: string;
                      targetStep: 'personae' | 'bestiary';
                      emptyText: string;
                    }> = [
                      {
                        id: 'studio-personae-section',
                        headingId: 'section-personae-heading',
                        title: `${labels.pcTitle} (${overviewPcs.length})`,
                        icon: <Users size={18} color="var(--gold)" aria-hidden="true" />,
                        items: overviewPcs,
                        kind: 'pc',
                        buttonLabel: labels.pcBtn,
                        targetStep: 'personae',
                        emptyText:
                          'Aucun personnage joueur instancié dans 03_personae/. Utilisez l’Intendant ou l’extracteur pour créer un protagoniste.',
                      },
                      {
                        id: 'studio-npcs-contacts-section',
                        headingId: 'section-npcs-contacts-heading',
                        title: `${labels.npcTitle} (${overviewNpcsContacts.length})`,
                        icon: <Users size={18} color="#7dd3fc" aria-hidden="true" />,
                        items: overviewNpcsContacts,
                        kind: 'npc',
                        buttonLabel: labels.npcBtn,
                        targetStep: 'bestiary',
                        emptyText:
                          'Aucun PNJ ou Contact enregistré. Extrayez vos figurants ou contacts depuis vos livres sources.',
                      },
                      {
                        id: 'studio-creatures-section',
                        headingId: 'section-creatures-heading',
                        title: `${labels.creatureTitle} (${overviewCreatures.length})`,
                        icon: <Skull size={18} color="#fca5a5" aria-hidden="true" />,
                        items: overviewCreatures,
                        kind: 'creature',
                        buttonLabel: labels.creatureBtn,
                        targetStep: 'bestiary',
                        emptyText:
                          'Aucune créature ou esprit dans le bestiaire. Importez des créatures depuis vos suppléments.',
                      },
                    ];

                    return sections.map((sec) => (
                      <section
                        key={sec.id}
                        id={sec.id}
                        aria-labelledby={sec.headingId}
                        style={{
                          borderRadius: '12px',
                          border: '1px solid var(--border)',
                          background: 'var(--surface-container-low)',
                          backdropFilter: 'blur(8px)',
                          padding: '22px 24px',
                          boxShadow: '0 8px 24px rgba(0, 0, 0, 0.4)',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            flexWrap: 'wrap',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '12px',
                            paddingBottom: '12px',
                            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            {sec.icon}
                            <h2
                              id={sec.headingId}
                              style={{
                                fontFamily: 'var(--font-title)',
                                fontSize: '1.15rem',
                                color: 'var(--text-main)',
                                margin: 0,
                              }}
                            >
                              {sec.title}
                            </h2>
                          </div>
                          <button
                            type="button"
                            onClick={() => setActiveStep(sec.targetStep)}
                            style={{
                              padding: '6px 14px',
                              borderRadius: '6px',
                              background: 'var(--surface-container-high)',
                              border: '1px solid var(--border)',
                              color: 'var(--gold)',
                              fontSize: '0.82rem',
                              fontWeight: 500,
                              display: 'flex',
                              alignItems: 'center',
                              gap: '6px',
                              cursor: 'pointer',
                            }}
                          >
                            <Plus size={14} color="var(--gold)" aria-hidden="true" />
                            <span>{sec.buttonLabel}</span>
                          </button>
                        </div>

                        {sec.items.length > 0 ? (
                          <ul
                            role="list"
                            style={{
                              listStyle: 'none',
                              margin: 0,
                              padding: '16px 0 0 0',
                              display: 'grid',
                              gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
                              gap: '14px',
                            }}
                          >
                            {sec.items.map((perso, idx) =>
                              renderOverviewCard(perso, idx, sec.kind)
                            )}
                          </ul>
                        ) : (
                          <div
                            style={{
                              marginTop: '16px',
                              padding: '16px',
                              textAlign: 'center',
                              color: 'var(--text-dim)',
                              background: 'var(--surface-container-lowest)',
                              borderRadius: '8px',
                              fontSize: '0.83rem',
                            }}
                          >
                            {sec.emptyText}
                          </div>
                        )}
                      </section>
                    ));
                  })()}

                  {/* SECTION 4 : TABLES VIRTUELLES */}
                  <section
                    aria-labelledby="section-vtt-heading"
                    style={{
                      borderRadius: '12px',
                      border: '1px solid var(--border)',
                      background: 'var(--surface-container-low)',
                      backdropFilter: 'blur(8px)',
                      padding: '22px 24px',
                      boxShadow: '0 8px 24px rgba(0, 0, 0, 0.4)'
                    }}
                  >
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px', paddingBottom: '12px', borderBottom: '1px solid rgba(255, 255, 255, 0.08)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <Swords size={18} color="var(--gold)" aria-hidden="true" />
                        <h2 id="section-vtt-heading" style={{ fontFamily: 'var(--font-title)', fontSize: '1.15rem', color: 'var(--text-main)', margin: 0 }}>
                          {t(uiLocale, 'sectionVirtualTables')}
                        </h2>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveStep('stage')}
                        style={{
                          padding: '6px 14px',
                          borderRadius: '6px',
                          background: 'var(--surface-container-high)',
                          border: '1px solid var(--border)',
                          color: 'var(--text-main)',
                          fontSize: '0.82rem',
                          fontWeight: 500,
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          cursor: 'pointer'
                        }}
                      >
                        <ArrowRight size={14} color="var(--gold)" aria-hidden="true" />
                        <span>Ouvrir la Table VTT</span>
                      </button>
                    </div>

                    <div style={{ paddingTop: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                      {stageLogs.length > 0 ? (
                        <div style={{
                          padding: '18px 20px',
                          borderRadius: '8px',
                          background: 'var(--surface-container-lowest)',
                          border: '1.5px solid rgba(245, 158, 11, 0.4)',
                          display: 'flex',
                          flexWrap: 'wrap',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '16px'
                        }}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                              <span aria-hidden="true" style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#10b981' }} />
                              <h3 style={{ margin: 0, fontSize: '0.98rem', color: 'var(--text-main)', fontWeight: 700 }}>
                                Table Principale : {signalSheet.name}
                              </h3>
                              <span style={{ fontSize: '0.68rem', fontFamily: 'var(--font-mono)', background: 'rgba(16, 185, 129, 0.15)', color: '#34d399', border: '1px solid rgba(16, 185, 129, 0.3)', padding: '2px 7px', borderRadius: '4px' }}>
                                Active
                              </span>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '10px', fontSize: '0.78rem', color: 'var(--text-dim)', fontFamily: 'var(--font-mono)' }}>
                              <span>{personae.length} personnage(s)</span>
                              <span aria-hidden="true">•</span>
                              <span>{stageLogs.length} événement(s) en journal</span>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => setActiveStep('stage')}
                            style={{
                              padding: '10px 18px',
                              borderRadius: '8px',
                              background: 'linear-gradient(135deg, var(--gold) 0%, #b45309 100%)',
                              color: '#0B0C10',
                              border: 'none',
                              fontWeight: 700,
                              fontSize: '0.84rem',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '8px',
                              cursor: 'pointer'
                            }}
                          >
                            <Swords size={15} aria-hidden="true" />
                            <span>Rejoindre la Session</span>
                          </button>
                        </div>
                      ) : (
                        <div style={{
                          padding: '18px 20px',
                          borderRadius: '8px',
                          background: 'var(--surface-container-lowest)',
                          border: '1px dashed var(--border)',
                          display: 'flex',
                          flexWrap: 'wrap',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '12px',
                        }}>
                          <span style={{ fontSize: '0.84rem', color: 'var(--text-dim)' }}>
                            Aucune session de Table Virtuelle active pour le moment.
                          </span>
                          <button
                            type="button"
                            onClick={() => setActiveStep('stage')}
                            style={{
                              padding: '8px 14px',
                              borderRadius: '7px',
                              background: 'var(--surface-container-high)',
                              border: '1px solid var(--border-gold)',
                              color: 'var(--gold)',
                              fontWeight: 600,
                              fontSize: '0.8rem',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '6px',
                              cursor: 'pointer',
                            }}
                          >
                            <Swords size={14} aria-hidden="true" />
                            <span>Démarrer une session</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </section>

                </div>
              )}


              {/* ÉTAPE 2 : SOURCES DOCUMENTAIRES (INVENTAIRE RÉEL DU BAC À SABLE) */}
              {activeStep === 'sources' && (
                <div style={{ width: '100%', maxWidth: '100%', margin: 0, display: 'flex', flexDirection: 'column', gap: '24px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={{ color: 'var(--gold)', fontSize: '0.85rem', fontWeight: 600 }}>ÉTAPE 2</div>
                      <h2 style={{ fontFamily: 'var(--font-title)', fontSize: '1.8rem', color: 'var(--text-main)' }}>
                        Sources Documentaires
                      </h2>
                    </div>

                    <div style={{ display: 'flex', gap: '8px' }}>
                      <input
                        type="file"
                        ref={fileInputRef}
                        onChange={handleFileInputChange}
                        disabled={isUploadingSource}
                        multiple
                        accept=".md,.txt,.json,.yaml,.yml,.pdf"
                        style={{ display: 'none' }}
                      />

                      <button
                        type="button"
                        disabled={isUploadingSource || isReindexing || !selectedTheater}
                        onClick={async () => {
                          if (!selectedTheater || isReindexing) return;
                          setIsReindexing(true);
                          setSourceUploadFeedback(null);
                          try {
                            const res = await fetch(`/api/theaters/${encodeURIComponent(selectedTheater)}/reindex`, {
                              method: 'POST',
                            });
                            if (res.ok) {
                              const data: {
                                sources_reindexed: number;
                                wiki_notes_reindexed: number;
                                chunks_indexed: number;
                                embeddings_computed: number;
                                embeddings_online: boolean;
                              } = await res.json();
                              await loadTheaterAll(selectedTheater);
                              setSourceUploadFeedback(
                                `Index reconstruit : ${data.sources_reindexed} source(s), ${data.wiki_notes_reindexed} note(s), ${data.chunks_indexed} chunk(s), ${data.embeddings_computed} embedding(s)${data.embeddings_online ? '' : ' (serveur embeddings :8081 hors-ligne — BM25 actif)'}.`
                              );
                            } else {
                              setSourceUploadFeedback(`Erreur lors de la réindexation : HTTP ${res.status}`);
                            }
                          } catch {
                            setSourceUploadFeedback('Erreur réseau lors de la réindexation du corpus.');
                          } finally {
                            setIsReindexing(false);
                          }
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          padding: '8px 16px',
                          borderRadius: '8px',
                          background: 'var(--surface-elevated)',
                          border: '1px solid var(--border)',
                          color: 'var(--text-main)',
                          fontSize: '0.85rem',
                          opacity: isUploadingSource || isReindexing ? 0.5 : 1,
                          cursor: isUploadingSource || isReindexing ? 'not-allowed' : 'pointer'
                        }}
                        title="Reconstruire proprement Tantivy et vectors.sqlite depuis les sources et notes"
                      >
                        <RotateCcw size={14} aria-hidden="true" />
                        <span>{isReindexing ? 'Réindexation...' : 'Réindexer le corpus'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Message de notification d'upload */}
                  {importToast && (
                    <div
                      role="status"
                      style={{
                        padding: '12px 16px',
                        borderRadius: '10px',
                        background: 'rgba(16, 185, 129, 0.12)',
                        border: '1px solid rgba(16, 185, 129, 0.38)',
                        color: '#6ee7b7',
                        fontSize: '0.86rem',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                        <CheckCircle2 size={17} aria-hidden="true" />
                        <span>
                          <strong>{importToast.fileName}</strong> importé —{' '}
                          {importToast.sections > 0
                            ? `${importToast.sections.toLocaleString('fr-FR')} sections prêtes pour l'Archiviste`
                            : "document prêt pour l'Archiviste"}
                          {' • '}
                          <span style={{ fontFamily: 'var(--font-mono)', opacity: 0.9 }}>
                            {importToast.elapsedSec} s
                          </span>
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setImportToast(null)}
                        aria-label="Fermer la notification"
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: '#6ee7b7',
                          cursor: 'pointer',
                          padding: '2px 6px',
                          borderRadius: '4px'
                        }}
                      >
                        <X size={15} aria-hidden="true" />
                      </button>
                    </div>
                  )}

                  {sourceUploadFeedback && (
                    <div
                      role="status"
                      style={{
                        padding: '12px 16px',
                        borderRadius: '8px',
                        background: 'var(--gold-surface)',
                        border: '1px solid var(--border-gold)',
                        color: 'var(--gold)',
                        fontSize: '0.85rem',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px'
                      }}
                    >
                      <CheckCircle2 size={16} aria-hidden="true" />
                      <span>{sourceUploadFeedback}</span>
                    </div>
                  )}

                  {/* Zone principale moderne Drag & Drop et Sélection Disque */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (!isUploadingSource) setIsDraggingSource(true);
                    }}
                    onDragLeave={() => setIsDraggingSource(false)}
                    onDrop={handleDropFiles}
                    onClick={() => { if (!isUploadingSource) fileInputRef.current?.click(); }}
                    style={{
                      border: isUploadingSource
                        ? '1px solid var(--border-gold)'
                        : isDraggingSource
                          ? '2px dashed var(--gold)'
                          : '2px dashed var(--border-gold)',
                      background: isUploadingSource
                        ? 'linear-gradient(135deg, rgba(24, 28, 34, 0.95), rgba(16, 20, 26, 0.98))'
                        : isDraggingSource
                          ? 'rgba(212, 175, 55, 0.08)'
                          : 'var(--surface)',
                      borderRadius: '14px',
                      padding: isUploadingSource ? '22px 24px' : '36px 24px',
                      textAlign: isUploadingSource ? 'left' : 'center',
                      cursor: isUploadingSource ? 'default' : 'pointer',
                      transition: 'all 0.2s ease',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: isUploadingSource ? 'stretch' : 'center',
                      gap: '14px'
                    }}
                  >
                    {isUploadingSource ? (() => {
                      const phase = uploadProgress?.phase || 'reading';
                      const srvStage = serverImportStatus?.stage || 'extracting';
                      let activeStep = 0;
                      if (phase === 'indexing') {
                        activeStep = srvStage === 'indexing' ? 2 : 1;
                      }

                      const upPct = uploadProgress?.percent ?? null;
                      const pageCur = serverImportStatus?.page_current || 0;
                      const pageTot = serverImportStatus?.page_total || 0;

                      let globalPct = 8;
                      if (phase === 'uploading') {
                        globalPct = 10 + Math.round(((upPct ?? 30) / 100) * 20);
                      } else if (phase === 'indexing') {
                        if (srvStage === 'indexing') {
                          globalPct = serverImportStatus?.detail?.includes('Mise en mémoire de') ? 92 : 82;
                        } else if (pageTot > 0) {
                          globalPct = 30 + Math.round((Math.min(pageCur, pageTot) / pageTot) * 42);
                        } else {
                          globalPct = 48;
                        }
                      }

                      const stepsList = [
                        {
                          title: 'Lecture',
                          sub:
                            activeStep === 0
                              ? phase === 'uploading' && upPct !== null
                                ? `Envoi ${upPct}%`
                                : 'Préparation…'
                              : 'Terminé',
                        },
                        {
                          title: 'Analyse du texte',
                          sub:
                            activeStep === 1
                              ? pageTot > 0
                                ? `Page ${pageCur} / ${pageTot}`
                                : 'Extraction…'
                              : activeStep > 1
                                ? 'Terminé'
                                : 'En attente',
                        },
                        {
                          title: 'Mise en mémoire',
                          sub:
                            activeStep === 2
                              ? 'Indexation…'
                              : activeStep > 2
                                ? 'Terminé'
                                : 'En attente',
                        },
                        {
                          title: 'Prêt',
                          sub: activeStep >= 3 ? 'Disponible' : 'En attente',
                        },
                      ];

                      const liveMessage =
                        activeStep === 0
                          ? phase === 'uploading'
                            ? `Transfert du fichier vers le serveur (${upPct ?? 0}%)…`
                            : 'Lecture locale et préparation du fichier…'
                          : activeStep === 1
                            ? pageTot > 0
                              ? `Analyse et reconnaissance des pages en cours (${pageCur} / ${pageTot})…`
                              : serverImportStatus?.detail || 'Extraction du contenu du document…'
                            : serverImportStatus?.detail || "Mise en mémoire pour l'Archiviste…";

                      return (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          style={{
                            width: '100%',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '16px',
                          }}
                        >
                          {/* En-tête document + pourcentage + annuler */}
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: 1 }}>
                              <div
                                style={{
                                  width: '40px',
                                  height: '40px',
                                  borderRadius: '10px',
                                  background: 'rgba(59, 130, 246, 0.14)',
                                  border: '1px solid rgba(59, 130, 246, 0.35)',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  color: 'var(--cobalt-light)',
                                  flexShrink: 0,
                                }}
                              >
                                <FileText size={20} aria-hidden="true" />
                              </div>
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                  <span style={{ fontSize: '0.78rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--gold)' }}>
                                    Importation en cours
                                  </span>
                                  {uploadProgress && uploadProgress.total > 1 && (
                                    <span style={{ fontSize: '0.75rem', fontFamily: 'var(--font-mono)', color: 'var(--text-dim)' }}>
                                      Fichier {uploadProgress.current} / {uploadProgress.total}
                                    </span>
                                  )}
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '2px', flexWrap: 'wrap' }}>
                                  <strong style={{ fontSize: '0.96rem', color: 'var(--text-main)', wordBreak: 'break-word' }}>
                                    {uploadProgress?.currentFileName || 'Document'}
                                  </strong>
                                  {typeof uploadProgress?.fileSizeBytes === 'number' && (
                                    <span style={{ fontSize: '0.76rem', fontFamily: 'var(--font-mono)', color: 'var(--text-dim)' }}>
                                      • {formatFileSize(uploadProgress.fileSizeBytes)}
                                    </span>
                                  )}
                                  <span style={{ fontSize: '0.76rem', fontFamily: 'var(--font-mono)', color: 'var(--text-dim)' }}>
                                    • {uploadElapsedSec}s
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexShrink: 0 }}>
                              <span
                                style={{
                                  fontSize: '1.15rem',
                                  fontWeight: 800,
                                  fontFamily: 'var(--font-mono)',
                                  fontVariantNumeric: 'tabular-nums',
                                  color: 'var(--gold-bright)',
                                }}
                              >
                                {globalPct}%
                              </span>
                              <button
                                type="button"
                                onClick={handleCancelUpload}
                                style={{
                                  padding: '6px 12px',
                                  borderRadius: '7px',
                                  background: 'rgba(255, 255, 255, 0.04)',
                                  border: '1px solid rgba(255, 255, 255, 0.14)',
                                  color: 'var(--text-muted)',
                                  fontSize: '0.78rem',
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                }}
                              >
                                <X size={13} aria-hidden="true" />
                                <span>Annuler</span>
                              </button>
                            </div>
                          </div>

                          {/* Barre de progression animée cobalt -> or */}
                          <div
                            role="progressbar"
                            aria-valuenow={globalPct}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-label="Progression de l'importation du document"
                            style={{
                              width: '100%',
                              height: '8px',
                              borderRadius: '999px',
                              background: 'rgba(255, 255, 255, 0.08)',
                              overflow: 'hidden',
                            }}
                          >
                            <div
                              className="dramatis-bar-shimmer"
                              style={{
                                width: `${globalPct}%`,
                                height: '100%',
                                borderRadius: '999px',
                                background: 'linear-gradient(90deg, var(--cobalt-500), var(--gold))',
                                transition: 'width 0.35s ease',
                              }}
                            />
                          </div>

                          {/* Frise horizontale à 4 étapes épurées */}
                          <div style={{ position: 'relative', paddingTop: '2px' }}>
                            <div
                              aria-hidden="true"
                              style={{
                                position: 'absolute',
                                top: '14px',
                                left: '12.5%',
                                right: '12.5%',
                                height: '2px',
                                background: 'rgba(255, 255, 255, 0.08)',
                                zIndex: 0,
                              }}
                            >
                              <div
                                style={{
                                  width: `${Math.min(100, Math.round((activeStep / 3) * 100))}%`,
                                  height: '100%',
                                  background: 'linear-gradient(90deg, #10b981, var(--gold))',
                                  transition: 'width 0.35s ease',
                                }}
                              />
                            </div>

                            <div
                              style={{
                                display: 'grid',
                                gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                                gap: '10px',
                                position: 'relative',
                                zIndex: 1,
                              }}
                            >
                              {stepsList.map((st, sIdx) => {
                                const isDone = sIdx < activeStep;
                                const isCur = sIdx === activeStep;
                                return (
                                  <div
                                    key={st.title}
                                    style={{
                                      display: 'flex',
                                      flexDirection: 'column',
                                      alignItems: 'center',
                                      textAlign: 'center',
                                      gap: '6px',
                                    }}
                                  >
                                    <div
                                      style={{
                                        width: '26px',
                                        height: '26px',
                                        borderRadius: '50%',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        fontSize: '0.75rem',
                                        fontWeight: 700,
                                        background: isDone
                                          ? '#10b981'
                                          : isCur
                                            ? 'var(--gold)'
                                            : '#181c22',
                                        color: isDone || isCur ? '#0b0c10' : 'var(--text-dim)',
                                        border: isDone
                                          ? '1px solid #34d399'
                                          : isCur
                                            ? '2px solid var(--gold-bright)'
                                            : '1px solid rgba(255, 255, 255, 0.16)',
                                        boxShadow: isCur ? '0 0 12px rgba(245, 158, 11, 0.45)' : 'none',
                                        transition: 'all 0.25s ease',
                                      }}
                                    >
                                      {isDone ? <Check size={14} strokeWidth={3} aria-hidden="true" /> : sIdx + 1}
                                    </div>
                                    <div style={{ fontSize: '0.8rem', fontWeight: isCur || isDone ? 700 : 500, color: isDone ? '#6ee7b7' : isCur ? 'var(--text-main)' : 'var(--text-dim)' }}>
                                      {st.title}
                                    </div>
                                    <div style={{ fontSize: '0.72rem', fontFamily: 'var(--font-mono)', color: isCur ? 'var(--gold-bright)' : 'var(--text-dim)' }}>
                                      {st.sub}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>

                          {/* Ligne d'activité vivante */}
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              padding: '8px 12px',
                              borderRadius: '8px',
                              background: 'rgba(255, 255, 255, 0.03)',
                              border: '1px solid rgba(255, 255, 255, 0.06)',
                              fontSize: '0.8rem',
                              color: 'var(--text-muted)',
                            }}
                          >
                            <span
                              className="dramatis-pulse-dot"
                              aria-hidden="true"
                              style={{
                                width: '8px',
                                height: '8px',
                                borderRadius: '50%',
                                background: 'var(--gold)',
                                flexShrink: 0,
                              }}
                            />
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {liveMessage}
                            </span>
                          </div>
                        </div>
                      );
                    })() : (
                      <>
                        <div style={{
                          width: '54px',
                          height: '54px',
                          borderRadius: '50%',
                          background: 'var(--gold-surface)',
                          border: '1px solid var(--border-gold)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: 'var(--gold)'
                        }}>
                          <Upload size={24} aria-hidden="true" />
                        </div>

                        <div>
                          <div style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-main)' }}>
                            Glissez-déposez vos fichiers ici, ou cliquez pour parcourir votre disque
                          </div>
                          <div style={{ fontSize: '0.82rem', color: 'var(--text-dim)', marginTop: '4px' }}>
                            Formats supportés : <strong>.md, .txt, .json, .yaml, .pdf</strong> (règles officielles, manuels, contextes)
                          </div>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Formulaire d'ajout de source */}
                  {isAddingSource && (
                    <form
                      onSubmit={handleSaveDirectSource}
                      style={{
                        background: 'var(--surface)',
                        border: '1px solid var(--border-gold)',
                        borderRadius: '12px',
                        padding: '20px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '12px'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--gold)' }}>
                          Ajouter une Source Documentaire Canonique
                        </span>
                        <button type="button" onClick={() => setIsAddingSource(false)} style={{ color: 'var(--text-dim)' }}>✕</button>
                      </div>

                      <input
                        type="text"
                        placeholder="Nom du document (ex: Manuel_des_Règles.md)"
                        value={newSourceFileName}
                        onChange={(e) => setNewSourceFileName(e.target.value)}
                        style={{ background: 'var(--surface-elevated)', border: '1px solid var(--border)', borderRadius: '6px', padding: '8px 12px', fontSize: '0.85rem' }}
                      />

                      <textarea
                        rows={6}
                        placeholder="Collez ici le texte intégral de votre source, règle officielle ou extrait..."
                        value={newSourceContent}
                        onChange={(e) => setNewSourceContent(e.target.value)}
                        style={{ background: 'var(--surface-elevated)', border: '1px solid var(--border)', borderRadius: '6px', padding: '8px 12px', fontSize: '0.85rem', fontFamily: 'var(--font-mono)' }}
                      />

                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                        <button
                          type="submit"
                          style={{ background: 'var(--gold)', color: '#0B0C10', fontWeight: 700, padding: '8px 18px', borderRadius: '6px', fontSize: '0.85rem' }}
                        >
                          Enregistrer & Indexer
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Barre de filtre, tri et statistiques des sources */}
                  <div style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '12px',
                    marginTop: '8px',
                    paddingBottom: '4px'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--gold-dim)' }}>
                        Sources ({sortedAndFilteredSources.length} / {sourcesList.length})
                      </span>

                      {/* Filtres par type */}
                      <div style={{ display: 'flex', gap: '4px', marginLeft: '8px' }}>
                        {['all', 'md', 'pdf', 'json', 'yaml'].map((type) => (
                          <button
                            key={type}
                            onClick={() => setSourceTypeFilter(type)}
                            style={{
                              fontSize: '0.72rem',
                              padding: '3px 8px',
                              borderRadius: '4px',
                              background: sourceTypeFilter === type ? 'var(--gold)' : 'var(--surface-elevated)',
                              color: sourceTypeFilter === type ? '#0B0C10' : 'var(--text-dim)',
                              border: '1px solid',
                              borderColor: sourceTypeFilter === type ? 'var(--gold)' : 'var(--border)',
                              fontWeight: sourceTypeFilter === type ? 700 : 500,
                              textTransform: 'uppercase'
                            }}
                          >
                            {type === 'all' ? 'Tous' : type}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Sélecteur d'ordonnancement */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <ArrowUpDown size={14} color="var(--gold-dim)" />
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>Trier par :</span>
                      <select
                        value={sourceSortOrder}
                        onChange={(e: any) => {
                          const nextSort = e.target.value;
                          setSourceSortOrder(nextSort);
                          try {
                            if (selectedTheater) {
                              window.localStorage.setItem(`dramatis_source_sort_${selectedTheater}`, nextSort);
                            }
                          } catch {}
                        }}
                        style={{
                          background: 'var(--surface-elevated)',
                          border: '1px solid var(--border)',
                          borderRadius: '6px',
                          color: 'var(--text-main)',
                          fontSize: '0.78rem',
                          padding: '4px 8px'
                        }}
                      >
                        <option value="custom">Personnalisé (manuel ↑↓)</option>
                        <option value="name-asc">Nom (A → Z)</option>
                        <option value="name-desc">Nom (Z → A)</option>
                        <option value="type-asc">Type de document</option>
                        <option value="size-desc">Taille (décroissante)</option>
                        <option value="size-asc">Taille (croissante)</option>
                      </select>
                    </div>
                  </div>

                  {/* Barre de filtrage sémantique multi-tags + gestionnaire */}
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '10px',
                    padding: '10px 14px',
                    borderRadius: '10px',
                    background: 'var(--surface-container-lowest)',
                    border: '1px solid var(--border-subtle)'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                      <span style={{ fontSize: '0.76rem', fontWeight: 600, color: 'var(--text-dim)', display: 'inline-flex', alignItems: 'center', gap: '5px', marginRight: '4px' }}>
                        <Tag size={13} color="var(--cobalt-light)" />
                        <span>{t(uiLocale, 'tagFilterLabel')}</span>
                      </span>

                      <button
                        onClick={() => setSourceTagFilter('all')}
                        style={{
                          fontSize: '0.74rem',
                          padding: '4px 10px',
                          borderRadius: '9999px',
                          background: sourceTagFilter === 'all' ? 'rgba(59, 130, 246, 0.22)' : 'transparent',
                          border: sourceTagFilter === 'all' ? '1px solid rgba(59, 130, 246, 0.5)' : '1px solid var(--border)',
                          color: sourceTagFilter === 'all' ? 'var(--cobalt-light)' : 'var(--text-muted)',
                          fontWeight: sourceTagFilter === 'all' ? 700 : 500,
                          cursor: 'pointer'
                        }}
                      >
                        {t(uiLocale, 'allTags')}
                      </button>

                      {sourceTagDefinitions.map((def) => {
                        const count = sourcesList.filter((s) => (s.tags || []).includes(def.id)).length;
                        const active = sourceTagFilter === def.id;
                        const st = getTagStyle(def);
                        return (
                          <button
                            key={def.id}
                            onClick={() => setSourceTagFilter(active ? 'all' : def.id)}
                            style={{
                              fontSize: '0.74rem',
                              padding: '4px 10px',
                              borderRadius: '9999px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                              background: active ? st.bg : 'rgba(255, 255, 255, 0.02)',
                              border: `1px solid ${active ? st.border : 'var(--border-subtle)'}`,
                              color: active ? st.text : 'var(--text-muted)',
                              fontWeight: active ? 700 : 500,
                              cursor: 'pointer'
                            }}
                            title={`ID: ${def.id} • Workflows: ${def.target_workflows.join(', ')}`}
                          >
                            <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: st.dot }} />
                            <span>{getTagLabel(def, def.id, uiLocale)}</span>
                            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.68rem', opacity: 0.85 }}>{count}</span>
                          </button>
                        );
                      })}
                    </div>

                    <button
                      onClick={() => {
                        setTagManagerError(null);
                        setIsTagManagerOpen(true);
                      }}
                      style={{
                        fontSize: '0.76rem',
                        padding: '5px 12px',
                        borderRadius: '6px',
                        background: 'var(--surface-container-high)',
                        border: '1px solid var(--border)',
                        color: 'var(--gold)',
                        fontWeight: 600,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        cursor: 'pointer',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      <Settings size={13} />
                      <span>{t(uiLocale, 'manageTags')}</span>
                    </button>
                  </div>

                  {/* Liste des sources ou invitation */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {sortedAndFilteredSources.length > 0 ? (
                      sortedAndFilteredSources.map((src, idx) => {
                        const badge = getSourceTypeBadge(src.file_type);
                        const isPickerOpen = editingTagsFileName === src.file_name;
                        const fileTags = src.tags || [];
                        const isDragging = draggedSourceName === src.file_name;
                        const isDragOver = dragOverSourceName === src.file_name && !isDragging;
                        return (
                          <div
                            key={src.file_name}
                            draggable
                            onDragStart={(e) => {
                              setDraggedSourceName(src.file_name);
                              e.dataTransfer.effectAllowed = 'move';
                              e.dataTransfer.setData('text/plain', src.file_name);
                            }}
                            onDragOver={(e) => {
                              e.preventDefault();
                              e.dataTransfer.dropEffect = 'move';
                              if (draggedSourceName && draggedSourceName !== src.file_name) {
                                setDragOverSourceName(src.file_name);
                              }
                            }}
                            onDragLeave={() => {
                              if (dragOverSourceName === src.file_name) {
                                setDragOverSourceName(null);
                              }
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              const from = draggedSourceName || e.dataTransfer.getData('text/plain');
                              if (from && from !== src.file_name) {
                                handleReorderSourceDrop(from, src.file_name);
                              }
                              setDraggedSourceName(null);
                              setDragOverSourceName(null);
                            }}
                            onDragEnd={() => {
                              setDraggedSourceName(null);
                              setDragOverSourceName(null);
                            }}
                            style={{
                              background: isDragOver ? 'rgba(212, 175, 55, 0.08)' : 'var(--surface)',
                              border: `1px solid ${isDragOver ? 'var(--gold)' : 'var(--border)'}`,
                              boxShadow: isDragOver ? '0 0 0 1px var(--gold)' : 'none',
                              opacity: isDragging ? 0.45 : 1,
                              cursor: 'grab',
                              borderRadius: '10px',
                              padding: '12px 16px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '12px',
                              position: 'relative',
                              transition: 'border-color 0.15s ease, background 0.15s ease, opacity 0.15s ease'
                            }}
                          >
                            {/* Infos document + pastilles sémantiques multi-tags */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: 1 }}>
                              <SourceCoverThumb
                                src={src}
                                width={40}
                                height={54}
                                fallback={
                                  <div style={{
                                    width: '40px',
                                    height: '54px',
                                    borderRadius: '8px',
                                    background: badge.bg,
                                    border: `1px solid ${badge.border}`,
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    flexShrink: 0
                                  }}>
                                    {badge.icon}
                                  </div>
                                }
                              />

                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div
                                  onClick={() => handleViewSource(src.file_name)}
                                  style={{
                                    fontWeight: 600,
                                    fontSize: '0.94rem',
                                    color: 'var(--text-main)',
                                    cursor: 'pointer',
                                    textDecoration: 'none',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap'
                                  }}
                                  title="Cliquer pour consulter le document"
                                >
                                  {src.file_name}
                                </div>
                                <div style={{ fontSize: '0.76rem', color: 'var(--text-dim)', fontFamily: 'var(--font-mono)', display: 'flex', gap: '8px', marginTop: '4px', alignItems: 'center', flexWrap: 'wrap' }}>
                                  <span>{(src.file_type || 'raw').toUpperCase()}</span>
                                  <span>•</span>
                                  <span>{formatFileSize(src.size_bytes)}</span>
                                  {typeof src.page_count === 'number' && src.page_count > 0 && (
                                    <>
                                      <span>•</span>
                                      <span>{src.page_count} pages</span>
                                    </>
                                  )}
                                  {src.document_type && (
                                    <span
                                      style={{
                                        fontFamily: 'var(--font-ui)',
                                        fontSize: '0.71rem',
                                        fontWeight: 600,
                                        padding: '2px 8px',
                                        borderRadius: '9999px',
                                        background: 'rgba(99, 102, 241, 0.14)',
                                        border: '1px solid rgba(129, 140, 248, 0.35)',
                                        color: '#c7d2fe',
                                      }}
                                    >
                                      {src.document_type}
                                    </span>
                                  )}
                                  {src.ocr_processed && (
                                    <span
                                      title="Texte extrait par reconnaissance optique (OCR)"
                                      style={{
                                        fontFamily: 'var(--font-ui)',
                                        fontSize: '0.71rem',
                                        fontWeight: 600,
                                        padding: '2px 7px',
                                        borderRadius: '9999px',
                                        background: 'rgba(245, 158, 11, 0.14)',
                                        border: '1px solid rgba(251, 191, 36, 0.38)',
                                        color: '#fcd34d',
                                      }}
                                    >
                                      OCR
                                    </span>
                                  )}
                                  <span>•</span>
                                  {fileTags.map((tid) => {
                                    const def = sourceTagDefinitions.find((d) => d.id === tid);
                                    const st = getTagStyle(def);
                                    return (
                                      <span
                                        key={tid}
                                        style={{
                                          fontFamily: 'var(--font-ui)',
                                          fontSize: '0.72rem',
                                          fontWeight: 600,
                                          padding: '2px 8px',
                                          borderRadius: '9999px',
                                          background: st.bg,
                                          border: `1px solid ${st.border}`,
                                          color: st.text,
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '5px'
                                        }}
                                        title={`ID: ${tid}`}
                                      >
                                        <span style={{ width: '5px', height: '5px', borderRadius: '50%', background: st.dot }} />
                                        <span>{getTagLabel(def, tid, uiLocale)}</span>
                                      </span>
                                    );
                                  })}

                                  <div style={{ position: 'relative' }}>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setEditingTagsFileName(isPickerOpen ? null : src.file_name)
                                      }
                                      style={{
                                        fontFamily: 'var(--font-ui)',
                                        fontSize: '0.71rem',
                                        padding: '2px 8px',
                                        borderRadius: '9999px',
                                        background: isPickerOpen ? 'rgba(59, 130, 246, 0.2)' : 'rgba(255, 255, 255, 0.04)',
                                        border: '1px dashed var(--border)',
                                        color: isPickerOpen ? 'var(--cobalt-light)' : 'var(--text-dim)',
                                        cursor: 'pointer'
                                      }}
                                      title={t(uiLocale, 'selectDocTags')}
                                    >
                                      {t(uiLocale, 'addTagShort')}
                                    </button>

                                    {isPickerOpen && (
                                      <div
                                        style={{
                                          position: 'absolute',
                                          top: 'calc(100% + 6px)',
                                          left: 0,
                                          zIndex: 60,
                                          minWidth: '240px',
                                          background: 'var(--surface-container)',
                                          border: '1px solid rgba(59, 130, 246, 0.45)',
                                          borderRadius: '10px',
                                          padding: '10px',
                                          boxShadow: '0 16px 36px rgba(0, 0, 0, 0.85)',
                                          display: 'flex',
                                          flexDirection: 'column',
                                          gap: '5px',
                                          fontFamily: 'var(--font-ui)'
                                        }}
                                      >
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: '4px', borderBottom: '1px solid var(--border-subtle)' }}>
                                          <span style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-main)' }}>
                                            {t(uiLocale, 'selectDocTags')}
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() => setEditingTagsFileName(null)}
                                            style={{ color: 'var(--text-dim)', fontSize: '0.76rem', padding: '0 4px' }}
                                          >
                                            ✕
                                          </button>
                                        </div>
                                        {sourceTagDefinitions.map((def) => {
                                          const checked = fileTags.includes(def.id);
                                          const st = getTagStyle(def);
                                          return (
                                            <label
                                              key={def.id}
                                              style={{
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'space-between',
                                                gap: '8px',
                                                padding: '5px 8px',
                                                borderRadius: '6px',
                                                background: checked ? st.bg : 'transparent',
                                                cursor: 'pointer',
                                                fontSize: '0.78rem',
                                                color: checked ? st.text : 'var(--text-muted)'
                                              }}
                                            >
                                              <span style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                                                <input
                                                  type="checkbox"
                                                  checked={checked}
                                                  onChange={() => handleToggleSourceTag(src.file_name, def.id)}
                                                />
                                                <span>{getTagLabel(def, def.id, uiLocale)}</span>
                                              </span>
                                              <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.66rem', opacity: 0.7 }}>
                                                {def.id}
                                              </span>
                                            </label>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </div>

                            {/* Actions & Badge distinctif */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                              {/* Flèches pour remonter ou descendre le pill */}
                              <div style={{ display: 'flex', alignItems: 'center', gap: '2px', background: 'var(--surface-elevated)', borderRadius: '6px', border: '1px solid var(--border)', padding: '2px' }}>
                                <button
                                  onClick={() => handleMoveSource(src.file_name, 'up')}
                                  disabled={idx === 0}
                                  style={{
                                    color: idx === 0 ? 'var(--text-muted)' : 'var(--text-main)',
                                    padding: '3px 4px',
                                    borderRadius: '4px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    cursor: idx === 0 ? 'not-allowed' : 'pointer',
                                    opacity: idx === 0 ? 0.35 : 1
                                  }}
                                  title="Monter le document"
                                >
                                  <ChevronUp size={14} />
                                </button>
                                <button
                                  onClick={() => handleMoveSource(src.file_name, 'down')}
                                  disabled={idx === sortedAndFilteredSources.length - 1}
                                  style={{
                                    color: idx === sortedAndFilteredSources.length - 1 ? 'var(--text-muted)' : 'var(--text-main)',
                                    padding: '3px 4px',
                                    borderRadius: '4px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    cursor: idx === sortedAndFilteredSources.length - 1 ? 'not-allowed' : 'pointer',
                                    opacity: idx === sortedAndFilteredSources.length - 1 ? 0.35 : 1
                                  }}
                                  title="Descendre le document"
                                >
                                  <ChevronDown size={14} />
                                </button>
                              </div>

                              <span style={{
                                fontSize: '0.7rem',
                                fontWeight: 700,
                                padding: '3px 8px',
                                borderRadius: '4px',
                                background: badge.bg,
                                color: badge.color,
                                border: `1px solid ${badge.border}`,
                                letterSpacing: '0.5px'
                              }}>
                                {badge.label}
                              </span>

                              <button
                                onClick={() => handleViewSource(src.file_name)}
                                style={{
                                  fontSize: '0.75rem',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  padding: '5px 10px',
                                  borderRadius: '6px',
                                  background: 'var(--gold-surface)',
                                  border: '1px solid var(--border-gold)',
                                  color: 'var(--gold)',
                                  fontWeight: 600
                                }}
                                title="Consulter le document source"
                              >
                                <Eye size={13} />
                                <span>Consulter</span>
                              </button>

                              <button
                                onClick={async () => {
                                  if (!confirm(`Supprimer la source "${src.file_name}" du bac à sable ?`)) return;
                                  const res = await fetch(`/api/theaters/${selectedTheater}/sources/${encodeURIComponent(src.file_name)}`, { method: 'DELETE' });
                                  if (res.ok) loadTheaterAll(selectedTheater);
                                }}
                                style={{
                                  padding: '5px 7px',
                                  borderRadius: '6px',
                                  background: 'rgba(255, 255, 255, 0.03)',
                                  border: '1px solid var(--border-subtle)',
                                  color: 'var(--text-dim)',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center'
                                }}
                                title="Supprimer ce document source"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      <div style={{
                        padding: '48px 24px',
                        textAlign: 'center',
                        background: 'var(--surface)',
                        border: '1px dashed var(--border-gold)',
                        borderRadius: '12px',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: '12px'
                      }}>
                        <FileText size={32} color="var(--gold-dim)" />
                        <div style={{ color: 'var(--text-main)', fontWeight: 600 }}>
                          Aucune source canonique n'est encore présente dans ce bac à sable.
                        </div>
                        <p style={{ color: 'var(--text-dim)', fontSize: '0.85rem', maxWidth: '420px', lineHeight: '1.5' }}>
                          L'Archiviste et les agents appliquent la règle stricte du bac à sable : ils n'inventent aucun contenu.
                          Ajoutez votre premier document pour que l'univers s'enrichisse.
                        </p>
                        <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
                          <button
                            onClick={() => fileInputRef.current?.click()}
                            style={{
                              background: 'var(--gold)',
                              color: '#0B0C10',
                              fontWeight: 700,
                              padding: '8px 18px',
                              borderRadius: '6px',
                              fontSize: '0.85rem',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '6px'
                            }}
                          >
                            <HardDrive size={15} />
                            <span>Sélectionner sur le disque</span>
                          </button>

                          <button
                            onClick={() => setIsAddingSource(true)}
                            style={{
                              background: 'var(--surface-elevated)',
                              border: '1px solid var(--border)',
                              color: 'var(--text-main)',
                              padding: '8px 14px',
                              borderRadius: '6px',
                              fontSize: '0.85rem'
                            }}
                          >
                            Saisir / Coller du texte
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                </div>
              )}

              {/* ÉTAPE 3 : ENCYCLOPÉDIE & NOTES (CODEX STRUCTURÉ PAR CATÉGORIES & SANS FRONTMATTER BRUT) */}
              {activeStep === 'wiki' && (
                <div style={{ width: '100%', maxWidth: '100%', margin: 0, display: 'flex', flexDirection: 'column', gap: '20px' }}>

                  {/* En-tête de l'Encyclopédie */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                    <div>
                      <div style={{ color: 'var(--gold)', fontSize: '0.8rem', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                        ÉTAPE 3 • CODEX & LORE CANONIQUE
                      </div>
                      <h2 style={{ fontFamily: 'var(--font-title)', fontSize: '1.9rem', color: 'var(--text-main)', marginTop: '2px' }}>
                        Encyclopédie & Notes de Campagne
                      </h2>
                    </div>

                    <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                      <div style={{ display: 'inline-flex', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--surface-container-low)', padding: '2px' }}>
                        <button
                          type="button"
                          onClick={() => setWikiViewMode('editor')}
                          style={{
                            padding: '6px 12px',
                            borderRadius: '6px',
                            border: 'none',
                            background: wikiViewMode === 'editor' ? 'var(--cobalt-core)' : 'transparent',
                            color: wikiViewMode === 'editor' ? '#fff' : 'var(--text-muted)',
                            fontSize: '0.8rem',
                            fontWeight: 600,
                            cursor: 'pointer'
                          }}
                        >
                          Éditeur &amp; Notes
                        </button>
                        <button
                          type="button"
                          onClick={() => setWikiViewMode('graph')}
                          style={{
                            padding: '6px 12px',
                            borderRadius: '6px',
                            border: 'none',
                            background: wikiViewMode === 'graph' ? 'var(--cobalt-core)' : 'transparent',
                            color: wikiViewMode === 'graph' ? '#fff' : 'var(--text-muted)',
                            fontSize: '0.8rem',
                            fontWeight: 600,
                            cursor: 'pointer'
                          }}
                        >
                          Vue Graphe
                        </button>
                      </div>

                      <button
                        onClick={() => {
                          setWikiViewMode('editor');
                          setIsCreatingWikiNote(!isCreatingWikiNote);
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '7px',
                          padding: '8px 16px',
                          borderRadius: '8px',
                          background: isCreatingWikiNote ? 'var(--gold-surface)' : 'var(--surface-elevated)',
                          border: '1px solid var(--border-gold)',
                          color: 'var(--gold)',
                          fontWeight: 600,
                          fontSize: '0.85rem'
                        }}
                      >
                        <Plus size={15} />
                        <span>{isCreatingWikiNote ? 'Fermer l’éditeur' : 'Nouvelle Fiche'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Vue Graphe Obsidian ou Éditeur & Notes */}
                  {wikiViewMode === 'graph' ? (
                    <WikiGraphView
                      notes={wikiNotes}
                      selectedNote={selectedWikiNote}
                      onSelectNote={(note) => {
                        setSelectedWikiNote(note);
                        setWikiViewMode('editor');
                      }}
                      onCreateMissing={(title) => {
                        setNewWikiTitle(title);
                        setIsCreatingWikiNote(true);
                        setWikiViewMode('editor');
                      }}
                    />
                  ) : (
                    <ObsidianWikiWorkspace
                      selectedTheater={selectedTheater}
                      theaterSystem={theaterDetails?.system_id || ''}
                      personaeList={personae}
                      onOpenSection={(section) => setActiveStep(section)}
                      wikiNotes={wikiNotes}
                      selectedWikiNote={selectedWikiNote}
                      onSelectWikiNote={setSelectedWikiNote}
                      onRefreshNotes={() => loadTheaterAll(selectedTheater)}
                      onNavigateToSource={handleNavigateToSource}
                      onOpenGraph={() => setWikiViewMode('graph')}
                      isCreatingWikiNote={isCreatingWikiNote}
                      setIsCreatingWikiNote={setIsCreatingWikiNote}
                      newWikiTitle={newWikiTitle}
                      setNewWikiTitle={setNewWikiTitle}
                      newWikiCategory={newWikiCategory}
                      setNewWikiCategory={setNewWikiCategory}
                      newWikiBody={newWikiBody}
                      setNewWikiBody={setNewWikiBody}
                      wikiSearchQuery={wikiSearchQuery}
                      setWikiSearchQuery={setWikiSearchQuery}
                      wikiSearchResults={wikiSearchResults}
                      setWikiSearchResults={setWikiSearchResults}
                      handleWikiSearch={handleWikiSearch}
                      ingestFeedback={ingestFeedback}
                      setIngestFeedback={setIngestFeedback}
                      categories={WIKI_CATEGORIES}
                      parseWikiMarkdown={parseWikiMarkdown}
                      getCategoryLabel={getCategoryLabel}
                      renderLoreMarkdown={renderArchivistMarkdown}
                    />
                  )}

                </div>
              )}

              {/* ÉTAPE 3B : PERSONNAGES JOUEURS */}
              {activeStep === 'personae' && (
                <PersonaeWorkspace
                  theaterId={selectedTheater}
                  theaterName={getDisplayName(selectedTheater)}
                  sources={sourcesList}
                  personae={pcPersonae}
                  mode="pc"
                  onPersonaeChanged={() => loadTheaterAll(selectedTheater)}
                />
              )}

              {/* ÉTAPE 3C : PNJ & CRÉATURES (STATBLOCKS) */}
              {activeStep === 'bestiary' && (
                <PersonaeWorkspace
                  theaterId={selectedTheater}
                  theaterName={getDisplayName(selectedTheater)}
                  sources={sourcesList}
                  personae={npcPersonae}
                  mode="npc"
                  onPersonaeChanged={() => loadTheaterAll(selectedTheater)}
                />
              )}

              {/* ÉTAPE 4 : TABLE DE JEU (LIVE AVEC LIENS SOURCES SUR TOUS LES VERDICTS ET CITATIONS) */}
              {activeStep === 'stage' && (
                <div style={{ width: '100%', maxWidth: '100%', margin: 0, display: 'flex', flexDirection: 'column', gap: '24px' }}>

                  <div style={{ textAlign: 'center' }}>
                    <div style={{ color: 'var(--amber)', fontSize: '0.85rem', fontWeight: 600 }}>ÉTAPE 4</div>
                    <h2 style={{ fontFamily: 'var(--font-title)', fontSize: '2rem', color: 'var(--text-main)' }}>
                      Table de Jeu (En Direct)
                    </h2>
                    <p style={{ fontFamily: 'var(--font-serif)', color: 'var(--text-muted)', fontStyle: 'italic', marginTop: '4px' }}>
                      Émettez des intentions narratives ou mécaniques : l'arbitre calcule les règles, la narration prend vie.
                    </p>
                  </div>

                  {/* Omni-Prompt Live */}
                  <form
                    onSubmit={handleOmniSubmit}
                    style={{
                      background: 'var(--surface-pill)',
                      border: '1px solid var(--border)',
                      borderRadius: '28px',
                      padding: '8px 16px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '12px',
                      boxShadow: '0 8px 24px rgba(0,0,0,0.4)'
                    }}
                  >
                    <input
                      type="text"
                      value={omniInput}
                      onChange={(e) => setOmniInput(e.target.value)}
                      placeholder="Émettre une intention ou action (ex: Lancer un sort, Tentative d'infiltration, Jet de dés)..."
                      style={{ flex: 1, background: 'transparent', border: 'none', color: 'var(--text-main)', fontSize: '0.95rem' }}
                    />

                    <select
                      value={activeAgentEngine}
                      onChange={(e) => setActiveAgentEngine(e.target.value as any)}
                      style={{
                        background: 'var(--surface-elevated)',
                        color: 'var(--amber)',
                        border: '1px solid var(--border)',
                        borderRadius: '9999px',
                        padding: '4px 10px',
                        fontSize: '0.75rem',
                        fontWeight: 600
                      }}
                    >
                      <option value="director">Metteur en Scène (MJ)</option>
                      <option value="arbiter">Arbitre des Règles (Machina)</option>
                      <option value="archivist">Recherche dans les Sources</option>
                    </select>

                    <button
                      type="submit"
                      style={{
                        width: '34px',
                        height: '34px',
                        borderRadius: '50%',
                        background: omniInput.trim() ? 'var(--amber)' : 'var(--surface-elevated)',
                        color: omniInput.trim() ? '#000' : 'var(--text-dim)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center'
                      }}
                      disabled={!omniInput.trim()}
                    >
                      <Send size={15} />
                    </button>
                  </form>

                  {/* Rendu des réponses de l'Archiviste avec badges cliquables de citations */}
                  {archivistVerdict && (
                    <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '12px', padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', color: 'var(--gold)', fontWeight: 600 }}>
                          <BookOpen size={14} />
                          <span>Réponse tirée des Sources</span>
                        </div>
                        {/* Badge source discret de l'agent */}
                        <button
                          onClick={() => handleNavigateToSource('04_index')}
                          style={{
                            fontSize: '0.7rem',
                            fontFamily: 'var(--font-mono)',
                            color: 'var(--text-dim)',
                            background: 'rgba(255, 255, 255, 0.02)',
                            border: '1px solid var(--border-subtle)',
                            padding: '2px 8px',
                            borderRadius: '4px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '3px'
                          }}
                        >
                          <span>agent: dramatis.archivist</span>
                          <ExternalLink size={9} />
                        </button>
                      </div>

                      <div style={{ fontFamily: 'var(--font-serif)', fontSize: '1rem', lineHeight: '1.6', color: 'var(--text-main)' }}>
                        {archivistVerdict.answer}
                      </div>

                      {/* Citations sourcées cliquables */}
                      {archivistVerdict.citations && archivistVerdict.citations.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '6px' }}>
                          {archivistVerdict.citations.map((c, i) => (
                            <button
                              key={i}
                              onClick={() => handleNavigateToSource(c.source_file, c.line_number, c.page_number)}
                              style={{
                                fontSize: '0.72rem',
                                fontFamily: 'var(--font-mono)',
                                color: 'var(--gold)',
                                background: 'var(--gold-surface)',
                                border: '1px solid var(--border-gold)',
                                padding: '3px 8px',
                                borderRadius: '4px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px'
                              }}
                              title={`Cliquer pour ouvrir la source : ${c.snippet}`}
                            >
                              <span>{c.source_file}{c.page_number ? ` (p. ${c.page_number})` : ''}</span>
                              <ExternalLink size={10} />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Rendu du calcul mathématique des dés avec lien source formule */}
                  {rollResult && (
                    <div style={{ background: 'var(--surface)', border: '1px solid rgba(255,159,28,0.3)', borderRadius: '12px', padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', color: 'var(--amber)', fontWeight: 600 }}>
                          <Dices size={14} />
                          <span>Résultat Mathématique Déterministe</span>
                        </div>
                        <button
                          onClick={() => handleNavigateToSource('02_machina/formulas.rhai')}
                          style={{
                            fontSize: '0.7rem',
                            fontFamily: 'var(--font-mono)',
                            color: 'var(--text-dim)',
                            background: 'rgba(255, 255, 255, 0.02)',
                            border: '1px solid var(--border-subtle)',
                            padding: '2px 8px',
                            borderRadius: '4px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '3px'
                          }}
                          title="Moteur Rhai Sandbox"
                        >
                          <span>source: dramatis-machina</span>
                          <ExternalLink size={9} />
                        </button>
                      </div>
                      <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.9rem', color: 'var(--text-main)' }}>
                        Expression : {rollResult.expression} ➔ <strong>Total : {rollResult.total}</strong>
                      </div>
                    </div>
                  )}

                  {/* Verdict du Metteur en Scène avec lien source */}
                  {stageVerdict && (
                    <div style={{ background: 'var(--surface)', border: '1px solid rgba(255,159,28,0.3)', borderRadius: '12px', padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', color: 'var(--amber)', fontWeight: 600 }}>
                          <Sparkles size={14} />
                          <span>Verdict de Scène</span>
                        </div>
                        <button
                          onClick={() => handleNavigateToSource('05_plays/active_scene.json')}
                          style={{
                            fontSize: '0.7rem',
                            fontFamily: 'var(--font-mono)',
                            color: 'var(--text-dim)',
                            background: 'rgba(255, 255, 255, 0.02)',
                            border: '1px solid var(--border-subtle)',
                            padding: '2px 8px',
                            borderRadius: '4px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '3px'
                          }}
                        >
                          <span>source: 05_plays/active_scene.json</span>
                          <ExternalLink size={9} />
                        </button>
                      </div>
                      <div style={{ fontFamily: 'var(--font-serif)', fontSize: '1rem', lineHeight: '1.6', color: 'var(--text-main)' }}>
                        {stageVerdict}
                      </div>
                    </div>
                  )}

                  {/* Journal de Session */}
                  <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '12px', padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                        Journal d'Événements de Scène ({stageLogs.length})
                      </span>
                      <button
                        onClick={handleStageRewind}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px',
                          fontSize: '0.75rem',
                          color: 'var(--amber)'
                        }}
                      >
                        <RotateCcw size={12} />
                        <span>Rembobiner d'un tour</span>
                      </button>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      {stageLogs.slice(-6).map((log, idx) => (
                        <div key={idx} style={{ padding: '8px 12px', borderRadius: '6px', background: 'rgba(255,255,255,0.02)', fontSize: '0.8rem', border: '1px solid var(--border-subtle)' }}>
                          <span style={{ color: 'var(--text-dim)', fontFamily: 'var(--font-mono)', marginRight: '8px' }}>
                            T{log.turn_number || idx + 1}
                          </span>
                          <span style={{ color: 'var(--text-main)' }}>{log.event_type} : {log.description || 'Action résolue'}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                </div>
              )}


              {/* ÉTAPE 5 : L'ARCHIVISTE IA (EXPLORATEUR & ASSISTANT DE SOURCES DANS LA ZONE PRINCIPALE) */}
              {activeStep === 'archivist' && (
                <div style={{ width: '100%', maxWidth: '100%', margin: 0, display: 'flex', flexDirection: 'column', gap: '20px', height: 'calc(100vh - 110px)' }}>
                  {/* En-tête & Sélecteur de Modèle LLM */}
                  <div style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '12px',
                    padding: '14px 20px',
                    borderRadius: '12px',
                    background: 'var(--surface-container-low)',
                    border: '1px solid rgba(59, 130, 246, 0.35)'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <div style={{ width: '38px', height: '38px', borderRadius: '8px', background: 'rgba(37, 99, 235, 0.2)', border: '1px solid rgba(59, 130, 246, 0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--cobalt-light)' }}>
                        <Bot size={20} />
                      </div>
                      <div>
                        <h1 style={{ fontFamily: 'var(--font-title)', fontSize: '1.35rem', color: 'var(--text-main)', margin: 0 }}>
                          L&apos;Archiviste IA
                        </h1>
                        <span style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>
                          Recherche canonique sourcée dans {sourcesList.length} document(s) et {wikiNotes.length} note(s)
                        </span>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                      <div
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          padding: '3px',
                          borderRadius: '8px',
                          background: 'var(--canvas)',
                          border: '1px solid var(--border)',
                          gap: '2px',
                        }}
                        title="Rapide : 4 extraits directs. Approfondi : jusqu'à 10 extraits élargis (40 lignes/section). Expert : décomposition en sous-requêtes parallèles et synthèse multi-sources."
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setArchivistReasoningMode('fast');
                            saveUserPreferences({ archivist_reasoning_mode: 'fast', archivist_deep_mode: false });
                          }}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '4px 10px',
                            borderRadius: '6px',
                            border: 'none',
                            background: archivistReasoningMode === 'fast' ? 'rgba(212, 175, 55, 0.2)' : 'transparent',
                            color: archivistReasoningMode === 'fast' ? 'var(--gold)' : 'var(--text-muted)',
                            fontSize: '0.75rem',
                            fontWeight: archivistReasoningMode === 'fast' ? 700 : 500,
                            cursor: 'pointer',
                          }}
                        >
                          <Zap size={12} />
                          <span>Rapide</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setArchivistReasoningMode('deep');
                            saveUserPreferences({ archivist_reasoning_mode: 'deep', archivist_deep_mode: true });
                          }}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '4px 10px',
                            borderRadius: '6px',
                            border: 'none',
                            background: archivistReasoningMode === 'deep' ? 'rgba(59, 130, 246, 0.24)' : 'transparent',
                            color: archivistReasoningMode === 'deep' ? 'var(--cobalt-light)' : 'var(--text-muted)',
                            fontSize: '0.75rem',
                            fontWeight: archivistReasoningMode === 'deep' ? 700 : 500,
                            cursor: 'pointer',
                          }}
                        >
                          <Sparkles size={12} />
                          <span>Approfondi</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setArchivistReasoningMode('expert');
                            saveUserPreferences({ archivist_reasoning_mode: 'expert', archivist_deep_mode: true });
                          }}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '4px 10px',
                            borderRadius: '6px',
                            border: 'none',
                            background: archivistReasoningMode === 'expert' ? 'rgba(168, 85, 247, 0.24)' : 'transparent',
                            color: archivistReasoningMode === 'expert' ? '#c084fc' : 'var(--text-muted)',
                            fontSize: '0.75rem',
                            fontWeight: archivistReasoningMode === 'expert' ? 700 : 500,
                            cursor: 'pointer',
                          }}
                        >
                          <BookOpen size={12} />
                          <span>Expert</span>
                        </button>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontSize: '0.76rem', color: 'var(--gold)', fontWeight: 600 }}>Modèle LLM :</span>
                      <select
                        value={archivistSelectedModel}
                        onChange={(e) => {
                          setArchivistSelectedModel(e.target.value);
                          saveUserPreferences({ archivist_default_model: e.target.value });
                        }}
                        style={{
                          maxWidth: '280px',
                          background: 'var(--surface-elevated)',
                          border: '1px solid var(--border-gold)',
                          borderRadius: '6px',
                          padding: '6px 10px',
                          fontSize: '0.78rem',
                          fontFamily: 'var(--font-mono)',
                          color: 'var(--text-main)',
                          outline: 'none',
                          cursor: 'pointer'
                        }}
                        title="Utilise le modèle configuré dans Paramètres (ou un modèle local llama.cpp si le serveur local est actif)"
                      >
                        <option value="" style={{ background: '#10141a', color: '#dfe2eb' }}>
                          Modèle de l’agent (auto)
                        </option>
                        {availableLlmModels.map((m) => {
                          let label = `${m} (local llama.cpp actif)`;
                          if (m.startsWith('gemini:')) {
                            label = `${m.slice('gemini:'.length)} (Cloud Gemini)`;
                          } else if (m.startsWith('openrouter:')) {
                            label = `${m.slice('openrouter:'.length)} (Cloud OpenRouter)`;
                          } else if (m.startsWith('local_gguf:')) {
                            label = `${m.slice('local_gguf:'.length)} (GGUF sur disque)`;
                          }
                          return (
                            <option key={m} value={m} style={{ background: '#10141a', color: '#dfe2eb' }}>
                              {label}
                            </option>
                          );
                        })}
                      </select>
                      </div>
                    </div>
                  </div>

                  {/* Corps 2 colonnes : Sources Actives (gauche) + Conversation (droite) */}
                  <div style={{ display: 'grid', gridTemplateColumns: '340px 1fr', gap: '20px', flex: 1, minHeight: 0 }}>
                    {/* Colonne gauche : Sources Actives & Historique */}
                    <div style={{
                      borderRadius: '12px',
                      background: 'var(--surface-container-low)',
                      border: '1px solid var(--border)',
                      display: 'flex',
                      flexDirection: 'column',
                      overflow: 'hidden'
                    }}>
                      <div style={{ display: 'flex', borderBottom: '1px solid var(--border-subtle)', background: 'rgba(0,0,0,0.18)' }}>
                        <button
                          type="button"
                          onClick={() => {
                            setArchivistLeftTab('history');
                            loadArchivistConversations(selectedTheater, activeUser.user_id);
                          }}
                          style={{
                            flex: 1,
                            padding: '10px 8px',
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            textTransform: 'uppercase',
                            letterSpacing: '0.04em',
                            background: archivistLeftTab === 'history' ? 'rgba(59, 130, 246, 0.12)' : 'transparent',
                            color: archivistLeftTab === 'history' ? 'var(--cobalt-light)' : 'var(--text-dim)',
                            border: 'none',
                            borderBottom: archivistLeftTab === 'history' ? '2px solid var(--cobalt-core)' : '2px solid transparent',
                            cursor: 'pointer',
                          }}
                        >
                          Historique ({archivistConversations.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setArchivistLeftTab('sources')}
                          style={{
                            flex: 1,
                            padding: '10px 8px',
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            textTransform: 'uppercase',
                            letterSpacing: '0.04em',
                            background: archivistLeftTab === 'sources' ? 'rgba(212, 175, 55, 0.1)' : 'transparent',
                            color: archivistLeftTab === 'sources' ? 'var(--gold)' : 'var(--text-dim)',
                            border: 'none',
                            borderBottom: archivistLeftTab === 'sources' ? '2px solid var(--gold)' : '2px solid transparent',
                            cursor: 'pointer',
                          }}
                        >
                          Sources ({archivistSelectedSources.length}/{sourcesList.length})
                        </button>
                      </div>

                      {archivistLeftTab === 'sources' ? (
                        <>
                          {sourcesList.length > 0 && (
                            <div style={{ padding: '8px 14px', borderBottom: '1px solid var(--border-subtle)', display: 'flex', justifyContent: 'flex-end' }}>
                              <button
                                type="button"
                                onClick={() => {
                                  if (archivistSelectedSources.length === sourcesList.length) {
                                    setArchivistSelectedSources([]);
                                  } else {
                                    setArchivistSelectedSources(sourcesList.map((s) => s.file_name));
                                  }
                                }}
                                style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textDecoration: 'underline', background: 'transparent', border: 'none', cursor: 'pointer' }}
                              >
                                {archivistSelectedSources.length === sourcesList.length ? 'Tout désélectionner' : 'Tout sélectionner'}
                              </button>
                            </div>
                          )}

                          <div style={{ flex: 1, overflowY: 'auto', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                            {sourcesList.length === 0 ? (
                              <div style={{ padding: '14px', fontSize: '0.8rem', color: 'var(--text-dim)', textAlign: 'center' }}>
                                Aucune source disponible dans <code>00_sources/</code>.
                              </div>
                            ) : (
                              sourcesList.map((src) => {
                                const isChecked = archivistSelectedSources.includes(src.file_name);
                                return (
                                  <div
                                    key={src.file_name}
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'space-between',
                                      gap: '8px',
                                      padding: '7px 10px',
                                      borderRadius: '8px',
                                      background: isChecked ? 'rgba(212, 175, 55, 0.08)' : 'var(--surface-container-lowest)',
                                      border: isChecked ? '1px solid rgba(212, 175, 55, 0.35)' : '1px solid var(--border)'
                                    }}
                                  >
                                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', flex: 1, minWidth: 0 }}>
                                      <input
                                        type="checkbox"
                                        checked={isChecked}
                                        onChange={() => toggleArchivistSource(src.file_name)}
                                        style={{ accentColor: 'var(--gold)', flexShrink: 0 }}
                                      />
                                      <span style={{ fontSize: '0.8rem', color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={src.file_name}>
                                        {src.file_name}
                                      </span>
                                    </label>
                                    <button
                                      type="button"
                                      onClick={() => handleViewSource(src.file_name)}
                                      style={{ fontSize: '0.7rem', color: 'var(--cobalt-light)', background: 'transparent', border: 'none', cursor: 'pointer', flexShrink: 0 }}
                                      title="Lire la source"
                                    >
                                      Lire
                                    </button>
                                  </div>
                                );
                              })
                            )}
                          </div>
                        </>
                      ) : (
                        <>
                          <div style={{ padding: '10px 12px', borderBottom: '1px solid var(--border-subtle)' }}>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveConversationId(null);
                                setArchivistMessages([]);
                                setArchivistPreviewCitation(null);
                              }}
                              style={{
                                width: '100%',
                                padding: '7px 10px',
                                borderRadius: '7px',
                                background: 'rgba(212, 175, 55, 0.14)',
                                border: '1px solid var(--border-gold)',
                                color: 'var(--gold)',
                                fontSize: '0.76rem',
                                fontWeight: 700,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '6px',
                                cursor: 'pointer',
                              }}
                            >
                              <Plus size={13} />
                              <span>Nouvelle conversation</span>
                            </button>
                          </div>
                          <div style={{ flex: 1, overflowY: 'auto', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                            {archivistConversations.length === 0 ? (
                              <div style={{ padding: '14px', fontSize: '0.8rem', color: 'var(--text-dim)', textAlign: 'center' }}>
                                Aucune conversation enregistrée pour cet univers.
                              </div>
                            ) : (
                              archivistConversations.map((conv) => {
                                const isSel = activeConversationId === conv.id;
                                return (
                                  <div
                                    key={conv.id}
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: '6px',
                                      padding: '8px 10px',
                                      borderRadius: '8px',
                                      background: isSel ? 'rgba(59, 130, 246, 0.14)' : 'var(--surface-container-lowest)',
                                      border: isSel ? '1px solid rgba(59, 130, 246, 0.45)' : '1px solid var(--border)',
                                    }}
                                  >
                                    {renamingConvId === conv.id ? (
                                      <form
                                        style={{ flex: 1, minWidth: 0, display: 'flex' }}
                                        onSubmit={async (e) => {
                                          e.preventDefault();
                                          const trimmed = renamingConvTitle.trim();
                                          setRenamingConvId(null);
                                          if (trimmed && trimmed !== conv.title) {
                                            await fetch(`/api/theaters/${encodeURIComponent(selectedTheater)}/archivist/conversations/${encodeURIComponent(conv.id)}`, {
                                              method: 'PATCH',
                                              headers: { 'Content-Type': 'application/json' },
                                              body: JSON.stringify({ title: trimmed }),
                                            });
                                            loadArchivistConversations(selectedTheater, activeUser.user_id);
                                          }
                                        }}
                                      >
                                        <input
                                          type="text"
                                          autoFocus
                                          value={renamingConvTitle}
                                          onChange={(e) => setRenamingConvTitle(e.target.value)}
                                          onKeyDown={(e) => {
                                            if (e.key === 'Escape') {
                                              setRenamingConvId(null);
                                            }
                                          }}
                                          onBlur={async () => {
                                            const trimmed = renamingConvTitle.trim();
                                            setRenamingConvId(null);
                                            if (trimmed && trimmed !== conv.title) {
                                              await fetch(`/api/theaters/${encodeURIComponent(selectedTheater)}/archivist/conversations/${encodeURIComponent(conv.id)}`, {
                                                method: 'PATCH',
                                                headers: { 'Content-Type': 'application/json' },
                                                body: JSON.stringify({ title: trimmed }),
                                              });
                                              loadArchivistConversations(selectedTheater, activeUser.user_id);
                                            }
                                          }}
                                          style={{
                                            width: '100%',
                                            background: 'var(--canvas)',
                                            border: '1px solid var(--cobalt-core)',
                                            borderRadius: '5px',
                                            padding: '3px 6px',
                                            fontSize: '0.8rem',
                                            color: 'var(--text-main)',
                                            outline: 'none',
                                          }}
                                        />
                                      </form>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => handleSelectConversation(conv.id)}
                                        style={{ flex: 1, minWidth: 0, textAlign: 'left', background: 'transparent', border: 'none', color: 'var(--text-main)', cursor: 'pointer', padding: 0 }}
                                      >
                                        <div style={{ fontSize: '0.8rem', fontWeight: isSel ? 700 : 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                          {conv.title}
                                        </div>
                                        <div style={{ fontSize: '0.68rem', fontFamily: 'var(--font-mono)', color: 'var(--text-dim)' }}>
                                          {conv.message_count} msg
                                        </div>
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setRenamingConvId(conv.id);
                                        setRenamingConvTitle(conv.title);
                                      }}
                                      style={{ background: 'transparent', border: 'none', color: 'var(--text-dim)', cursor: 'pointer', padding: '3px' }}
                                      title="Renommer la conversation"
                                      aria-label="Renommer la conversation"
                                    >
                                      <Pencil size={12} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        await fetch(`/api/theaters/${encodeURIComponent(selectedTheater)}/archivist/conversations/${encodeURIComponent(conv.id)}`, {
                                          method: 'PATCH',
                                          headers: { 'Content-Type': 'application/json' },
                                          body: JSON.stringify({ pinned: !conv.pinned }),
                                        });
                                        loadArchivistConversations(selectedTheater, activeUser.user_id);
                                      }}
                                      style={{ background: 'transparent', border: 'none', color: conv.pinned ? 'var(--gold)' : 'var(--text-dim)', cursor: 'pointer', padding: '3px' }}
                                      title={conv.pinned ? 'Désépingler' : 'Épingler'}
                                    >
                                      <Pin size={12} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        await fetch(`/api/theaters/${encodeURIComponent(selectedTheater)}/archivist/conversations/${encodeURIComponent(conv.id)}`, {
                                          method: 'DELETE',
                                        });
                                        if (activeConversationId === conv.id) {
                                          setActiveConversationId(null);
                                          setArchivistMessages([]);
                                        }
                                        loadArchivistConversations(selectedTheater, activeUser.user_id);
                                      }}
                                      style={{ background: 'transparent', border: 'none', color: '#f87171', cursor: 'pointer', padding: '3px' }}
                                      title="Supprimer la conversation"
                                    >
                                      <Trash2 size={12} />
                                    </button>
                                  </div>
                                );
                              })
                            )}
                          </div>
                        </>
                      )}
                    </div>

                    {/* Colonne droite : Conversation & Guide de Sources */}
                    <div style={{
                      position: 'relative',
                      borderRadius: '12px',
                      background: 'var(--surface-container-low)',
                      border: '1px solid var(--border)',
                      display: 'flex',
                      flexDirection: 'column',
                      overflow: 'hidden',
                      minHeight: 0
                    }}>
                      <div
                        ref={archivistChatScrollRef}
                        onScroll={(e) => {
                          const el = e.currentTarget;
                          const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
                          setShowArchivistScrollBottom(distFromBottom > 80);
                        }}
                        style={{ flex: 1, overflowY: 'auto', padding: '18px', display: 'flex', flexDirection: 'column', gap: '14px' }}
                      >
                        {archivistMessages.length === 0 ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '18px', borderRadius: '10px', background: 'var(--surface-container-lowest)', border: '1px solid var(--border)' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--gold)', fontWeight: 700, fontSize: '0.95rem' }}>
                              <Sparkles size={16} />
                              <span>Guide de Sources — L&apos;Archiviste</span>
                            </div>
                            <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-muted)', lineHeight: 1.55 }}>
                              Interrogez vos manuels, règles et notes. L&apos;Archiviste répond exclusivement à partir des sources cochées à gauche, cite chaque passage et déclare formellement le silence documentaire si un fait n&apos;est pas attesté.
                            </p>
                            <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: '0.05em', marginTop: '4px' }}>
                              Questions suggérées :
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '8px' }}>
                              {[
                                'Résume les règles principales et le cadre de cet univers',
                                'Quels sont les lieux, alliances ou factions mentionnés ?',
                                'Comment fonctionne la magie ou la résolution des actions ?',
                                'Quels sont les secrets ou menaces majeures ?'
                              ].map((q) => (
                                <button
                                  key={q}
                                  type="button"
                                  onClick={() => handleAskArchivistTool(q)}
                                  style={{
                                    textAlign: 'left',
                                    padding: '10px 12px',
                                    borderRadius: '8px',
                                    background: 'var(--surface-container-high)',
                                    border: '1px solid var(--border)',
                                    color: 'var(--text-main)',
                                    fontSize: '0.82rem',
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: '8px'
                                  }}
                                >
                                  <span>{q}</span>
                                  <ArrowRight size={13} color="var(--gold)" />
                                </button>
                              ))}
                            </div>
                          </div>
                        ) : (
                          archivistMessages.map((msg, idx) => (
                            <div
                              key={idx}
                              style={{
                                alignSelf: msg.role === 'user' ? 'flex-end' : 'stretch',
                                maxWidth: msg.role === 'user' ? '80%' : '100%',
                                padding: '12px 16px',
                                borderRadius: '10px',
                                background: msg.role === 'user' ? 'rgba(245, 158, 11, 0.14)' : 'var(--surface-container-lowest)',
                                border: msg.role === 'user' ? '1px solid rgba(245, 158, 11, 0.35)' : '1px solid var(--border)',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '8px'
                              }}
                            >
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', fontSize: '0.72rem', color: 'var(--text-dim)', fontFamily: 'var(--font-mono)' }}>
                                <span style={{ color: msg.role === 'user' ? 'var(--gold)' : 'var(--cobalt-light)', fontWeight: 700 }}>
                                  {msg.role === 'user' ? 'Vous' : `L'Archiviste${msg.modelUsed ? ` (${msg.modelUsed})` : ''}`}
                                </span>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                  {msg.role === 'archivist' && !msg.documentarySilence && (
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        const prevUser = idx > 0 ? archivistMessages[idx - 1] : null;
                                        const noteTitle = prevUser && prevUser.role === 'user'
                                          ? prevUser.text.slice(0, 60)
                                          : `Synthèse Archiviste ${msg.timestamp}`;
                                        const slug = `arch_${Date.now()}`;
                                        const md = `---\ntitle: ${noteTitle}\ncategory: lore\n---\n\n# ${noteTitle}\n\n${msg.text}`;
                                        const res = await fetch(`/api/theaters/${encodeURIComponent(selectedTheater)}/ingest/markdown`, {
                                          method: 'POST',
                                          headers: { 'Content-Type': 'application/json' },
                                          body: JSON.stringify({
                                            doc_id: slug,
                                            title: noteTitle,
                                            category: 'lore',
                                            markdown_content: md,
                                          }),
                                        });
                                        if (res.ok) {
                                          setExportedArchivistMsgIdx(idx);
                                          loadTheaterAll(selectedTheater);
                                          setTimeout(() => setExportedArchivistMsgIdx((prev) => (prev === idx ? null : prev)), 2000);
                                        }
                                      }}
                                      style={{
                                        padding: '3px',
                                        borderRadius: '5px',
                                        background: 'transparent',
                                        border: '1px solid transparent',
                                        color: exportedArchivistMsgIdx === idx ? '#34d399' : 'var(--text-dim)',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        cursor: 'pointer',
                                      }}
                                      title={exportedArchivistMsgIdx === idx ? 'Enregistré dans Codex & Lore' : 'Enregistrer comme Note Wiki'}
                                      aria-label="Transformer en Note Wiki"
                                    >
                                      {exportedArchivistMsgIdx === idx ? <Check size={13} /> : <BookOpen size={13} />}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      navigator.clipboard.writeText(msg.text);
                                      setCopiedArchivistMsgIdx(idx);
                                      setTimeout(() => setCopiedArchivistMsgIdx((prev) => (prev === idx ? null : prev)), 1500);
                                    }}
                                    style={{
                                      padding: '3px',
                                      borderRadius: '5px',
                                      background: 'transparent',
                                      border: '1px solid transparent',
                                      color: copiedArchivistMsgIdx === idx ? '#34d399' : 'var(--text-dim)',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      cursor: 'pointer',
                                    }}
                                    title={copiedArchivistMsgIdx === idx ? 'Copié' : 'Copier dans le presse-papiers'}
                                    aria-label="Copier"
                                  >
                                    {copiedArchivistMsgIdx === idx ? <Check size={13} /> : <Copy size={13} />}
                                  </button>
                                  {msg.role === 'archivist' && (msg.reasoningMode !== undefined || msg.deepMode !== undefined) && (() => {
                                    const rMode = msg.reasoningMode ?? (msg.deepMode ? 'deep' : 'fast');
                                    const isExp = rMode === 'expert';
                                    const isDeep = rMode === 'deep';
                                    return (
                                      <span
                                        style={{
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '4px',
                                          padding: '2px 7px',
                                          borderRadius: '999px',
                                          background: isExp
                                            ? 'rgba(168, 85, 247, 0.16)'
                                            : isDeep
                                              ? 'rgba(59, 130, 246, 0.14)'
                                              : 'rgba(212, 175, 55, 0.14)',
                                          border: isExp
                                            ? '1px solid rgba(168, 85, 247, 0.35)'
                                            : isDeep
                                              ? '1px solid rgba(59, 130, 246, 0.3)'
                                              : '1px solid rgba(212, 175, 55, 0.3)',
                                          color: isExp ? '#c084fc' : isDeep ? 'var(--cobalt-light)' : 'var(--gold)',
                                          fontSize: '0.68rem',
                                          fontWeight: 600,
                                        }}
                                        title={`Mode de raisonnement : ${isExp ? 'Expert' : isDeep ? 'Approfondi' : 'Rapide'}`}
                                      >
                                        {isExp ? <BookOpen size={10} /> : isDeep ? <Sparkles size={10} /> : <Zap size={10} />}
                                        <span>{isExp ? 'Expert' : isDeep ? 'Approfondi' : 'Rapide'}</span>
                                      </span>
                                    );
                                  })()}
                                  {msg.role === 'archivist' && msg.responseTimeMs != null && (
                                    <span
                                      style={{
                                        padding: '2px 7px',
                                        borderRadius: '999px',
                                        background: 'rgba(59, 130, 246, 0.12)',
                                        border: '1px solid rgba(59, 130, 246, 0.25)',
                                        color: 'var(--cobalt-light)',
                                        fontSize: '0.68rem',
                                        fontVariantNumeric: 'tabular-nums',
                                      }}
                                      title={`Temps de réponse : ${msg.responseTimeMs} ms`}
                                    >
                                      {msg.responseTimeMs < 1000
                                        ? `${msg.responseTimeMs} ms`
                                        : `${(msg.responseTimeMs / 1000).toFixed(1)} s`}
                                    </span>
                                  )}
                                  <span>{msg.timestamp}</span>
                                </div>
                              </div>
                              {msg.role === 'archivist' && msg.fallbackReason && (
                                <div
                                  style={{
                                    padding: '6px 10px',
                                    borderRadius: '6px',
                                    background: 'rgba(245, 158, 11, 0.1)',
                                    border: '1px solid rgba(245, 158, 11, 0.35)',
                                    color: '#fbbf24',
                                    fontSize: '0.74rem',
                                    lineHeight: 1.4,
                                  }}
                                >
                                  <strong>Repli automatique :</strong> {msg.fallbackReason}
                                </div>
                              )}
                              <div style={{ fontSize: '0.9rem', color: 'var(--text-main)', lineHeight: 1.6 }}>
                                {renderArchivistMarkdown(msg.text)}
                              </div>
                              {msg.attachedEntities && msg.attachedEntities.length > 0 && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                  {msg.attachedEntities.map((ent, entIdx) => (
                                    <ArchivistEntityCard
                                      key={`${ent.name}-${entIdx}`}
                                      theaterId={selectedTheater}
                                      entity={ent}
                                      onOpenSection={(section) => {
                                        setActiveStep(section);
                                        setCurrentView('studio');
                                      }}
                                      onImported={() => loadTheaterAll(selectedTheater)}
                                    />
                                  ))}
                                </div>
                              )}
                              {msg.citations && msg.citations.length > 0 && (() => {
                                const seenCitations = new Set<string>();
                                const uniqueCitations = msg.citations.filter((cit) => {
                                  const dedupKey = `${cit.source_file}::${cit.page_number ?? cit.line_number ?? ''}`;
                                  if (seenCitations.has(dedupKey)) return false;
                                  seenCitations.add(dedupKey);
                                  return true;
                                });
                                return (
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', paddingTop: '6px', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
                                  {uniqueCitations.map((cit, cIdx) => {
                                    const shortName = cit.source_file.replace(/^00_sources\//, '');
                                    return (
                                    <button
                                      key={cIdx}
                                      type="button"
                                      onClick={() => handleNavigateToSource(cit.source_file, cit.line_number, cit.page_number)}
                                      style={{
                                        fontSize: '0.72rem',
                                        fontFamily: 'var(--font-mono)',
                                        padding: '3px 8px',
                                        borderRadius: '5px',
                                        background: 'rgba(59, 130, 246, 0.14)',
                                        border: '1px solid rgba(59, 130, 246, 0.35)',
                                        color: 'var(--cobalt-light)',
                                        cursor: 'pointer'
                                      }}
                                    >
                                      {shortName}
                                      {cit.page_number ? ` • p. ${cit.page_number}` : cit.line_number ? ` • l. ${cit.line_number}` : ''}
                                    </button>
                                    );
                                  })}
                                </div>
                                );
                              })()}
                            </div>
                          ))
                        )}
                        {isArchivistThinking && (
                          <div style={{ padding: '10px 14px', borderRadius: '8px', background: 'rgba(59, 130, 246, 0.1)', border: '1px solid rgba(59, 130, 246, 0.3)', color: 'var(--cobalt-light)', fontSize: '0.84rem' }}>
                            {archivistReasoningMode === 'expert'
                              ? 'L’Archiviste décompose la requête en axes et croise les sources…'
                              : archivistReasoningMode === 'deep'
                                ? 'L’Archiviste approfondit les sources sélectionnées…'
                                : 'L’Archiviste consulte les sources sélectionnées…'}
                          </div>
                        )}
                      </div>

                      {showArchivistScrollBottom && (
                        <button
                          type="button"
                          onClick={() => {
                            const el = archivistChatScrollRef.current;
                            if (el) {
                              el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
                            }
                          }}
                          title="Revenir en bas de la conversation"
                          aria-label="Revenir en bas de la conversation"
                          style={{
                            position: 'absolute',
                            right: '24px',
                            bottom: '86px',
                            width: '36px',
                            height: '36px',
                            borderRadius: '999px',
                            background: 'var(--surface-container-high)',
                            border: '1px solid var(--border-gold)',
                            color: 'var(--gold)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            boxShadow: '0 6px 18px rgba(0, 0, 0, 0.55)',
                            cursor: 'pointer',
                            zIndex: 10,
                          }}
                        >
                          <ChevronDown size={18} />
                        </button>
                      )}

                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          handleAskArchivistTool();
                        }}
                        style={{ padding: '12px 16px', borderTop: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: '8px', background: 'rgba(0,0,0,0.2)' }}
                      >
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <input
                            type="text"
                            value={archivistChatInput}
                            onChange={(e) => setArchivistChatInput(e.target.value)}
                            placeholder="Poser une question sur les sources cochées..."
                            style={{
                              flex: 1,
                              padding: '10px 14px',
                              borderRadius: '8px',
                              background: 'var(--surface-container-lowest)',
                              border: '1px solid var(--border)',
                              color: 'var(--text-main)',
                              fontSize: '0.88rem',
                              outline: 'none'
                            }}
                          />
                          {isArchivistThinking ? (
                            <button
                              type="button"
                              onClick={handleAbortArchivist}
                              style={{
                                padding: '10px 14px',
                                borderRadius: '8px',
                                background: 'rgba(239, 68, 68, 0.18)',
                                border: '1px solid rgba(239, 68, 68, 0.5)',
                                color: '#f87171',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer'
                              }}
                              title="Interrompre la requête"
                              aria-label="Interrompre la requête"
                            >
                              <Square size={14} fill="currentColor" />
                            </button>
                          ) : (
                            <button
                              type="submit"
                              disabled={!archivistChatInput.trim()}
                              style={{
                                padding: '10px 16px',
                                borderRadius: '8px',
                                background: archivistChatInput.trim() ? 'var(--gold)' : 'var(--surface-elevated)',
                                color: archivistChatInput.trim() ? '#0B0C10' : 'var(--text-dim)',
                                fontWeight: 700,
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px',
                                border: 'none',
                                cursor: archivistChatInput.trim() ? 'pointer' : 'not-allowed'
                              }}
                            >
                              <Send size={14} />
                              <span>Consulter</span>
                            </button>
                          )}
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.72rem', color: 'var(--text-dim)' }}>
                          <span>{archivistSelectedSources.length} source(s) active(s) dans le contexte</span>
                          {archivistMessages.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setArchivistMessages([]);
                                setArchivistPreviewCitation(null);
                                setActiveConversationId(null);
                              }}
                              style={{ color: 'var(--text-dim)', textDecoration: 'underline', background: 'transparent', border: 'none', cursor: 'pointer' }}
                            >
                              Effacer la conversation
                            </button>
                          )}
                        </div>
                      </form>
                    </div>
                  </div>
                </div>
              )}

            </>
          )}
        </div>
      </main>


      {/* =========================================================================
          3. MODALE NOUVEL UNIVERS
         ========================================================================= */}
      {isWorkspaceModalOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50 }}>
          <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '14px', padding: '24px', width: '400px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--gold)' }}>Nouvel Univers de Jeu</span>
              <button onClick={() => setIsWorkspaceModalOpen(false)} style={{ color: 'var(--text-dim)' }}>✕</button>
            </div>

            <form onSubmit={handleCreateWorkspace} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ fontSize: '0.8rem', color: 'var(--text-main)', marginBottom: '6px', display: 'block', fontWeight: 500 }}>
                  Nom de l'Univers
                </label>
                <input
                  type="text"
                  placeholder="Ex: Terres d'Ombre, Cyberpunk Neo-Paris..."
                  value={newWorkspaceName}
                  onChange={(e) => setNewWorkspaceName(e.target.value)}
                  style={{ width: '100%', background: 'var(--surface-elevated)', border: '1px solid var(--border)', borderRadius: '6px', padding: '10px 12px', fontSize: '0.9rem' }}
                  autoFocus
                  required
                />
              </div>

              <div>
                <label style={{ fontSize: '0.8rem', color: 'var(--text-main)', marginBottom: '6px', display: 'block', fontWeight: 500 }}>
                  Système de règles &amp; format de fiches
                </label>
                <select
                  value={newWorkspaceSystemId}
                  onChange={(e) => setNewWorkspaceSystemId(e.target.value)}
                  style={{ width: '100%', background: 'var(--surface-elevated)', border: '1px solid var(--border)', borderRadius: '6px', padding: '10px 12px', fontSize: '0.88rem', color: 'var(--text-main)' }}
                >
                  <option value="ars_magica_5e">Ars Magica 5e Édition</option>
                  <option value="dnd_5e_2014">D&amp;D 5e (Édition 2014)</option>
                  <option value="dnd_5e_2024">D&amp;D 5e (Édition 2024)</option>
                  <option value="shadowrun_6e">Shadowrun 6e Édition</option>
                  <option value="shadowrun_anarchy">Shadowrun : Anarchy</option>
                  <option value="generic">Fiche Générique</option>
                </select>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-dim)', marginTop: '6px', lineHeight: '1.4' }}>
                  Ce choix fixe le modèle de fiches et la cohérence des règles pour tout l’univers.
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
                <button type="button" onClick={() => setIsWorkspaceModalOpen(false)} style={{ padding: '8px 14px', borderRadius: '6px', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                  Annuler
                </button>
                <button type="submit" style={{ background: 'var(--gold)', color: '#0B0C10', fontWeight: 700, padding: '8px 18px', borderRadius: '6px', fontSize: '0.85rem' }}>
                  Créer l'Univers
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          4. MODALE DE RENOMMAGE DE L'UNIVERS
         ========================================================================= */}
      {renamingTheater && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50 }}>
          <form onSubmit={handleRenameWorkspace} style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '14px', padding: '24px', width: '380px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <span style={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--gold)' }}>Renommer l'Univers</span>

            <input
              type="text"
              value={renamedTitle}
              onChange={(e) => setRenamedTitle(e.target.value)}
              style={{ background: 'var(--surface-elevated)', border: '1px solid var(--border)', borderRadius: '6px', padding: '8px 12px', fontSize: '0.85rem' }}
              required
            />

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button type="button" onClick={() => setRenamingTheater(null)} style={{ padding: '8px 14px', borderRadius: '6px', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                Annuler
              </button>
              <button type="submit" style={{ background: 'var(--gold)', color: '#0B0C10', fontWeight: 700, padding: '8px 16px', borderRadius: '6px', fontSize: '0.85rem' }}>
                Enregistrer
              </button>
            </div>
          </form>
        </div>
      )}

      {/* =========================================================================
          5. PANNEAU "OUTILS" (AVEC OUTIL 1 : L'ARCHIVISTE)
         ========================================================================= */}


      {/* Modale de consultation d'une source canonique plein écran / grande largeur */}
      {viewingSource && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0, 0, 0, 0.85)',
          backdropFilter: 'blur(6px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
          padding: '6px'
        }}>
          <div style={{
            background: 'var(--surface)',
            border: '1px solid var(--border-gold)',
            borderRadius: '8px',
            width: '99vw',
            maxWidth: 'none',
            height: '98vh',
            display: 'flex',
            flexDirection: 'column',
            boxShadow: '0 24px 60px rgba(0,0,0,0.8)',
            overflow: 'hidden'
          }}>
            {/* Header modale */}
            <div style={{
              padding: '8px 16px',
              borderBottom: '1px solid var(--border-subtle)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              background: 'var(--surface-elevated)',
              borderTopLeftRadius: '8px',
              borderTopRightRadius: '8px'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <FileText size={20} color="var(--gold)" />
                <div>
                  <div style={{ fontWeight: 700, fontSize: '1.05rem', color: 'var(--text-main)' }}>
                    {viewingSource.file_name}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', fontFamily: 'var(--font-mono)' }}>
                    {viewingSource.relative_path} • {(viewingSource.size_bytes / 1024).toFixed(1)} KB • Bac à sable canonique
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                {viewingSource.file_type.toLowerCase() === 'pdf' && (
                  <a
                    href={`/api/theaters/${selectedTheater}/sources/raw/${encodeURIComponent(viewingSource.file_name)}#page=${viewingSource.target_page || 1}`}
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      fontSize: '0.78rem',
                      color: 'var(--gold)',
                      textDecoration: 'none',
                      background: 'var(--gold-surface)',
                      border: '1px solid var(--border-gold)',
                      padding: '4px 10px',
                      borderRadius: '6px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '5px'
                    }}
                  >
                    <span>Ouvrir{viewingSource.target_page ? ` (p. ${viewingSource.target_page})` : ' dans un nouvel onglet'}</span>
                    <ExternalLink size={12} />
                  </a>
                )}
                <button
                  onClick={() => setViewingSource(null)}
                  title="Fermer"
                  aria-label="Fermer"
                  style={{
                    color: 'var(--text-dim)',
                    padding: '6px',
                    borderRadius: '6px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer'
                  }}
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Corps du document */}
            <div style={{
              flex: 1,
              overflow: 'hidden',
              padding: viewingSource.file_type.toLowerCase() === 'pdf' ? '0' : '20px',
              background: 'var(--surface)',
              display: 'flex',
              flexDirection: 'column'
            }}>
              {viewingSource.file_type.toLowerCase() === 'pdf' ? (
                /* Viewer PDF interactif universel (object/embed avec fallback iframe et lien direct) */
                <object
                  key={`${viewingSource.file_name}-p${viewingSource.target_page || 1}`}
                  data={`/api/theaters/${selectedTheater}/sources/raw/${encodeURIComponent(viewingSource.file_name)}#page=${viewingSource.target_page || 1}&view=FitH&toolbar=1&navpanes=0&statusbar=0`}
                  type="application/pdf"
                  style={{
                    width: '100%',
                    height: '100%',
                    border: 'none',
                    display: 'block'
                  }}
                >
                  <iframe
                    src={`/api/theaters/${selectedTheater}/sources/raw/${encodeURIComponent(viewingSource.file_name)}#page=${viewingSource.target_page || 1}&view=FitH&toolbar=1&navpanes=0&statusbar=0`}
                    style={{
                      width: '100%',
                      height: '100%',
                      border: 'none'
                    }}
                    title={viewingSource.file_name}
                  >
                    <p style={{ padding: '24px', textAlign: 'center', color: 'var(--text-dim)' }}>
                      Votre navigateur ne supporte pas l'affichage PDF direct.{' '}
                      <a
                        href={`/api/theaters/${selectedTheater}/sources/raw/${encodeURIComponent(viewingSource.file_name)}#page=${viewingSource.target_page || 1}`}
                        target="_blank"
                        rel="noreferrer"
                        style={{ color: 'var(--gold)' }}
                      >
                        Cliquez ici pour ouvrir le PDF
                      </a>.
                    </p>
                  </iframe>
                </object>
              ) : viewingSource.is_binary ? (
                <div style={{
                  padding: '40px 20px',
                  textAlign: 'center',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '12px'
                }}>
                  <FileType size={42} color="var(--gold-dim)" />
                  <div style={{ fontWeight: 600, color: 'var(--text-main)' }}>
                    {viewingSource.content}
                  </div>
                  <p style={{ fontSize: '0.82rem', color: 'var(--text-dim)', maxWidth: '420px', lineHeight: 1.5 }}>
                    Ce document binaire est indexé par Tantivy et LanceDB. L'Archiviste et les agents du harnais peuvent citer ses pages et extraits.
                  </p>
                </div>
              ) : (
                /* Viewer Markdown & Texte enrichi avec repère et défilement sur ligne cible */
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', height: '100%' }}>
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 16px',
                    borderRadius: '6px',
                    background: 'var(--gold-surface)',
                    border: '1px solid var(--border-gold)',
                    fontSize: '0.82rem',
                    color: 'var(--gold)'
                  }}>
                    <span>
                      Visionneuse Markdown Canonique
                      {viewingSource.target_line && ` • Alignement sur la ligne ${viewingSource.target_line}`}
                    </span>
                    <span>{(viewingSource.size_bytes / 1024).toFixed(1)} KB • Encodage UTF-8</span>
                  </div>
                  <div
                    ref={(el) => {
                      if (el && viewingSource.target_line) {
                        const targetElem = el.querySelector(`[data-line="${viewingSource.target_line}"]`);
                        if (targetElem) {
                          targetElem.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        }
                      }
                    }}
                    style={{
                      margin: 0,
                      fontFamily: 'var(--font-mono)',
                      fontSize: '0.86rem',
                      lineHeight: '1.7',
                      color: 'var(--text-main)',
                      background: 'rgba(0, 0, 0, 0.35)',
                      padding: '16px 20px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-subtle)',
                      flex: 1,
                      overflowY: 'auto',
                      display: 'flex',
                      flexDirection: 'column'
                    }}
                  >
                    {viewingSource.content.split('\n').map((lineText, idx) => {
                      const lineNum = idx + 1;
                      const isHighlighted = viewingSource.target_line !== undefined && Math.abs(viewingSource.target_line - lineNum) <= 2;
                      const isExactLine = viewingSource.target_line === lineNum;

                      return (
                        <div
                          key={lineNum}
                          data-line={lineNum}
                          style={{
                            display: 'flex',
                            alignItems: 'flex-start',
                            background: isExactLine
                              ? 'rgba(212, 175, 55, 0.28)'
                              : isHighlighted
                                ? 'rgba(212, 175, 55, 0.08)'
                                : 'transparent',
                            borderLeft: isExactLine
                              ? '3px solid var(--gold)'
                              : '3px solid transparent',
                            padding: '1px 8px',
                            borderRadius: isExactLine ? '4px' : '0'
                          }}
                        >
                          <span style={{
                            width: '45px',
                            userSelect: 'none',
                            color: isExactLine ? 'var(--gold)' : 'var(--text-dim)',
                            fontWeight: isExactLine ? 700 : 400,
                            fontSize: '0.74rem',
                            textAlign: 'right',
                            paddingRight: '12px',
                            flexShrink: 0
                          }}>
                            {lineNum}
                          </span>
                          <span style={{
                            whiteSpace: 'pre-wrap',
                            wordBreak: 'break-word',
                            flex: 1,
                            color: isExactLine ? '#FFF' : 'inherit'
                          }}>
                            {lineText || ' '}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          8. MODALE D'INSPECTION DU PROMPT & DES OUTILS DU HARNAIS (L'ARCHIVISTE)
         ========================================================================= */}
      {inspectingPrompt && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0,0,0,0.8)',
          backdropFilter: 'blur(5px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 80
        }}>
          <div style={{
            background: 'var(--surface)',
            border: '1px solid var(--border-gold)',
            borderRadius: '14px',
            width: '780px',
            maxWidth: '92vw',
            maxHeight: '85vh',
            display: 'flex',
            flexDirection: 'column',
            boxShadow: '0 20px 50px rgba(0,0,0,0.85)'
          }}>
            {/* Header */}
            <div style={{
              padding: '16px 20px',
              borderBottom: '1px solid var(--border-subtle)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              background: 'var(--surface-elevated)',
              borderTopLeftRadius: '14px',
              borderTopRightRadius: '14px'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--gold)' }}>
                <Terminal size={18} />
                <span style={{ fontWeight: 700, fontSize: '1rem', fontFamily: 'var(--font-title)', letterSpacing: '0.03em' }}>
                  Inspection du Prompt & des Outils de L'Archiviste
                </span>
              </div>
              <button
                onClick={() => setInspectingPrompt(null)}
                style={{ color: 'var(--text-dim)', fontSize: '1.2rem', padding: '4px' }}
              >
                ✕
              </button>
            </div>

            {/* Contenu de l'inspection */}
            <div style={{ padding: '20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px', flex: 1 }}>

              {/* Modèle */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', background: 'rgba(212, 175, 55, 0.05)', padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--border-gold)' }}>
                <Bot size={15} color="var(--gold)" />
                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Modèle sollicité :</span>
                <span style={{ fontSize: '0.82rem', fontFamily: 'var(--font-mono)', color: 'var(--gold)', fontWeight: 600 }}>
                  {inspectingPrompt.model || 'Non spécifié'}
                </span>
              </div>

              {/* Outils mobilisés */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <span style={{ fontSize: '0.74rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-dim)', letterSpacing: '0.05em' }}>
                  Outils & Pipelines mobilisés par l'Agent :
                </span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  {inspectingPrompt.tools && inspectingPrompt.tools.length > 0 ? (
                    inspectingPrompt.tools.map((t, i) => (
                      <span
                        key={i}
                        style={{
                          fontSize: '0.74rem',
                          fontFamily: 'var(--font-mono)',
                          padding: '4px 10px',
                          borderRadius: '6px',
                          background: 'var(--surface-elevated)',
                          border: '1px solid var(--border)',
                          color: 'var(--text-main)'
                        }}
                      >
                        ⚡ {t}
                      </span>
                    ))
                  ) : (
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>Index Hybride Tantivy + Graphe de Connaissances SQLite</span>
                  )}
                </div>
              </div>

              {/* Prompt brut complet */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', flex: 1 }}>
                <span style={{ fontSize: '0.74rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-dim)', letterSpacing: '0.05em' }}>
                  Prompt Complet transmis au Modèle (Instruction Système + Contexte Canonique + Requête) :
                </span>
                <pre style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: '0.78rem',
                  lineHeight: '1.6',
                  color: 'var(--text-main)',
                  background: 'rgba(0,0,0,0.5)',
                  padding: '14px 16px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-subtle)',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  maxHeight: '340px',
                  overflowY: 'auto'
                }}>
                  {inspectingPrompt.prompt}
                </pre>
              </div>

            </div>

            {/* Footer */}
            <div style={{
              padding: '12px 20px',
              borderTop: '1px solid var(--border-subtle)',
              display: 'flex',
              justifyContent: 'flex-end',
              background: 'var(--surface-elevated)',
              borderBottomLeftRadius: '14px',
              borderBottomRightRadius: '14px'
            }}>
              <button
                onClick={() => setInspectingPrompt(null)}
                style={{
                  background: 'var(--gold)',
                  color: '#0B0C10',
                  fontWeight: 700,
                  padding: '6px 18px',
                  borderRadius: '6px',
                  fontSize: '0.82rem'
                }}
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          9. MODALE DE GESTION DES TAGS SÉMANTIQUES (CANONIQUES + PERSONNALISÉS)
         ========================================================================= */}
      {isTagManagerOpen && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(5, 7, 11, 0.82)',
          backdropFilter: 'blur(6px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 85,
          padding: '16px'
        }}>
          <div style={{
            width: 'min(760px, 95vw)',
            maxHeight: '88vh',
            background: 'var(--surface)',
            border: '1px solid rgba(59, 130, 246, 0.4)',
            borderRadius: '14px',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            boxShadow: '0 24px 60px rgba(0, 0, 0, 0.85)'
          }}>
            <div style={{
              padding: '16px 22px',
              borderBottom: '1px solid var(--border-subtle)',
              background: 'var(--surface-container-lowest)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Tag size={18} color="var(--cobalt-light)" />
                <div>
                  <div style={{ fontWeight: 700, fontSize: '1.05rem', color: 'var(--text-main)' }}>
                    {t(uiLocale, 'tagManagerTitle')}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>
                    {t(uiLocale, 'tagManagerSubtitle')}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsTagManagerOpen(false)}
                style={{ padding: '6px', borderRadius: '8px', background: 'var(--surface-elevated)', border: '1px solid var(--border)', color: 'var(--text-muted)' }}
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: '18px' }}>
              {/* Built-in tags */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ fontSize: '0.72rem', fontFamily: 'var(--font-mono)', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: 700 }}>
                  {t(uiLocale, 'builtinTagsTitle')}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '8px' }}>
                  {sourceTagDefinitions.filter((d) => d.is_builtin).map((def) => {
                    const st = getTagStyle(def);
                    return (
                      <div key={def.id} style={{ padding: '9px 12px', borderRadius: '8px', background: 'var(--surface-elevated)', border: `1px solid ${st.border}`, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                          <span style={{ fontSize: '0.84rem', fontWeight: 700, color: st.text }}>
                            {getTagLabel(def, def.id, uiLocale)}
                          </span>
                          <code style={{ fontSize: '0.68rem', color: 'var(--text-dim)' }}>{def.id}</code>
                        </div>
                        <div style={{ fontSize: '0.7rem', fontFamily: 'var(--font-mono)', color: 'var(--text-dim)', display: 'flex', justifyContent: 'space-between' }}>
                          <span>{def.target_workflows.join(', ')}</span>
                          {def.gm_only && <span style={{ color: '#fca5a5' }}>{t(uiLocale, 'gmOnlyBadge')}</span>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Custom user tags */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ fontSize: '0.72rem', fontFamily: 'var(--font-mono)', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: 700 }}>
                  {t(uiLocale, 'customTagsTitle')}
                </div>
                {sourceTagDefinitions.filter((d) => !d.is_builtin).length === 0 ? (
                  <div style={{ padding: '12px', borderRadius: '8px', background: 'var(--surface-container-lowest)', border: '1px dashed var(--border)', color: 'var(--text-dim)', fontSize: '0.8rem' }}>
                    {t(uiLocale, 'noCustomTags')}
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {sourceTagDefinitions.filter((d) => !d.is_builtin).map((def) => {
                      const st = getTagStyle(def);
                      return (
                        <div key={def.id} style={{ padding: '9px 12px', borderRadius: '8px', background: 'var(--surface-elevated)', border: `1px solid ${st.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                            <span style={{ fontWeight: 700, color: st.text, fontSize: '0.86rem' }}>
                              {getTagLabel(def, def.id, uiLocale)}
                            </span>
                            <code style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>{def.id}</code>
                            <span style={{ fontSize: '0.72rem', fontFamily: 'var(--font-mono)', color: 'var(--text-dim)' }}>
                              [{def.target_workflows.join(', ')}]
                            </span>
                            {def.gm_only && (
                              <span style={{ fontSize: '0.68rem', color: '#fca5a5', border: '1px solid rgba(248, 113, 113, 0.4)', borderRadius: '4px', padding: '1px 5px' }}>
                                {t(uiLocale, 'gmOnlyBadge')}
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomTag(def.id)}
                            style={{ padding: '4px 10px', borderRadius: '6px', background: 'rgba(239, 68, 68, 0.14)', border: '1px solid rgba(239, 68, 68, 0.4)', color: '#fca5a5', fontSize: '0.74rem', fontWeight: 600 }}
                          >
                            {t(uiLocale, 'deleteTag')}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Create custom tag form */}
              <form
                onSubmit={handleSaveCustomTag}
                style={{
                  background: 'var(--surface-container-lowest)',
                  border: '1px solid var(--border)',
                  borderRadius: '10px',
                  padding: '14px 16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px'
                }}
              >
                <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--gold)' }}>
                  {t(uiLocale, 'createTagTitle')}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.72rem', color: 'var(--text-dim)', marginBottom: '4px' }}>
                      {t(uiLocale, 'tagDisplayLabel')}
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: Bestiaire, Artefacts, Rumeurs..."
                      value={newTagLabel}
                      onChange={(e) => {
                        setNewTagLabel(e.target.value);
                        if (!newTagId) {
                          // preview auto-slug in placeholder cleanly
                        }
                      }}
                      style={{ width: '100%', padding: '7px 10px', borderRadius: '6px', background: 'var(--canvas)', border: '1px solid var(--border)', fontSize: '0.82rem' }}
                      required
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.72rem', color: 'var(--text-dim)', marginBottom: '4px' }}>
                      {t(uiLocale, 'tagTechnicalId')}
                    </label>
                    <input
                      type="text"
                      placeholder={toEnglishSnakeCase(newTagLabel) || 'bestiary_monsters'}
                      value={newTagId}
                      onChange={(e) => setNewTagId(e.target.value)}
                      style={{ width: '100%', padding: '7px 10px', borderRadius: '6px', background: 'var(--canvas)', border: '1px solid var(--border)', fontSize: '0.82rem', fontFamily: 'var(--font-mono)', color: 'var(--cobalt-light)' }}
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontSize: '0.74rem', color: 'var(--text-dim)' }}>{t(uiLocale, 'tagColor')} :</span>
                    {Object.entries(TAG_COLOR_STYLES).map(([colorName, st]) => (
                      <button
                        key={colorName}
                        type="button"
                        onClick={() => setNewTagColor(colorName)}
                        style={{
                          width: '20px',
                          height: '20px',
                          borderRadius: '50%',
                          background: st.dot,
                          border: newTagColor === colorName ? '2px solid #fff' : '2px solid transparent',
                          boxShadow: newTagColor === colorName ? `0 0 0 2px ${st.border}` : 'none'
                        }}
                        title={colorName}
                      />
                    ))}
                  </div>

                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', color: 'var(--text-muted)', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={newTagGmOnly}
                      onChange={(e) => setNewTagGmOnly(e.target.checked)}
                    />
                    <span>{t(uiLocale, 'tagGmOnly')}</span>
                  </label>
                </div>

                <div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)', marginBottom: '6px' }}>
                    {t(uiLocale, 'tagTargetWorkflows')}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    {['WF-01', 'WF-02', 'WF-03', 'WF-04', 'WF-05', 'WF-06', 'WF-07', 'WF-08'].map((wf) => {
                      const active = newTagWorkflows.includes(wf);
                      return (
                        <button
                          key={wf}
                          type="button"
                          onClick={() =>
                            setNewTagWorkflows((prev) =>
                              prev.includes(wf) ? prev.filter((x) => x !== wf) : [...prev, wf],
                            )
                          }
                          style={{
                            padding: '3px 8px',
                            borderRadius: '5px',
                            fontFamily: 'var(--font-mono)',
                            fontSize: '0.72rem',
                            background: active ? 'rgba(59, 130, 246, 0.22)' : 'var(--surface-elevated)',
                            border: `1px solid ${active ? 'rgba(59, 130, 246, 0.5)' : 'var(--border)'}`,
                            color: active ? 'var(--cobalt-light)' : 'var(--text-dim)'
                          }}
                        >
                          {wf}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {tagManagerError && (
                  <div style={{ fontSize: '0.76rem', color: '#f87171' }}>{tagManagerError}</div>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setIsTagManagerOpen(false)}
                    style={{ padding: '7px 14px', borderRadius: '6px', background: 'var(--surface-elevated)', border: '1px solid var(--border)', color: 'var(--text-muted)', fontSize: '0.8rem' }}
                  >
                    {t(uiLocale, 'close')}
                  </button>
                  <button
                    type="submit"
                    style={{ padding: '7px 16px', borderRadius: '6px', background: 'var(--gold)', color: '#0B0C10', fontWeight: 700, fontSize: '0.8rem' }}
                  >
                    {t(uiLocale, 'createTagSubmit')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* MODALE DE PARAMÈTRES DE L'UNIVERS (NOM, SYSTÈME, CONFIDENTIALITÉ + GARDE-FOUS) */}
      {isUniverseSettingsOpen && (() => {
        const origFam = getSystemFamily(originalUniverseSystemId);
        const nextFam = getSystemFamily(universeSettingsForm.system_id);
        const isMajorSystemChange = origFam !== nextFam;
        const isSameFamilyEditionChange =
          !isMajorSystemChange &&
          originalUniverseSystemId !== universeSettingsForm.system_id;
        const isRelaxingPrivacy =
          originalUniversePrivacyMode === 'strict_local' &&
          universeSettingsForm.privacy_mode === 'hybrid';
        const saveBlocked = isSavingUniverseSettings || (isMajorSystemChange && !confirmSystemChange);

        const sysLabel = (id: string) => {
          switch (id) {
            case 'shadowrun_6e':
              return 'Shadowrun 6e Édition';
            case 'shadowrun_anarchy':
              return 'Shadowrun : Anarchy';
            case 'ars_magica_5e':
              return 'Ars Magica 5e';
            case 'dnd_5e_2014':
              return 'D&D 5e (Édition 2014)';
            case 'dnd_5e_2024':
              return 'D&D 5e (Édition 2024)';
            default:
              return 'Générique / Libre';
          }
        };

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="universe-settings-title"
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 999,
              background: 'rgba(6, 9, 14, 0.78)',
              backdropFilter: 'blur(6px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '20px',
            }}
          >
            <div
              style={{
                width: '100%',
                maxWidth: '580px',
                maxHeight: '90vh',
                overflowY: 'auto',
                background: 'var(--surface-container-low)',
                border: '1px solid var(--border-gold)',
                borderRadius: '14px',
                padding: '22px 24px',
                boxShadow: '0 24px 64px rgba(0,0,0,0.65)',
                display: 'flex',
                flexDirection: 'column',
                gap: '16px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Settings size={18} color="var(--gold)" />
                  <h3 id="universe-settings-title" style={{ margin: 0, fontSize: '1.05rem', color: 'var(--text-main)' }}>
                    Paramètres de l&apos;univers
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsUniverseSettingsOpen(false)}
                  aria-label="Fermer"
                  style={{ background: 'transparent', border: 'none', color: 'var(--text-dim)', cursor: 'pointer' }}
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSaveUniverseSettings} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                  <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                    Nom de l&apos;univers
                  </span>
                  <input
                    type="text"
                    required
                    value={universeSettingsForm.name}
                    onChange={(e) =>
                      setUniverseSettingsForm((prev) => ({ ...prev, name: e.target.value }))
                    }
                    style={{
                      padding: '8px 11px',
                      borderRadius: '7px',
                      background: 'var(--surface-container-lowest)',
                      border: '1px solid var(--border)',
                      color: 'var(--text-main)',
                      fontSize: '0.88rem',
                    }}
                  />
                </label>

                <label style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                  <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                    Description / Pitch (manifeste <code>theater.yaml</code>)
                  </span>
                  <textarea
                    rows={3}
                    value={universeSettingsForm.description}
                    onChange={(e) =>
                      setUniverseSettingsForm((prev) => ({ ...prev, description: e.target.value }))
                    }
                    placeholder="Courte description du contexte et des thèmes de la campagne…"
                    style={{
                      padding: '8px 11px',
                      borderRadius: '7px',
                      background: 'var(--surface-container-lowest)',
                      border: '1px solid var(--border)',
                      color: 'var(--text-main)',
                      fontSize: '0.84rem',
                      resize: 'vertical',
                    }}
                  />
                </label>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                    <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                      Système de règles
                    </span>
                    <select
                      value={universeSettingsForm.system_id}
                      onChange={(e) => {
                        setUniverseSettingsForm((prev) => ({ ...prev, system_id: e.target.value }));
                        setConfirmSystemChange(false);
                      }}
                      style={{
                        padding: '8px 10px',
                        borderRadius: '7px',
                        background: 'var(--surface-container-lowest)',
                        border: isMajorSystemChange
                          ? '1px solid rgba(239, 68, 68, 0.7)'
                          : '1px solid var(--border)',
                        color: 'var(--text-main)',
                        fontSize: '0.84rem',
                      }}
                    >
                      <option value="shadowrun_6e">Shadowrun 6e Édition</option>
                      <option value="shadowrun_anarchy">Shadowrun : Anarchy</option>
                      <option value="ars_magica_5e">Ars Magica 5e</option>
                      <option value="dnd_5e_2014">D&amp;D 5e (Édition 2014)</option>
                      <option value="dnd_5e_2024">D&amp;D 5e (Édition 2024)</option>
                      <option value="generic">Générique / Libre</option>
                    </select>
                  </label>

                  <label style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                    <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                      Confidentialité &amp; IA
                    </span>
                    <select
                      value={universeSettingsForm.privacy_mode}
                      onChange={(e) =>
                        setUniverseSettingsForm((prev) => ({
                          ...prev,
                          privacy_mode: e.target.value === 'hybrid' ? 'hybrid' : 'strict_local',
                        }))
                      }
                      style={{
                        padding: '8px 10px',
                        borderRadius: '7px',
                        background: 'var(--surface-container-lowest)',
                        border: '1px solid var(--border)',
                        color: 'var(--text-main)',
                        fontSize: '0.84rem',
                      }}
                    >
                      <option value="strict_local">Local Strict (aucune requête Cloud)</option>
                      <option value="hybrid">Hybride (Modèles locaux + Cloud autorisés)</option>
                    </select>
                  </label>
                </div>

                {isMajorSystemChange && (
                  <div
                    role="alert"
                    style={{
                      padding: '12px 14px',
                      borderRadius: '8px',
                      background: 'rgba(239, 68, 68, 0.12)',
                      border: '1px solid rgba(239, 68, 68, 0.55)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                      fontSize: '0.8rem',
                      color: '#fecaca',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, color: '#fca5a5' }}>
                      <AlertTriangle size={16} />
                      <span>
                        Attention : changement majeur de système ({sysLabel(originalUniverseSystemId)} → {sysLabel(universeSettingsForm.system_id)})
                      </span>
                    </div>
                    <ul style={{ margin: 0, paddingLeft: '18px', lineHeight: 1.45 }}>
                      <li>
                        <strong>{personae.length} fiche(s) existante(s)</strong> (attributs, compétences, Karma/XP) conserveront leurs données actuelles mais seront affichées et validées avec le nouveau schéma.
                      </li>
                      <li>
                        <strong>{sourcesList.length} document(s) source(s)</strong> : le scanner d&apos;entités (statblocks, archétypes, contacts) et les invites de L&apos;Archiviste basculeront vers les règles de <strong>{sysLabel(universeSettingsForm.system_id)}</strong>.
                      </li>
                    </ul>
                    <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', marginTop: '2px', cursor: 'pointer', color: '#fee2e2', fontWeight: 600 }}>
                      <input
                        type="checkbox"
                        checked={confirmSystemChange}
                        onChange={(e) => setConfirmSystemChange(e.target.checked)}
                        style={{ marginTop: '3px' }}
                      />
                      <span>Je comprends les impacts et je souhaite tout de même changer de système de règles.</span>
                    </label>
                  </div>
                )}

                {isSameFamilyEditionChange && (
                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: '8px',
                      background: 'rgba(245, 158, 11, 0.12)',
                      border: '1px solid rgba(245, 158, 11, 0.45)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      fontSize: '0.78rem',
                      color: '#fde68a',
                    }}
                  >
                    <AlertTriangle size={15} />
                    <span>
                      Changement d&apos;édition au sein de la même famille ({sysLabel(originalUniverseSystemId)} → {sysLabel(universeSettingsForm.system_id)}). Les fiches existantes restent compatibles.
                    </span>
                  </div>
                )}

                {isRelaxingPrivacy && (
                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: '8px',
                      background: 'rgba(59, 130, 246, 0.12)',
                      border: '1px solid rgba(59, 130, 246, 0.45)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      fontSize: '0.78rem',
                      color: '#bfdbfe',
                    }}
                  >
                    <Shield size={15} />
                    <span>
                      Le passage en mode <strong>Hybride</strong> autorise l&apos;envoi d&apos;extraits aux fournisseurs Cloud si vous en sélectionnez un dans L&apos;Archiviste ou l&apos;extracteur.
                    </span>
                  </div>
                )}

                {universeSettingsFeedback && (
                  <div
                    style={{
                      fontSize: '0.78rem',
                      color: universeSettingsFeedback.kind === 'err' ? '#fca5a5' : '#6ee7b7',
                    }}
                  >
                    {universeSettingsFeedback.text}
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', paddingTop: '4px' }}>
                  <button
                    type="button"
                    onClick={() => setIsUniverseSettingsOpen(false)}
                    style={{
                      padding: '8px 14px',
                      borderRadius: '6px',
                      background: 'var(--surface-elevated)',
                      border: '1px solid var(--border)',
                      color: 'var(--text-muted)',
                      fontSize: '0.82rem',
                      cursor: 'pointer',
                    }}
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={saveBlocked}
                    style={{
                      padding: '8px 16px',
                      borderRadius: '6px',
                      background: saveBlocked ? 'rgba(212, 175, 55, 0.3)' : 'var(--gold)',
                      color: '#0B0C10',
                      fontWeight: 700,
                      fontSize: '0.82rem',
                      cursor: saveBlocked ? 'not-allowed' : 'pointer',
                      border: 'none',
                    }}
                  >
                    {isSavingUniverseSettings ? 'Enregistrement…' : 'Enregistrer'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

    </div>
  );
}

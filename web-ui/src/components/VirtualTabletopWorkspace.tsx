import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Bot,
  Check,
  Clock,
  Compass,
  Dices,
  Edit2,
  EyeOff,
  FastForward,
  FileText,
  Layers,
  MapPin,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RotateCcw,
  Scale,
  Send,
  Shield,
  Sparkles,
  Swords,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { isCreatureOrNpcPersona } from '../utils/personaUtils';

export interface VttTacticalZone {
  id: string;
  title: string;
  description: string;
  tags: string[];
  occupant_ids: string[];
}

export interface VttMapToken {
  id: string;
  name: string;
  kind: 'pc' | 'npc' | 'creature' | string;
  x: number;
  y: number;
  color: string;
}

export interface VttCombatant {
  id: string;
  name: string;
  kind: 'pc' | 'npc' | 'creature' | string;
  initiative: number;
  physical_damage: number;
  physical_max: number;
  stun_damage: number;
  stun_max: number;
  edge_or_bonus: number;
  conditions: string[];
}

export interface VttClock {
  id: string;
  title: string;
  segments: number;
  filled: number;
  color: 'gold' | 'coral' | 'cobalt' | 'violet' | string;
}

export interface VttSession {
  id: string;
  campaign_name?: string;
  session_number?: number;
  title: string;
  scene_title: string;
  status: 'active' | 'archived' | string;
  participant_ids: string[];
  created_at: string;
  updated_at: string;
  events_count: number;
  initiative_round?: number;
  active_turn_index?: number;
  combatants?: VttCombatant[];
  clocks?: VttClock[];
  board_mode?: 'journal' | 'zones' | 'map' | string;
  zones?: VttTacticalZone[];
  map_image_file?: string | null;
  tokens?: VttMapToken[];
  fog_cells?: string[];
}

export interface VttSessionEvent {
  sequence_id: number;
  timestamp: string;
  event_type: string;
  actor_id: string;
  channel: string;
  summary: string;
  payload: Record<string, any>;
}

export interface VttPersonaEntry {
  id: string;
  name: string;
  archetype?: string;
  sheet_data?: Record<string, any>;
}

export interface VirtualTabletopWorkspaceProps {
  theaterId: string;
  theaterName: string;
  systemId: string;
  personae: VttPersonaEntry[];
  activeRole: 'gm' | 'player';
  sessions: VttSession[];
  onSessionsChange: (sessions: VttSession[]) => void;
}

type DiceMode = 'shadowrun' | 'ars_magica' | 'standard' | 'expression';
type ChannelFilter = 'all' | 'scene' | 'whisper' | 'ooc';

function defaultDiceModeForSystem(systemId: string): DiceMode {
  if (systemId.startsWith('shadowrun')) return 'shadowrun';
  if (systemId.startsWith('ars_magica')) return 'ars_magica';
  return 'standard';
}

function systemBadgeLabel(systemId: string): string {
  if (systemId.startsWith('shadowrun')) return 'Shadowrun 6e';
  if (systemId.startsWith('ars_magica')) return 'Ars Magica 5e';
  if (systemId.startsWith('dnd')) return 'D&D 5e';
  return 'Libre';
}

function diceModeLabel(mode: DiceMode): string {
  switch (mode) {
    case 'shadowrun':
      return 'SR6 (Pool d6)';
    case 'ars_magica':
      return 'Ars Stress';
    case 'expression':
      return 'Formule libre';
    default:
      return 'Dés N×dF';
  }
}

const ParticipantPicker: React.FC<{
  personae: VttPersonaEntry[];
  selectedIds: string[];
  onChange: (next: string[]) => void;
}> = ({ personae, selectedIds, onChange }) => {
  if (personae.length === 0) return null;
  const pcList = personae.filter((p) => !isCreatureOrNpcPersona(p, p.sheet_data));
  const npcList = personae.filter((p) => isCreatureOrNpcPersona(p, p.sheet_data));

  const toggleId = (id: string) => {
    onChange(
      selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id],
    );
  };

  const selectAllPcs = () => {
    const merged = new Set(selectedIds);
    for (const pc of pcList) merged.add(pc.id);
    onChange(Array.from(merged));
  };

  const renderGroup = (
    title: string,
    items: VttPersonaEntry[],
    badgeLabel: string,
    badgeColor: string,
    action?: React.ReactNode,
  ) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <span style={{ fontSize: '0.73rem', fontWeight: 700, color: badgeColor }}>
          {title} ({items.length})
        </span>
        {action}
      </div>
      {items.length === 0 ? (
        <span style={{ fontSize: '0.72rem', color: 'var(--text-dim)', fontStyle: 'italic' }}>
          Aucune fiche dans cette catégorie.
        </span>
      ) : (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {items.map((p) => {
            const checked = selectedIds.includes(p.id);
            return (
              <label
                key={p.id}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '4px 10px',
                  borderRadius: '999px',
                  background: checked ? 'rgba(59, 130, 246, 0.16)' : 'var(--surface-container-lowest)',
                  border: `1px solid ${checked ? 'rgba(59, 130, 246, 0.48)' : 'var(--border)'}`,
                  fontSize: '0.75rem',
                  color: 'var(--text-main)',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleId(p.id)}
                />
                <span>{p.name}</span>
                <span style={{ fontSize: '0.64rem', fontFamily: 'var(--font-mono)', color: badgeColor }}>
                  {badgeLabel}
                </span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: '10px 12px', borderRadius: '8px', background: 'var(--canvas)', border: '1px solid var(--border-subtle)' }}>
      <div style={{ fontSize: '0.73rem', color: 'var(--text-dim)' }}>
        <strong>Acteurs présents à la table</strong> — cochez les PJ et PNJ disponibles dans cette partie (laisser tout décoché pour inclure tout l’univers) :
      </div>
      {renderGroup(
        'Personnages Joueurs (PJ)',
        pcList,
        'PJ',
        '#6ee7b7',
        pcList.length > 0 ? (
          <button
            type="button"
            onClick={selectAllPcs}
            style={{
              padding: '2px 8px',
              borderRadius: '5px',
              border: '1px solid rgba(16, 185, 129, 0.4)',
              background: 'rgba(16, 185, 129, 0.12)',
              color: '#6ee7b7',
              fontSize: '0.69rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Sélectionner tous les PJ
          </button>
        ) : undefined,
      )}
      {renderGroup('PNJ, Contacts & Créatures', npcList, 'PNJ', '#fbbf24')}
    </div>
  );
};

export function extractQuickRolls(
  persona: VttPersonaEntry | undefined,
  mode: DiceMode,
): { label: string; value: number | string }[] {
  if (!persona?.sheet_data) return [];
  const data = persona.sheet_data;
  const out: { label: string; value: number | string }[] = [];
  const pushItem = (label: string, val: unknown, minLimit: number, maxCount: number) => {
    const n = Number(val);
    if (Number.isFinite(n) && n >= minLimit && out.length < maxCount && !out.some((x) => x.label === label)) {
      out.push({ label, value: Math.round(n) });
    }
  };

  const attrObj =
    (data.characteristics && typeof data.characteristics === 'object' ? data.characteristics : null) ??
    (data.attributes && typeof data.attributes === 'object' ? data.attributes : null) ??
    (data.sr6_attributes && typeof data.sr6_attributes === 'object' ? data.sr6_attributes : null) ??
    (data.statblock?.attributes && typeof data.statblock.attributes === 'object'
      ? data.statblock.attributes
      : null);

  if (mode === 'shadowrun') {
    if (attrObj) {
      for (const [k, v] of Object.entries(attrObj)) {
        pushItem(k.replace(/_/g, '/'), v, 1, 6);
      }
    }
    const rawSkills = data.skills ?? data.statblock?.skills;
    if (Array.isArray(rawSkills)) {
      for (const item of rawSkills) {
        if (item && typeof item === 'object' && item.name) {
          pushItem(String(item.name), item.rating ?? item.value ?? 1, 1, 10);
        }
      }
    } else if (rawSkills && typeof rawSkills === 'object') {
      for (const [k, v] of Object.entries(rawSkills)) {
        pushItem(k, v, 1, 10);
      }
    }
  } else if (mode === 'ars_magica') {
    const arts = data.arts && typeof data.arts === 'object' ? data.arts : null;
    if (arts) {
      for (const [k, v] of Object.entries(arts)) {
        pushItem(k, v, -10, 6);
      }
    }
  } else if (attrObj) {
    for (const [k, v] of Object.entries(attrObj)) {
      const n = Number(v);
      if (Number.isFinite(n) && out.length < 6) {
        const mod = n >= 10 ? Math.floor((n - 10) / 2) : n;
        out.push({ label: `${k} (${mod >= 0 ? '+' : ''}${mod})`, value: mod });
      }
    }
  }
  return out;
}

function renderMessageWithMentions(text: string): React.ReactNode {
  const parts = text.split(/(@[\wÀ-ÖØ-öø-ÿ.'-]+)/g);
  return parts.map((part, idx) =>
    part.startsWith('@') && part.length > 1 ? (
      <span
        key={idx}
        style={{
          color: 'var(--cobalt-light)',
          background: 'rgba(59, 130, 246, 0.16)',
          border: '1px solid rgba(59, 130, 246, 0.38)',
          borderRadius: '4px',
          padding: '0 4px',
          fontWeight: 600,
        }}
      >
        {part}
      </span>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    ),
  );
}

export const VirtualTabletopWorkspace: React.FC<VirtualTabletopWorkspaceProps> = ({
  theaterId,
  theaterName,
  systemId,
  personae,
  activeRole,
  sessions,
  onSessionsChange,
}) => {
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    sessions[0]?.id ?? null,
  );
  const [sessionStatusFilter, setSessionStatusFilter] = useState<'active' | 'archived' | 'all'>(
    'active',
  );
  const [isCreatingSession, setIsCreatingSession] = useState(false);
  const [newCampaignName, setNewCampaignName] = useState('');
  const [newSessionNumber, setNewSessionNumber] = useState<number>(1);
  const [newSessionTitle, setNewSessionTitle] = useState('');
  const [newSceneTitle, setNewSceneTitle] = useState('');
  const [newParticipantIds, setNewParticipantIds] = useState<string[]>([]);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editingTitleDraft, setEditingTitleDraft] = useState('');
  const [isEditingTableDetails, setIsEditingTableDetails] = useState(false);
  const [editTableForm, setEditTableForm] = useState<{
    campaign_name: string;
    title: string;
    session_number: number;
    scene_title: string;
    participant_ids: string[];
  }>({
    campaign_name: '',
    title: '',
    session_number: 1,
    scene_title: '',
    participant_ids: [],
  });

  const [events, setEvents] = useState<VttSessionEvent[]>([]);
  const [isLoadingEvents, setIsLoadingEvents] = useState(false);
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>('all');
  const [composeChannel, setComposeChannel] = useState<'scene' | 'whisper' | 'ooc'>('scene');
  const [activeSpeaker, setActiveSpeaker] = useState<string>('MJ');
  const [whisperRecipient, setWhisperRecipient] = useState<string>('');
  const [messageInput, setMessageInput] = useState('');

  const [diceMode, setDiceMode] = useState<DiceMode>(() => defaultDiceModeForSystem(systemId));
  const [rollLabel, setRollLabel] = useState('Test d’action');
  const [srPoolSize, setSrPoolSize] = useState<number>(8);
  const [arsBotchDice, setArsBotchDice] = useState<number>(1);
  const [stdCount, setStdCount] = useState<number>(1);
  const [stdSides, setStdSides] = useState<number>(20);
  const [stdModifier, setStdModifier] = useState<number>(0);
  const [exprInput, setExprInput] = useState<string>('2d6+3');
  const [thresholdInput, setThresholdInput] = useState<string>('');
  const [physicalOverrideInput, setPhysicalOverrideInput] = useState<string>('');
  const [isRolling, setIsRolling] = useState(false);
  const [vttError, setVttError] = useState<string | null>(null);

  // VTT-2: Combat tracker, Monitors, Clocks & AI Copilot
  const [rightTab, setRightTab] = useState<'sheet' | 'dice' | 'combat' | 'copilot'>('dice');
  const [isLeftDrawerCollapsed, setIsLeftDrawerCollapsed] = useState(false);
  const [comboAttr, setComboAttr] = useState<string>('');
  const [comboSkill, setComboSkill] = useState<string>('');
  const [newClockTitle, setNewClockTitle] = useState('');
  const [newClockSegments, setNewClockSegments] = useState<number>(6);
  const [newClockColor, setNewClockColor] = useState<'coral' | 'gold' | 'cobalt' | 'violet'>('coral');
  const [copilotAgent, setCopilotAgent] = useState<'director' | 'arbiter'>('director');
  const [copilotPrompt, setCopilotPrompt] = useState('');
  const [copilotDraft, setCopilotDraft] = useState('');
  const [copilotModelUsed, setCopilotModelUsed] = useState<string | null>(null);
  const [copilotCitations, setCopilotCitations] = useState<{ source_file: string; page_number?: number | null; snippet: string }[]>([]);
  const [isCopilotGenerating, setIsCopilotGenerating] = useState(false);

  // VTT-3: Hybrid Board (Zones + 2D Map), Fog of War, Dice Mode UX & SSE Sync
  const [centerView, setCenterView] = useState<'journal' | 'zones' | 'map'>('journal');
  const [showAllDiceModes, setShowAllDiceModes] = useState(false);
  const [newZoneTitle, setNewZoneTitle] = useState('');
  const [newZoneDesc, setNewZoneDesc] = useState('');
  const [newZoneTags, setNewZoneTags] = useState('');
  const [isFogEditMode, setIsFogEditMode] = useState(false);
  const [draggingTokenId, setDraggingTokenId] = useState<string | null>(null);
  const [selectedTokenId, setSelectedTokenId] = useState<string | null>(null);
  const [liveSyncConnected, setLiveSyncConnected] = useState(false);

  useEffect(() => {
    setDiceMode(defaultDiceModeForSystem(systemId));
  }, [systemId]);

  useEffect(() => {
    if (sessions.length === 0) {
      setSelectedSessionId(null);
      setEvents([]);
      return;
    }
    if (!selectedSessionId || !sessions.some((s) => s.id === selectedSessionId)) {
      setSelectedSessionId(sessions[0].id);
    }
  }, [sessions, selectedSessionId]);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === selectedSessionId) ?? null,
    [sessions, selectedSessionId],
  );

  const visibleSessions = useMemo(() => {
    if (sessionStatusFilter === 'all') return sessions;
    return sessions.filter((s) => s.status === sessionStatusFilter);
  }, [sessions, sessionStatusFilter]);

  const sessionParticipants = useMemo(() => {
    if (!activeSession) return [];
    if (activeSession.participant_ids.length === 0) return personae;
    const set = new Set(activeSession.participant_ids);
    const matched = personae.filter((p) => set.has(p.id) || set.has(p.name));
    return matched.length > 0 ? matched : personae;
  }, [activeSession, personae]);

  const selectedPersona = useMemo(
    () => personae.find((p) => p.name === activeSpeaker || p.id === activeSpeaker),
    [personae, activeSpeaker],
  );

  const quickRolls = useMemo(
    () => extractQuickRolls(selectedPersona, diceMode),
    [selectedPersona, diceMode],
  );

  const personaSheetModel = useMemo(() => {
    if (!selectedPersona?.sheet_data) return null;
    const d = selectedPersona.sheet_data;
    const rawAttrs =
      (d.characteristics && typeof d.characteristics === 'object' ? d.characteristics : null) ??
      (d.attributes && typeof d.attributes === 'object' ? d.attributes : null) ??
      (d.sr6_attributes && typeof d.sr6_attributes === 'object' ? d.sr6_attributes : null) ??
      (d.statblock?.attributes && typeof d.statblock.attributes === 'object' ? d.statblock.attributes : null);
    const attrs: { name: string; value: number }[] = [];
    if (rawAttrs) {
      for (const [k, v] of Object.entries(rawAttrs)) {
        const n = Number(v);
        if (Number.isFinite(n)) attrs.push({ name: k.replace(/_/g, '/'), value: n });
      }
    }
    const rawSkills = d.skills ?? d.statblock?.skills;
    const skills: { name: string; rating: number }[] = [];
    if (Array.isArray(rawSkills)) {
      for (const item of rawSkills) {
        if (item && typeof item === 'object' && item.name) {
          skills.push({ name: String(item.name), rating: Number(item.rating ?? item.value ?? 0) || 0 });
        }
      }
    } else if (rawSkills && typeof rawSkills === 'object') {
      for (const [k, v] of Object.entries(rawSkills)) {
        const n = Number(v);
        if (Number.isFinite(n)) skills.push({ name: k, rating: n });
      }
    }
    const identity = d.identity && typeof d.identity === 'object' ? d.identity : {};
    return {
      attrs,
      skills,
      identity,
      description: typeof d.description === 'string' ? d.description : '',
      background: typeof d.background === 'string' ? d.background : '',
      isNpc: isCreatureOrNpcPersona(selectedPersona, d),
    };
  }, [selectedPersona]);

  useEffect(() => {
    if (personaSheetModel) {
      setComboAttr(personaSheetModel.attrs[0]?.name || '');
      setComboSkill(personaSheetModel.skills[0]?.name || '');
    } else {
      setComboAttr('');
      setComboSkill('');
    }
  }, [selectedPersona?.id]);

  const loadSessionEvents = async (sessionId: string) => {
    setIsLoadingEvents(true);
    setVttError(null);
    try {
      const qs = new URLSearchParams({
        role: activeRole,
        actor_id: activeSpeaker,
      });
      const res = await fetch(
        `/api/theaters/${encodeURIComponent(theaterId)}/vtt/sessions/${encodeURIComponent(sessionId)}/events?${qs.toString()}`,
      );
      if (res.ok) {
        const data: VttSessionEvent[] = await res.json();
        setEvents(Array.isArray(data) ? data : []);
      }
    } catch {
      setVttError('Impossible de charger le journal de séance.');
    } finally {
      setIsLoadingEvents(false);
    }
  };

  useEffect(() => {
    if (activeSession?.id) {
      loadSessionEvents(activeSession.id);
    }
  }, [activeSession?.id, activeRole, activeSpeaker, theaterId]);

  // VTT-3: Real-time SSE sync for connected MJ & Player tabs
  useEffect(() => {
    if (!activeSession?.id || typeof EventSource === 'undefined') {
      setLiveSyncConnected(false);
      return;
    }
    const streamUrl = `/api/theaters/${encodeURIComponent(theaterId)}/vtt/sessions/${encodeURIComponent(activeSession.id)}/stream`;
    const es = new EventSource(streamUrl);
    es.addEventListener('vtt_sync', (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(ev.data || '{}');
        if (parsed.type === 'connected') {
          setLiveSyncConnected(true);
        } else if (parsed.type === 'event_added' || parsed.type === 'session_updated') {
          loadSessionEvents(activeSession.id);
          fetch(`/api/theaters/${encodeURIComponent(theaterId)}/vtt/sessions`)
            .then((r) => (r.ok ? r.json() : null))
            .then((list) => {
              if (Array.isArray(list)) onSessionsChange(list);
            })
            .catch(() => {});
        }
      } catch {}
    });
    es.onerror = () => setLiveSyncConnected(false);
    return () => {
      es.close();
      setLiveSyncConnected(false);
    };
  }, [activeSession?.id, theaterId]);

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newSessionTitle.trim();
    if (!title) return;
    setVttError(null);
    try {
      const res = await fetch(
        `/api/theaters/${encodeURIComponent(theaterId)}/vtt/sessions`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            campaign_name: newCampaignName.trim(),
            session_number: Math.max(1, Number(newSessionNumber) || 1),
            title,
            scene_title: newSceneTitle.trim() || 'Prologue',
            participant_ids: newParticipantIds,
          }),
        },
      );
      if (res.ok) {
        const created: VttSession = await res.json();
        onSessionsChange([created, ...sessions]);
        setSelectedSessionId(created.id);
        setSessionStatusFilter('active');
        setNewCampaignName('');
        setNewSessionNumber(1);
        setNewSessionTitle('');
        setNewSceneTitle('');
        setNewParticipantIds([]);
        setIsCreatingSession(false);
      } else {
        setVttError(`Création impossible (HTTP ${res.status}).`);
      }
    } catch {
      setVttError('Erreur réseau lors de la création de la table.');
    }
  };

  const handleUpdateSession = async (
    sessionId: string,
    patch: {
      campaign_name?: string;
      session_number?: number;
      title?: string;
      scene_title?: string;
      status?: string;
      participant_ids?: string[];
      initiative_round?: number;
      active_turn_index?: number;
      combatants?: VttCombatant[];
      clocks?: VttClock[];
      board_mode?: string;
      zones?: VttTacticalZone[];
      tokens?: VttMapToken[];
      fog_cells?: string[];
    },
  ) => {
    try {
      const res = await fetch(
        `/api/theaters/${encodeURIComponent(theaterId)}/vtt/sessions/${encodeURIComponent(sessionId)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        },
      );
      if (res.ok) {
        const updated: VttSession = await res.json();
        onSessionsChange(sessions.map((s) => (s.id === sessionId ? updated : s)));
        setEditingSessionId(null);
      }
    } catch {
      setVttError('Erreur lors de la mise à jour de la session.');
    }
  };

  const combatants = activeSession?.combatants ?? [];
  const clocks = activeSession?.clocks ?? [];
  const zones = activeSession?.zones ?? [];
  const tokens = activeSession?.tokens ?? [];
  const fogCells = activeSession?.fog_cells ?? [];
  const initiativeRound = activeSession?.initiative_round ?? 1;
  const activeTurnIndex = activeSession?.active_turn_index ?? 0;

  const mentionMatch = messageInput.match(/@([^\s@]*)$/);
  const mentionQuery = mentionMatch ? mentionMatch[1].toLowerCase() : null;
  const allMentionActors = useMemo(
    () => ['MJ', ...sessionParticipants.map((p) => p.name)],
    [sessionParticipants],
  );
  const mentionSuggestions = useMemo(() => {
    if (mentionQuery === null) return [];
    return allMentionActors.filter((name) =>
      name.toLowerCase().includes(mentionQuery),
    );
  }, [mentionQuery, allMentionActors]);

  const handleInsertMention = (name: string) => {
    setMessageInput((prev) => prev.replace(/@([^\s@]*)$/, `@${name} `));
  };

  const handleAddZone = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession || !newZoneTitle.trim()) return;
    const created: VttTacticalZone = {
      id: `zone-${Date.now().toString(36)}`,
      title: newZoneTitle.trim(),
      description: newZoneDesc.trim(),
      tags: newZoneTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      occupant_ids: [],
    };
    setNewZoneTitle('');
    setNewZoneDesc('');
    setNewZoneTags('');
    handleUpdateSession(activeSession.id, { zones: [...zones, created] });
  };

  const handleMoveActorToZone = (zoneId: string, actorName: string) => {
    if (!activeSession) return;
    const nextZones = zones.map((z) => {
      const cleaned = z.occupant_ids.filter((x) => x !== actorName);
      if (z.id === zoneId) {
        return { ...z, occupant_ids: [...cleaned, actorName] };
      }
      return { ...z, occupant_ids: cleaned };
    });
    handleUpdateSession(activeSession.id, { zones: nextZones });
  };

  const handleUploadMapFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeSession) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) return;
      try {
        const res = await fetch(
          `/api/theaters/${encodeURIComponent(theaterId)}/vtt/sessions/${encodeURIComponent(activeSession.id)}/map`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ file_name: file.name, data_base64: result }),
          },
        );
        if (res.ok) {
          const updated: VttSession = await res.json();
          onSessionsChange(sessions.map((s) => (s.id === activeSession.id ? updated : s)));
        }
      } catch {
        setVttError('Impossible d’importer la carte 2D.');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handlePopulateMapTokens = () => {
    if (!activeSession) return;
    const existingIds = new Set(tokens.map((t) => t.id));
    const additions: VttMapToken[] = sessionParticipants
      .filter((p) => !existingIds.has(p.id))
      .map((p, idx) => {
        const isNpc = isCreatureOrNpcPersona(p, p.sheet_data);
        return {
          id: p.id,
          name: p.name,
          kind: isNpc ? 'npc' : 'pc',
          x: 15 + ((tokens.length + idx) % 6) * 14,
          y: isNpc ? 28 : 72,
          color: isNpc ? '#f59e0b' : '#10b981',
        };
      });
    if (additions.length > 0) {
      handleUpdateSession(activeSession.id, { tokens: [...tokens, ...additions] });
    }
  };

  const handleToggleFogCell = (cellKey: string) => {
    if (!activeSession || activeRole !== 'gm') return;
    const exists = fogCells.includes(cellKey);
    const next = exists ? fogCells.filter((c) => c !== cellKey) : [...fogCells, cellKey];
    handleUpdateSession(activeSession.id, { fog_cells: next });
  };

  const handleImportCombatants = () => {
    if (!activeSession) return;
    const existingIds = new Set(combatants.map((c) => c.id));
    const additions: VttCombatant[] = sessionParticipants
      .filter((p) => !existingIds.has(p.id))
      .map((p) => {
        const isNpc = isCreatureOrNpcPersona(p, p.sheet_data);
        const cat = p.sheet_data?.persona_category;
        return {
          id: p.id,
          name: p.name,
          kind: cat === 'creature' ? 'creature' : isNpc ? 'npc' : 'pc',
          initiative: 10,
          physical_damage: 0,
          physical_max: systemId.startsWith('dnd') ? 24 : 10,
          stun_damage: 0,
          stun_max: 10,
          edge_or_bonus: 0,
          conditions: [],
        };
      });
    if (additions.length > 0) {
      handleUpdateSession(activeSession.id, { combatants: [...combatants, ...additions] });
    }
  };

  const handleSortCombatants = () => {
    if (!activeSession || combatants.length === 0) return;
    const sorted = [...combatants].sort((a, b) => b.initiative - a.initiative);
    handleUpdateSession(activeSession.id, { combatants: sorted, active_turn_index: 0 });
  };

  const handleNextTurn = () => {
    if (!activeSession || combatants.length === 0) return;
    const nextIdx = activeTurnIndex + 1;
    if (nextIdx >= combatants.length) {
      handleUpdateSession(activeSession.id, {
        active_turn_index: 0,
        initiative_round: initiativeRound + 1,
      });
    } else {
      handleUpdateSession(activeSession.id, { active_turn_index: nextIdx });
    }
  };

  const handleAdjustMonitor = (
    combatantId: string,
    field: 'physical_damage' | 'stun_damage',
    delta: number,
  ) => {
    if (!activeSession) return;
    const next = combatants.map((c) => {
      if (c.id !== combatantId) return c;
      const maxVal = field === 'physical_damage' ? c.physical_max : c.stun_max;
      const updatedVal = Math.max(0, Math.min(maxVal, c[field] + delta));
      return { ...c, [field]: updatedVal };
    });
    handleUpdateSession(activeSession.id, { combatants: next });
  };

  const handleToggleCondition = (combatantId: string, cond: string) => {
    if (!activeSession) return;
    const next = combatants.map((c) => {
      if (c.id !== combatantId) return c;
      const has = c.conditions.includes(cond);
      return {
        ...c,
        conditions: has ? c.conditions.filter((x) => x !== cond) : [...c.conditions, cond],
      };
    });
    handleUpdateSession(activeSession.id, { combatants: next });
  };

  const handleAddClock = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession || !newClockTitle.trim()) return;
    const created: VttClock = {
      id: `clk-${Date.now().toString(36)}`,
      title: newClockTitle.trim(),
      segments: newClockSegments,
      filled: 0,
      color: newClockColor,
    };
    setNewClockTitle('');
    handleUpdateSession(activeSession.id, { clocks: [...clocks, created] });
  };

  const handleAskCopilot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession || !copilotPrompt.trim() || isCopilotGenerating) return;
    setIsCopilotGenerating(true);
    setVttError(null);
    try {
      const activeActorName = combatants[activeTurnIndex]?.name;
      const sceneCtx = combatants.length > 0
        ? `Tour ${initiativeRound}, actif : ${activeActorName || 'Aucun'}.`
        : undefined;
      const res = await fetch(
        `/api/theaters/${encodeURIComponent(theaterId)}/vtt/sessions/${encodeURIComponent(activeSession.id)}/copilot`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            agent: copilotAgent,
            prompt: copilotPrompt.trim(),
            scene_context: sceneCtx,
          }),
        },
      );
      if (res.ok) {
        const data: {
          draft: string;
          citations?: { source_file: string; page_number?: number | null; snippet: string }[];
          model_used?: string | null;
        } = await res.json();
        setCopilotDraft(data.draft || '');
        setCopilotCitations(Array.isArray(data.citations) ? data.citations : []);
        setCopilotModelUsed(data.model_used || null);
      } else {
        setVttError(`Copilote indisponible (HTTP ${res.status}).`);
      }
    } catch {
      setVttError('Erreur réseau lors de l’appel au Copilote IA.');
    } finally {
      setIsCopilotGenerating(false);
    }
  };

  const handlePublishCopilotDraft = async () => {
    if (!activeSession || !copilotDraft.trim()) return;
    try {
      const res = await fetch(
        `/api/theaters/${encodeURIComponent(theaterId)}/vtt/sessions/${encodeURIComponent(activeSession.id)}/events`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            channel: 'scene',
            event_type: 'narration',
            actor_id: copilotAgent === 'director' ? 'MJ (Metteur en Scène)' : 'Légiste (Arbitrage)',
            text: copilotDraft.trim(),
          }),
        },
      );
      if (res.ok) {
        const entry: VttSessionEvent = await res.json();
        setEvents((prev) => [...prev, entry]);
        onSessionsChange(
          sessions.map((s) =>
            s.id === activeSession.id
              ? { ...s, events_count: s.events_count + 1, updated_at: entry.timestamp }
              : s,
          ),
        );
        setCopilotDraft('');
        setCopilotCitations([]);
      }
    } catch {
      setVttError('Erreur lors de la publication dans la Scène.');
    }
  };

  const handleDeleteSession = async (sessionId: string) => {
    try {
      const res = await fetch(
        `/api/theaters/${encodeURIComponent(theaterId)}/vtt/sessions/${encodeURIComponent(sessionId)}`,
        { method: 'DELETE' },
      );
      if (res.ok) {
        onSessionsChange(sessions.filter((s) => s.id !== sessionId));
      }
    } catch {
      setVttError('Erreur lors de la suppression de la session.');
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession || !messageInput.trim()) return;
    const targetRecipient =
      composeChannel === 'whisper'
        ? whisperRecipient || sessionParticipants[0]?.name || ''
        : undefined;
    try {
      const res = await fetch(
        `/api/theaters/${encodeURIComponent(theaterId)}/vtt/sessions/${encodeURIComponent(activeSession.id)}/events`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            channel: composeChannel,
            event_type: composeChannel === 'scene' ? 'narration' : 'channel_message',
            actor_id: activeSpeaker,
            recipient_id: targetRecipient,
            text: messageInput.trim(),
          }),
        },
      );
      if (res.ok) {
        const entry: VttSessionEvent = await res.json();
        setEvents((prev) => [...prev, entry]);
        onSessionsChange(
          sessions.map((s) =>
            s.id === activeSession.id
              ? { ...s, events_count: s.events_count + 1, updated_at: entry.timestamp }
              : s,
          ),
        );
        setMessageInput('');
      }
    } catch {
      setVttError('Erreur lors de l’envoi du message.');
    }
  };

  const handleRollDice = async (overrideLabel?: string, overridePoolOrMod?: number) => {
    if (!activeSession || isRolling) return;
    setIsRolling(true);
    setVttError(null);
    const thVal = thresholdInput.trim() !== '' ? Number(thresholdInput) : undefined;
    const physVal =
      physicalOverrideInput.trim() !== '' ? Number(physicalOverrideInput) : undefined;
    const effPool =
      diceMode === 'shadowrun' && typeof overridePoolOrMod === 'number'
        ? overridePoolOrMod
        : srPoolSize;
    const effMod =
      diceMode !== 'shadowrun' && typeof overridePoolOrMod === 'number'
        ? overridePoolOrMod
        : stdModifier;

    try {
      const res = await fetch(
        `/api/theaters/${encodeURIComponent(theaterId)}/vtt/sessions/${encodeURIComponent(activeSession.id)}/roll`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: diceMode,
            actor_id: activeSpeaker,
            label: (overrideLabel || rollLabel || 'Jet de dés').trim(),
            pool_size: effPool,
            botch_dice: arsBotchDice,
            count: stdCount,
            sides: stdSides,
            modifier: effMod,
            expression: exprInput,
            threshold: Number.isFinite(thVal) ? thVal : undefined,
            physical_override: Number.isFinite(physVal) ? physVal : undefined,
            channel: composeChannel,
          }),
        },
      );
      if (res.ok) {
        const data: { entry: VttSessionEvent } = await res.json();
        setEvents((prev) => [...prev, data.entry]);
        setPhysicalOverrideInput('');
        onSessionsChange(
          sessions.map((s) =>
            s.id === activeSession.id
              ? { ...s, events_count: s.events_count + 1, updated_at: data.entry.timestamp }
              : s,
          ),
        );
      } else {
        setVttError(`Erreur lors du jet de dés (${await res.text()}).`);
      }
    } catch {
      setVttError('Impossible de joindre le moteur dramatis-machina.');
    } finally {
      setIsRolling(false);
    }
  };

  const handleRewind = async () => {
    if (!activeSession || events.length === 0) return;
    try {
      const res = await fetch(
        `/api/theaters/${encodeURIComponent(theaterId)}/vtt/sessions/${encodeURIComponent(activeSession.id)}/rewind`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ turns_to_rewind: 1 }),
        },
      );
      if (res.ok) {
        await loadSessionEvents(activeSession.id);
        onSessionsChange(
          sessions.map((s) =>
            s.id === activeSession.id
              ? { ...s, events_count: Math.max(0, s.events_count - 1) }
              : s,
          ),
        );
      }
    } catch {
      setVttError('Impossible de rembobiner la séance.');
    }
  };

  const filteredEvents = useMemo(() => {
    if (channelFilter === 'all') return events;
    return events.filter((ev) => ev.channel === channelFilter);
  }, [events, channelFilter]);

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '10px' }}>
      {/* Compact Header */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          padding: '9px 14px',
          borderRadius: '10px',
          background: 'var(--surface-container-low)',
          border: '1px solid var(--border)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button
            type="button"
            onClick={() => setIsLeftDrawerCollapsed((v) => !v)}
            title={isLeftDrawerCollapsed ? 'Afficher Sessions & Acteurs' : 'Masquer Sessions & Acteurs'}
            aria-label="Afficher ou masquer les sessions"
            style={{
              padding: '5px',
              borderRadius: '6px',
              background: 'var(--surface-container-lowest)',
              border: '1px solid var(--border)',
              color: 'var(--text-muted)',
              display: 'inline-flex',
              alignItems: 'center',
              cursor: 'pointer',
            }}
          >
            {isLeftDrawerCollapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
          </button>
          <Swords size={18} color="var(--gold)" />
          <h2
            style={{
              margin: 0,
              fontFamily: 'var(--font-title)',
              fontSize: '1.1rem',
              color: 'var(--text-main)',
            }}
          >
            Table Virtuelle — {theaterName}
          </h2>
          <span style={{ fontSize: '0.72rem', color: 'var(--text-dim)', paddingLeft: '6px', borderLeft: '1px solid var(--border)' }}>
            {systemBadgeLabel(systemId)}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {activeSession && (
            <span
              title="Synchronisation temps réel active entre onglets MJ et Joueurs"
              style={{
                fontSize: '0.68rem',
                fontFamily: 'var(--font-mono)',
                padding: '4px 8px',
                borderRadius: '999px',
                border: `1px solid ${liveSyncConnected ? 'rgba(16, 185, 129, 0.45)' : 'var(--border)'}`,
                color: liveSyncConnected ? '#6ee7b7' : 'var(--text-dim)',
              }}
            >
              {liveSyncConnected ? '● Live Sync' : '○ Hors ligne'}
            </span>
          )}
          <span
            style={{
              fontSize: '0.72rem',
              fontFamily: 'var(--font-mono)',
              padding: '4px 10px',
              borderRadius: '999px',
              border: '1px solid var(--border)',
              color: activeRole === 'gm' ? 'var(--gold)' : 'var(--cobalt-light)',
            }}
          >
            {activeRole === 'gm' ? 'Vue MJ (Complète)' : 'Vue Joueur (Brouillard actif)'}
          </span>
          <button
            type="button"
            onClick={() => setIsCreatingSession((v) => !v)}
            style={{
              padding: '7px 14px',
              borderRadius: '8px',
              background: 'var(--gold)',
              color: '#0B0C10',
              fontWeight: 700,
              fontSize: '0.8rem',
              border: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              cursor: 'pointer',
            }}
          >
            <Plus size={14} />
            <span>Nouvelle Table</span>
          </button>
        </div>
      </div>

      {vttError && (
        <div
          role="alert"
          style={{
            padding: '10px 14px',
            borderRadius: '8px',
            background: 'rgba(239, 68, 68, 0.14)',
            border: '1px solid rgba(248, 113, 113, 0.45)',
            color: '#fca5a5',
            fontSize: '0.82rem',
          }}
        >
          {vttError}
        </div>
      )}

      {/* Creation drawer */}
      {isCreatingSession && (
        <form
          onSubmit={handleCreateSession}
          style={{
            padding: '16px 18px',
            borderRadius: '12px',
            background: 'var(--surface-container-low)',
            border: '1px solid rgba(212, 175, 55, 0.45)',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ fontSize: '0.92rem', color: 'var(--gold)' }}>
              Créer une nouvelle session de Table Virtuelle
            </strong>
            <button
              type="button"
              onClick={() => setIsCreatingSession(false)}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--text-dim)',
                cursor: 'pointer',
              }}
            >
              <X size={16} />
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 180px', gap: '12px' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-main)' }}>
                Campagne / Arc <span style={{ fontWeight: 400, color: 'var(--text-dim)' }}>(optionnel — fil rouge commun)</span>
              </label>
              <input
                type="text"
                placeholder="Ex: Les Ombres de Seattle (laisser vide pour un one-shot)"
                value={newCampaignName}
                onChange={(e) => setNewCampaignName(e.target.value)}
                style={{
                  padding: '8px 10px',
                  borderRadius: '7px',
                  background: 'var(--surface-container-lowest)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-main)',
                  fontSize: '0.84rem',
                }}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-main)' }}>
                Séance n° <span style={{ fontWeight: 400, color: 'var(--text-dim)' }}>(soirée de jeu)</span>
              </label>
              <input
                type="number"
                min={1}
                value={newSessionNumber}
                onChange={(e) => setNewSessionNumber(Math.max(1, Number(e.target.value) || 1))}
                style={{
                  padding: '8px 10px',
                  borderRadius: '7px',
                  background: 'var(--surface-container-lowest)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-main)',
                  fontSize: '0.84rem',
                }}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--gold)' }}>
                Nom de la table / Partie * <span style={{ fontWeight: 400, color: 'var(--text-dim)' }}>(groupe ou scénario)</span>
              </label>
              <input
                type="text"
                placeholder="Titre de la table (ex: Les Goonies, Run chez Renraku)..."
                value={newSessionTitle}
                onChange={(e) => setNewSessionTitle(e.target.value)}
                required
                style={{
                  padding: '8px 10px',
                  borderRadius: '7px',
                  background: 'var(--surface-container-lowest)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-main)',
                  fontSize: '0.84rem',
                }}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-main)' }}>
                Scène initiale <span style={{ fontWeight: 400, color: 'var(--text-dim)' }}>(lieu ou moment de départ)</span>
              </label>
              <input
                type="text"
                placeholder="Ex: Rencontre avec M. Johnson, Infiltration des toits..."
                value={newSceneTitle}
                onChange={(e) => setNewSceneTitle(e.target.value)}
                style={{
                  padding: '8px 10px',
                  borderRadius: '7px',
                  background: 'var(--surface-container-lowest)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-main)',
                  fontSize: '0.84rem',
                }}
              />
            </div>
          </div>

          <ParticipantPicker
            personae={personae}
            selectedIds={newParticipantIds}
            onChange={setNewParticipantIds}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <button
              type="button"
              onClick={() => setIsCreatingSession(false)}
              style={{
                padding: '7px 14px',
                borderRadius: '6px',
                background: 'var(--surface-elevated)',
                border: '1px solid var(--border)',
                color: 'var(--text-muted)',
                fontSize: '0.8rem',
              }}
            >
              Annuler
            </button>
            <button
              type="submit"
              style={{
                padding: '7px 16px',
                borderRadius: '6px',
                background: 'var(--gold)',
                border: 'none',
                color: '#0B0C10',
                fontWeight: 700,
                fontSize: '0.8rem',
                cursor: 'pointer',
              }}
            >
              Créer la session
            </button>
          </div>
        </form>
      )}

      {/* 3-Column VTT Layout */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: isLeftDrawerCollapsed
            ? 'minmax(0, 1fr) minmax(340px, 420px)'
            : 'minmax(205px, 235px) minmax(0, 1fr) minmax(320px, 390px)',
          gap: '12px',
          alignItems: 'stretch',
          minHeight: 'calc(100vh - 152px)',
        }}
      >
        {/* LEFT: Sessions & Roster */}
        {!isLeftDrawerCollapsed && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div
            style={{
              padding: '14px',
              borderRadius: '12px',
              background: 'var(--surface-container-low)',
              border: '1px solid var(--border)',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--gold)', whiteSpace: 'nowrap' }}>
                  Sessions ({visibleSessions.length})
                </span>
              </div>
              <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                {(['active', 'archived', 'all'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setSessionStatusFilter(st)}
                    style={{
                      padding: '3px 8px',
                      borderRadius: '4px',
                      fontSize: '0.69rem',
                      border: `1px solid ${sessionStatusFilter === st ? 'var(--gold)' : 'var(--border)'}`,
                      background:
                        sessionStatusFilter === st ? 'rgba(212, 175, 55, 0.14)' : 'transparent',
                      color: sessionStatusFilter === st ? 'var(--gold)' : 'var(--text-dim)',
                      cursor: 'pointer',
                    }}
                  >
                    {st === 'active' ? 'Actives' : st === 'archived' ? 'Archivées' : 'Toutes'}
                  </button>
                ))}
              </div>
            </div>

            {visibleSessions.length === 0 ? (
              <div
                style={{
                  padding: '12px',
                  borderRadius: '8px',
                  border: '1px dashed var(--border)',
                  fontSize: '0.78rem',
                  color: 'var(--text-dim)',
                  textAlign: 'center',
                }}
              >
                Aucune session dans ce filtre. Cliquez sur « + Nouvelle Table ».
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {visibleSessions.map((sess) => {
                  const selected = sess.id === activeSession?.id;
                  const isEditing = editingSessionId === sess.id;
                  return (
                    <div
                      key={sess.id}
                      style={{
                        padding: '10px 12px',
                        borderRadius: '8px',
                        background: selected
                          ? 'rgba(212, 175, 55, 0.1)'
                          : 'var(--surface-container-lowest)',
                        border: `1px solid ${selected ? 'var(--border-gold)' : 'var(--border)'}`,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                      }}
                    >
                      {isEditing ? (
                        <div style={{ display: 'flex', gap: '4px' }}>
                          <input
                            type="text"
                            value={editingTitleDraft}
                            onChange={(e) => setEditingTitleDraft(e.target.value)}
                            style={{
                              flex: 1,
                              minWidth: 0,
                              padding: '4px 6px',
                              borderRadius: '4px',
                              background: 'var(--canvas)',
                              border: '1px solid var(--border)',
                              color: 'var(--text-main)',
                              fontSize: '0.78rem',
                            }}
                          />
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateSession(sess.id, { title: editingTitleDraft })
                            }
                            style={{
                              padding: '4px 6px',
                              borderRadius: '4px',
                              background: 'var(--gold)',
                              color: '#000',
                              border: 'none',
                            }}
                          >
                            <Check size={12} />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setSelectedSessionId(sess.id)}
                          style={{
                            textAlign: 'left',
                            background: 'transparent',
                            border: 'none',
                            padding: 0,
                            cursor: 'pointer',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '3px',
                          }}
                        >
                          <div
                            style={{
                              fontWeight: 700,
                              fontSize: '0.84rem',
                              color: selected ? 'var(--gold)' : 'var(--text-main)',
                            }}
                          >
                            {sess.title}
                          </div>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>
                            {sess.campaign_name ? `${sess.campaign_name} • ` : ''}Séance #{sess.session_number ?? 1} • {sess.scene_title} • {sess.events_count} év.
                          </div>
                        </button>
                      )}

                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px' }}>
                        <button
                          type="button"
                          title="Renommer"
                          onClick={() => {
                            setEditingSessionId(sess.id);
                            setEditingTitleDraft(sess.title);
                          }}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: 'var(--text-dim)',
                            cursor: 'pointer',
                            padding: '2px',
                          }}
                        >
                          <Edit2 size={12} />
                        </button>
                        <button
                          type="button"
                          title={sess.status === 'archived' ? 'Réactiver' : 'Archiver'}
                          onClick={() =>
                            handleUpdateSession(sess.id, {
                              status: sess.status === 'archived' ? 'active' : 'archived',
                            })
                          }
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: 'var(--text-dim)',
                            cursor: 'pointer',
                            padding: '2px',
                          }}
                        >
                          <Archive size={12} />
                        </button>
                        <button
                          type="button"
                          title="Supprimer"
                          onClick={() => handleDeleteSession(sess.id)}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: '#f87171',
                            cursor: 'pointer',
                            padding: '2px',
                          }}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Roster */}
          <div
            style={{
              padding: '14px',
              borderRadius: '12px',
              background: 'var(--surface-container-low)',
              border: '1px solid var(--border)',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', fontWeight: 700, color: 'var(--cobalt-light)' }}>
              <Users size={14} />
              <span>Acteurs en scène ({sessionParticipants.length + 1})</span>
            </div>
            <button
              type="button"
              onClick={() => setActiveSpeaker('MJ')}
              style={{
                padding: '6px 10px',
                borderRadius: '6px',
                textAlign: 'left',
                border: `1px solid ${activeSpeaker === 'MJ' ? 'var(--gold)' : 'var(--border)'}`,
                background: activeSpeaker === 'MJ' ? 'rgba(212, 175, 55, 0.14)' : 'var(--surface-container-lowest)',
                color: activeSpeaker === 'MJ' ? 'var(--gold)' : 'var(--text-main)',
                fontSize: '0.78rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              MJ (Metteur en Scène)
            </button>
            {sessionParticipants.map((p) => {
              const active = activeSpeaker === p.name;
              const isNpc = isCreatureOrNpcPersona(p, p.sheet_data);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setActiveSpeaker(p.name)}
                  style={{
                    padding: '6px 10px',
                    borderRadius: '6px',
                    textAlign: 'left',
                    border: `1px solid ${active ? 'var(--cobalt-light)' : 'var(--border)'}`,
                    background: active ? 'rgba(59, 130, 246, 0.16)' : 'var(--surface-container-lowest)',
                    color: 'var(--text-main)',
                    fontSize: '0.78rem',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '6px',
                    cursor: 'pointer',
                  }}
                >
                  <span style={{ fontWeight: active ? 700 : 500 }}>{p.name}</span>
                  <span style={{ fontSize: '0.66rem', color: isNpc ? '#fbbf24' : '#6ee7b7', fontFamily: 'var(--font-mono)' }}>
                    {isNpc ? 'PNJ' : 'PJ'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        )}

        {/* CENTER: Hierarchy Header + Live Combat/Clock Strip + Channels & Session Journal */}
        <div
          style={{
            padding: '14px 16px',
            borderRadius: '12px',
            background: 'var(--surface-container-low)',
            border: '1px solid var(--border)',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
            minHeight: '560px',
            height: '100%',
          }}
        >
          {activeSession && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '10px 12px', borderRadius: '8px', background: 'var(--surface-container-lowest)', border: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', fontSize: '0.78rem' }}>
                  <span style={{ color: 'var(--text-dim)' }}>
                    {activeSession.campaign_name ? `Campagne : ${activeSession.campaign_name}` : 'Campagne libre'}
                  </span>
                  <span style={{ color: 'var(--text-dim)' }}>›</span>
                  <strong style={{ color: 'var(--gold)' }}>{activeSession.title}</strong>
                  <span style={{ fontSize: '0.7rem', fontFamily: 'var(--font-mono)', padding: '1px 6px', borderRadius: '4px', background: 'rgba(59, 130, 246, 0.14)', color: 'var(--cobalt-light)' }}>
                    Séance #{activeSession.session_number ?? 1}
                  </span>
                  <span style={{ color: 'var(--text-dim)' }}>›</span>
                  <span style={{ color: 'var(--text-main)' }}>Scène : {activeSession.scene_title}</span>
                </div>
                {activeRole === 'gm' && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditTableForm({
                        campaign_name: activeSession.campaign_name || '',
                        title: activeSession.title,
                        session_number: activeSession.session_number ?? 1,
                        scene_title: activeSession.scene_title,
                        participant_ids: activeSession.participant_ids || [],
                      });
                      setIsEditingTableDetails((v) => !v);
                    }}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '6px',
                      border: '1px solid var(--border)',
                      background: isEditingTableDetails ? 'rgba(212, 175, 55, 0.16)' : 'transparent',
                      color: 'var(--gold)',
                      fontSize: '0.72rem',
                      fontWeight: 600,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      cursor: 'pointer',
                    }}
                  >
                    <Edit2 size={11} />
                    <span>Modifier la table</span>
                  </button>
                )}
              </div>

              {isEditingTableDetails && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await handleUpdateSession(activeSession.id, {
                      campaign_name: editTableForm.campaign_name,
                      title: editTableForm.title,
                      session_number: Math.max(1, Number(editTableForm.session_number) || 1),
                      scene_title: editTableForm.scene_title,
                      participant_ids: editTableForm.participant_ids,
                    });
                    setIsEditingTableDetails(false);
                  }}
                  style={{ display: 'flex', flexDirection: 'column', gap: '8px', paddingTop: '8px', borderTop: '1px solid var(--border-subtle)' }}
                >
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 100px', gap: '8px' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                      <label style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>Campagne / Arc</label>
                      <input
                        type="text"
                        placeholder="Campagne / Arc…"
                        value={editTableForm.campaign_name}
                        onChange={(e) => setEditTableForm((f) => ({ ...f, campaign_name: e.target.value }))}
                        style={{ padding: '6px 8px', borderRadius: '6px', background: 'var(--canvas)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.78rem' }}
                      />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                      <label style={{ fontSize: '0.7rem', color: 'var(--gold)' }}>Nom de la partie / table *</label>
                      <input
                        type="text"
                        placeholder="Nom de la partie / table…"
                        value={editTableForm.title}
                        onChange={(e) => setEditTableForm((f) => ({ ...f, title: e.target.value }))}
                        required
                        style={{ padding: '6px 8px', borderRadius: '6px', background: 'var(--canvas)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.78rem' }}
                      />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                      <label style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>Séance n°</label>
                      <input
                        type="number"
                        min={1}
                        aria-label="Numéro de séance"
                        value={editTableForm.session_number}
                        onChange={(e) => setEditTableForm((f) => ({ ...f, session_number: Math.max(1, Number(e.target.value) || 1) }))}
                        style={{ padding: '6px 8px', borderRadius: '6px', background: 'var(--canvas)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.78rem' }}
                      />
                    </div>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                    <label style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>Scène en cours</label>
                    <input
                      type="text"
                      placeholder="Scène en cours…"
                      value={editTableForm.scene_title}
                      onChange={(e) => setEditTableForm((f) => ({ ...f, scene_title: e.target.value }))}
                      style={{ padding: '6px 8px', borderRadius: '6px', background: 'var(--canvas)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.78rem' }}
                    />
                  </div>
                  <ParticipantPicker
                    personae={personae}
                    selectedIds={editTableForm.participant_ids}
                    onChange={(next) => setEditTableForm((f) => ({ ...f, participant_ids: next }))}
                  />
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px' }}>
                    <button type="button" onClick={() => setIsEditingTableDetails(false)} style={{ padding: '5px 10px', borderRadius: '5px', border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-muted)', fontSize: '0.74rem' }}>
                      Annuler
                    </button>
                    <button type="submit" style={{ padding: '5px 12px', borderRadius: '5px', border: 'none', background: 'var(--gold)', color: '#000', fontWeight: 700, fontSize: '0.74rem', cursor: 'pointer' }}>
                      Enregistrer
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
          {activeSession && (combatants.length > 0 || clocks.length > 0) && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', padding: '8px 10px', borderRadius: '8px', background: 'rgba(15, 23, 42, 0.55)', border: '1px solid var(--border-subtle)' }}>
              {combatants.length > 0 && (
                <span style={{ fontSize: '0.73rem', fontFamily: 'var(--font-mono)', color: 'var(--gold)', fontWeight: 700 }}>
                  Round {initiativeRound} • Actif : {combatants[activeTurnIndex]?.name || combatants[0]?.name}
                </span>
              )}
              {clocks.map((clk) => (
                <span key={clk.id} style={{ fontSize: '0.7rem', padding: '2px 8px', borderRadius: '999px', border: '1px solid rgba(248, 113, 113, 0.4)', color: '#fca5a5', background: 'rgba(239, 68, 68, 0.1)' }}>
                  ⏱ {clk.title} {clk.filled}/{clk.segments}
                </span>
              ))}
            </div>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px', borderBottom: '1px solid var(--border-subtle)', paddingBottom: '10px' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
              {(
                [
                  ['journal', 'Journal & Chat', <MessageSquare key="j" size={12} />],
                  ['zones', 'Zones tactiques', <Compass key="z" size={12} />],
                  ['map', 'Carte 2D', <Layers key="m" size={12} />],
                ] as const
              ).map(([viewId, label, icon]) => (
                <button
                  key={viewId}
                  type="button"
                  onClick={() => setCenterView(viewId)}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '6px',
                    fontSize: '0.73rem',
                    fontWeight: 700,
                    border: `1px solid ${centerView === viewId ? 'var(--cobalt-light)' : 'var(--border)'}`,
                    background: centerView === viewId ? 'rgba(59, 130, 246, 0.16)' : 'transparent',
                    color: centerView === viewId ? 'var(--cobalt-light)' : 'var(--text-muted)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    cursor: 'pointer',
                  }}
                >
                  {icon}
                  <span>{label}</span>
                </button>
              ))}

              {centerView === 'journal' && (
                <>
                  <span style={{ color: 'var(--border)', margin: '0 2px' }}>|</span>
                  {(
                    [
                      ['all', 'Tous'],
                      ['scene', 'Scène (RP)'],
                      ['whisper', 'Murmures'],
                      ['ooc', 'Hors-Jeu'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setChannelFilter(id);
                        if (id !== 'all') setComposeChannel(id);
                      }}
                      style={{
                        padding: '4px 10px',
                        borderRadius: '999px',
                        fontSize: '0.73rem',
                        fontWeight: 600,
                        border: `1px solid ${channelFilter === id ? 'var(--gold)' : 'var(--border)'}`,
                        background: channelFilter === id ? 'rgba(212, 175, 55, 0.14)' : 'transparent',
                        color: channelFilter === id ? 'var(--gold)' : 'var(--text-muted)',
                        cursor: 'pointer',
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </>
              )}
            </div>

            {activeSession && centerView === 'journal' && (
              <button
                type="button"
                onClick={handleRewind}
                disabled={events.length === 0}
                style={{
                  padding: '4px 10px',
                  borderRadius: '6px',
                  background: 'transparent',
                  border: '1px solid var(--border)',
                  color: events.length > 0 ? 'var(--amber)' : 'var(--text-dim)',
                  fontSize: '0.74rem',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  cursor: events.length > 0 ? 'pointer' : 'not-allowed',
                }}
              >
                <RotateCcw size={12} />
                <span>Rembobiner (-1)</span>
              </button>
            )}
          </div>

          {centerView === 'zones' && activeSession && (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '12px', overflowY: 'auto' }}>
              {activeRole === 'gm' && (
                <form onSubmit={handleAddZone} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr auto', gap: '8px', alignItems: 'center' }}>
                  <input
                    type="text"
                    placeholder="Nom de la zone (ex: Quai Renraku)…"
                    value={newZoneTitle}
                    onChange={(e) => setNewZoneTitle(e.target.value)}
                    style={{ padding: '6px 8px', borderRadius: '6px', background: 'var(--surface-container-lowest)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.78rem' }}
                  />
                  <input
                    type="text"
                    placeholder="Description courte…"
                    value={newZoneDesc}
                    onChange={(e) => setNewZoneDesc(e.target.value)}
                    style={{ padding: '6px 8px', borderRadius: '6px', background: 'var(--surface-container-lowest)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.78rem' }}
                  />
                  <input
                    type="text"
                    placeholder="Tags (ex: Couvert +2, Brume)"
                    value={newZoneTags}
                    onChange={(e) => setNewZoneTags(e.target.value)}
                    style={{ padding: '6px 8px', borderRadius: '6px', background: 'var(--surface-container-lowest)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.78rem' }}
                  />
                  <button type="submit" disabled={!newZoneTitle.trim()} style={{ padding: '6px 12px', borderRadius: '6px', border: 'none', background: 'var(--gold)', color: '#000', fontWeight: 700, fontSize: '0.76rem', cursor: 'pointer' }}>
                    + Zone
                  </button>
                </form>
              )}

              {zones.length === 0 ? (
                <div style={{ margin: 'auto', textAlign: 'center', color: 'var(--text-dim)', fontSize: '0.84rem', padding: '24px' }}>
                  Aucune zone tactique définie. Créez des zones pour suivre les positions en Théâtre de l’Esprit (couvert, aura, portée).
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: '10px' }}>
                  {zones.map((z) => (
                    <div key={z.id} style={{ padding: '12px', borderRadius: '9px', background: 'var(--surface-container-lowest)', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong style={{ fontSize: '0.88rem', color: 'var(--gold)' }}>{z.title}</strong>
                        {activeRole === 'gm' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateSession(activeSession.id, { zones: zones.filter((x) => x.id !== z.id) })}
                            style={{ background: 'transparent', border: 'none', color: '#f87171', cursor: 'pointer' }}
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                      {z.description && (
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>{z.description}</div>
                      )}
                      {z.tags.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                          {z.tags.map((tg, ti) => (
                            <span key={ti} style={{ fontSize: '0.67rem', padding: '2px 7px', borderRadius: '999px', background: 'rgba(59, 130, 246, 0.14)', border: '1px solid rgba(59, 130, 246, 0.35)', color: 'var(--cobalt-light)' }}>
                              {tg}
                            </span>
                          ))}
                        </div>
                      )}
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', paddingTop: '4px', borderTop: '1px solid var(--border-subtle)' }}>
                        {z.occupant_ids.map((occ) => (
                          <span key={occ} style={{ fontSize: '0.71rem', padding: '2px 7px', borderRadius: '999px', background: 'rgba(16, 185, 129, 0.16)', color: '#6ee7b7', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            <MapPin size={10} />
                            {occ}
                          </span>
                        ))}
                        <select
                          value=""
                          aria-label={`Déplacer un acteur vers ${z.title}`}
                          onChange={(e) => {
                            if (e.target.value) handleMoveActorToZone(z.id, e.target.value);
                          }}
                          style={{ fontSize: '0.7rem', padding: '2px 6px', borderRadius: '5px', background: 'var(--canvas)', border: '1px solid var(--border)', color: 'var(--text-dim)' }}
                        >
                          <option value="">+ Placer acteur…</option>
                          {sessionParticipants.map((p) => (
                            <option key={p.id} value={p.name}>{p.name}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {centerView === 'map' && activeSession && (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
                  {activeRole === 'gm' && (
                    <label style={{ padding: '5px 10px', borderRadius: '6px', background: 'var(--surface-container-lowest)', border: '1px solid var(--border)', color: 'var(--cobalt-light)', fontSize: '0.74rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer' }}>
                      <Upload size={12} />
                      <span>Importer une carte</span>
                      <input type="file" accept="image/*" onChange={handleUploadMapFile} style={{ display: 'none' }} />
                    </label>
                  )}
                  <button
                    type="button"
                    onClick={handlePopulateMapTokens}
                    style={{ padding: '5px 10px', borderRadius: '6px', background: 'var(--surface-container-lowest)', border: '1px solid var(--border)', color: '#6ee7b7', fontSize: '0.74rem', fontWeight: 600, cursor: 'pointer' }}
                  >
                    + Pions ({sessionParticipants.length})
                  </button>
                  {activeRole === 'gm' && (
                    <>
                      <button
                        type="button"
                        onClick={() => setIsFogEditMode((v) => !v)}
                        style={{
                          padding: '5px 10px',
                          borderRadius: '6px',
                          border: `1px solid ${isFogEditMode ? 'rgba(248, 113, 113, 0.55)' : 'var(--border)'}`,
                          background: isFogEditMode ? 'rgba(239, 68, 68, 0.16)' : 'var(--surface-container-lowest)',
                          color: isFogEditMode ? '#fca5a5' : 'var(--text-muted)',
                          fontSize: '0.74rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        <EyeOff size={12} style={{ marginRight: '4px', verticalAlign: 'middle' }} />
                        {isFogEditMode ? 'Édition Brouillard : ON' : 'Brouillard de Guerre'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const allCells: string[] = [];
                          for (let r = 0; r < 6; r += 1) {
                            for (let c = 0; c < 8; c += 1) allCells.push(`${r},${c}`);
                          }
                          handleUpdateSession(activeSession.id, { fog_cells: allCells });
                        }}
                        style={{ padding: '5px 8px', borderRadius: '6px', background: 'transparent', border: '1px solid var(--border)', color: 'var(--text-dim)', fontSize: '0.7rem', cursor: 'pointer' }}
                      >
                        Tout couvrir
                      </button>
                      <button
                        type="button"
                        onClick={() => handleUpdateSession(activeSession.id, { fog_cells: [] })}
                        style={{ padding: '5px 8px', borderRadius: '6px', background: 'transparent', border: '1px solid var(--border)', color: 'var(--text-dim)', fontSize: '0.7rem', cursor: 'pointer' }}
                      >
                        Tout révéler
                      </button>
                    </>
                  )}
                </div>
                <span style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>
                  {isFogEditMode
                    ? 'Cliquez sur une case pour masquer/révéler'
                    : 'Glissez les pions ou cliquez sur la carte pour placer le pion sélectionné'}
                </span>
              </div>

              <div
                onPointerMove={(e) => {
                  if (!draggingTokenId || isFogEditMode) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const nx = Math.max(4, Math.min(96, ((e.clientX - rect.left) / rect.width) * 100));
                  const ny = Math.max(6, Math.min(94, ((e.clientY - rect.top) / rect.height) * 100));
                  const nextTokens = tokens.map((tk) =>
                    tk.id === draggingTokenId ? { ...tk, x: Number(nx.toFixed(1)), y: Number(ny.toFixed(1)) } : tk,
                  );
                  onSessionsChange(
                    sessions.map((s) => (s.id === activeSession.id ? { ...s, tokens: nextTokens } : s)),
                  );
                }}
                onPointerUp={() => {
                  if (draggingTokenId) {
                    setDraggingTokenId(null);
                    handleUpdateSession(activeSession.id, { tokens });
                  }
                }}
                onClick={(e) => {
                  if (isFogEditMode || !selectedTokenId || draggingTokenId) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const nx = Math.max(4, Math.min(96, ((e.clientX - rect.left) / rect.width) * 100));
                  const ny = Math.max(6, Math.min(94, ((e.clientY - rect.top) / rect.height) * 100));
                  const nextTokens = tokens.map((tk) =>
                    tk.id === selectedTokenId ? { ...tk, x: Number(nx.toFixed(1)), y: Number(ny.toFixed(1)) } : tk,
                  );
                  handleUpdateSession(activeSession.id, { tokens: nextTokens });
                }}
                style={{
                  position: 'relative',
                  width: '100%',
                  aspectRatio: '16 / 10',
                  maxHeight: '460px',
                  borderRadius: '10px',
                  overflow: 'hidden',
                  border: '1px solid var(--border)',
                  backgroundColor: '#090d14',
                  backgroundImage:
                    'linear-gradient(to right, rgba(148,163,184,0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.08) 1px, transparent 1px)',
                  backgroundSize: '12.5% 16.66%',
                  userSelect: 'none',
                }}
              >
                {activeSession.map_image_file && (
                  <img
                    src={`/api/theaters/${encodeURIComponent(theaterId)}/vtt/sessions/${encodeURIComponent(activeSession.id)}/map/${encodeURIComponent(activeSession.map_image_file)}`}
                    alt="Carte tactique de la scène"
                    draggable={false}
                    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', pointerEvents: 'none' }}
                  />
                )}

                {/* 8x6 Fog of War grid */}
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'grid',
                    gridTemplateColumns: 'repeat(8, 1fr)',
                    gridTemplateRows: 'repeat(6, 1fr)',
                    pointerEvents: isFogEditMode ? 'auto' : 'none',
                    zIndex: 5,
                  }}
                >
                  {Array.from({ length: 48 }).map((_, idx) => {
                    const r = Math.floor(idx / 8);
                    const c = idx % 8;
                    const key = `${r},${c}`;
                    const covered = fogCells.includes(key);
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          handleToggleFogCell(key);
                        }}
                        style={{
                          border: isFogEditMode ? '1px dashed rgba(255,255,255,0.12)' : 'none',
                          background: covered
                            ? activeRole === 'gm'
                              ? 'rgba(5, 7, 11, 0.72)'
                              : '#05070b'
                            : 'transparent',
                          cursor: isFogEditMode ? 'pointer' : 'default',
                        }}
                        aria-label={`Zone brouillard ${key}`}
                      />
                    );
                  })}
                </div>

                {/* Draggable Tokens */}
                {tokens.map((tk) => {
                  const sel = tk.id === selectedTokenId;
                  return (
                    <div
                      key={tk.id}
                      onPointerDown={(ev) => {
                        if (isFogEditMode) return;
                        ev.stopPropagation();
                        setSelectedTokenId(tk.id);
                        setDraggingTokenId(tk.id);
                      }}
                      onClick={(ev) => {
                        ev.stopPropagation();
                        setSelectedTokenId(tk.id);
                      }}
                      title={`${tk.name} (${tk.kind})`}
                      style={{
                        position: 'absolute',
                        left: `${tk.x}%`,
                        top: `${tk.y}%`,
                        transform: 'translate(-50%, -50%)',
                        width: '36px',
                        height: '36px',
                        borderRadius: '50%',
                        background: tk.color,
                        border: `2.5px solid ${sel ? '#fff' : '#0B0C10'}`,
                        boxShadow: sel ? '0 0 0 3px rgba(212,175,55,0.85)' : '0 4px 10px rgba(0,0,0,0.7)',
                        color: '#0B0C10',
                        fontWeight: 800,
                        fontSize: '0.78rem',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: isFogEditMode ? 'default' : 'grab',
                        zIndex: 10,
                      }}
                    >
                      {tk.name.slice(0, 2).toUpperCase()}
                      <span
                        style={{
                          position: 'absolute',
                          top: '100%',
                          marginTop: '2px',
                          background: 'rgba(11,12,16,0.88)',
                          color: '#f8fafc',
                          fontSize: '0.62rem',
                          fontWeight: 600,
                          padding: '1px 5px',
                          borderRadius: '4px',
                          whiteSpace: 'nowrap',
                          pointerEvents: 'none',
                        }}
                      >
                        {tk.name}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Journal entries */}
          {centerView === 'journal' && (
          <div style={{ flex: 1, minHeight: '340px', maxHeight: '500px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {!activeSession ? (
              <div style={{ margin: 'auto', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px', maxWidth: '460px', padding: '20px' }}>
                <div style={{ fontSize: '0.96rem', fontWeight: 700, color: 'var(--text-main)' }}>
                  Aucune Table Virtuelle ouverte
                </div>
                <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-dim)', lineHeight: 1.55 }}>
                  Structurez votre jeu en <strong>Campagne → Partie → Séance / Scène</strong>, sélectionnez parmi les{' '}
                  <strong>{personae.length} fiche(s)</strong> prêtes dans cet univers, puis lancez dés, scènes et murmures privés.
                </p>
                <button
                  type="button"
                  onClick={() => setIsCreatingSession(true)}
                  style={{
                    padding: '9px 16px',
                    borderRadius: '8px',
                    background: 'var(--gold)',
                    color: '#0B0C10',
                    fontWeight: 700,
                    fontSize: '0.82rem',
                    border: 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    cursor: 'pointer',
                  }}
                >
                  <Plus size={15} />
                  <span>Créer ma première Table Virtuelle</span>
                </button>
              </div>
            ) : isLoadingEvents ? (
              <div style={{ color: 'var(--text-dim)', fontSize: '0.82rem' }}>Chargement du journal…</div>
            ) : filteredEvents.length === 0 ? (
              <div style={{ margin: 'auto', textAlign: 'center', color: 'var(--text-dim)', fontSize: '0.84rem' }}>
                Aucun événement dans ce canal. Lancez des dés ou publiez une description ci-dessous.
              </div>
            ) : (
              filteredEvents.map((ev) => {
                const isRoll =
                  ev.event_type === 'mechanical_resolution' || ev.event_type === 'gm_override';
                const isWhisper = ev.channel === 'whisper';
                return (
                  <div
                    key={ev.sequence_id}
                    style={{
                      padding: '10px 12px',
                      borderRadius: '8px',
                      background: isRoll
                        ? 'rgba(245, 158, 11, 0.08)'
                        : isWhisper
                          ? 'rgba(139, 92, 246, 0.1)'
                          : 'var(--surface-container-lowest)',
                      border: `1px solid ${
                        isRoll
                          ? 'rgba(245, 158, 11, 0.35)'
                          : isWhisper
                            ? 'rgba(167, 139, 250, 0.4)'
                            : 'var(--border)'
                      }`,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '5px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontSize: '0.7rem', fontFamily: 'var(--font-mono)', color: 'var(--text-dim)' }}>
                          #{ev.sequence_id}
                        </span>
                        <strong style={{ fontSize: '0.8rem', color: isWhisper ? '#d8b4fe' : 'var(--gold)' }}>
                          {ev.actor_id}
                        </strong>
                        {isWhisper && (
                          <span style={{ fontSize: '0.68rem', color: '#d8b4fe', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                            <EyeOff size={10} />
                            Murmure → {ev.payload?.recipient_id || '?'}
                          </span>
                        )}
                        {ev.event_type === 'gm_override' && (
                          <span style={{ fontSize: '0.68rem', fontFamily: 'var(--font-mono)', padding: '1px 6px', borderRadius: '4px', background: 'rgba(239, 68, 68, 0.18)', color: '#fca5a5' }}>
                            Override MJ
                          </span>
                        )}
                      </div>
                      <span style={{ fontSize: '0.68rem', fontFamily: 'var(--font-mono)', color: 'var(--text-dim)' }}>
                        {ev.channel}
                      </span>
                    </div>

                    <div style={{ fontSize: '0.88rem', color: 'var(--text-main)', lineHeight: 1.5 }}>
                      {renderMessageWithMentions(ev.summary)}
                    </div>

                    {isRoll && Array.isArray(ev.payload?.rolls) && (
                      <div style={{ fontSize: '0.72rem', fontFamily: 'var(--font-mono)', color: 'var(--text-dim)' }}>
                        Dés : [{ev.payload.rolls.join(', ')}]
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
          )}

          {/* Message composer */}
          {activeSession && (
            <form
              onSubmit={handleSendMessage}
              style={{
                borderTop: '1px solid var(--border-subtle)',
                paddingTop: '10px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                position: 'relative',
              }}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
                <select
                  aria-label="Orateur"
                  value={activeSpeaker}
                  onChange={(e) => setActiveSpeaker(e.target.value)}
                  style={{
                    padding: '5px 8px',
                    borderRadius: '6px',
                    background: 'var(--surface-container-lowest)',
                    border: '1px solid var(--border-gold)',
                    color: 'var(--gold)',
                    fontSize: '0.76rem',
                    fontWeight: 600,
                  }}
                >
                  <option value="MJ">Orateur : MJ</option>
                  {sessionParticipants.map((p) => (
                    <option key={p.id} value={p.name}>
                      Orateur : {p.name}
                    </option>
                  ))}
                </select>

                <select
                  value={composeChannel}
                  onChange={(e) => setComposeChannel(e.target.value as 'scene' | 'whisper' | 'ooc')}
                  style={{
                    padding: '5px 8px',
                    borderRadius: '6px',
                    background: 'var(--surface-container-lowest)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-main)',
                    fontSize: '0.76rem',
                  }}
                >
                  <option value="scene">Canal : Scène (RP)</option>
                  <option value="whisper">Canal : Murmure privé</option>
                  <option value="ooc">Canal : Hors-Jeu</option>
                </select>

                {composeChannel === 'whisper' && (
                  <select
                    value={whisperRecipient}
                    onChange={(e) => setWhisperRecipient(e.target.value)}
                    style={{
                      padding: '5px 8px',
                      borderRadius: '6px',
                      background: 'var(--surface-container-lowest)',
                      border: '1px solid rgba(167, 139, 250, 0.45)',
                      color: '#d8b4fe',
                      fontSize: '0.76rem',
                    }}
                  >
                    <option value="">Destinataire…</option>
                    {personae.map((p) => (
                      <option key={p.id} value={p.name}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                )}
                <span style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>
                  {composeChannel === 'scene'
                    ? 'Narration publique • Tapez @ pour citer un personnage'
                    : composeChannel === 'whisper'
                      ? 'Échanges privés MJ ↔ PJ (filtrés par le Brouillard de Guerre)'
                      : 'Discussions hors-jeu & organisation'}
                </span>
              </div>

              {mentionSuggestions.length > 0 && (
                <div
                  role="listbox"
                  aria-label="Suggestions de personnages"
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '5px',
                    padding: '6px 8px',
                    borderRadius: '7px',
                    background: 'var(--surface-container-high)',
                    border: '1px solid rgba(59, 130, 246, 0.45)',
                  }}
                >
                  {mentionSuggestions.map((name) => (
                    <button
                      key={name}
                      type="button"
                      onClick={() => handleInsertMention(name)}
                      style={{
                        padding: '3px 9px',
                        borderRadius: '999px',
                        border: '1px solid rgba(59, 130, 246, 0.45)',
                        background: 'rgba(59, 130, 246, 0.16)',
                        color: 'var(--cobalt-light)',
                        fontSize: '0.74rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      @{name}
                    </button>
                  ))}
                </div>
              )}

              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="text"
                  value={messageInput}
                  onChange={(e) => setMessageInput(e.target.value)}
                  placeholder={`Parler en tant que ${activeSpeaker}…`}
                  style={{
                    flex: 1,
                    padding: '8px 12px',
                    borderRadius: '8px',
                    background: 'var(--surface-container-lowest)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-main)',
                    fontSize: '0.84rem',
                  }}
                />
                <button
                  type="submit"
                  disabled={!messageInput.trim()}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '8px',
                    background: messageInput.trim() ? 'var(--gold)' : 'var(--surface-elevated)',
                    color: messageInput.trim() ? '#0B0C10' : 'var(--text-dim)',
                    border: 'none',
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    cursor: messageInput.trim() ? 'pointer' : 'not-allowed',
                  }}
                >
                  <Send size={14} />
                </button>
              </div>
            </form>
          )}
        </div>

        {/* RIGHT: Contextual Inspector (Fiche / Dés / Combat & Horloges / Copilote IA) */}
        <div
          style={{
            padding: '12px 14px',
            borderRadius: '12px',
            background: 'var(--surface-container-low)',
            border: '1px solid var(--border)',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
            maxHeight: 'calc(100vh - 152px)',
            overflowY: 'auto',
          }}
        >
          {/* Contextual Active Actor Bar */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '7px 10px', borderRadius: '8px', background: 'var(--surface-container-lowest)', border: '1px solid var(--border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
              <span style={{ fontSize: '0.68rem', color: 'var(--text-dim)', whiteSpace: 'nowrap' }}>Contexte :</span>
              <select
                aria-label="Acteur inspecté"
                value={activeSpeaker}
                onChange={(e) => setActiveSpeaker(e.target.value)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: selectedPersona ? 'var(--cobalt-light)' : 'var(--gold)',
                  fontWeight: 700,
                  fontSize: '0.8rem',
                  cursor: 'pointer',
                  maxWidth: '175px',
                }}
              >
                <option value="MJ">MJ (Metteur en Scène)</option>
                {sessionParticipants.map((p) => (
                  <option key={p.id} value={p.name}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <span style={{ fontSize: '0.65rem', fontFamily: 'var(--font-mono)', padding: '2px 6px', borderRadius: '4px', background: selectedPersona ? 'rgba(59, 130, 246, 0.14)' : 'rgba(212, 175, 55, 0.14)', color: selectedPersona ? 'var(--cobalt-light)' : 'var(--gold)', whiteSpace: 'nowrap' }}>
              {selectedPersona ? (personaSheetModel?.isNpc ? 'PNJ' : 'PJ') : 'MJ'}
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1.1fr 1.2fr', gap: '4px', padding: '3px', borderRadius: '8px', background: 'var(--surface-container-lowest)', border: '1px solid var(--border)' }}>
            {(
              [
                ['sheet', 'Fiche', <FileText key="s" size={12} />],
                ['dice', 'Dés', <Dices key="d" size={12} />],
                ['combat', 'Combat', <Swords key="c" size={12} />],
                ['copilot', 'Copilote', <Bot key="a" size={12} />],
              ] as const
            ).map(([tabId, label, icon]) => (
              <button
                key={tabId}
                type="button"
                onClick={() => setRightTab(tabId)}
                style={{
                  padding: '6px 4px',
                  borderRadius: '6px',
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  border: 'none',
                  background: rightTab === tabId ? 'rgba(212, 175, 55, 0.16)' : 'transparent',
                  color: rightTab === tabId ? 'var(--gold)' : 'var(--text-muted)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '4px',
                  cursor: 'pointer',
                }}
              >
                {icon}
                <span>{label}</span>
              </button>
            ))}
          </div>

          {/* TAB 0: Contextual Character / GM Reference Sheet */}
          {rightTab === 'sheet' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {!selectedPersona || !personaSheetModel ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: '10px', borderRadius: '8px', background: 'var(--surface-container-lowest)', border: '1px solid var(--border)' }}>
                  <div style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--gold)' }}>
                    Tableau de bord MJ — {systemBadgeLabel(systemId)}
                  </div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
                    Sélectionnez un <strong>PJ</strong> ou un <strong>PNJ</strong> dans « Contexte » ou à gauche pour consulter sa fiche complète, ses attributs et lancer ses compétences en 1 clic.
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', fontSize: '0.72rem', fontFamily: 'var(--font-mono)', color: 'var(--text-dim)' }}>
                    <span>Acteurs : {sessionParticipants.length}</span>
                    <span>•</span>
                    <span>Combattants : {combatants.length}</span>
                    <span>•</span>
                    <span>Horloges : {clocks.length}</span>
                  </div>
                </div>
              ) : (
                <>
                  <div style={{ padding: '10px 12px', borderRadius: '8px', background: 'var(--surface-container-lowest)', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '5px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ fontSize: '0.94rem', color: 'var(--gold)' }}>{selectedPersona.name}</strong>
                      <span style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>
                        {selectedPersona.archetype || (personaSheetModel.isNpc ? 'PNJ / Contact' : 'Personnage Joueur')}
                      </span>
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                      {personaSheetModel.identity?.metatype && <span>Métatype : {personaSheetModel.identity.metatype}</span>}
                      {personaSheetModel.identity?.affiliation && <span>• {personaSheetModel.identity.affiliation}</span>}
                      {typeof personaSheetModel.identity?.loyalty === 'number' && <span>• Loyauté {personaSheetModel.identity.loyalty}</span>}
                      {typeof personaSheetModel.identity?.connection === 'number' && <span>• Réseau {personaSheetModel.identity.connection}</span>}
                    </div>
                    {personaSheetModel.identity?.services && (
                      <div style={{ fontSize: '0.72rem', color: 'var(--cobalt-light)' }}>
                        Services : {personaSheetModel.identity.services}
                      </div>
                    )}
                  </div>

                  {personaSheetModel.attrs.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                      <span style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--text-dim)', textTransform: 'uppercase' }}>
                        Attributs (cliquer pour lancer)
                      </span>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '5px' }}>
                        {personaSheetModel.attrs.map((a) => (
                          <button
                            key={a.name}
                            type="button"
                            disabled={!activeSession || isRolling}
                            onClick={() => handleRollDice(a.name, a.value)}
                            style={{
                              padding: '5px 6px',
                              borderRadius: '6px',
                              background: 'var(--surface-container-lowest)',
                              border: '1px solid var(--border)',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              fontSize: '0.71rem',
                              color: 'var(--text-main)',
                              cursor: activeSession ? 'pointer' : 'not-allowed',
                            }}
                          >
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.name}</span>
                            <strong style={{ color: 'var(--amber)', fontFamily: 'var(--font-mono)' }}>{a.value}</strong>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {personaSheetModel.skills.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                      <span style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--text-dim)', textTransform: 'uppercase' }}>
                        Compétences (cliquer pour lancer)
                      </span>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                        {personaSheetModel.skills.map((sk) => (
                          <button
                            key={sk.name}
                            type="button"
                            disabled={!activeSession || isRolling}
                            onClick={() => handleRollDice(sk.name, sk.rating)}
                            style={{
                              padding: '4px 8px',
                              borderRadius: '6px',
                              background: 'var(--surface-container-lowest)',
                              border: '1px solid rgba(59, 130, 246, 0.35)',
                              fontSize: '0.72rem',
                              color: 'var(--cobalt-light)',
                              cursor: activeSession ? 'pointer' : 'not-allowed',
                            }}
                          >
                            {sk.name} ({sk.rating})
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {(personaSheetModel.description || personaSheetModel.background) && (
                    <div style={{ padding: '8px 10px', borderRadius: '7px', background: 'var(--canvas)', border: '1px solid var(--border-subtle)', fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
                      {personaSheetModel.description || personaSheetModel.background}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {rightTab === 'dice' && (
            <>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--amber)', fontWeight: 700, fontSize: '0.84rem' }}>
              <Dices size={16} />
              <span>Lanceur Déterministe</span>
            </div>
            <span style={{ fontSize: '0.68rem', fontFamily: 'var(--font-mono)', color: 'var(--cobalt-light)' }}>
              {systemBadgeLabel(systemId)}
            </span>
          </div>

          {diceMode === 'shadowrun' && personaSheetModel && personaSheetModel.attrs.length > 0 && personaSheetModel.skills.length > 0 && (() => {
            const attrVal = personaSheetModel.attrs.find((a) => a.name === comboAttr)?.value ?? 0;
            const skillVal = personaSheetModel.skills.find((s) => s.name === comboSkill)?.rating ?? 0;
            const totalPool = Math.max(1, Math.round(attrVal + skillVal));
            return (
              <div style={{ padding: '8px 10px', borderRadius: '8px', background: 'rgba(59, 130, 246, 0.08)', border: '1px solid rgba(59, 130, 246, 0.3)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <span style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--cobalt-light)' }}>
                  Test combiné SR6 ({selectedPersona?.name})
                </span>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px' }}>
                  <select
                    aria-label="Attribut SR6"
                    value={comboAttr}
                    onChange={(e) => setComboAttr(e.target.value)}
                    style={{ padding: '4px 6px', borderRadius: '5px', background: 'var(--surface-container-lowest)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.72rem' }}
                  >
                    {personaSheetModel.attrs.map((a) => (
                      <option key={a.name} value={a.name}>{a.name} ({a.value})</option>
                    ))}
                  </select>
                  <select
                    aria-label="Compétence SR6"
                    value={comboSkill}
                    onChange={(e) => setComboSkill(e.target.value)}
                    style={{ padding: '4px 6px', borderRadius: '5px', background: 'var(--surface-container-lowest)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.72rem' }}
                  >
                    {personaSheetModel.skills.map((s) => (
                      <option key={s.name} value={s.name}>{s.name} ({s.rating})</option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  disabled={!activeSession || isRolling}
                  onClick={() => handleRollDice(`${comboAttr} + ${comboSkill}`, totalPool)}
                  style={{
                    padding: '6px 10px',
                    borderRadius: '6px',
                    border: 'none',
                    background: activeSession ? 'rgba(59, 130, 246, 0.25)' : 'var(--surface-elevated)',
                    color: activeSession ? '#93c5fd' : 'var(--text-dim)',
                    fontWeight: 700,
                    fontSize: '0.74rem',
                    cursor: activeSession ? 'pointer' : 'not-allowed',
                  }}
                >
                  Lancer {comboAttr} + {comboSkill} ({totalPool}d6)
                </button>
              </div>
            );
          })()}

          {(() => {
            const nativeMode = defaultDiceModeForSystem(systemId);
            const primaryModes: DiceMode[] =
              nativeMode === 'expression' ? ['expression', 'standard'] : [nativeMode, 'expression'];
            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px' }}>
                  {primaryModes.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setDiceMode(m)}
                      style={{
                        padding: '6px 8px',
                        borderRadius: '6px',
                        fontSize: '0.72rem',
                        fontWeight: 600,
                        border: `1px solid ${diceMode === m ? 'var(--amber)' : 'var(--border)'}`,
                        background: diceMode === m ? 'rgba(245, 158, 11, 0.14)' : 'var(--surface-container-lowest)',
                        color: diceMode === m ? 'var(--amber)' : 'var(--text-muted)',
                        cursor: 'pointer',
                      }}
                    >
                      {diceModeLabel(m)}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setShowAllDiceModes((v) => !v)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    padding: '2px 0',
                    textAlign: 'left',
                    fontSize: '0.7rem',
                    color: 'var(--text-dim)',
                    cursor: 'pointer',
                  }}
                >
                  {showAllDiceModes ? 'Masquer les autres systèmes ▴' : 'Autres systèmes… ▾'}
                </button>
                {showAllDiceModes && (
                  <select
                    aria-label="Autre mode de dés"
                    value={diceMode}
                    onChange={(e) => setDiceMode(e.target.value as DiceMode)}
                    style={{
                      padding: '4px 8px',
                      borderRadius: '6px',
                      fontSize: '0.71rem',
                      background: 'var(--surface-container-lowest)',
                      border: '1px solid var(--border)',
                      color: 'var(--text-dim)',
                    }}
                  >
                    {(['shadowrun', 'ars_magica', 'standard', 'expression'] as const).map((m) => (
                      <option key={m} value={m}>
                        {diceModeLabel(m)}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            );
          })()}

          <input
            type="text"
            value={rollLabel}
            onChange={(e) => setRollLabel(e.target.value)}
            placeholder="Libellé du jet (ex: Discrétion, Armes à feu)…"
            style={{
              padding: '7px 10px',
              borderRadius: '6px',
              background: 'var(--surface-container-lowest)',
              border: '1px solid var(--border)',
              color: 'var(--text-main)',
              fontSize: '0.8rem',
            }}
          />

          {diceMode === 'shadowrun' && (
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <label style={{ fontSize: '0.74rem', color: 'var(--text-dim)', flex: 1 }}>
                Pool de d6
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={srPoolSize}
                  onChange={(e) => setSrPoolSize(Number(e.target.value) || 1)}
                  style={{ width: '100%', marginTop: '3px', padding: '6px 8px', borderRadius: '6px', background: 'var(--surface-container-lowest)', border: '1px solid var(--border)', color: 'var(--text-main)' }}
                />
              </label>
              <label style={{ fontSize: '0.74rem', color: 'var(--text-dim)', flex: 1 }}>
                Seuil (opt.)
                <input
                  type="number"
                  placeholder="—"
                  value={thresholdInput}
                  onChange={(e) => setThresholdInput(e.target.value)}
                  style={{ width: '100%', marginTop: '3px', padding: '6px 8px', borderRadius: '6px', background: 'var(--surface-container-lowest)', border: '1px solid var(--border)', color: 'var(--text-main)' }}
                />
              </label>
            </div>
          )}

          {diceMode === 'ars_magica' && (
            <div style={{ display: 'flex', gap: '8px' }}>
              <label style={{ fontSize: '0.74rem', color: 'var(--text-dim)', flex: 1 }}>
                Dés de désastre
                <input
                  type="number"
                  min={0}
                  max={20}
                  value={arsBotchDice}
                  onChange={(e) => setArsBotchDice(Number(e.target.value) || 0)}
                  style={{ width: '100%', marginTop: '3px', padding: '6px 8px', borderRadius: '6px', background: 'var(--surface-container-lowest)', border: '1px solid var(--border)', color: 'var(--text-main)' }}
                />
              </label>
              <label style={{ fontSize: '0.74rem', color: 'var(--text-dim)', flex: 1 }}>
                Modificateur
                <input
                  type="number"
                  value={stdModifier}
                  onChange={(e) => setStdModifier(Number(e.target.value) || 0)}
                  style={{ width: '100%', marginTop: '3px', padding: '6px 8px', borderRadius: '6px', background: 'var(--surface-container-lowest)', border: '1px solid var(--border)', color: 'var(--text-main)' }}
                />
              </label>
            </div>
          )}

          {diceMode === 'standard' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px' }}>
              <label style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>
                Nb dés
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={stdCount}
                  onChange={(e) => setStdCount(Number(e.target.value) || 1)}
                  style={{ width: '100%', marginTop: '3px', padding: '6px', borderRadius: '6px', background: 'var(--surface-container-lowest)', border: '1px solid var(--border)', color: 'var(--text-main)' }}
                />
              </label>
              <label style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>
                Faces
                <input
                  type="number"
                  min={2}
                  max={1000}
                  value={stdSides}
                  onChange={(e) => setStdSides(Number(e.target.value) || 20)}
                  style={{ width: '100%', marginTop: '3px', padding: '6px', borderRadius: '6px', background: 'var(--surface-container-lowest)', border: '1px solid var(--border)', color: 'var(--text-main)' }}
                />
              </label>
              <label style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>
                Bonus
                <input
                  type="number"
                  value={stdModifier}
                  onChange={(e) => setStdModifier(Number(e.target.value) || 0)}
                  style={{ width: '100%', marginTop: '3px', padding: '6px', borderRadius: '6px', background: 'var(--surface-container-lowest)', border: '1px solid var(--border)', color: 'var(--text-main)' }}
                />
              </label>
            </div>
          )}

          {diceMode === 'expression' && (
            <input
              type="text"
              value={exprInput}
              onChange={(e) => setExprInput(e.target.value)}
              placeholder="Ex: 4d6kh3+2 ou 1d20+5"
              style={{
                padding: '7px 10px',
                borderRadius: '6px',
                fontFamily: 'var(--font-mono)',
                background: 'var(--surface-container-lowest)',
                border: '1px solid var(--border)',
                color: 'var(--text-main)',
                fontSize: '0.82rem',
              }}
            />
          )}

          {/* Physical dice override */}
          <label style={{ fontSize: '0.72rem', color: 'var(--text-dim)', display: 'flex', flexDirection: 'column', gap: '3px' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <Shield size={11} color="#fca5a5" />
              Dés physiques / Override MJ (optionnel)
            </span>
            <input
              type="number"
              placeholder="Saisir un total réel ou laisser vide"
              value={physicalOverrideInput}
              onChange={(e) => setPhysicalOverrideInput(e.target.value)}
              style={{
                padding: '6px 8px',
                borderRadius: '6px',
                background: 'var(--surface-container-lowest)',
                border: '1px solid var(--border)',
                color: 'var(--text-main)',
                fontSize: '0.78rem',
              }}
            />
          </label>

          <button
            type="button"
            onClick={() => handleRollDice()}
            disabled={!activeSession || isRolling}
            style={{
              padding: '9px 14px',
              borderRadius: '8px',
              background: activeSession ? 'linear-gradient(135deg, var(--gold) 0%, #b45309 100%)' : 'var(--surface-elevated)',
              color: activeSession ? '#0B0C10' : 'var(--text-dim)',
              border: 'none',
              fontWeight: 700,
              fontSize: '0.84rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '7px',
              cursor: activeSession ? 'pointer' : 'not-allowed',
            }}
          >
            <Dices size={15} />
            <span>{physicalOverrideInput.trim() ? 'Appliquer Override MJ' : 'Lancer les dés'}</span>
          </button>

          {/* Quick rolls from selected persona */}
          {selectedPersona && quickRolls.length > 0 && (
            <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <span style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>
                Raccourcis fiche ({selectedPersona.name}) :
              </span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                {quickRolls.map((qr) => (
                  <button
                    key={qr.label}
                    type="button"
                    disabled={!activeSession || isRolling}
                    onClick={() => {
                      const num = typeof qr.value === 'number' ? qr.value : undefined;
                      handleRollDice(qr.label, num);
                    }}
                    style={{
                      padding: '4px 8px',
                      borderRadius: '6px',
                      fontSize: '0.71rem',
                      background: 'var(--surface-container-lowest)',
                      border: '1px solid var(--border)',
                      color: 'var(--cobalt-light)',
                      cursor: activeSession ? 'pointer' : 'not-allowed',
                    }}
                  >
                    {qr.label}: {qr.value}
                  </button>
                ))}
              </div>
            </div>
          )}

            </>
          )}

          {/* TAB 2: Combat Tracker, Monitors & Clocks */}
          {rightTab === 'combat' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--gold)' }}>
                  Initiative — Round {initiativeRound}
                </span>
                <div style={{ display: 'flex', gap: '4px' }}>
                  <button
                    type="button"
                    disabled={!activeSession}
                    onClick={handleImportCombatants}
                    style={{ padding: '4px 8px', borderRadius: '5px', fontSize: '0.7rem', border: '1px solid var(--border)', background: 'var(--surface-container-lowest)', color: 'var(--cobalt-light)', cursor: activeSession ? 'pointer' : 'not-allowed' }}
                  >
                    + Acteurs
                  </button>
                  <button
                    type="button"
                    disabled={!activeSession || combatants.length === 0}
                    onClick={handleSortCombatants}
                    style={{ padding: '4px 8px', borderRadius: '5px', fontSize: '0.7rem', border: '1px solid var(--border)', background: 'var(--surface-container-lowest)', color: 'var(--text-muted)', cursor: activeSession ? 'pointer' : 'not-allowed' }}
                  >
                    Trier
                  </button>
                  <button
                    type="button"
                    disabled={!activeSession || combatants.length === 0}
                    onClick={handleNextTurn}
                    style={{ padding: '4px 8px', borderRadius: '5px', fontSize: '0.7rem', border: 'none', background: 'var(--gold)', color: '#000', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '3px', cursor: activeSession ? 'pointer' : 'not-allowed' }}
                  >
                    <FastForward size={11} />
                    <span>Tour</span>
                  </button>
                </div>
              </div>

              {combatants.length === 0 ? (
                <div style={{ padding: '10px', borderRadius: '8px', border: '1px dashed var(--border)', fontSize: '0.76rem', color: 'var(--text-dim)', textAlign: 'center' }}>
                  Cliquez sur « + Acteurs » pour charger les participants dans le tracker.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '300px', overflowY: 'auto' }}>
                  {combatants.map((c, idx) => {
                    const isActiveTurn = idx === activeTurnIndex;
                    return (
                      <div
                        key={c.id}
                        style={{
                          padding: '8px 10px',
                          borderRadius: '8px',
                          background: isActiveTurn ? 'rgba(212, 175, 55, 0.1)' : 'var(--surface-container-lowest)',
                          border: `1px solid ${isActiveTurn ? 'var(--gold)' : 'var(--border)'}`,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '6px',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                            <input
                              type="number"
                              value={c.initiative}
                              aria-label={`Initiative ${c.name}`}
                              onChange={(e) => {
                                if (!activeSession) return;
                                const val = Number(e.target.value) || 0;
                                handleUpdateSession(activeSession.id, {
                                  combatants: combatants.map((x) => x.id === c.id ? { ...x, initiative: val } : x),
                                });
                              }}
                              style={{ width: '44px', padding: '2px 4px', borderRadius: '4px', background: 'var(--canvas)', border: '1px solid var(--border)', color: 'var(--amber)', fontSize: '0.74rem', fontFamily: 'var(--font-mono)', textAlign: 'center' }}
                            />
                            <strong style={{ fontSize: '0.8rem', color: isActiveTurn ? 'var(--gold)' : 'var(--text-main)' }}>
                              {c.name}
                            </strong>
                          </div>
                          <button
                            type="button"
                            onClick={() => activeSession && handleUpdateSession(activeSession.id, {
                              combatants: combatants.filter((x) => x.id !== c.id),
                              active_turn_index: 0,
                            })}
                            style={{ background: 'transparent', border: 'none', color: 'var(--text-dim)', cursor: 'pointer', padding: '2px' }}
                            title="Retirer du combat"
                          >
                            <X size={12} />
                          </button>
                        </div>

                        {/* Damage / Status Monitors */}
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', fontSize: '0.72rem' }}>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            <span style={{ color: '#fca5a5' }}>Phys : {c.physical_damage}/{c.physical_max}</span>
                            <button type="button" onClick={() => handleAdjustMonitor(c.id, 'physical_damage', -1)} style={{ padding: '1px 5px', borderRadius: '4px', border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-main)' }}>-</button>
                            <button type="button" onClick={() => handleAdjustMonitor(c.id, 'physical_damage', 1)} style={{ padding: '1px 5px', borderRadius: '4px', border: '1px solid var(--border)', background: 'transparent', color: '#fca5a5' }}>+</button>
                          </div>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            <span style={{ color: '#93c5fd' }}>Ét. : {c.stun_damage}/{c.stun_max}</span>
                            <button type="button" onClick={() => handleAdjustMonitor(c.id, 'stun_damage', -1)} style={{ padding: '1px 5px', borderRadius: '4px', border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-main)' }}>-</button>
                            <button type="button" onClick={() => handleAdjustMonitor(c.id, 'stun_damage', 1)} style={{ padding: '1px 5px', borderRadius: '4px', border: '1px solid var(--border)', background: 'transparent', color: '#93c5fd' }}>+</button>
                          </div>
                        </div>

                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                          {['À couvert', 'Sonné', 'À terre', 'Blessé'].map((cond) => {
                            const has = c.conditions.includes(cond);
                            return (
                              <button
                                key={cond}
                                type="button"
                                onClick={() => handleToggleCondition(c.id, cond)}
                                style={{
                                  padding: '1px 6px',
                                  borderRadius: '999px',
                                  fontSize: '0.65rem',
                                  border: `1px solid ${has ? 'rgba(245, 158, 11, 0.55)' : 'var(--border)'}`,
                                  background: has ? 'rgba(245, 158, 11, 0.16)' : 'transparent',
                                  color: has ? 'var(--amber)' : 'var(--text-dim)',
                                  cursor: 'pointer',
                                }}
                              >
                                {cond}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Tension / Alert Clocks */}
              <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', fontWeight: 700, color: '#fca5a5' }}>
                  <Clock size={14} />
                  <span>Horloges de Tension ({clocks.length})</span>
                </div>

                <form onSubmit={handleAddClock} style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                  <input
                    type="text"
                    placeholder="Titre (ex: Alerte Sécurité)…"
                    value={newClockTitle}
                    onChange={(e) => setNewClockTitle(e.target.value)}
                    style={{ flex: 1, minWidth: '110px', padding: '5px 7px', borderRadius: '5px', background: 'var(--surface-container-lowest)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.74rem' }}
                  />
                  <select
                    value={newClockSegments}
                    onChange={(e) => setNewClockSegments(Number(e.target.value))}
                    style={{ padding: '5px', borderRadius: '5px', background: 'var(--surface-container-lowest)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.72rem' }}
                  >
                    {[4, 6, 8, 12].map((n) => (
                      <option key={n} value={n}>{n} seg.</option>
                    ))}
                  </select>
                  <select
                    value={newClockColor}
                    onChange={(e) => setNewClockColor(e.target.value as 'coral' | 'gold' | 'cobalt' | 'violet')}
                    style={{ padding: '5px', borderRadius: '5px', background: 'var(--surface-container-lowest)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.72rem' }}
                  >
                    <option value="coral">Alerte</option>
                    <option value="gold">Or</option>
                    <option value="cobalt">Bleu</option>
                    <option value="violet">Arcane</option>
                  </select>
                  <button
                    type="submit"
                    disabled={!activeSession || !newClockTitle.trim()}
                    style={{ padding: '5px 8px', borderRadius: '5px', border: 'none', background: 'var(--gold)', color: '#000', fontWeight: 700, fontSize: '0.74rem', cursor: activeSession ? 'pointer' : 'not-allowed' }}
                  >
                    +
                  </button>
                </form>

                {clocks.map((clk) => (
                  <div key={clk.id} style={{ padding: '8px', borderRadius: '7px', background: 'var(--surface-container-lowest)', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.76rem' }}>
                      <strong style={{ color: 'var(--text-main)' }}>{clk.title}</strong>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.72rem', color: '#fca5a5' }}>
                          {clk.filled}/{clk.segments}
                        </span>
                        <button
                          type="button"
                          onClick={() => activeSession && handleUpdateSession(activeSession.id, {
                            clocks: clocks.map((x) => x.id === clk.id ? { ...x, filled: Math.max(0, x.filled - 1) } : x),
                          })}
                          style={{ padding: '1px 5px', borderRadius: '4px', border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-main)' }}
                        >
                          -
                        </button>
                        <button
                          type="button"
                          onClick={() => activeSession && handleUpdateSession(activeSession.id, {
                            clocks: clocks.map((x) => x.id === clk.id ? { ...x, filled: Math.min(x.segments, x.filled + 1) } : x),
                          })}
                          style={{ padding: '1px 5px', borderRadius: '4px', border: '1px solid var(--border)', background: 'transparent', color: '#fca5a5' }}
                        >
                          +
                        </button>
                        <button
                          type="button"
                          onClick={() => activeSession && handleUpdateSession(activeSession.id, {
                            clocks: clocks.filter((x) => x.id !== clk.id),
                          })}
                          style={{ background: 'transparent', border: 'none', color: 'var(--text-dim)', cursor: 'pointer' }}
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${clk.segments}, 1fr)`, gap: '3px' }}>
                      {Array.from({ length: clk.segments }).map((_, segIdx) => {
                        const active = segIdx < clk.filled;
                        const fillHex =
                          clk.color === 'gold' ? '#f59e0b'
                          : clk.color === 'cobalt' ? '#3b82f6'
                          : clk.color === 'violet' ? '#a855f7'
                          : '#ef4444';
                        return (
                          <button
                            key={segIdx}
                            type="button"
                            onClick={() => activeSession && handleUpdateSession(activeSession.id, {
                              clocks: clocks.map((x) => x.id === clk.id ? { ...x, filled: segIdx + 1 === x.filled ? segIdx : segIdx + 1 } : x),
                            })}
                            style={{
                              height: '10px',
                              borderRadius: '3px',
                              border: 'none',
                              background: active ? fillHex : 'var(--surface-elevated)',
                              cursor: 'pointer',
                            }}
                            title={`Segment ${segIdx + 1}/${clk.segments}`}
                          />
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 3: On-Demand AI Copilot (Metteur en Scène / Légiste) */}
          {rightTab === 'copilot' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                <button
                  type="button"
                  onClick={() => setCopilotAgent('director')}
                  style={{
                    padding: '6px 8px',
                    borderRadius: '6px',
                    fontSize: '0.73rem',
                    fontWeight: 700,
                    border: `1px solid ${copilotAgent === 'director' ? 'var(--gold)' : 'var(--border)'}`,
                    background: copilotAgent === 'director' ? 'rgba(212, 175, 55, 0.14)' : 'var(--surface-container-lowest)',
                    color: copilotAgent === 'director' ? 'var(--gold)' : 'var(--text-muted)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '5px',
                    cursor: 'pointer',
                  }}
                >
                  <Sparkles size={12} />
                  <span>Metteur en Scène</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCopilotAgent('arbiter')}
                  style={{
                    padding: '6px 8px',
                    borderRadius: '6px',
                    fontSize: '0.73rem',
                    fontWeight: 700,
                    border: `1px solid ${copilotAgent === 'arbiter' ? 'var(--cobalt-light)' : 'var(--border)'}`,
                    background: copilotAgent === 'arbiter' ? 'rgba(59, 130, 246, 0.16)' : 'var(--surface-container-lowest)',
                    color: copilotAgent === 'arbiter' ? 'var(--cobalt-light)' : 'var(--text-muted)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '5px',
                    cursor: 'pointer',
                  }}
                >
                  <Scale size={12} />
                  <span>Légiste (Règles)</span>
                </button>
              </div>

              <form onSubmit={handleAskCopilot} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <textarea
                  rows={3}
                  value={copilotPrompt}
                  onChange={(e) => setCopilotPrompt(e.target.value)}
                  placeholder={
                    copilotAgent === 'director'
                      ? 'Ex: Décris l’arrivée sous la pluie acide devant l’entrepôt Renraku et la réaction du garde…'
                      : 'Ex: Quel malus de portée/couvert appliquer pour un tir au pistolet lourd dans la brume ?'
                  }
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '7px',
                    background: 'var(--surface-container-lowest)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-main)',
                    fontSize: '0.8rem',
                    resize: 'vertical',
                  }}
                />
                <button
                  type="submit"
                  disabled={!activeSession || !copilotPrompt.trim() || isCopilotGenerating}
                  style={{
                    padding: '8px 12px',
                    borderRadius: '7px',
                    border: 'none',
                    background: activeSession && copilotPrompt.trim() ? 'var(--cobalt)' : 'var(--surface-elevated)',
                    color: '#fff',
                    fontWeight: 700,
                    fontSize: '0.78rem',
                    cursor: activeSession && copilotPrompt.trim() ? 'pointer' : 'not-allowed',
                  }}
                >
                  {isCopilotGenerating ? 'Consultation en cours…' : 'Générer une proposition'}
                </button>
              </form>

              {copilotDraft && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', borderTop: '1px solid var(--border-subtle)', paddingTop: '8px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.7rem', color: 'var(--text-dim)' }}>
                    <span>Brouillon éditable avant publication :</span>
                    {copilotModelUsed && <code style={{ fontSize: '0.66rem' }}>{copilotModelUsed}</code>}
                  </div>
                  <textarea
                    rows={5}
                    value={copilotDraft}
                    onChange={(e) => setCopilotDraft(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '7px',
                      background: 'var(--canvas)',
                      border: '1px solid var(--border-gold)',
                      color: 'var(--text-main)',
                      fontSize: '0.82rem',
                      lineHeight: 1.5,
                    }}
                  />
                  {copilotCitations.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                      {copilotCitations.slice(0, 4).map((c, idx) => (
                        <span key={idx} style={{ fontSize: '0.66rem', fontFamily: 'var(--font-mono)', padding: '2px 6px', borderRadius: '4px', background: 'rgba(212, 175, 55, 0.12)', color: 'var(--gold)' }}>
                          {c.source_file}{c.page_number ? ` p.${c.page_number}` : ''}
                        </span>
                      ))}
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button
                      type="button"
                      onClick={() => {
                        setCopilotDraft('');
                        setCopilotCitations([]);
                      }}
                      style={{ flex: 1, padding: '7px', borderRadius: '6px', background: 'var(--surface-elevated)', border: '1px solid var(--border)', color: 'var(--text-muted)', fontSize: '0.75rem' }}
                    >
                      Effacer
                    </button>
                    <button
                      type="button"
                      onClick={handlePublishCopilotDraft}
                      style={{ flex: 2, padding: '7px', borderRadius: '6px', border: 'none', background: 'var(--gold)', color: '#000', fontWeight: 700, fontSize: '0.75rem', cursor: 'pointer' }}
                    >
                      Publier dans la Scène
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default VirtualTabletopWorkspace;

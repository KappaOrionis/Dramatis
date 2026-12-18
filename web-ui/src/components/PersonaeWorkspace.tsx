import React, { useState, useEffect, useCallback } from 'react';
import {
  Users,
  Plus,
  Trash2,
  Save,
  Sparkles,
  FileText,
  HeartPulse,
  Shield,
  CheckCircle2,
  AlertTriangle,
  X,
  Download,
  BookOpen,
  Search,
  Pencil,
  ScrollText,
  LayoutList,
  Skull,
} from 'lucide-react';
import { StatblockView } from './StatblockView';
import { ShadowrunSheetView } from './ShadowrunSheetView';

export interface AbilityScoreDto {
  name: string;
  value: number;
  modifier?: number | null;
}

export interface HealthMonitorDto {
  name: string;
  max_boxes: number;
  current_damage: number;
  penalty: number;
}

export interface SheetFieldDto {
  key: string;
  label: string;
  kind: 'text' | 'number' | string;
  min?: number | null;
  max?: number | null;
}

export interface SheetColumnDto {
  key: string;
  label: string;
  kind: 'text' | 'number' | string;
}

export interface SheetHealthLevelDto {
  id: string;
  label: string;
  penalty: number;
  boxes: number;
}

export type SheetSectionDto =
  | { type: 'identity'; id: string; title: string; fields: SheetFieldDto[] }
  | { type: 'score_grid'; id: string; title: string; fields: SheetFieldDto[] }
  | { type: 'list'; id: string; title: string; columns: SheetColumnDto[] }
  | {
      type: 'health';
      id: string;
      title: string;
      wound_levels: SheetHealthLevelDto[];
      fatigue_levels: SheetHealthLevelDto[];
    };

export interface SheetSchemaDto {
  system_id: string;
  display_name: string;
  sections: SheetSectionDto[];
}

export interface PersonaDto {
  id: string;
  name: string;
  theater_system: string;
  archetype?: string | null;
  attributes: Record<string, AbilityScoreDto>;
  health_monitors: HealthMonitorDto[];
  essence?: number | null;
  experience_points: number;
  karma_or_vis?: number | null;
  tags: string[];
  schema_id?: string | null;
  sheet_data?: Record<string, any> | null;
}

export interface ScannedPersonaHit {
  name: string;
  category?: 'magus' | 'companion' | 'grog' | 'creature' | 'archetype' | 'npc' | 'contact' | string;
  page?: number;
  preview: string;
  excerpt: string;
}

const AM5_CATEGORY_META: Record<
  string,
  { label: string; short: string; bg: string; border: string; color: string }
> = {
  magus: {
    label: 'Mage Hermétique',
    short: 'Mage',
    bg: 'rgba(167, 139, 250, 0.16)',
    border: 'rgba(167, 139, 250, 0.45)',
    color: '#c4b5fd',
  },
  companion: {
    label: 'Compagnon',
    short: 'Compagnon',
    bg: 'rgba(56, 189, 248, 0.16)',
    border: 'rgba(56, 189, 248, 0.45)',
    color: '#7dd3fc',
  },
  grog: {
    label: 'Grog',
    short: 'Grog',
    bg: 'rgba(52, 211, 153, 0.16)',
    border: 'rgba(52, 211, 153, 0.45)',
    color: '#6ee7b7',
  },
  creature: {
    label: 'Créature / Bête',
    short: 'Créature',
    bg: 'rgba(248, 113, 113, 0.16)',
    border: 'rgba(248, 113, 113, 0.45)',
    color: '#fca5a5',
  },
};

function getAm5CategoryMeta(cat?: string) {
  return AM5_CATEGORY_META[cat || 'magus'] || AM5_CATEGORY_META.magus;
}

export function isCreatureOrNpcPersona(
  persona: PersonaDto | null | undefined,
  sData?: Record<string, any> | null | undefined
): boolean {
  if (!persona) return false;
  const data = sData ?? persona.sheet_data;
  const cat = data?.persona_category;
  if (cat === 'pc' || cat === 'magus' || cat === 'companion') return false;
  if (cat === 'creature' || cat === 'dnd_npc' || cat === 'grog' || cat === 'npc' || cat === 'contact') return true;
  if (data?.statblock && typeof data.statblock === 'object') return true;
  return /pnj|créature|monstre|bête/i.test(persona.archetype || '');
}

function getSystemFormLabels(systemId?: string) {
  if (systemId?.startsWith('dnd_5e')) {
    return {
      pcNamePlaceholder: 'Ex : Thorin Écu-de-Chêne, Lyra Valen',
      pcArchetypeLabel: 'Classe / Sous-classe',
      pcArchetypePlaceholder: 'Ex : Paladin (Serment de Dévotion), Magicien',
    };
  }
  if (systemId?.startsWith('shadowrun')) {
    return {
      pcNamePlaceholder: 'Ex : Decker, Razorgirl, Ghost',
      pcArchetypeLabel: 'Archétype / Rôle',
      pcArchetypePlaceholder: 'Ex : Samouraï des rues, Decker, Mage',
    };
  }
  if (systemId === 'ars_magica_5e') {
    return {
      pcNamePlaceholder: 'Ex : Titus ex Bonisagus',
      pcArchetypeLabel: 'Maison / Archétype',
      pcArchetypePlaceholder: 'Ex : Bonisagus, Flambeau',
    };
  }
  return {
    pcNamePlaceholder: 'Ex : Nom du personnage',
    pcArchetypeLabel: 'Classe / Archétype / Rôle',
    pcArchetypePlaceholder: 'Ex : Éclaireur, Érudit, Chevalier',
  };
}

export interface PersonaeWorkspaceProps {
  theaterId: string;
  theaterName: string;
  sources: Array<{ file_name: string }>;
  personae: PersonaDto[];
  mode?: 'pc' | 'npc';
  onPersonaeChanged: () => void;
}

function defaultSheetDataFromSchema(schema: SheetSchemaDto | null): Record<string, any> {
  if (!schema) return {};
  const data: Record<string, any> = {};
  for (const sec of schema.sections) {
    if (sec.type === 'identity' || sec.type === 'score_grid') {
      const obj: Record<string, any> = {};
      for (const f of sec.fields) {
        obj[f.key] = f.kind === 'number' ? 0 : '';
      }
      data[sec.id] = obj;
    } else if (sec.type === 'list') {
      data[sec.id] = [];
    } else if (sec.type === 'health') {
      data[sec.id] = { wounds: {}, fatigue_index: 0 };
    }
  }
  return data;
}

export const PersonaeWorkspace: React.FC<PersonaeWorkspaceProps> = ({
  theaterId,
  theaterName,
  sources,
  personae,
  mode = 'pc',
  onPersonaeChanged,
}) => {
  const isNpcMode = mode === 'npc';
  const [schema, setSchema] = useState<SheetSchemaDto | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(
    personae.length > 0 ? personae[0].id : null
  );
  const [draft, setDraft] = useState<PersonaDto | null>(null);
  const [sheetData, setSheetData] = useState<Record<string, any>>({});
  const [markdown, setMarkdown] = useState<string>('');
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [viewMode, setViewMode] = useState<'statblock' | 'statblock_edit' | 'full_sheet'>(
    isNpcMode ? 'statblock' : 'full_sheet'
  );

  // Create form
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newArchetype, setNewArchetype] = useState('');
  const [newCategory, setNewCategory] = useState<'magus' | 'companion' | 'grog' | 'creature'>('magus');
  const [isCreating, setIsCreating] = useState(false);

  // 2-Pass Extractor
  const [showExtractPanel, setShowExtractPanel] = useState(false);
  const [extractSourceFile, setExtractSourceFile] = useState<string>(
    sources[0]?.file_name || ''
  );
  const [isScanning, setIsScanning] = useState(false);
  const [scannedHits, setScannedHits] = useState<ScannedPersonaHit[]>([]);
  const [scanFilter, setScanFilter] = useState<string>('all');
  const [scanSearch, setScanSearch] = useState<string>('');
  const [listSearch, setListSearch] = useState<string>('');
  const [listCategoryFilter, setListCategoryFilter] = useState<'all' | 'contact' | 'npc' | 'creature'>('all');
  const [extractingHitName, setExtractingHitName] = useState<string | null>(null);

  useEffect(() => {
    if (!extractSourceFile && sources.length > 0) {
      setExtractSourceFile(sources[0].file_name);
    }
  }, [sources, extractSourceFile]);

  useEffect(() => {
    let active = true;
    fetch(`/api/theaters/${encodeURIComponent(theaterId)}/sheet-schema`)
      .then((r) => (r.ok ? r.json() : null))
      .then((thSchema: SheetSchemaDto | null) => {
        if (active && thSchema) {
          setSchema(thSchema);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [theaterId]);

  useEffect(() => {
    if (!selectedId && personae.length > 0) {
      setSelectedId(personae[0].id);
    } else if (selectedId && !personae.some((p) => p.id === selectedId)) {
      setSelectedId(personae[0]?.id || null);
    }
  }, [personae, selectedId]);

  const loadSelectedDetails = useCallback(
    async (persona: PersonaDto | undefined) => {
      if (!persona) {
        setDraft(null);
        setSheetData({});
        setMarkdown('');
        return;
      }
      setDraft(JSON.parse(JSON.stringify(persona)));
      const defaults = defaultSheetDataFromSchema(schema);
      const incoming = (persona.sheet_data && typeof persona.sheet_data === 'object')
        ? persona.sheet_data
        : {};
      const merged: Record<string, any> = { ...defaults };
      for (const key of Object.keys(incoming)) {
        if (Array.isArray(defaults[key])) {
          merged[key] = Array.isArray(incoming[key]) ? incoming[key] : [];
        } else if (defaults[key] && typeof defaults[key] === 'object') {
          merged[key] = { ...defaults[key], ...(incoming[key] || {}) };
        } else {
          merged[key] = incoming[key];
        }
      }
      if (!merged.persona_category) {
        if (isNpcMode) {
          merged.persona_category = 'creature';
        } else if (schema?.system_id === 'ars_magica_5e') {
          merged.persona_category = 'magus';
        } else {
          merged.persona_category = 'pc';
        }
      }
      const isShadowrunTarget = (schema?.system_id || persona.theater_system || '')
        .toLowerCase()
        .includes('shadowrun');
      setSheetData(merged);
      setViewMode(
        isNpcMode || isShadowrunTarget || isCreatureOrNpcPersona(persona, merged)
          ? 'statblock'
          : 'full_sheet'
      );

      try {
        const res = await fetch(
          `/api/theaters/${encodeURIComponent(theaterId)}/personae/${encodeURIComponent(persona.id)}/markdown`
        );
        if (res.ok) {
          const data = await res.json();
          setMarkdown(data.markdown || '');
        } else {
          setMarkdown('');
        }
      } catch {
        setMarkdown('');
      }
    },
    [theaterId, schema, isNpcMode]
  );

  useEffect(() => {
    const found = personae.find((p) => p.id === selectedId);
    loadSelectedDetails(found);
  }, [selectedId, personae, loadSelectedDetails]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    setIsCreating(true);
    setFeedback(null);
    const id =
      trimmed
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '') || `pj_${Date.now()}`;
    try {
      const defaultArchetype = isNpcMode ? 'PNJ / Créature' : null;
      const res = await fetch(`/api/theaters/${encodeURIComponent(theaterId)}/personae`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id,
          name: trimmed,
          system: schema?.display_name || 'Ars Magica 5e',
          archetype: newArchetype.trim() || defaultArchetype,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const created: PersonaDto = await res.json();
      const emptySheet = defaultSheetDataFromSchema(schema);
      if (isNpcMode) {
        emptySheet.persona_category = 'creature';
        emptySheet.statblock = {
          size_type_alignment: newArchetype.trim() || 'PNJ / Créature',
          ac_text: '10',
          hp_text: '10 (2d8)',
          speed_text: '9 m',
          abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
          traits: [],
          actions: [],
          reactions: [],
        };
      } else if (schema?.system_id === 'ars_magica_5e') {
        emptySheet.persona_category = newCategory;
      } else {
        emptySheet.persona_category = 'pc';
      }
      if (newArchetype.trim() && emptySheet.identity) {
        if (schema?.system_id?.startsWith('dnd_5e')) {
          emptySheet.identity.class_level = newArchetype.trim();
        } else if (schema?.system_id?.startsWith('shadowrun')) {
          emptySheet.identity.archetype = newArchetype.trim();
        } else if (schema?.system_id === 'ars_magica_5e') {
          emptySheet.identity.house = newArchetype.trim();
        }
      }
      await fetch(
        `/api/theaters/${encodeURIComponent(theaterId)}/personae/${encodeURIComponent(created.id)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            schema_id: schema?.system_id || 'ars_magica_5e',
            sheet_data: emptySheet,
          }),
        }
      );
      setNewName('');
      setNewArchetype('');
      setShowCreateForm(false);
      setSelectedId(created.id);
      onPersonaeChanged();
      setFeedback({ kind: 'ok', text: `Fiche « ${created.name} » créée.` });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setFeedback({ kind: 'err', text: `Création impossible : ${msg}` });
    } finally {
      setIsCreating(false);
    }
  };

  const handleSave = async () => {
    if (!draft) return;
    setIsSaving(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/theaters/${encodeURIComponent(theaterId)}/personae/${encodeURIComponent(draft.id)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: draft.name,
            theater_system: draft.theater_system,
            archetype: draft.archetype || null,
            attributes: draft.attributes,
            health_monitors: draft.health_monitors,
            experience_points: draft.experience_points,
            karma_or_vis: draft.karma_or_vis,
            tags: draft.tags,
            schema_id: schema?.system_id || draft.schema_id || 'ars_magica_5e',
            sheet_data: sheetData,
            markdown,
          }),
        }
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      onPersonaeChanged();
      setFeedback({ kind: 'ok', text: `Fiche « ${draft.name} » enregistrée.` });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setFeedback({ kind: 'err', text: `Enregistrement impossible : ${msg}` });
    } finally {
      setIsSaving(false);
    }
  };

  const handleConvertPersonaCategory = async (targetCategory: 'pc' | 'npc') => {
    if (!draft) return;
    setIsSaving(true);
    setFeedback(null);
    const nextSheetData: Record<string, any> = {
      ...sheetData,
      persona_category: targetCategory,
    };
    try {
      const res = await fetch(
        `/api/theaters/${encodeURIComponent(theaterId)}/personae/${encodeURIComponent(draft.id)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: draft.name,
            theater_system: draft.theater_system,
            archetype: draft.archetype || null,
            attributes: draft.attributes,
            health_monitors: draft.health_monitors,
            experience_points: draft.experience_points,
            karma_or_vis: draft.karma_or_vis,
            tags: draft.tags,
            schema_id: schema?.system_id || draft.schema_id || 'ars_magica_5e',
            sheet_data: nextSheetData,
            markdown,
          }),
        }
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setSheetData(nextSheetData);
      onPersonaeChanged();
      setFeedback({
        kind: 'ok',
        text:
          targetCategory === 'pc'
            ? `« ${draft.name} » converti en Personnage Joueur.`
            : `« ${draft.name} » transféré vers PNJ & Créatures.`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setFeedback({ kind: 'err', text: `Conversion impossible : ${msg}` });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (persona: PersonaDto) => {
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/theaters/${encodeURIComponent(theaterId)}/personae/${encodeURIComponent(persona.id)}`,
        { method: 'DELETE' }
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      onPersonaeChanged();
      setFeedback({ kind: 'ok', text: `Fiche « ${persona.name} » supprimée.` });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setFeedback({ kind: 'err', text: `Suppression impossible : ${msg}` });
    }
  };

  const handleScanSource = async () => {
    if (!extractSourceFile) return;
    setIsScanning(true);
    setFeedback(null);
    setScannedHits([]);
    setScanFilter('all');
    setScanSearch('');
    try {
      const res = await fetch(
        `/api/theaters/${encodeURIComponent(theaterId)}/personae/scan-source`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ source_file: extractSourceFile }),
        }
      );
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(errText || `HTTP ${res.status}`);
      }
      const list: ScannedPersonaHit[] = await res.json();
      setScannedHits(list);
      if (schema?.system_id?.startsWith('shadowrun')) {
        if (!isNpcMode && list.some((h) => h.category === 'archetype')) {
          setScanFilter('archetype');
        } else if (isNpcMode && list.some((h) => h.category === 'npc')) {
          setScanFilter('npc');
        } else {
          setScanFilter('all');
        }
      }
      if (list.length === 0) {
        setFeedback({
          kind: 'err',
          text: `Aucun bloc personnage repéré dans « ${extractSourceFile} ».`,
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setFeedback({ kind: 'err', text: `Analyse impossible : ${msg}` });
    } finally {
      setIsScanning(false);
    }
  };

  const handleExtractAndImportOne = async (hit: ScannedPersonaHit) => {
    setExtractingHitName(hit.name);
    setFeedback(null);
    try {
      const targetMode =
        hit.category === 'contact' ? 'contact' : isNpcMode ? 'npc' : 'pc';
      const res = await fetch(
        `/api/theaters/${encodeURIComponent(theaterId)}/personae/extract-one`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: hit.name,
            excerpt: hit.excerpt,
            schema_id: schema?.system_id || 'ars_magica_5e',
            target_mode: targetMode,
          }),
        }
      );
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(errText || `HTTP ${res.status}`);
      }
      const extracted = await res.json();
      const id =
        (extracted.name || hit.name)
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '') || `pnj_${Date.now()}`;

      const createRes = await fetch(
        `/api/theaters/${encodeURIComponent(theaterId)}/personae`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id,
            name: extracted.name || hit.name,
            system: extracted.theater_system || schema?.display_name || 'Ars Magica 5e',
            archetype: extracted.archetype || null,
          }),
        }
      );
      if (!createRes.ok) throw new Error(`HTTP ${createRes.status}`);

      const importedSheetData: Record<string, any> = { ...(extracted.sheet_data || {}) };
      if (isNpcMode) {
        importedSheetData.persona_category =
          hit.category === 'contact'
            ? 'contact'
            : hit.category === 'creature'
              ? 'creature'
              : 'npc';
      } else if (schema?.system_id !== 'ars_magica_5e') {
        importedSheetData.persona_category = 'pc';
        delete importedSheetData.statblock;
      } else if (
        !importedSheetData.persona_category ||
        importedSheetData.persona_category === 'creature' ||
        importedSheetData.persona_category === 'grog'
      ) {
        importedSheetData.persona_category = 'magus';
      }

      await fetch(
        `/api/theaters/${encodeURIComponent(theaterId)}/personae/${encodeURIComponent(id)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            schema_id: schema?.system_id || 'ars_magica_5e',
            sheet_data: importedSheetData,
            markdown: extracted.bio || '',
          }),
        }
      );

      setSelectedId(id);
      onPersonaeChanged();
      setShowExtractPanel(false);
      setFeedback({
        kind: 'ok',
        text: `Fiche « ${extracted.name || hit.name} » générée et importée.`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setFeedback({ kind: 'err', text: `Extraction impossible : ${msg}` });
    } finally {
      setExtractingHitName(null);
    }
  };

  const updateSectionValue = (sectionId: string, key: string, val: any) => {
    setSheetData((prev) => ({
      ...prev,
      [sectionId]: {
        ...(prev[sectionId] || {}),
        [key]: val,
      },
    }));
  };

  const addListRow = (sectionId: string, columns: SheetColumnDto[]) => {
    const row: Record<string, any> = {};
    for (const c of columns) {
      row[c.key] = c.kind === 'number' ? 0 : '';
    }
    setSheetData((prev) => ({
      ...prev,
      [sectionId]: [...(Array.isArray(prev[sectionId]) ? prev[sectionId] : []), row],
    }));
  };

  const updateListCell = (sectionId: string, rowIdx: number, colKey: string, val: any) => {
    setSheetData((prev) => {
      const arr = Array.isArray(prev[sectionId]) ? [...prev[sectionId]] : [];
      arr[rowIdx] = { ...(arr[rowIdx] || {}), [colKey]: val };
      return { ...prev, [sectionId]: arr };
    });
  };

  const removeListRow = (sectionId: string, rowIdx: number) => {
    setSheetData((prev) => {
      const arr = Array.isArray(prev[sectionId]) ? [...prev[sectionId]] : [];
      arr.splice(rowIdx, 1);
      return { ...prev, [sectionId]: arr };
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px', width: '100%' }}>
      {/* En-tête */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
          paddingBottom: '12px',
          borderBottom: '1px solid var(--border-subtle)',
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '10px' }}>
            {isNpcMode ? (
              <Skull size={20} style={{ color: 'var(--gold)' }} />
            ) : (
              <Users size={20} style={{ color: 'var(--gold)' }} />
            )}
            <span>
              {isNpcMode
                ? `PNJ & Créatures (${personae.length})`
                : `Personnages Joueurs (${personae.length})`}
            </span>
            {schema && (
              <span
                title="Système de règles verrouillé à la création de l’univers"
                style={{
                  fontSize: '0.73rem',
                  padding: '3px 10px',
                  borderRadius: '999px',
                  background: 'rgba(212, 175, 55, 0.14)',
                  border: '1px solid var(--border-gold)',
                  color: 'var(--gold)',
                  fontWeight: 600,
                }}
              >
                {schema.display_name}
              </span>
            )}
          </h2>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            {isNpcMode
              ? `Bestiaire et PNJ de l'univers : `
              : `Héros et fiches complètes de l'univers : `}
            <strong style={{ color: 'var(--gold)' }}>{theaterName}</strong>
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => {
              setShowExtractPanel((v) => !v);
              setShowCreateForm(false);
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '7px',
              padding: '8px 14px',
              borderRadius: '8px',
              background: showExtractPanel ? 'rgba(59, 130, 246, 0.22)' : 'var(--surface-container-high)',
              border: '1px solid rgba(59, 130, 246, 0.45)',
              color: 'var(--cobalt-light)',
              fontSize: '0.82rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <Sparkles size={14} />
            <span>Extraire depuis une source</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowCreateForm((v) => !v);
              setShowExtractPanel(false);
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '7px',
              padding: '8px 14px',
              borderRadius: '8px',
              background: 'var(--gold)',
              border: 'none',
              color: '#0B0C10',
              fontSize: '0.82rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <Plus size={14} />
            <span>{isNpcMode ? 'Nouveau PNJ / Créature' : 'Nouveau PJ'}</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 14px',
            borderRadius: '8px',
            background: feedback.kind === 'ok' ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
            border: feedback.kind === 'ok' ? '1px solid rgba(16, 185, 129, 0.4)' : '1px solid rgba(239, 68, 68, 0.4)',
            color: feedback.kind === 'ok' ? '#6ee7b7' : '#fca5a5',
            fontSize: '0.82rem',
          }}
        >
          {feedback.kind === 'ok' ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Formulaire de création */}
      {showCreateForm && (
        <form
          onSubmit={handleCreate}
          style={{
            background: 'var(--surface-container-lowest)',
            border: '1px solid var(--border-gold)',
            borderRadius: '10px',
            padding: '16px 18px',
            display: 'grid',
            gridTemplateColumns:
              !isNpcMode && schema?.system_id === 'ars_magica_5e'
                ? '1.2fr 1fr 0.9fr auto auto'
                : '1.3fr 1fr auto auto',
            gap: '12px',
            alignItems: 'end',
          }}
        >
          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
              {isNpcMode ? 'Nom du PNJ / de la créature *' : 'Nom du personnage *'}
            </span>
            <input
              type="text"
              placeholder={
                isNpcMode
                  ? 'Ex : Strahd von Zarovich, Loup sanguinaire'
                  : getSystemFormLabels(schema?.system_id).pcNamePlaceholder
              }
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              style={{ padding: '7px 10px', borderRadius: '7px', background: 'var(--canvas)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.84rem' }}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
              {isNpcMode
                ? 'Type / Taille / Alignement'
                : getSystemFormLabels(schema?.system_id).pcArchetypeLabel}
            </span>
            <input
              type="text"
              placeholder={
                isNpcMode
                  ? 'Ex : Mort-vivant de taille Moyenne'
                  : getSystemFormLabels(schema?.system_id).pcArchetypePlaceholder
              }
              value={newArchetype}
              onChange={(e) => setNewArchetype(e.target.value)}
              style={{ padding: '7px 10px', borderRadius: '7px', background: 'var(--canvas)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.84rem' }}
            />
          </label>
          {!isNpcMode && schema?.system_id === 'ars_magica_5e' && (
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>Catégorie</span>
              <select
                value={newCategory}
                onChange={(e) =>
                  setNewCategory(e.target.value as 'magus' | 'companion' | 'grog' | 'creature')
                }
                style={{ padding: '7px 10px', borderRadius: '7px', background: 'var(--canvas)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.84rem' }}
              >
                <option value="magus">Mage Hermétique</option>
                <option value="companion">Compagnon</option>
                <option value="grog">Grog</option>
                <option value="creature">Créature / Bête</option>
              </select>
            </label>
          )}
          <button
            type="submit"
            disabled={isCreating || !newName.trim()}
            style={{ padding: '8px 16px', borderRadius: '7px', background: 'var(--gold)', border: 'none', color: '#0B0C10', fontWeight: 700, cursor: 'pointer', fontSize: '0.82rem' }}
          >
            {isCreating ? 'Création…' : 'Créer'}
          </button>
          <button
            type="button"
            onClick={() => setShowCreateForm(false)}
            style={{ padding: '8px', borderRadius: '7px', background: 'transparent', border: '1px solid var(--border)', color: 'var(--text-muted)', cursor: 'pointer' }}
          >
            <X size={14} />
          </button>
        </form>
      )}

      {/* Extracteur en 2 passes */}
      {showExtractPanel && (
        <div
          style={{
            background: 'var(--surface-container-lowest)',
            border: '1px solid rgba(59, 130, 246, 0.4)',
            borderRadius: '10px',
            padding: '16px 18px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '0.88rem', color: 'var(--cobalt-light)' }}>
              <FileText size={16} />
              <span>Découverte en 2 étapes depuis la bibliothèque (PDF &amp; Markdown)</span>
            </div>
            <button
              type="button"
              onClick={() => setShowExtractPanel(false)}
              style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
            >
              <X size={15} />
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <select
              value={extractSourceFile}
              onChange={(e) => setExtractSourceFile(e.target.value)}
              style={{ flex: 1, minWidth: '240px', padding: '8px 10px', borderRadius: '7px', background: 'var(--canvas)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.83rem' }}
            >
              {sources.map((s) => (
                <option key={s.file_name} value={s.file_name}>
                  {s.file_name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={isScanning || !extractSourceFile}
              onClick={handleScanSource}
              style={{ padding: '8px 16px', borderRadius: '7px', background: 'var(--cobalt-core)', border: 'none', color: '#fff', fontWeight: 600, fontSize: '0.82rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <Search size={14} />
              <span>{isScanning ? 'Repérage en cours…' : '1. Scanner le document'}</span>
            </button>
          </div>

          {scannedHits.length > 0 && (() => {
            const isAm5 = schema?.system_id === 'ars_magica_5e';
            const isSr6 = Boolean(schema?.system_id?.startsWith('shadowrun'));
            const importedNames = new Set(
              personae.map((p) => p.name.trim().toLowerCase())
            );
            const q = scanSearch.trim().toLowerCase();
            const filteredHits = scannedHits.filter((h) => {
              const catOk =
                scanFilter === 'all' ||
                (isAm5
                  ? (h.category || 'magus') === scanFilter
                  : (h.category || 'npc') === scanFilter);
              if (!catOk) return false;
              if (!q) return true;
              return (
                h.name.toLowerCase().includes(q) ||
                h.preview.toLowerCase().includes(q)
              );
            });
            const srTabs = [
              { id: 'all', label: `Tous (${scannedHits.length})` },
              {
                id: 'archetype',
                label: `Archétypes PJ (${scannedHits.filter((h) => h.category === 'archetype').length})`,
              },
              {
                id: 'npc',
                label: `PNJ / Antagonistes (${scannedHits.filter((h) => h.category === 'npc' || (!h.category && !isAm5)).length})`,
              },
              {
                id: 'creature',
                label: `Créatures / Esprits (${scannedHits.filter((h) => h.category === 'creature').length})`,
              },
              {
                id: 'contact',
                label: `Contacts (${scannedHits.filter((h) => h.category === 'contact').length})`,
              },
            ];
            const am5Tabs = [
              { id: 'all', label: `Tous (${scannedHits.length})` },
              {
                id: 'magus',
                label: `Mages (${scannedHits.filter((h) => (h.category || 'magus') === 'magus').length})`,
              },
              {
                id: 'companion',
                label: `Compagnons (${scannedHits.filter((h) => h.category === 'companion').length})`,
              },
              {
                id: 'grog',
                label: `Grogs (${scannedHits.filter((h) => h.category === 'grog').length})`,
              },
              {
                id: 'creature',
                label: `Créatures (${scannedHits.filter((h) => h.category === 'creature').length})`,
              },
            ];
            const tabs = isAm5 ? am5Tabs : isSr6 ? srTabs : [];

            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    {filteredHits.length} / {scannedHits.length} personnage(s) / entité(s) repéré(s)
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <div style={{ position: 'relative', minWidth: '200px' }}>
                      <Search
                        size={13}
                        style={{ position: 'absolute', left: '9px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }}
                      />
                      <input
                        type="text"
                        placeholder="Filtrer par nom…"
                        value={scanSearch}
                        onChange={(e) => setScanSearch(e.target.value)}
                        style={{ padding: '4px 10px 4px 28px', borderRadius: '999px', background: 'var(--canvas)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.75rem', width: '100%' }}
                      />
                    </div>
                    {tabs.length > 0 && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        {tabs.map((tab) => {
                          const isSel = scanFilter === tab.id;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setScanFilter(tab.id)}
                              style={{
                                padding: '4px 10px',
                                borderRadius: '999px',
                                background: isSel ? 'rgba(59, 130, 246, 0.25)' : 'var(--canvas)',
                                border: isSel ? '1px solid rgba(59, 130, 246, 0.6)' : '1px solid var(--border)',
                                color: isSel ? 'var(--cobalt-light)' : 'var(--text-muted)',
                                fontSize: '0.72rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                              }}
                            >
                              {tab.label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: '6px', maxHeight: '300px', overflowY: 'auto' }}>
                  {filteredHits.map((hit, idx) => {
                    const isBusy = extractingHitName === hit.name;
                    const alreadyImported = importedNames.has(hit.name.trim().toLowerCase());
                    const catMeta = getAm5CategoryMeta(hit.category);
                    const srRoleBadge =
                      hit.category === 'archetype'
                        ? { label: 'Archétype PJ', bg: 'rgba(166, 28, 92, 0.18)', border: 'rgba(166, 28, 92, 0.45)', color: '#f9a8d4' }
                        : hit.category === 'contact'
                          ? { label: 'Contact', bg: 'rgba(56, 189, 248, 0.16)', border: 'rgba(56, 189, 248, 0.45)', color: '#7dd3fc' }
                          : hit.category === 'creature'
                            ? { label: 'Créature', bg: 'rgba(248, 113, 113, 0.16)', border: 'rgba(248, 113, 113, 0.45)', color: '#fca5a5' }
                            : { label: 'PNJ', bg: 'rgba(245, 158, 11, 0.16)', border: 'rgba(245, 158, 11, 0.45)', color: '#fcd34d' };

                    return (
                      <div
                        key={`${hit.name}-${idx}`}
                        style={{
                          padding: '7px 10px',
                          borderRadius: '7px',
                          background: 'var(--canvas)',
                          border: '1px solid var(--border)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                        }}
                      >
                        <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: '3px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                            <span
                              title={hit.name}
                              style={{
                                fontWeight: 700,
                                color: 'var(--text-main)',
                                fontSize: '0.83rem',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                                maxWidth: '185px',
                              }}
                            >
                              {hit.name}
                            </span>
                            {typeof hit.page === 'number' && (
                              <span
                                style={{
                                  fontSize: '0.64rem',
                                  padding: '1px 5px',
                                  borderRadius: '999px',
                                  background: 'rgba(148, 163, 184, 0.14)',
                                  border: '1px solid rgba(148, 163, 184, 0.35)',
                                  color: 'var(--text-muted)',
                                  fontWeight: 600,
                                  flexShrink: 0,
                                }}
                              >
                                p. {hit.page}
                              </span>
                            )}
                            {isAm5 && (
                              <span
                                style={{
                                  fontSize: '0.64rem',
                                  padding: '1px 6px',
                                  borderRadius: '999px',
                                  background: catMeta.bg,
                                  border: `1px solid ${catMeta.border}`,
                                  color: catMeta.color,
                                  fontWeight: 700,
                                  flexShrink: 0,
                                }}
                              >
                                {catMeta.short}
                              </span>
                            )}
                            {isSr6 && (
                              <span
                                style={{
                                  fontSize: '0.64rem',
                                  padding: '1px 6px',
                                  borderRadius: '999px',
                                  background: srRoleBadge.bg,
                                  border: `1px solid ${srRoleBadge.border}`,
                                  color: srRoleBadge.color,
                                  fontWeight: 700,
                                  flexShrink: 0,
                                }}
                              >
                                {srRoleBadge.label}
                              </span>
                            )}
                            {alreadyImported && (
                              <span
                                style={{
                                  fontSize: '0.64rem',
                                  padding: '1px 5px',
                                  borderRadius: '999px',
                                  background: 'rgba(16, 185, 129, 0.16)',
                                  border: '1px solid rgba(16, 185, 129, 0.45)',
                                  color: '#6ee7b7',
                                  fontWeight: 700,
                                  flexShrink: 0,
                                }}
                              >
                                Déjà importé
                              </span>
                            )}
                          </div>
                          {!isSr6 && hit.preview && hit.preview !== hit.name && (
                            <span
                              style={{
                                fontSize: '0.7rem',
                                color: 'var(--text-muted)',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {hit.preview}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleExtractAndImportOne(hit)}
                          style={{
                            padding: '5px 9px',
                            borderRadius: '6px',
                            background: 'rgba(16, 185, 129, 0.16)',
                            border: '1px solid rgba(16, 185, 129, 0.4)',
                            color: '#6ee7b7',
                            fontSize: '0.73rem',
                            fontWeight: 600,
                            cursor: isBusy ? 'wait' : 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '5px',
                            flexShrink: 0,
                            whiteSpace: 'nowrap',
                          }}
                        >
                          <Download size={12} />
                          <span>
                            {isBusy
                              ? 'Extraction…'
                              : alreadyImported
                                ? 'MàJ'
                                : 'Importer'}
                          </span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* Corps Principal */}
      <div style={{ display: 'grid', gridTemplateColumns: '250px minmax(0, 1fr)', gap: '18px', alignItems: 'start' }}>
        {/* Liste personnages */}
        <div
          style={{
            background: 'var(--surface-container-lowest)',
            border: '1px solid var(--border)',
            borderRadius: '10px',
            padding: '10px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
          {personae.length === 0 ? (
            <div style={{ padding: '16px', textAlign: 'center', color: 'var(--text-dim)', fontSize: '0.82rem' }}>
              {isNpcMode
                ? 'Aucun PNJ ou créature dans cet univers.'
                : 'Aucun personnage joueur dans cet univers.'}
            </div>
          ) : (() => {
            const q = listSearch.trim().toLowerCase();
            const isSrSidebar = Boolean(schema?.system_id?.startsWith('shadowrun'));
            const filteredList = personae.filter((p) => {
              if (isNpcMode && listCategoryFilter !== 'all') {
                const rawCat = String(p.sheet_data?.persona_category || 'creature');
                const normCat = rawCat === 'contact' ? 'contact' : rawCat === 'npc' ? 'npc' : 'creature';
                if (normCat !== listCategoryFilter) return false;
              }
              if (!q) return true;
              return (
                p.name.toLowerCase().includes(q) ||
                (p.archetype || '').toLowerCase().includes(q)
              );
            });

            return (
              <>
                {isNpcMode && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingBottom: '6px', borderBottom: '1px solid var(--border-subtle)' }}>
                    <div style={{ position: 'relative' }}>
                      <Search
                        size={12}
                        style={{ position: 'absolute', left: '8px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }}
                      />
                      <input
                        type="text"
                        placeholder="Filtrer la liste…"
                        value={listSearch}
                        onChange={(e) => setListSearch(e.target.value)}
                        style={{ padding: '5px 8px 5px 25px', borderRadius: '6px', background: 'var(--canvas)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.75rem', width: '100%' }}
                      />
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                      {([
                        { id: 'all', label: 'Tous' },
                        { id: 'contact', label: 'Contacts' },
                        { id: 'npc', label: 'PNJ' },
                        { id: 'creature', label: 'Créatures' },
                      ] as const).map((tab) => {
                        const sel = listCategoryFilter === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setListCategoryFilter(tab.id)}
                            style={{
                              padding: '2px 7px',
                              borderRadius: '999px',
                              fontSize: '0.67rem',
                              fontWeight: 700,
                              cursor: 'pointer',
                              border: sel ? '1px solid rgba(166, 28, 92, 0.7)' : '1px solid var(--border)',
                              background: sel ? 'rgba(166, 28, 92, 0.22)' : 'var(--canvas)',
                              color: sel ? '#f9a8d4' : 'var(--text-muted)',
                            }}
                          >
                            {tab.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                {filteredList.length === 0 ? (
                  <div style={{ padding: '12px', textAlign: 'center', color: 'var(--text-dim)', fontSize: '0.78rem' }}>
                    Aucun résultat.
                  </div>
                ) : (
                  filteredList.map((p) => {
                    const active = p.id === selectedId;
                    const pCat = (p.sheet_data?.persona_category as string | undefined) || 'magus';
                    const catMeta = getAm5CategoryMeta(pCat);
                    const idObj = (p.sheet_data?.identity || {}) as Record<string, any>;
                    const loyalty = idObj.loyalty ?? idObj.loyaute;
                    const connection = idObj.connection ?? idObj.network ?? idObj.reseau;
                    const prof = idObj.professionalism ?? idObj.professionnalisme;
                    const npcBadge = isNpcMode
                      ? pCat === 'contact'
                        ? { label: 'Contact', bg: 'rgba(56, 189, 248, 0.16)', border: 'rgba(56, 189, 248, 0.45)', color: '#7dd3fc' }
                        : pCat === 'npc'
                          ? { label: 'PNJ', bg: 'rgba(166, 28, 92, 0.18)', border: 'rgba(166, 28, 92, 0.45)', color: '#f9a8d4' }
                          : { label: 'Créature', bg: 'rgba(248, 113, 113, 0.16)', border: 'rgba(248, 113, 113, 0.45)', color: '#fca5a5' }
                      : null;
                    const metricHint = isSrSidebar
                      ? pCat === 'contact' && (loyalty || connection)
                        ? `L${loyalty ?? '?'} / R${connection ?? '?'}`
                        : prof
                          ? `Prof. ${prof}`
                          : ''
                      : '';
                    const subText =
                      p.archetype && p.archetype.trim().toLowerCase() !== p.name.trim().toLowerCase()
                        ? p.archetype
                        : metricHint || (isNpcMode ? '' : p.theater_system);

                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setSelectedId(p.id)}
                        style={{
                          textAlign: 'left',
                          padding: '9px 10px',
                          borderRadius: '8px',
                          background: active ? 'rgba(212, 175, 55, 0.14)' : 'transparent',
                          border: active ? '1px solid var(--border-gold)' : '1px solid transparent',
                          cursor: 'pointer',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '3px',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', width: '100%' }}>
                          <span style={{ fontWeight: 700, fontSize: '0.84rem', color: active ? 'var(--gold)' : 'var(--text-main)' }}>
                            {p.name}
                          </span>
                          {schema?.system_id === 'ars_magica_5e' ? (
                            <span
                              style={{
                                fontSize: '0.64rem',
                                padding: '1px 6px',
                                borderRadius: '999px',
                                background: catMeta.bg,
                                border: `1px solid ${catMeta.border}`,
                                color: catMeta.color,
                                fontWeight: 700,
                              }}
                            >
                              {catMeta.short}
                            </span>
                          ) : npcBadge && (
                            <span
                              style={{
                                fontSize: '0.62rem',
                                padding: '1px 6px',
                                borderRadius: '999px',
                                background: npcBadge.bg,
                                border: `1px solid ${npcBadge.border}`,
                                color: npcBadge.color,
                                fontWeight: 700,
                                flexShrink: 0,
                              }}
                            >
                              {npcBadge.label}
                            </span>
                          )}
                        </div>
                        {(subText || metricHint) && (
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', width: '100%', fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                            <span>{subText}</span>
                            {metricHint && subText !== metricHint && (
                              <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: '#f9a8d4' }}>
                                {metricHint}
                              </span>
                            )}
                          </div>
                        )}
                      </button>
                    );
                  })
                )}
              </>
            );
          })()}
        </div>

        {/* Fiche structurée / Statblock */}
        {draft ? (() => {
          const isShadowrun = (schema?.system_id || draft.theater_system || '')
            .toLowerCase()
            .includes('shadowrun');
          const showVisualTabs = isNpcMode || isShadowrun;
          const visualLabel = !isNpcMode && isShadowrun ? 'Vue Fiche SR6' : 'Vue Statblock';
          const editVisualLabel = !isNpcMode && isShadowrun ? 'Éditer Fiche SR6' : 'Éditer Statblock';
          const srVariant = !isNpcMode
            ? 'pc'
            : sheetData.persona_category === 'contact'
              ? 'contact'
              : sheetData.persona_category === 'npc'
                ? 'npc'
                : 'creature';

          return (
          <div
            style={{
              background: viewMode === 'statblock' ? 'transparent' : 'var(--surface-container-lowest)',
              border: viewMode === 'statblock' ? 'none' : '1px solid var(--border)',
              borderRadius: '10px',
              padding: viewMode === 'statblock' ? '0' : '20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            }}
          >
            {/* Barre de mode d'affichage + Enregistrement */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '10px',
                flexWrap: 'wrap',
                padding: viewMode === 'statblock' ? '10px 14px' : '0 0 12px 0',
                background: viewMode === 'statblock' ? 'var(--surface-container-lowest)' : 'transparent',
                border: viewMode === 'statblock' ? '1px solid var(--border)' : 'none',
                borderBottom: '1px solid var(--border-subtle)',
                borderRadius: viewMode === 'statblock' ? '10px' : '0',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                {showVisualTabs ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setViewMode('statblock')}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '6px 11px',
                        borderRadius: '7px',
                        background: viewMode === 'statblock' ? 'rgba(217, 138, 32, 0.18)' : 'transparent',
                        border: viewMode === 'statblock' ? '1px solid rgba(230, 154, 40, 0.55)' : '1px solid var(--border-subtle)',
                        color: viewMode === 'statblock' ? 'var(--gold)' : 'var(--text-muted)',
                        fontSize: '0.77rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      <ScrollText size={13} />
                      <span>{visualLabel}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('statblock_edit')}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '6px 11px',
                        borderRadius: '7px',
                        background: viewMode === 'statblock_edit' ? 'rgba(217, 138, 32, 0.18)' : 'transparent',
                        border: viewMode === 'statblock_edit' ? '1px solid rgba(230, 154, 40, 0.55)' : '1px solid var(--border-subtle)',
                        color: viewMode === 'statblock_edit' ? 'var(--gold)' : 'var(--text-muted)',
                        fontSize: '0.77rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      <Pencil size={13} />
                      <span>{editVisualLabel}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('full_sheet')}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '6px 11px',
                        borderRadius: '7px',
                        background: viewMode === 'full_sheet' ? 'rgba(99, 102, 241, 0.18)' : 'transparent',
                        border: viewMode === 'full_sheet' ? '1px solid rgba(129, 140, 248, 0.55)' : '1px solid var(--border-subtle)',
                        color: viewMode === 'full_sheet' ? '#a5b4fc' : 'var(--text-muted)',
                        fontSize: '0.77rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      <LayoutList size={13} />
                      <span>Fiche complète</span>
                    </button>
                    {isNpcMode && isShadowrun && (
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', marginLeft: '6px', padding: '2px', borderRadius: '7px', background: 'rgba(166, 28, 92, 0.12)', border: '1px solid rgba(166, 28, 92, 0.35)' }}>
                        <button
                          type="button"
                          onClick={() => setSheetData((prev) => ({ ...prev, persona_category: 'npc' }))}
                          style={{
                            padding: '4px 8px',
                            borderRadius: '5px',
                            border: 'none',
                            background: srVariant === 'npc' ? '#a61c5c' : 'transparent',
                            color: srVariant === 'npc' ? '#ffffff' : '#f9a8d4',
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          PNJ
                        </button>
                        <button
                          type="button"
                          onClick={() => setSheetData((prev) => ({ ...prev, persona_category: 'contact' }))}
                          style={{
                            padding: '4px 8px',
                            borderRadius: '5px',
                            border: 'none',
                            background: srVariant === 'contact' ? '#a61c5c' : 'transparent',
                            color: srVariant === 'contact' ? '#ffffff' : '#f9a8d4',
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          Contact
                        </button>
                        <button
                          type="button"
                          onClick={() => setSheetData((prev) => ({ ...prev, persona_category: 'creature' }))}
                          style={{
                            padding: '4px 8px',
                            borderRadius: '5px',
                            border: 'none',
                            background: srVariant === 'creature' ? '#a61c5c' : 'transparent',
                            color: srVariant === 'creature' ? '#ffffff' : '#f9a8d4',
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          Créature / Esprit
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--gold)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <LayoutList size={14} />
                    <span>Fiche de Personnage Joueur ({schema?.display_name || draft.theater_system})</span>
                  </span>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => handleConvertPersonaCategory(isNpcMode ? 'pc' : 'npc')}
                  title={isNpcMode ? 'Promouvoir en Personnage Joueur' : 'Transférer vers PNJ & Créatures'}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '7px 11px',
                    borderRadius: '7px',
                    background: 'rgba(59, 130, 246, 0.14)',
                    border: '1px solid rgba(59, 130, 246, 0.4)',
                    color: 'var(--cobalt-light)',
                    fontWeight: 600,
                    fontSize: '0.76rem',
                    cursor: 'pointer',
                  }}
                >
                  <Users size={13} />
                  <span>{isNpcMode ? 'Convertir en PJ' : 'Convertir en PNJ'}</span>
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleSave}
                  style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '7px 13px', borderRadius: '7px', background: 'var(--gold)', border: 'none', color: '#0B0C10', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer' }}
                >
                  <Save size={14} />
                  <span>{isSaving ? 'Sauvegarde…' : 'Enregistrer'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(draft)}
                  title="Supprimer cette fiche"
                  style={{ padding: '7px', borderRadius: '7px', background: 'transparent', border: '1px solid rgba(239, 68, 68, 0.4)', color: '#f87171', cursor: 'pointer' }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>

            {viewMode !== 'full_sheet' ? (
              <>
                {isShadowrun ? (
                  <ShadowrunSheetView
                    name={draft.name}
                    archetype={draft.archetype}
                    bio={markdown}
                    sheetData={sheetData}
                    variant={srVariant}
                    isEditing={viewMode === 'statblock_edit'}
                    onChangeName={(nextName) => setDraft({ ...draft, name: nextName })}
                    onChangeArchetype={(nextArchetype) =>
                      setDraft({ ...draft, archetype: nextArchetype })
                    }
                    onChangeSheetData={setSheetData}
                  />
                ) : (
                  <StatblockView
                    name={draft.name}
                    archetype={draft.archetype}
                    bio={markdown}
                    sheetData={sheetData}
                    isEditing={viewMode === 'statblock_edit'}
                    onChangeName={(nextName) => setDraft({ ...draft, name: nextName })}
                    onChangeArchetype={(nextArchetype) =>
                      setDraft({ ...draft, archetype: nextArchetype })
                    }
                    onChangeSheetData={setSheetData}
                  />
                )}
                {viewMode === 'statblock_edit' && (
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-main)' }}>
                      Notes &amp; Contexte MJ
                    </span>
                    <textarea
                      rows={3}
                      value={markdown}
                      onChange={(e) => setMarkdown(e.target.value)}
                      placeholder="Notes de rencontre, localisation, comportement…"
                      style={{ padding: '9px 11px', borderRadius: '8px', background: 'var(--canvas)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.82rem', lineHeight: 1.45, resize: 'vertical' }}
                    />
                  </label>
                )}
              </>
            ) : (
              <>
            {/* En-tête de fiche */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap', paddingBottom: '14px', borderBottom: '1px solid var(--border-subtle)' }}>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns:
                    schema?.system_id === 'ars_magica_5e'
                      ? '1.3fr 1fr 0.9fr 110px'
                      : '1.4fr 1fr 110px',
                  gap: '10px',
                  flex: 1,
                }}
              >
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Nom</span>
                  <input
                    type="text"
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    style={{ padding: '7px 10px', borderRadius: '7px', background: 'var(--canvas)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.92rem', fontWeight: 700 }}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                    {getSystemFormLabels(schema?.system_id).pcArchetypeLabel}
                  </span>
                  <input
                    type="text"
                    value={draft.archetype || ''}
                    onChange={(e) => setDraft({ ...draft, archetype: e.target.value })}
                    style={{ padding: '7px 10px', borderRadius: '7px', background: 'var(--canvas)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.84rem' }}
                  />
                </label>
                {schema?.system_id === 'ars_magica_5e' && (
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Statut (Ars Magica)</span>
                    <select
                      value={sheetData.persona_category || 'magus'}
                      onChange={(e) =>
                        setSheetData((prev) => ({
                          ...prev,
                          persona_category: e.target.value,
                        }))
                      }
                      style={{
                        padding: '7px 10px',
                        borderRadius: '7px',
                        background: getAm5CategoryMeta(sheetData.persona_category).bg,
                        border: `1px solid ${getAm5CategoryMeta(sheetData.persona_category).border}`,
                        color: getAm5CategoryMeta(sheetData.persona_category).color,
                        fontSize: '0.82rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      <option value="magus" style={{ background: '#0f172a', color: '#e2e8f0' }}>Mage Hermétique</option>
                      <option value="companion" style={{ background: '#0f172a', color: '#e2e8f0' }}>Compagnon</option>
                      <option value="grog" style={{ background: '#0f172a', color: '#e2e8f0' }}>Grog</option>
                      <option value="creature" style={{ background: '#0f172a', color: '#e2e8f0' }}>Créature / Bête</option>
                    </select>
                  </label>
                )}
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>XP disponible</span>
                  <input
                    type="number"
                    value={draft.experience_points}
                    onChange={(e) => setDraft({ ...draft, experience_points: Number(e.target.value) || 0 })}
                    style={{ padding: '7px 10px', borderRadius: '7px', background: 'var(--canvas)', border: '1px solid var(--border)', color: 'var(--gold)', fontSize: '0.84rem', fontFamily: 'var(--font-mono)' }}
                  />
                </label>
              </div>
            </div>

            {/* Description & Background du personnage */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px' }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--gold)' }}>
                  Description
                </span>
                <textarea
                  rows={4}
                  value={String(sheetData.description || '')}
                  onChange={(e) =>
                    setSheetData((prev) => ({
                      ...prev,
                      description: e.target.value,
                    }))
                  }
                  placeholder="Apparence physique, personnalité, traits marquants…"
                  style={{
                    padding: '9px 11px',
                    borderRadius: '8px',
                    background: 'var(--canvas)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-main)',
                    fontSize: '0.82rem',
                    lineHeight: 1.45,
                    resize: 'vertical',
                  }}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--gold)' }}>
                  Background / Histoire
                </span>
                <textarea
                  rows={4}
                  value={String(sheetData.background || '')}
                  onChange={(e) =>
                    setSheetData((prev) => ({
                      ...prev,
                      background: e.target.value,
                    }))
                  }
                  placeholder="Origines, passé, motivations, liens avec l'univers…"
                  style={{
                    padding: '9px 11px',
                    borderRadius: '8px',
                    background: 'var(--canvas)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-main)',
                    fontSize: '0.82rem',
                    lineHeight: 1.45,
                    resize: 'vertical',
                  }}
                />
              </label>
            </div>

            {/* Rendu dynamique des sections du Template */}
            {schema?.sections
              .filter((section) => {
                if (schema.system_id !== 'ars_magica_5e') return true;
                const cat = sheetData.persona_category || 'magus';
                if (cat !== 'magus') {
                  if (
                    section.id === 'techniques' ||
                    section.id === 'forms' ||
                    section.id === 'spells'
                  ) {
                    return false;
                  }
                }
                return true;
              })
              .map((section) => {
              if (section.type === 'identity' || section.type === 'score_grid') {
                const sectionValues = sheetData[section.id] || {};
                const isGrid = section.type === 'score_grid';
                const isCreature =
                  schema.system_id === 'ars_magica_5e' &&
                  sheetData.persona_category === 'creature';
                return (
                  <div key={section.id} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '7px', fontSize: '0.85rem', fontWeight: 700, color: section.id === 'techniques' || section.id === 'forms' ? 'var(--cobalt-light)' : 'var(--gold)' }}>
                      <Shield size={14} />
                      <span>{section.title}</span>
                    </div>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: isGrid
                          ? 'repeat(auto-fill, minmax(150px, 1fr))'
                          : 'repeat(auto-fill, minmax(180px, 1fr))',
                        gap: '10px',
                      }}
                    >
                      {section.fields.map((field) => {
                        const val = sectionValues[field.key] ?? (field.kind === 'number' ? 0 : '');
                        const fieldLabel =
                          isCreature && section.id === 'characteristics' && field.key === 'Intelligence'
                            ? 'Ruse (Cun)'
                            : field.label;
                        return (
                          <label
                            key={field.key}
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '4px',
                              padding: '8px 10px',
                              borderRadius: '8px',
                              background: 'var(--canvas)',
                              border: '1px solid var(--border)',
                            }}
                          >
                            <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>{fieldLabel}</span>
                            <input
                              type={field.kind === 'number' ? 'number' : 'text'}
                              value={val}
                              min={field.min ?? undefined}
                              max={field.max ?? undefined}
                              onChange={(e) =>
                                updateSectionValue(
                                  section.id,
                                  field.key,
                                  field.kind === 'number' ? Number(e.target.value) || 0 : e.target.value
                                )
                              }
                              style={{
                                padding: '5px 8px',
                                borderRadius: '6px',
                                background: 'var(--surface-container-high)',
                                border: '1px solid var(--border)',
                                color: field.kind === 'number' ? 'var(--gold)' : 'var(--text-main)',
                                fontFamily: field.kind === 'number' ? 'var(--font-mono)' : 'inherit',
                                fontSize: '0.84rem',
                                fontWeight: 600,
                              }}
                            />
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              }

              if (section.type === 'list') {
                const rows: Array<Record<string, any>> = Array.isArray(sheetData[section.id])
                  ? sheetData[section.id]
                  : [];
                return (
                  <div key={section.id} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '7px', fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-main)' }}>
                        <BookOpen size={14} style={{ color: 'var(--gold)' }} />
                        <span>{section.title}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => addListRow(section.id, section.columns)}
                        style={{ padding: '4px 10px', borderRadius: '6px', background: 'var(--surface-container-high)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.75rem', cursor: 'pointer' }}
                      >
                        + Ajouter
                      </button>
                    </div>

                    {rows.length > 0 ? (
                      <div style={{ overflowX: 'auto' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                          <thead>
                            <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-muted)', textAlign: 'left' }}>
                              {section.columns.map((col) => (
                                <th key={col.key} style={{ padding: '6px 8px', fontWeight: 600 }}>
                                  {col.label}
                                </th>
                              ))}
                              <th style={{ width: '36px' }} />
                            </tr>
                          </thead>
                          <tbody>
                            {rows.map((row, rIdx) => (
                              <tr key={rIdx} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                                {section.columns.map((col) => (
                                  <td key={col.key} style={{ padding: '5px 6px' }}>
                                    <input
                                      type={col.kind === 'number' ? 'number' : 'text'}
                                      value={row[col.key] ?? (col.kind === 'number' ? 0 : '')}
                                      onChange={(e) =>
                                        updateListCell(
                                          section.id,
                                          rIdx,
                                          col.key,
                                          col.kind === 'number'
                                            ? Number(e.target.value) || 0
                                            : e.target.value
                                        )
                                      }
                                      style={{
                                        width: '100%',
                                        padding: '5px 8px',
                                        borderRadius: '6px',
                                        background: 'var(--canvas)',
                                        border: '1px solid var(--border)',
                                        color: col.kind === 'number' ? 'var(--gold)' : 'var(--text-main)',
                                        fontFamily: col.kind === 'number' ? 'var(--font-mono)' : 'inherit',
                                        fontSize: '0.79rem',
                                      }}
                                    />
                                  </td>
                                ))}
                                <td style={{ padding: '5px', textAlign: 'right' }}>
                                  <button
                                    type="button"
                                    onClick={() => removeListRow(section.id, rIdx)}
                                    style={{ background: 'transparent', border: 'none', color: '#f87171', cursor: 'pointer' }}
                                  >
                                    <X size={13} />
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div style={{ padding: '10px 12px', borderRadius: '7px', border: '1px dashed var(--border)', color: 'var(--text-dim)', fontSize: '0.78rem' }}>
                        Aucune entrée — cliquez sur « + Ajouter ».
                      </div>
                    )}
                  </div>
                );
              }

              if (section.type === 'health') {
                const healthState = sheetData[section.id] || { wounds: {}, fatigue_index: 0 };
                const wounds = healthState.wounds || {};
                const fatigueIdx = Number(healthState.fatigue_index || 0);
                return (
                  <div key={section.id} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '7px', fontSize: '0.85rem', fontWeight: 700, color: '#f87171' }}>
                      <HeartPulse size={15} />
                      <span>{section.title}</span>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '14px' }}>
                      {/* Niveaux de blessures */}
                      <div style={{ padding: '12px', borderRadius: '8px', background: 'var(--canvas)', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-muted)' }}>Niveaux de Blessures</span>
                        {section.wound_levels.map((lvl) => {
                          const count = Number(wounds[lvl.id] || 0);
                          return (
                            <div key={lvl.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                              <span style={{ fontSize: '0.79rem', color: 'var(--text-main)' }}>{lvl.label}</span>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <span style={{ fontSize: '0.76rem', fontFamily: 'var(--font-mono)', color: count > 0 ? '#f87171' : '#6ee7b7' }}>
                                  {count} / {lvl.boxes}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSheetData((prev) => ({
                                      ...prev,
                                      [section.id]: {
                                        ...healthState,
                                        wounds: { ...wounds, [lvl.id]: Math.max(0, count - 1) },
                                      },
                                    }))
                                  }
                                  style={{ padding: '1px 7px', borderRadius: '5px', background: 'var(--surface-container-high)', border: '1px solid var(--border)', color: 'var(--text-main)', cursor: 'pointer' }}
                                >
                                  -
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSheetData((prev) => ({
                                      ...prev,
                                      [section.id]: {
                                        ...healthState,
                                        wounds: { ...wounds, [lvl.id]: Math.min(lvl.boxes, count + 1) },
                                      },
                                    }))
                                  }
                                  style={{ padding: '1px 7px', borderRadius: '5px', background: 'var(--surface-container-high)', border: '1px solid var(--border)', color: 'var(--text-main)', cursor: 'pointer' }}
                                >
                                  +
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* État de Fatigue */}
                      <div style={{ padding: '12px', borderRadius: '8px', background: 'var(--canvas)', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-muted)' }}>Niveaux de Fatigue</span>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                          {section.fatigue_levels.map((fl, fIdx) => {
                            const selected = fatigueIdx === fIdx;
                            return (
                              <button
                                key={fl.id}
                                type="button"
                                onClick={() =>
                                  setSheetData((prev) => ({
                                    ...prev,
                                    [section.id]: { ...healthState, fatigue_index: fIdx },
                                  }))
                                }
                                style={{
                                  padding: '6px 10px',
                                  borderRadius: '7px',
                                  background: selected ? 'rgba(245, 158, 11, 0.2)' : 'var(--surface-container-high)',
                                  border: selected ? '1px solid var(--gold)' : '1px solid var(--border)',
                                  color: selected ? 'var(--gold)' : 'var(--text-muted)',
                                  fontSize: '0.76rem',
                                  fontWeight: selected ? 700 : 500,
                                  cursor: 'pointer',
                                }}
                              >
                                {fl.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              }

              return null;
            })}

            {/* Notes de campagne & Journal */}
            <label style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-main)' }}>
                Notes de campagne &amp; Journal
              </span>
              <textarea
                rows={5}
                value={markdown}
                onChange={(e) => setMarkdown(e.target.value)}
                placeholder="Histoire, motivations, alliance, équipement…"
                style={{ padding: '10px 12px', borderRadius: '8px', background: 'var(--canvas)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.83rem', lineHeight: 1.5, resize: 'vertical' }}
              />
            </label>
              </>
            )}
          </div>
          );
        })() : (
          <div style={{ padding: '32px', textAlign: 'center', color: 'var(--text-dim)', background: 'var(--surface-container-lowest)', borderRadius: '10px', border: '1px dashed var(--border)' }}>
            {isNpcMode
              ? 'Aucun PNJ ou créature sélectionné. Créez-en un ou extrayez-les depuis vos sources.'
              : 'Sélectionnez un personnage joueur à gauche ou créez-en un nouveau.'}
          </div>
        )}
      </div>
    </div>
  );
};

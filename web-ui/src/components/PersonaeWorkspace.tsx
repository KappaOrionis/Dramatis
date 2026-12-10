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
} from 'lucide-react';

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
}

export interface ExtractedPersonaCandidate {
  name: string;
  archetype: string;
  system: string;
  bio: string;
  attributes: Record<string, number>;
  skills: Record<string, number>;
}

export interface PersonaeWorkspaceProps {
  theaterId: string;
  theaterName: string;
  sources: Array<{ file_name: string }>;
  personae: PersonaDto[];
  onPersonaeChanged: () => void;
}

export const PersonaeWorkspace: React.FC<PersonaeWorkspaceProps> = ({
  theaterId,
  theaterName,
  sources,
  personae,
  onPersonaeChanged,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(
    personae.length > 0 ? personae[0].id : null
  );
  const [draft, setDraft] = useState<PersonaDto | null>(null);
  const [markdown, setMarkdown] = useState<string>('');
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Create form
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newArchetype, setNewArchetype] = useState('');
  const [newSystem, setNewSystem] = useState('Ars Magica 5e');
  const [isCreating, setIsCreating] = useState(false);

  // Add attribute inline
  const [newAttrKey, setNewAttrKey] = useState('');
  const [newAttrVal, setNewAttrVal] = useState<number>(0);

  // Extract from source
  const [showExtractPanel, setShowExtractPanel] = useState(false);
  const [extractSourceFile, setExtractSourceFile] = useState<string>(
    sources[0]?.file_name || ''
  );
  const [isExtracting, setIsExtracting] = useState(false);
  const [candidates, setCandidates] = useState<ExtractedPersonaCandidate[]>([]);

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
        setMarkdown('');
        return;
      }
      setDraft(JSON.parse(JSON.stringify(persona)));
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
    [theaterId]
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
      const res = await fetch(`/api/theaters/${encodeURIComponent(theaterId)}/personae`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id,
          name: trimmed,
          system: newSystem.trim() || 'Ars Magica 5e',
          archetype: newArchetype.trim() || null,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const created: PersonaDto = await res.json();
      setNewName('');
      setNewArchetype('');
      setShowCreateForm(false);
      setSelectedId(created.id);
      onPersonaeChanged();
      setFeedback({ kind: 'ok', text: `Fiche « ${created.name} » créée dans 03_personae/.` });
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

  const handleExtractFromSource = async () => {
    if (!extractSourceFile) return;
    setIsExtracting(true);
    setFeedback(null);
    setCandidates([]);
    try {
      const res = await fetch(
        `/api/theaters/${encodeURIComponent(theaterId)}/personae/extract-from-source`,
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
      const list: ExtractedPersonaCandidate[] = await res.json();
      setCandidates(list);
      if (list.length === 0) {
        setFeedback({
          kind: 'err',
          text: `Aucun personnage détecté dans « ${extractSourceFile} ».`,
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setFeedback({ kind: 'err', text: `Extraction impossible : ${msg}` });
    } finally {
      setIsExtracting(false);
    }
  };

  const handleImportCandidate = async (c: ExtractedPersonaCandidate) => {
    const id =
      c.name
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '') || `pnj_${Date.now()}`;
    try {
      const createRes = await fetch(
        `/api/theaters/${encodeURIComponent(theaterId)}/personae`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id,
            name: c.name,
            system: c.system || 'Ars Magica 5e',
            archetype: c.archetype || null,
          }),
        }
      );
      if (!createRes.ok) throw new Error(`HTTP ${createRes.status}`);

      const attrs: Record<string, AbilityScoreDto> = {};
      for (const [k, v] of Object.entries(c.attributes || {})) {
        attrs[k] = { name: k, value: Number(v) || 0, modifier: null };
      }
      for (const [k, v] of Object.entries(c.skills || {})) {
        attrs[`Comp: ${k}`] = { name: `Comp: ${k}`, value: Number(v) || 0, modifier: null };
      }

      await fetch(
        `/api/theaters/${encodeURIComponent(theaterId)}/personae/${encodeURIComponent(id)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            attributes: attrs,
            markdown: `# ${c.name}\n\n* **Archétype** : ${c.archetype}\n\n${c.bio}\n`,
          }),
        }
      );
      setSelectedId(id);
      onPersonaeChanged();
      setFeedback({ kind: 'ok', text: `Fiche « ${c.name} » importée dans 03_personae/.` });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setFeedback({ kind: 'err', text: `Import impossible : ${msg}` });
    }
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
            <Users size={20} style={{ color: 'var(--gold)' }} />
            <span>Personnages &amp; Fiches ({personae.length})</span>
          </h2>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            Univers actif : <strong style={{ color: 'var(--gold)' }}>{theaterName}</strong>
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
            <span>Nouveau PJ / PNJ</span>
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
            gridTemplateColumns: '1.2fr 1fr 1fr auto auto',
            gap: '12px',
            alignItems: 'end',
          }}
        >
          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>Nom du personnage *</span>
            <input
              type="text"
              placeholder="Ex : Titus ex Bonisagus"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              style={{ padding: '7px 10px', borderRadius: '7px', background: 'var(--canvas)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.84rem' }}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>Archétype / Maison</span>
            <input
              type="text"
              placeholder="Ex : Mage Hermétique"
              value={newArchetype}
              onChange={(e) => setNewArchetype(e.target.value)}
              style={{ padding: '7px 10px', borderRadius: '7px', background: 'var(--canvas)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.84rem' }}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>Système</span>
            <input
              type="text"
              value={newSystem}
              onChange={(e) => setNewSystem(e.target.value)}
              style={{ padding: '7px 10px', borderRadius: '7px', background: 'var(--canvas)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.84rem' }}
            />
          </label>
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

      {/* Panneau d'extraction depuis une source */}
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
              <span>Découverte de personnages depuis un document de la bibliothèque</span>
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
              disabled={isExtracting || !extractSourceFile}
              onClick={handleExtractFromSource}
              style={{ padding: '8px 16px', borderRadius: '7px', background: 'var(--cobalt-core)', border: 'none', color: '#fff', fontWeight: 600, fontSize: '0.82rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <Sparkles size={14} />
              <span>{isExtracting ? 'Analyse en cours…' : 'Analyser le document'}</span>
            </button>
          </div>

          {candidates.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: '10px' }}>
              {candidates.map((c, idx) => (
                <div
                  key={`${c.name}-${idx}`}
                  style={{ padding: '12px', borderRadius: '8px', background: 'var(--canvas)', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '6px' }}
                >
                  <div style={{ fontWeight: 700, color: 'var(--text-main)', fontSize: '0.86rem' }}>{c.name}</div>
                  <div style={{ fontSize: '0.74rem', color: 'var(--gold)' }}>{c.archetype}</div>
                  <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>{c.bio}</p>
                  <button
                    type="button"
                    onClick={() => handleImportCandidate(c)}
                    style={{ marginTop: '4px', padding: '6px 10px', borderRadius: '6px', background: 'rgba(16, 185, 129, 0.16)', border: '1px solid rgba(16, 185, 129, 0.4)', color: '#6ee7b7', fontSize: '0.76rem', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                  >
                    <Download size={13} />
                    <span>Importer cette fiche</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Corps Principal : Liste à gauche + Fiche détaillée à droite */}
      <div style={{ display: 'grid', gridTemplateColumns: '270px minmax(0, 1fr)', gap: '18px', alignItems: 'start' }}>
        {/* Colonne gauche */}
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
              Aucune fiche dans cet univers.
            </div>
          ) : (
            personae.map((p) => {
              const active = p.id === selectedId;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedId(p.id)}
                  style={{
                    textAlign: 'left',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    background: active ? 'rgba(212, 175, 55, 0.14)' : 'transparent',
                    border: active ? '1px solid var(--border-gold)' : '1px solid transparent',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '3px',
                  }}
                >
                  <span style={{ fontWeight: 700, fontSize: '0.86rem', color: active ? 'var(--gold)' : 'var(--text-main)' }}>
                    {p.name}
                  </span>
                  <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                    {p.archetype || p.theater_system}
                  </span>
                </button>
              );
            })
          )}
        </div>

        {/* Zone droite : Éditeur complet */}
        {draft ? (
          <div
            style={{
              background: 'var(--surface-container-lowest)',
              border: '1px solid var(--border)',
              borderRadius: '10px',
              padding: '20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '18px',
            }}
          >
            {/* Identité & actions */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr 1fr 110px', gap: '10px', flex: 1 }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Nom</span>
                  <input
                    type="text"
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    style={{ padding: '7px 10px', borderRadius: '7px', background: 'var(--canvas)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.85rem', fontWeight: 600 }}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Archétype / Maison</span>
                  <input
                    type="text"
                    value={draft.archetype || ''}
                    onChange={(e) => setDraft({ ...draft, archetype: e.target.value })}
                    style={{ padding: '7px 10px', borderRadius: '7px', background: 'var(--canvas)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.84rem' }}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Système</span>
                  <input
                    type="text"
                    value={draft.theater_system}
                    onChange={(e) => setDraft({ ...draft, theater_system: e.target.value })}
                    style={{ padding: '7px 10px', borderRadius: '7px', background: 'var(--canvas)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.84rem' }}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>XP</span>
                  <input
                    type="number"
                    value={draft.experience_points}
                    onChange={(e) => setDraft({ ...draft, experience_points: Number(e.target.value) || 0 })}
                    style={{ padding: '7px 10px', borderRadius: '7px', background: 'var(--canvas)', border: '1px solid var(--border)', color: 'var(--gold)', fontSize: '0.84rem', fontFamily: 'var(--font-mono)' }}
                  />
                </label>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', paddingTop: '18px' }}>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleSave}
                  style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 14px', borderRadius: '7px', background: 'var(--gold)', border: 'none', color: '#0B0C10', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer' }}
                >
                  <Save size={14} />
                  <span>{isSaving ? 'Sauvegarde…' : 'Enregistrer'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(draft)}
                  title="Supprimer cette fiche"
                  style={{ padding: '8px', borderRadius: '7px', background: 'transparent', border: '1px solid rgba(239, 68, 68, 0.4)', color: '#f87171', cursor: 'pointer' }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>

            {/* Moniteurs de santé */}
            {draft.health_monitors.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-main)' }}>
                  <HeartPulse size={15} style={{ color: '#f87171' }} />
                  <span>Moniteurs de santé</span>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
                  {draft.health_monitors.map((m, mIdx) => (
                    <div
                      key={m.name}
                      style={{ padding: '10px 12px', borderRadius: '8px', background: 'var(--canvas)', border: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: '10px' }}
                    >
                      <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-main)' }}>{m.name}</span>
                      <span style={{ fontSize: '0.78rem', fontFamily: 'var(--font-mono)', color: m.current_damage > 0 ? '#f87171' : '#6ee7b7' }}>
                        {m.current_damage} / {m.max_boxes}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const next = [...draft.health_monitors];
                          next[mIdx] = { ...m, current_damage: Math.max(0, m.current_damage - 1) };
                          setDraft({ ...draft, health_monitors: next });
                        }}
                        style={{ padding: '2px 8px', borderRadius: '5px', background: 'var(--surface-container-high)', border: '1px solid var(--border)', color: 'var(--text-main)', cursor: 'pointer' }}
                      >
                        -
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const next = [...draft.health_monitors];
                          next[mIdx] = { ...m, current_damage: Math.min(m.max_boxes, m.current_damage + 1) };
                          setDraft({ ...draft, health_monitors: next });
                        }}
                        style={{ padding: '2px 8px', borderRadius: '5px', background: 'var(--surface-container-high)', border: '1px solid var(--border)', color: 'var(--text-main)', cursor: 'pointer' }}
                      >
                        +
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Attributs & Compétences */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-main)' }}>
                <Shield size={15} style={{ color: 'var(--cobalt-light)' }} />
                <span>Attributs, Arts &amp; Compétences</span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '8px' }}>
                {Object.entries(draft.attributes).map(([key, attr]) => (
                  <div
                    key={key}
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '7px 10px', borderRadius: '7px', background: 'var(--canvas)', border: '1px solid var(--border)' }}
                  >
                    <span style={{ fontSize: '0.78rem', color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{attr.name || key}</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <input
                        type="number"
                        value={attr.value}
                        onChange={(e) => {
                          setDraft({
                            ...draft,
                            attributes: {
                              ...draft.attributes,
                              [key]: { ...attr, value: Number(e.target.value) || 0 },
                            },
                          });
                        }}
                        style={{ width: '52px', padding: '3px 6px', borderRadius: '5px', background: 'var(--surface-container-high)', border: '1px solid var(--border)', color: 'var(--gold)', fontFamily: 'var(--font-mono)', fontSize: '0.78rem', textAlign: 'right' }}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const next = { ...draft.attributes };
                          delete next[key];
                          setDraft({ ...draft, attributes: next });
                        }}
                        style={{ background: 'transparent', border: 'none', color: '#f87171', cursor: 'pointer', padding: '2px' }}
                      >
                        <X size={12} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
                <input
                  type="text"
                  placeholder="Nouvel attribut / compétence…"
                  value={newAttrKey}
                  onChange={(e) => setNewAttrKey(e.target.value)}
                  style={{ padding: '6px 10px', borderRadius: '7px', background: 'var(--canvas)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.8rem', width: '220px' }}
                />
                <input
                  type="number"
                  value={newAttrVal}
                  onChange={(e) => setNewAttrVal(Number(e.target.value) || 0)}
                  style={{ padding: '6px 10px', borderRadius: '7px', background: 'var(--canvas)', border: '1px solid var(--border)', color: 'var(--gold)', fontSize: '0.8rem', width: '70px', fontFamily: 'var(--font-mono)' }}
                />
                <button
                  type="button"
                  onClick={() => {
                    const k = newAttrKey.trim();
                    if (!k) return;
                    setDraft({
                      ...draft,
                      attributes: {
                        ...draft.attributes,
                        [k]: { name: k, value: newAttrVal, modifier: null },
                      },
                    });
                    setNewAttrKey('');
                    setNewAttrVal(0);
                  }}
                  style={{ padding: '6px 12px', borderRadius: '7px', background: 'var(--surface-container-high)', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.78rem', cursor: 'pointer' }}
                >
                  + Ajouter
                </button>
              </div>
            </div>

            {/* Notes Markdown (.persona.md) */}
            <label style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-main)' }}>
                Biographie &amp; Notes
              </span>
              <textarea
                rows={7}
                value={markdown}
                onChange={(e) => setMarkdown(e.target.value)}
                placeholder="Histoire, motivations, relations, équipement…"
                style={{ padding: '10px 12px', borderRadius: '8px', background: 'var(--canvas)', border: '1px solid var(--border)', color: 'var(--text-main)', fontFamily: 'var(--font-mono)', fontSize: '0.8rem', lineHeight: 1.5, resize: 'vertical' }}
              />
            </label>
          </div>
        ) : (
          <div style={{ padding: '32px', textAlign: 'center', color: 'var(--text-dim)', background: 'var(--surface-container-lowest)', borderRadius: '10px', border: '1px dashed var(--border)' }}>
            Sélectionnez un personnage à gauche ou créez-en un nouveau.
          </div>
        )}
      </div>
    </div>
  );
};

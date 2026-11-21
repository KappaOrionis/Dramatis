import React, { useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Edit3,
  ExternalLink,
  FileText,
  Folder,
  FolderOpen,
  Hash,
  Lock,
  Network,
  Plus,
  Save,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';

export interface WikiNoteItem {
  slug: string;
  category: string;
  relative_path: string;
  content: string;
}

export interface ParsedWikiNote {
  title: string;
  category: string;
  body: string;
  secrets: string[];
}

interface ObsidianWikiWorkspaceProps {
  selectedTheater: string;
  wikiNotes: WikiNoteItem[];
  selectedWikiNote: WikiNoteItem | null;
  onSelectWikiNote: (note: WikiNoteItem | null) => void;
  onRefreshNotes: () => Promise<void>;
  onNavigateToSource: (path: string) => void;
  onOpenGraph: () => void;
  isCreatingWikiNote: boolean;
  setIsCreatingWikiNote: (v: boolean) => void;
  newWikiTitle: string;
  setNewWikiTitle: (v: string) => void;
  newWikiCategory: string;
  setNewWikiCategory: (v: string) => void;
  newWikiBody: string;
  setNewWikiBody: (v: string) => void;
  wikiSearchQuery: string;
  setWikiSearchQuery: (v: string) => void;
  wikiSearchResults: Array<{ title: string; source_path?: string; excerpt: string }>;
  setWikiSearchResults: (v: Array<{ title: string; source_path?: string; excerpt: string }>) => void;
  handleWikiSearch: (e: React.FormEvent) => void;
  ingestFeedback: string | null;
  setIngestFeedback: (v: string | null) => void;
  categories: Array<{ id: string; label: string }>;
  parseWikiMarkdown: (note: WikiNoteItem) => ParsedWikiNote;
  getCategoryLabel: (cat: string) => string;
  renderLoreMarkdown: (text: string) => React.ReactNode;
}

const SPECIAL_TAGS = [
  { id: '__secret__', label: 'Secret MJ', icon: '🔒', snippet: '\n:::secret[gm_only]\nInformation réservée au Metteur en Scène...\n:::\n' },
  { id: '#canon', label: '#canon', icon: '✦', snippet: ' #canon' },
  { id: '#quête', label: '#quête', icon: '⚔️', snippet: ' #quête' },
  { id: '#pnj', label: '#pnj', icon: '👤', snippet: ' #pnj' },
  { id: '#lieu', label: '#lieu', icon: '🏰', snippet: ' #lieu' },
  { id: '#faction', label: '#faction', icon: '🛡️', snippet: ' #faction' },
  { id: '#objet', label: '#objet', icon: '💎', snippet: ' #objet' },
  { id: '#brouillon', label: '#brouillon', icon: '📝', snippet: ' #brouillon' },
];

function extractTags(content: string): string[] {
  const matches = content.match(/(^|\s)(#[a-zA-ZÀ-ÿ0-9_-]+)/g) || [];
  const set = new Set<string>();
  for (const m of matches) {
    set.add(m.trim().toLowerCase());
  }
  return Array.from(set);
}

function extractWikiLinks(content: string): string[] {
  const matches = content.match(/\[\[([^\]]+)\]\]/g) || [];
  const set = new Set<string>();
  for (const m of matches) {
    const inner = m.slice(2, -2).split('|')[0].trim();
    if (inner) set.add(inner);
  }
  return Array.from(set);
}

export const ObsidianWikiWorkspace: React.FC<ObsidianWikiWorkspaceProps> = ({
  selectedTheater,
  wikiNotes,
  selectedWikiNote,
  onSelectWikiNote,
  onRefreshNotes,
  onNavigateToSource,
  onOpenGraph,
  isCreatingWikiNote,
  setIsCreatingWikiNote,
  newWikiTitle,
  setNewWikiTitle,
  newWikiCategory,
  setNewWikiCategory,
  newWikiBody,
  setNewWikiBody,
  wikiSearchQuery,
  setWikiSearchQuery,
  wikiSearchResults,
  setWikiSearchResults,
  handleWikiSearch,
  ingestFeedback,
  setIngestFeedback,
  categories,
  parseWikiMarkdown,
  getCategoryLabel,
  renderLoreMarkdown,
}) => {
  const [explorerFilter, setExplorerFilter] = useState('');
  const [activeTagFilter, setActiveTagFilter] = useState<string>('all');
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [isEditingNote, setIsEditingNote] = useState(false);
  const [editedContent, setEditedContent] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const createTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const editTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const toggleFolder = (catId: string) => {
    setCollapsedFolders((prev) => ({ ...prev, [catId]: !prev[catId] }));
  };

  const insertSnippet = (
    snippet: string,
    ref: React.RefObject<HTMLTextAreaElement | null>,
    value: string,
    setter: (v: string) => void
  ) => {
    const el = ref.current;
    if (!el) {
      setter(value + snippet);
      return;
    }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const next = value.slice(0, start) + snippet + value.slice(end);
    setter(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + snippet.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const filteredNotes = useMemo(() => {
    const q = explorerFilter.trim().toLowerCase();
    return wikiNotes.filter((note) => {
      const parsed = parseWikiMarkdown(note);
      if (activeTagFilter === '__secret__' && parsed.secrets.length === 0) return false;
      if (activeTagFilter !== 'all' && activeTagFilter !== '__secret__') {
        const tags = extractTags(note.content);
        if (!tags.includes(activeTagFilter.toLowerCase())) return false;
      }
      if (q) {
        const hay = `${parsed.title} ${note.slug} ${note.category} ${note.content}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [wikiNotes, explorerFilter, activeTagFilter, parseWikiMarkdown]);

  const notesByCategory = useMemo(() => {
    const map = new Map<string, WikiNoteItem[]>();
    for (const cat of categories) {
      if (cat.id !== 'all') map.set(cat.id, []);
    }
    for (const note of filteredNotes) {
      const key = note.category.toLowerCase();
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(note);
    }
    return map;
  }, [filteredNotes, categories]);

  const handleSaveNewNote = async () => {
    if (!newWikiTitle.trim()) {
      setIngestFeedback('Veuillez saisir un titre pour la note avant de l’enregistrer.');
      return;
    }
    if (!newWikiBody.trim()) {
      setIngestFeedback('Veuillez saisir du contenu pour la note avant de l’enregistrer.');
      return;
    }
    setIsSaving(true);
    try {
      const slug = newWikiTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '');
      const formattedMarkdown = `---\ntitle: ${newWikiTitle.trim()}\ncategory: ${newWikiCategory}\n---\n\n# ${newWikiTitle.trim()}\n\n${newWikiBody.trim()}`;
      const res = await fetch(`/api/theaters/${selectedTheater}/ingest/markdown`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          doc_id: slug || `note_${Date.now()}`,
          title: newWikiTitle.trim(),
          category: newWikiCategory,
          markdown_content: formattedMarkdown,
        }),
      });
      if (res.ok) {
        setIngestFeedback(`Note « ${newWikiTitle} » enregistrée et indexée.`);
        setNewWikiTitle('');
        setNewWikiBody('');
        setIsCreatingWikiNote(false);
        await onRefreshNotes();
      } else {
        const errText = await res.text().catch(() => '');
        setIngestFeedback(`Erreur lors de l’enregistrement (${res.status}) : ${errText || 'réessayez.'}`);
      }
    } catch (e) {
      setIngestFeedback(`Erreur réseau : ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveEditedNote = async () => {
    if (!selectedWikiNote) return;
    setIsSaving(true);
    try {
      const parsed = parseWikiMarkdown(selectedWikiNote);
      const res = await fetch(`/api/theaters/${selectedTheater}/ingest/markdown`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          doc_id: selectedWikiNote.slug,
          title: parsed.title,
          category: selectedWikiNote.category,
          markdown_content: editedContent,
        }),
      });
      if (res.ok) {
        setIsEditingNote(false);
        setIngestFeedback(`Note « ${parsed.title} » mise à jour.`);
        await onRefreshNotes();
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteNote = async () => {
    if (!selectedWikiNote) return;
    const parsed = parseWikiMarkdown(selectedWikiNote);
    if (!window.confirm(`Supprimer définitivement la note « ${parsed.title} » ?`)) return;
    const res = await fetch(
      `/api/theaters/${selectedTheater}/wiki/${encodeURIComponent(selectedWikiNote.category)}/${encodeURIComponent(selectedWikiNote.slug)}`,
      { method: 'DELETE' }
    );
    if (res.ok) {
      onSelectWikiNote(null);
      setIsEditingNote(false);
      await onRefreshNotes();
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {/* Barre de recherche corpus + accès rapides aux tags spéciaux */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
          background: 'var(--surface)',
          border: '1px solid var(--border)',
          borderRadius: '10px',
          padding: '12px 14px',
        }}
      >
        <form onSubmit={handleWikiSearch} style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <div style={{ position: 'relative', flex: 1 }}>
            <Search
              size={14}
              style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-dim)' }}
            />
            <input
              type="text"
              placeholder="Rechercher dans le corpus (hybride LanceDB + Tantivy) ou filtrer..."
              value={wikiSearchQuery}
              onChange={(e) => setWikiSearchQuery(e.target.value)}
              style={{
                width: '100%',
                background: 'var(--surface-container-low)',
                border: '1px solid var(--border)',
                borderRadius: '8px',
                padding: '8px 12px 8px 34px',
                fontSize: '0.86rem',
                color: 'var(--text-main)',
              }}
            />
          </div>
          <button
            type="submit"
            style={{
              background: 'var(--surface-elevated)',
              border: '1px solid var(--border-gold)',
              color: 'var(--gold)',
              fontWeight: 600,
              padding: '8px 14px',
              borderRadius: '8px',
              fontSize: '0.82rem',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <Search size={14} />
            <span>Corpus</span>
          </button>
        </form>

        {/* Accès rapides aux tags spéciaux */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: '0.05em', marginRight: '4px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <Hash size={12} /> Tags spéciaux :
          </span>
          <button
            type="button"
            onClick={() => setActiveTagFilter('all')}
            style={{
              padding: '3px 9px',
              borderRadius: '999px',
              fontSize: '0.74rem',
              fontWeight: activeTagFilter === 'all' ? 700 : 500,
              background: activeTagFilter === 'all' ? 'var(--gold)' : 'var(--surface-container-low)',
              color: activeTagFilter === 'all' ? '#0B0C10' : 'var(--text-muted)',
              border: '1px solid',
              borderColor: activeTagFilter === 'all' ? 'var(--gold)' : 'var(--border)',
            }}
          >
            Toutes ({wikiNotes.length})
          </button>
          {SPECIAL_TAGS.map((tag) => {
            const active = activeTagFilter === tag.id;
            return (
              <button
                key={tag.id}
                type="button"
                onClick={() => setActiveTagFilter(active ? 'all' : tag.id)}
                style={{
                  padding: '3px 9px',
                  borderRadius: '999px',
                  fontSize: '0.74rem',
                  fontWeight: active ? 700 : 500,
                  background: active ? 'var(--gold-surface)' : 'var(--surface-container-low)',
                  color: active ? 'var(--gold)' : 'var(--text-muted)',
                  border: '1px solid',
                  borderColor: active ? 'var(--border-gold)' : 'var(--border)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <span>{tag.icon}</span>
                <span>{tag.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Résultats de recherche corpus */}
      {wikiSearchResults.length > 0 && (
        <div style={{ background: 'var(--surface)', border: '1px solid var(--border-gold)', borderRadius: '10px', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--gold)' }}>
              {wikiSearchResults.length} extrait(s) trouvé(s) dans le corpus :
            </span>
            <button onClick={() => setWikiSearchResults([])} style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>Fermer ✕</button>
          </div>
          {wikiSearchResults.map((r, idx) => (
            <div key={idx} style={{ padding: '8px 12px', borderRadius: '6px', background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 600, color: 'var(--gold)', fontSize: '0.84rem' }}>{r.title}</span>
                {r.source_path && (
                  <button
                    onClick={() => onNavigateToSource(r.source_path!)}
                    style={{ fontSize: '0.7rem', fontFamily: 'var(--font-mono)', color: 'var(--text-dim)', background: 'transparent', border: 'none', display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                  >
                    <span>{r.source_path}</span>
                    <ExternalLink size={9} />
                  </button>
                )}
              </div>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>{r.excerpt}</div>
            </div>
          ))}
        </div>
      )}

      {ingestFeedback && (
        <div style={{ padding: '8px 14px', borderRadius: '8px', background: 'var(--gold-surface)', border: '1px solid var(--border-gold)', color: 'var(--gold)', fontSize: '0.82rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{ingestFeedback}</span>
          <button onClick={() => setIngestFeedback(null)} style={{ color: 'var(--gold)' }}><X size={14} /></button>
        </div>
      )}

      {/* Workspace Obsidian 2 colonnes : Explorateur à gauche (300px) + Note à droite */}
      <div style={{ display: 'grid', gridTemplateColumns: '300px 1fr', gap: '16px', alignItems: 'stretch', minHeight: '68vh' }}>
        {/* Colonne gauche : Explorateur de fichiers Obsidian */}
        <aside
          style={{
            background: 'var(--surface)',
            border: '1px solid var(--border)',
            borderRadius: '12px',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            maxHeight: '74vh',
          }}
        >
          <div
            style={{
              padding: '10px 12px',
              borderBottom: '1px solid var(--border-subtle)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
            }}
          >
            <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Explorateur ({filteredNotes.length})
            </span>
            <div style={{ display: 'flex', gap: '4px' }}>
              <button
                type="button"
                title="Nouvelle note"
                onClick={() => {
                  setIsCreatingWikiNote(true);
                  setIsEditingNote(false);
                }}
                style={{
                  padding: '4px 8px',
                  borderRadius: '6px',
                  background: isCreatingWikiNote ? 'var(--gold)' : 'var(--surface-elevated)',
                  color: isCreatingWikiNote ? '#0B0C10' : 'var(--gold)',
                  border: '1px solid var(--border-gold)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  fontSize: '0.74rem',
                  fontWeight: 700,
                }}
              >
                <Plus size={13} />
                <span>Note</span>
              </button>
              <button
                type="button"
                title="Vue Graphe"
                onClick={onOpenGraph}
                style={{
                  padding: '4px 7px',
                  borderRadius: '6px',
                  background: 'var(--surface-elevated)',
                  color: 'var(--text-muted)',
                  border: '1px solid var(--border)',
                  display: 'inline-flex',
                  alignItems: 'center',
                }}
              >
                <Network size={13} />
              </button>
            </div>
          </div>

          {/* Filtre rapide de l'explorateur */}
          <div style={{ padding: '8px 10px', borderBottom: '1px solid var(--border-subtle)' }}>
            <input
              type="text"
              placeholder="Filtrer les notes..."
              value={explorerFilter}
              onChange={(e) => setExplorerFilter(e.target.value)}
              style={{
                width: '100%',
                background: 'var(--surface-container-low)',
                border: '1px solid var(--border)',
                borderRadius: '6px',
                padding: '6px 10px',
                fontSize: '0.8rem',
                color: 'var(--text-main)',
              }}
            />
          </div>

          {/* Arborescence par dossiers */}
          <div style={{ flex: 1, overflowY: 'auto', padding: '8px' }}>
            {Array.from(notesByCategory.entries()).map(([catId, notes]) => {
              if (notes.length === 0) return null;
              const isCollapsed = !!collapsedFolders[catId];
              return (
                <div key={catId} style={{ marginBottom: '4px' }}>
                  <button
                    type="button"
                    onClick={() => toggleFolder(catId)}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '5px 6px',
                      borderRadius: '6px',
                      background: 'transparent',
                      border: 'none',
                      color: 'var(--text-muted)',
                      fontSize: '0.78rem',
                      fontWeight: 600,
                      textAlign: 'left',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                      {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                      {isCollapsed ? <Folder size={13} color="var(--gold)" /> : <FolderOpen size={13} color="var(--gold)" />}
                      <span>{getCategoryLabel(catId)}</span>
                    </span>
                    <span style={{ fontSize: '0.68rem', color: 'var(--text-dim)' }}>{notes.length}</span>
                  </button>

                  {!isCollapsed && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', paddingLeft: '14px', marginTop: '2px' }}>
                      {notes.map((note) => {
                        const parsed = parseWikiMarkdown(note);
                        const isSelected =
                          !isCreatingWikiNote &&
                          selectedWikiNote?.slug === note.slug &&
                          selectedWikiNote?.category === note.category;
                        return (
                          <button
                            key={`${note.category}-${note.slug}`}
                            type="button"
                            onClick={() => {
                              setIsCreatingWikiNote(false);
                              setIsEditingNote(false);
                              onSelectWikiNote(note);
                            }}
                            style={{
                              width: '100%',
                              textAlign: 'left',
                              padding: '6px 8px',
                              borderRadius: '6px',
                              background: isSelected ? 'var(--gold-surface)' : 'transparent',
                              border: isSelected ? '1px solid var(--border-gold)' : '1px solid transparent',
                              color: isSelected ? 'var(--gold)' : 'var(--text-main)',
                              fontSize: '0.82rem',
                              fontWeight: isSelected ? 600 : 400,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '6px',
                            }}
                          >
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              <FileText size={13} style={{ flexShrink: 0, opacity: 0.7 }} />
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{parsed.title}</span>
                            </span>
                            {parsed.secrets.length > 0 && (
                              <Lock size={11} color="var(--amber)" style={{ flexShrink: 0 }} />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}

            {filteredNotes.length === 0 && (
              <div style={{ padding: '24px 10px', textAlign: 'center', color: 'var(--text-dim)', fontSize: '0.8rem' }}>
                Aucune note ne correspond au filtre.
              </div>
            )}
          </div>
        </aside>

        {/* Colonne droite : Éditeur ou Lecteur de Note */}
        <section
          style={{
            background: 'var(--surface)',
            border: '1px solid var(--border)',
            borderRadius: '12px',
            padding: '22px 26px',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
            minHeight: '74vh',
          }}
        >
          {isCreatingWikiNote ? (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-subtle)', paddingBottom: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--gold)', fontWeight: 700, fontSize: '0.95rem' }}>
                  <Sparkles size={16} />
                  <span>Nouvelle Note Obsidian</span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsCreatingWikiNote(false)}
                  style={{ color: 'var(--text-dim)', padding: '4px' }}
                >
                  <X size={16} />
                </button>
              </div>

              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <input
                  type="text"
                  placeholder="Titre de la note (ex: Alliance de Val Negra)"
                  value={newWikiTitle}
                  onChange={(e) => setNewWikiTitle(e.target.value)}
                  style={{
                    flex: 2,
                    minWidth: '220px',
                    background: 'var(--surface-container-low)',
                    border: '1px solid var(--border)',
                    borderRadius: '8px',
                    padding: '9px 12px',
                    fontSize: '0.9rem',
                    color: 'var(--text-main)',
                  }}
                />
                <select
                  className="dramatis-select"
                  value={newWikiCategory}
                  onChange={(e) => setNewWikiCategory(e.target.value)}
                  style={{ flex: 1, minWidth: '180px' }}
                >
                  {categories
                    .filter((c) => c.id !== 'all')
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                </select>
              </div>

              {/* Barre d'insertion rapide de tags spéciaux */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', padding: '6px 10px', borderRadius: '8px', background: 'var(--surface-container-low)', border: '1px solid var(--border-subtle)' }}>
                <span style={{ fontSize: '0.72rem', color: 'var(--text-dim)', fontWeight: 600 }}>Insérer :</span>
                {SPECIAL_TAGS.map((tag) => (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() => insertSnippet(tag.snippet, createTextareaRef, newWikiBody, setNewWikiBody)}
                    style={{
                      padding: '2px 8px',
                      borderRadius: '5px',
                      fontSize: '0.74rem',
                      background: 'var(--surface-elevated)',
                      border: '1px solid var(--border)',
                      color: 'var(--text-main)',
                    }}
                  >
                    {tag.icon} {tag.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => insertSnippet(' [[NomEntité]]', createTextareaRef, newWikiBody, setNewWikiBody)}
                  style={{
                    padding: '2px 8px',
                    borderRadius: '5px',
                    fontSize: '0.74rem',
                    background: 'var(--surface-elevated)',
                    border: '1px solid var(--border-gold)',
                    color: 'var(--gold)',
                  }}
                >
                  [[LienWiki]]
                </button>
                {wikiNotes.length > 0 && (
                  <select
                    className="dramatis-select"
                    value=""
                    onChange={(e) => {
                      const title = e.target.value;
                      if (title) {
                        insertSnippet(` [[${title}]]`, createTextareaRef, newWikiBody, setNewWikiBody);
                      }
                    }}
                    style={{
                      padding: '2px 26px 2px 8px',
                      fontSize: '0.74rem',
                      borderRadius: '5px',
                      minWidth: '150px',
                    }}
                  >
                    <option value="">Lier une note existante...</option>
                    {wikiNotes
                      .map((n) => parseWikiMarkdown(n).title)
                      .sort((a, b) => a.localeCompare(b, 'fr'))
                      .map((title) => (
                        <option key={title} value={title}>
                          [[{title}]]
                        </option>
                      ))}
                  </select>
                )}
              </div>

              <textarea
                ref={createTextareaRef}
                value={newWikiBody}
                onChange={(e) => setNewWikiBody(e.target.value)}
                placeholder="Rédigez votre note en Markdown... Utilisez [[NomEntité]] pour lier des fiches ou :::secret[gm_only] pour masquer des informations aux joueurs."
                style={{
                  flex: 1,
                  minHeight: '320px',
                  background: 'var(--surface-container-low)',
                  border: '1px solid var(--border)',
                  borderRadius: '8px',
                  padding: '14px',
                  fontSize: '0.88rem',
                  fontFamily: 'var(--font-mono)',
                  color: 'var(--text-main)',
                  resize: 'vertical',
                }}
              />

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => setIsCreatingWikiNote(false)}
                  style={{ padding: '8px 14px', borderRadius: '8px', border: '1px solid var(--border)', color: 'var(--text-muted)', fontSize: '0.84rem' }}
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleSaveNewNote}
                  style={{
                    padding: '8px 18px',
                    borderRadius: '8px',
                    background: 'var(--gold)',
                    color: '#0B0C10',
                    fontWeight: 700,
                    fontSize: '0.84rem',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    opacity: !newWikiTitle.trim() || !newWikiBody.trim() ? 0.5 : 1,
                  }}
                >
                  <Save size={14} />
                  <span>{isSaving ? 'Enregistrement...' : 'Enregistrer la Note'}</span>
                </button>
              </div>
            </>
          ) : selectedWikiNote ? (() => {
            const parsed = parseWikiMarkdown(selectedWikiNote);
            const tags = extractTags(selectedWikiNote.content);
            const outgoingLinks = extractWikiLinks(selectedWikiNote.content);
            return (
              <>
                {/* En-tête de la note façon Obsidian */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', borderBottom: '1px solid var(--border-subtle)', paddingBottom: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.78rem', color: 'var(--text-dim)', fontFamily: 'var(--font-mono)' }}>
                    <span>{getCategoryLabel(parsed.category)}</span>
                    <span>/</span>
                    <span style={{ color: 'var(--gold)' }}>{selectedWikiNote.slug}.md</span>
                  </div>

                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <button
                      type="button"
                      onClick={() => onNavigateToSource(selectedWikiNote.relative_path)}
                      style={{
                        padding: '5px 10px',
                        borderRadius: '6px',
                        border: '1px solid var(--border)',
                        color: 'var(--text-muted)',
                        fontSize: '0.76rem',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                      }}
                    >
                      <ExternalLink size={12} />
                      <span>Source</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (!isEditingNote) {
                          setEditedContent(selectedWikiNote.content);
                        }
                        setIsEditingNote(!isEditingNote);
                      }}
                      style={{
                        padding: '5px 12px',
                        borderRadius: '6px',
                        border: '1px solid var(--border-gold)',
                        background: isEditingNote ? 'var(--gold-surface)' : 'var(--surface-elevated)',
                        color: 'var(--gold)',
                        fontSize: '0.78rem',
                        fontWeight: 600,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                      }}
                    >
                      <Edit3 size={12} />
                      <span>{isEditingNote ? 'Mode Lecture' : 'Éditer'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleDeleteNote}
                      title="Supprimer la note"
                      style={{
                        padding: '5px 8px',
                        borderRadius: '6px',
                        border: '1px solid rgba(220,38,38,0.35)',
                        color: '#f87171',
                        fontSize: '0.78rem',
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                {isEditingNote ? (
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', padding: '6px 10px', borderRadius: '8px', background: 'var(--surface-container-low)', border: '1px solid var(--border-subtle)' }}>
                      <span style={{ fontSize: '0.72rem', color: 'var(--text-dim)', fontWeight: 600 }}>Insérer :</span>
                      {SPECIAL_TAGS.map((tag) => (
                        <button
                          key={tag.id}
                          type="button"
                          onClick={() => insertSnippet(tag.snippet, editTextareaRef, editedContent, setEditedContent)}
                          style={{
                            padding: '2px 8px',
                            borderRadius: '5px',
                            fontSize: '0.74rem',
                            background: 'var(--surface-elevated)',
                            border: '1px solid var(--border)',
                            color: 'var(--text-main)',
                          }}
                        >
                          {tag.icon} {tag.label}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => insertSnippet(' [[NomEntité]]', editTextareaRef, editedContent, setEditedContent)}
                        style={{
                          padding: '2px 8px',
                          borderRadius: '5px',
                          fontSize: '0.74rem',
                          background: 'var(--surface-elevated)',
                          border: '1px solid var(--border-gold)',
                          color: 'var(--gold)',
                        }}
                      >
                        [[LienWiki]]
                      </button>
                      {wikiNotes.length > 0 && (
                        <select
                          className="dramatis-select"
                          value=""
                          onChange={(e) => {
                            const title = e.target.value;
                            if (title) {
                              insertSnippet(` [[${title}]]`, editTextareaRef, editedContent, setEditedContent);
                            }
                          }}
                          style={{
                            padding: '2px 26px 2px 8px',
                            fontSize: '0.74rem',
                            borderRadius: '5px',
                            minWidth: '150px',
                          }}
                        >
                          <option value="">Lier une note existante...</option>
                          {wikiNotes
                            .filter((n) => !(n.slug === selectedWikiNote.slug && n.category === selectedWikiNote.category))
                            .map((n) => parseWikiMarkdown(n).title)
                            .sort((a, b) => a.localeCompare(b, 'fr'))
                            .map((title) => (
                              <option key={title} value={title}>
                                [[{title}]]
                              </option>
                            ))}
                        </select>
                      )}
                    </div>

                    <textarea
                      ref={editTextareaRef}
                      value={editedContent}
                      onChange={(e) => setEditedContent(e.target.value)}
                      style={{
                        flex: 1,
                        minHeight: '380px',
                        background: 'var(--surface-container-low)',
                        border: '1px solid var(--border)',
                        borderRadius: '8px',
                        padding: '14px',
                        fontSize: '0.88rem',
                        fontFamily: 'var(--font-mono)',
                        color: 'var(--text-main)',
                        resize: 'vertical',
                      }}
                    />

                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                      <button
                        type="button"
                        onClick={() => setIsEditingNote(false)}
                        style={{ padding: '8px 14px', borderRadius: '8px', border: '1px solid var(--border)', color: 'var(--text-muted)', fontSize: '0.84rem' }}
                      >
                        Annuler
                      </button>
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={handleSaveEditedNote}
                        style={{
                          padding: '8px 18px',
                          borderRadius: '8px',
                          background: 'var(--gold)',
                          color: '#0B0C10',
                          fontWeight: 700,
                          fontSize: '0.84rem',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                        }}
                      >
                        <Save size={14} />
                        <span>{isSaving ? 'Sauvegarde...' : 'Enregistrer'}</span>
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <h2 style={{ fontFamily: 'var(--font-title)', fontSize: '1.75rem', color: 'var(--text-main)', margin: 0 }}>
                        {parsed.title}
                      </h2>
                      {tags.length > 0 && (
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          {tags.map((t) => (
                            <button
                              key={t}
                              type="button"
                              onClick={() => setActiveTagFilter(t)}
                              style={{
                                padding: '2px 8px',
                                borderRadius: '999px',
                                fontSize: '0.72rem',
                                background: 'var(--surface-container-low)',
                                border: '1px solid var(--border)',
                                color: 'var(--gold)',
                              }}
                            >
                              {t}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div style={{ flex: 1, fontSize: '0.94rem', lineHeight: 1.65, color: 'var(--text-main)' }}>
                      {renderLoreMarkdown(parsed.body)}
                    </div>

                    {parsed.secrets.length > 0 && (
                      <div style={{ padding: '14px 16px', borderRadius: '10px', background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.3)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--amber)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <Lock size={13} />
                          <span>SECRETS RÉSERVÉS AU METTEUR EN SCÈNE</span>
                        </div>
                        {parsed.secrets.map((sec, idx) => (
                          <div key={idx} style={{ fontSize: '0.86rem', color: 'var(--text-main)' }}>
                            {renderLoreMarkdown(sec)}
                          </div>
                        ))}
                      </div>
                    )}

                    {outgoingLinks.length > 0 && (
                      <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '12px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-dim)', textTransform: 'uppercase' }}>
                          Liens [[Wiki]] :
                        </span>
                        {outgoingLinks.map((linkTitle) => {
                          const target = wikiNotes.find(
                            (n) => parseWikiMarkdown(n).title.toLowerCase() === linkTitle.toLowerCase() || n.slug.toLowerCase() === linkTitle.toLowerCase()
                          );
                          return (
                            <button
                              key={linkTitle}
                              type="button"
                              onClick={() => {
                                if (target) {
                                  onSelectWikiNote(target);
                                } else {
                                  setNewWikiTitle(linkTitle);
                                  setIsCreatingWikiNote(true);
                                }
                              }}
                              style={{
                                padding: '3px 9px',
                                borderRadius: '6px',
                                fontSize: '0.76rem',
                                background: target ? 'var(--gold-surface)' : 'var(--surface-container-low)',
                                border: '1px solid',
                                borderColor: target ? 'var(--border-gold)' : 'var(--border)',
                                color: target ? 'var(--gold)' : 'var(--text-muted)',
                              }}
                            >
                              {target ? `[[${linkTitle}]]` : `+ Créer [[${linkTitle}]]`}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </>
            );
          })() : (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '14px', textAlign: 'center', color: 'var(--text-dim)' }}>
              <FileText size={36} style={{ opacity: 0.35 }} />
              <div style={{ fontSize: '0.95rem', color: 'var(--text-muted)' }}>
                Sélectionnez une note dans l’explorateur à gauche ou créez-en une nouvelle.
              </div>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'center' }}>
                <button
                  type="button"
                  onClick={() => setIsCreatingWikiNote(true)}
                  style={{
                    padding: '8px 16px',
                    borderRadius: '8px',
                    background: 'var(--gold)',
                    color: '#0B0C10',
                    fontWeight: 700,
                    fontSize: '0.84rem',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <Plus size={14} />
                  <span>Nouvelle Note</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenGraph}
                  style={{
                    padding: '8px 16px',
                    borderRadius: '8px',
                    background: 'var(--surface-elevated)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-main)',
                    fontWeight: 600,
                    fontSize: '0.84rem',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <Network size={14} />
                  <span>Ouvrir la Vue Graphe</span>
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

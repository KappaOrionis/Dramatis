import React, { useState } from 'react';
import {
  Download,
  ExternalLink,
  CheckCircle2,
  User,
  Skull,
  Gem,
  BookOpen,
} from 'lucide-react';
import { StatblockView } from './StatblockView';
import { ShadowrunSheetView } from './ShadowrunSheetView';

export interface AttachedEntityCardDto {
  kind: 'pc' | 'npc' | 'item' | string;
  id?: string | null;
  name: string;
  archetype?: string | null;
  theater_system?: string | null;
  description: string;
  background: string;
  sheet_data: Record<string, any>;
  item_meta?: {
    item_type?: string;
    rarity?: string;
    attunement?: string;
  } | null;
  source_origin: 'stored' | 'extracted' | string;
}

interface ArchivistEntityCardProps {
  theaterId: string;
  entity: AttachedEntityCardDto;
  onOpenSection: (section: 'personae' | 'bestiary' | 'wiki') => void;
  onImported: () => void;
}

function slugifyId(name: string, fallbackPrefix: string): string {
  return (
    name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || `${fallbackPrefix}_${Date.now()}`
  );
}

export const ArchivistEntityCard: React.FC<ArchivistEntityCardProps> = ({
  theaterId,
  entity,
  onOpenSection,
  onImported,
}) => {
  const [isBusy, setIsBusy] = useState(false);
  const [importedNow, setImportedNow] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const isStored = entity.source_origin === 'stored' || importedNow;

  const handleImportPersona = async () => {
    setIsBusy(true);
    setErrMsg(null);
    try {
      const id = slugifyId(entity.name, entity.kind === 'npc' ? 'pnj' : 'pj');
      const createRes = await fetch(
        `/api/theaters/${encodeURIComponent(theaterId)}/personae`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id,
            name: entity.name,
            system: entity.theater_system || 'D&D 5e (Édition 2014)',
            archetype: entity.archetype || null,
          }),
        }
      );
      if (!createRes.ok) throw new Error(`HTTP ${createRes.status}`);

      const sd: Record<string, any> = {
        ...(entity.sheet_data || {}),
        ...(entity.description ? { description: entity.description } : {}),
        ...(entity.background ? { background: entity.background } : {}),
      };
      if (entity.kind === 'npc' && !sd.persona_category) {
        sd.persona_category = 'creature';
      }

      const putRes = await fetch(
        `/api/theaters/${encodeURIComponent(theaterId)}/personae/${encodeURIComponent(id)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sheet_data: sd,
            markdown: entity.description || entity.background || '',
          }),
        }
      );
      if (!putRes.ok) throw new Error(`HTTP ${putRes.status}`);

      setImportedNow(true);
      onImported();
    } catch (e: unknown) {
      setErrMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setIsBusy(false);
    }
  };

  const handleSaveItemToWiki = async () => {
    setIsBusy(true);
    setErrMsg(null);
    try {
      const docId = slugifyId(entity.name, 'item');
      const metaLine = [
        entity.item_meta?.item_type,
        entity.item_meta?.rarity,
        entity.item_meta?.attunement,
      ]
        .filter(Boolean)
        .join(' • ');
      const markdownContent = [
        `# ${entity.name}`,
        '',
        metaLine ? `*${metaLine}*` : '',
        '',
        entity.description || '',
        '',
        '#item #objet',
      ]
        .filter((l) => l !== undefined)
        .join('\n')
        .trim();

      const res = await fetch(
        `/api/theaters/${encodeURIComponent(theaterId)}/ingest/markdown`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            doc_id: docId,
            title: entity.name,
            category: 'items',
            markdown_content: markdownContent,
          }),
        }
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      setImportedNow(true);
      onImported();
    } catch (e: unknown) {
      setErrMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setIsBusy(false);
    }
  };

  const noop = () => {};

  const sysLower = (entity.theater_system || '').toLowerCase();
  const isShadowrun = sysLower.includes('shadowrun');
  const isDnd =
    sysLower.includes('d&d') ||
    sysLower.includes('dnd') ||
    sysLower.includes('donjons');

  const renderGenericOrArsMagicaBody = (sd: Record<string, any>) => {
    const chars = (sd?.characteristics || {}) as Record<string, any>;
    const charEntries = Object.entries(chars);
    const techs = (sd?.techniques || {}) as Record<string, any>;
    const techEntries = Object.entries(techs).filter(
      ([, v]) => v !== undefined && v !== null && String(v).trim() !== '' && String(v) !== '0'
    );
    const forms = (sd?.forms || {}) as Record<string, any>;
    const formEntries = Object.entries(forms).filter(
      ([, v]) => v !== undefined && v !== null && String(v).trim() !== '' && String(v) !== '0'
    );
    const idObj = (sd?.identity || {}) as Record<string, any>;
    const desc = String(entity.description || sd?.description || '').trim();
    const bg = String(entity.background || sd?.background || '').trim();

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {(idObj.house || idObj.covenant || idObj.age || entity.archetype) && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', fontSize: '0.76rem' }}>
            {entity.archetype && (
              <span style={{ padding: '3px 8px', borderRadius: '6px', background: 'rgba(255,255,255,0.04)', border: '1px solid var(--border-subtle)', color: 'var(--text-main)' }}>
                Rôle : {entity.archetype}
              </span>
            )}
            {idObj.house && (
              <span style={{ padding: '3px 8px', borderRadius: '6px', background: 'rgba(255,255,255,0.04)', border: '1px solid var(--border-subtle)', color: 'var(--gold)' }}>
                Maison : {idObj.house}
              </span>
            )}
            {idObj.covenant && (
              <span style={{ padding: '3px 8px', borderRadius: '6px', background: 'rgba(255,255,255,0.04)', border: '1px solid var(--border-subtle)', color: 'var(--text-main)' }}>
                Alliance : {idObj.covenant}
              </span>
            )}
            {idObj.age && (
              <span style={{ padding: '3px 8px', borderRadius: '6px', background: 'rgba(255,255,255,0.04)', border: '1px solid var(--border-subtle)', color: 'var(--text-muted)' }}>
                Âge : {idObj.age}
              </span>
            )}
          </div>
        )}

        {charEntries.length > 0 && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(95px, 1fr))', gap: '6px' }}>
            {charEntries.map(([k, v]) => (
              <div
                key={k}
                style={{
                  padding: '5px 8px',
                  borderRadius: '6px',
                  background: 'rgba(255,255,255,0.03)',
                  border: '1px solid var(--border-subtle)',
                  textAlign: 'center',
                }}
              >
                <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)' }}>{k}</div>
                <div style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--gold)', fontFamily: 'var(--font-mono)' }}>
                  {String(v)}
                </div>
              </div>
            ))}
          </div>
        )}

        {(techEntries.length > 0 || formEntries.length > 0) && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', fontSize: '0.75rem' }}>
            {[...techEntries, ...formEntries].map(([art, val]) => (
              <span
                key={art}
                style={{
                  padding: '2px 8px',
                  borderRadius: '5px',
                  background: 'rgba(99, 102, 241, 0.14)',
                  border: '1px solid rgba(129, 140, 248, 0.3)',
                  color: '#c7d2fe',
                  fontFamily: 'var(--font-mono)',
                }}
              >
                {art} {String(val)}
              </span>
            ))}
          </div>
        )}

        {desc && (
          <div style={{ fontSize: '0.82rem', color: 'var(--text-main)', lineHeight: 1.45, whiteSpace: 'pre-wrap' }}>
            <strong style={{ color: 'var(--gold)' }}>Description : </strong>
            {desc}
          </div>
        )}
        {bg && (
          <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.45, whiteSpace: 'pre-wrap' }}>
            <strong style={{ color: 'var(--gold)' }}>Background &amp; Capacités : </strong>
            {bg}
          </div>
        )}
      </div>
    );
  };

  if (entity.kind === 'npc') {
    const mergedSheetData: Record<string, any> = {
      ...(entity.sheet_data || {}),
      ...(entity.description ? { description: entity.description } : {}),
      ...(entity.background ? { background: entity.background } : {}),
    };

    return (
      <div
        style={{
          marginTop: '12px',
          borderRadius: '8px',
          border: '1px solid rgba(217, 138, 32, 0.38)',
          background: 'rgba(13, 16, 23, 0.72)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
            padding: '8px 12px',
            borderBottom: '1px solid rgba(255,255,255,0.08)',
            background: 'rgba(217, 138, 32, 0.08)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <Skull size={14} style={{ color: 'var(--gold)' }} />
            <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--gold)' }}>
              Statblock PNJ / Créature
            </span>
            <span
              style={{
                fontSize: '0.68rem',
                padding: '2px 7px',
                borderRadius: '999px',
                background: isStored ? 'rgba(16, 185, 129, 0.16)' : 'rgba(59, 130, 246, 0.16)',
                border: isStored
                  ? '1px solid rgba(16, 185, 129, 0.4)'
                  : '1px solid rgba(59, 130, 246, 0.4)',
                color: isStored ? '#6ee7b7' : '#93c5fd',
                fontWeight: 600,
              }}
            >
              {isStored ? "Dans l'univers" : 'Extrait des sources'}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {isStored ? (
              <button
                type="button"
                onClick={() => onOpenSection('bestiary')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '4px 10px',
                  borderRadius: '6px',
                  background: 'rgba(212, 175, 55, 0.16)',
                  border: '1px solid rgba(212, 175, 55, 0.45)',
                  color: 'var(--gold)',
                  fontSize: '0.74rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <ExternalLink size={12} />
                <span>Ouvrir la fiche</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={isBusy}
                onClick={handleImportPersona}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '4px 10px',
                  borderRadius: '6px',
                  background: 'rgba(16, 185, 129, 0.18)',
                  border: '1px solid rgba(16, 185, 129, 0.45)',
                  color: '#6ee7b7',
                  fontSize: '0.74rem',
                  fontWeight: 600,
                  cursor: isBusy ? 'wait' : 'pointer',
                }}
              >
                <Download size={12} />
                <span>{isBusy ? 'Import…' : 'Importer dans PNJ & Créatures'}</span>
              </button>
            )}
          </div>
        </div>

        {errMsg && (
          <div style={{ padding: '6px 12px', fontSize: '0.74rem', color: '#fca5a5' }}>
            Erreur : {errMsg}
          </div>
        )}

        <div style={{ padding: '10px' }}>
          {isShadowrun ? (
            <ShadowrunSheetView
              name={entity.name}
              archetype={entity.archetype}
              bio={entity.background || entity.description}
              sheetData={mergedSheetData}
              variant={
                mergedSheetData.persona_category === 'contact' ? 'contact' : 'npc'
              }
              isEditing={false}
            />
          ) : isDnd ? (
            <StatblockView
              name={entity.name}
              archetype={entity.archetype}
              bio={entity.background || entity.description}
              sheetData={mergedSheetData}
              isEditing={false}
              onChangeName={noop}
              onChangeArchetype={noop}
              onChangeSheetData={noop}
            />
          ) : (
            <div style={{ padding: '6px 4px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '6px' }}>
                <strong style={{ fontSize: '1rem', color: 'var(--gold)' }}>{entity.name}</strong>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  {entity.theater_system || 'Fiche Entité'}
                </span>
              </div>
              {renderGenericOrArsMagicaBody(mergedSheetData)}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (entity.kind === 'pc') {
    const chars = entity.sheet_data?.characteristics || {};
    const charEntries = Object.entries(chars);
    const idObj = entity.sheet_data?.identity || {};

    return (
      <div
        style={{
          marginTop: '12px',
          borderRadius: '8px',
          border: '1px solid rgba(212, 175, 55, 0.4)',
          background: 'rgba(13, 16, 23, 0.85)',
          padding: '12px 14px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
            borderBottom: '1px solid rgba(255,255,255,0.08)',
            paddingBottom: '8px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <User size={15} style={{ color: 'var(--gold)' }} />
            <strong style={{ color: 'var(--text-main)', fontSize: '0.96rem' }}>
              {entity.name}
            </strong>
            <span
              style={{
                fontSize: '0.68rem',
                padding: '2px 7px',
                borderRadius: '999px',
                background: 'rgba(212, 175, 55, 0.16)',
                border: '1px solid rgba(212, 175, 55, 0.4)',
                color: 'var(--gold)',
                fontWeight: 600,
              }}
            >
              Personnage Joueur
            </span>
            {entity.archetype && (
              <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                {entity.archetype}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => onOpenSection('personae')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 10px',
              borderRadius: '6px',
              background: 'rgba(212, 175, 55, 0.16)',
              border: '1px solid rgba(212, 175, 55, 0.45)',
              color: 'var(--gold)',
              fontSize: '0.74rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <ExternalLink size={12} />
            <span>Ouvrir dans Personnages</span>
          </button>
        </div>

        {isShadowrun ? (
          <ShadowrunSheetView
            name={entity.name}
            archetype={entity.archetype}
            bio={entity.background || entity.description}
            sheetData={entity.sheet_data || {}}
            variant="pc"
            isEditing={false}
          />
        ) : (
          <>
            {(idObj.armor_class || idObj.speed || idObj.hit_dice || idObj.house || idObj.class_level) && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', fontSize: '0.76rem' }}>
            {idObj.class_level && (
              <span style={{ padding: '3px 8px', borderRadius: '6px', background: 'rgba(255,255,255,0.04)', border: '1px solid var(--border-subtle)', color: 'var(--text-main)' }}>
                Classe : {idObj.class_level}
              </span>
            )}
            {idObj.house && (
              <span style={{ padding: '3px 8px', borderRadius: '6px', background: 'rgba(255,255,255,0.04)', border: '1px solid var(--border-subtle)', color: 'var(--text-main)' }}>
                Maison : {idObj.house}
              </span>
            )}
            {idObj.armor_class !== undefined && idObj.armor_class !== '' && (
              <span style={{ padding: '3px 8px', borderRadius: '6px', background: 'rgba(255,255,255,0.04)', border: '1px solid var(--border-subtle)', color: 'var(--gold)' }}>
                CA : {idObj.armor_class}
              </span>
            )}
            {idObj.speed && (
              <span style={{ padding: '3px 8px', borderRadius: '6px', background: 'rgba(255,255,255,0.04)', border: '1px solid var(--border-subtle)', color: 'var(--text-muted)' }}>
                Vitesse : {idObj.speed}
              </span>
            )}
          </div>
        )}

        {charEntries.length > 0 && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(92px, 1fr))', gap: '6px' }}>
            {charEntries.map(([k, v]) => (
              <div
                key={k}
                style={{
                  padding: '6px 8px',
                  borderRadius: '6px',
                  background: 'rgba(255,255,255,0.03)',
                  border: '1px solid var(--border-subtle)',
                  textAlign: 'center',
                }}
              >
                <div style={{ fontSize: '0.67rem', color: 'var(--text-muted)' }}>{k}</div>
                <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--gold)', fontFamily: 'var(--font-mono)' }}>
                  {String(v)}
                </div>
              </div>
            ))}
          </div>
        )}

        {entity.description && (
          <div style={{ fontSize: '0.82rem', color: 'var(--text-main)', lineHeight: 1.45, whiteSpace: 'pre-wrap' }}>
            <strong style={{ color: 'var(--gold)' }}>Description : </strong>
            {entity.description}
          </div>
        )}
        {entity.background && (
          <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', lineHeight: 1.45, whiteSpace: 'pre-wrap' }}>
            <strong style={{ color: 'var(--gold)' }}>Background : </strong>
            {entity.background}
          </div>
        )}
          </>
        )}
      </div>
    );
  }

  // Item / Artefact card
  const subtitle = [
    entity.item_meta?.item_type || entity.archetype,
    entity.item_meta?.attunement,
  ]
    .filter(Boolean)
    .join(' • ');

  return (
    <div
      style={{
        marginTop: '12px',
        borderRadius: '8px',
        border: '1px solid rgba(230, 154, 40, 0.45)',
        background: 'rgba(13, 16, 23, 0.72)',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '8px',
          padding: '8px 12px',
          borderBottom: '1px solid rgba(255,255,255,0.08)',
          background: 'rgba(230, 154, 40, 0.08)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Gem size={14} style={{ color: 'var(--gold)' }} />
          <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--gold)' }}>
            Fiche Objet / Artefact
          </span>
          {importedNow && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.7rem', color: '#6ee7b7' }}>
              <CheckCircle2 size={12} /> Enregistré
            </span>
          )}
        </div>
        {isStored ? (
          <button
            type="button"
            onClick={() => onOpenSection('wiki')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 10px',
              borderRadius: '6px',
              background: 'rgba(212, 175, 55, 0.16)',
              border: '1px solid rgba(212, 175, 55, 0.45)',
              color: 'var(--gold)',
              fontSize: '0.74rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <BookOpen size={12} />
            <span>Ouvrir dans le Codex</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={isBusy}
            onClick={handleSaveItemToWiki}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 10px',
              borderRadius: '6px',
              background: 'rgba(16, 185, 129, 0.18)',
              border: '1px solid rgba(16, 185, 129, 0.45)',
              color: '#6ee7b7',
              fontSize: '0.74rem',
              fontWeight: 600,
              cursor: isBusy ? 'wait' : 'pointer',
            }}
          >
            <Download size={12} />
            <span>{isBusy ? 'Enregistrement…' : 'Enregistrer dans le Codex (#item)'}</span>
          </button>
        )}
      </div>

      {errMsg && (
        <div style={{ padding: '6px 12px', fontSize: '0.74rem', color: '#fca5a5' }}>
          Erreur : {errMsg}
        </div>
      )}

      <div style={{ padding: '10px' }}>
        <div
          style={{
            background: 'linear-gradient(180deg, #FDF1DC 0%, #F7E5C4 100%)',
            color: '#1E1B18',
            borderRadius: '6px',
            borderLeft: '1px solid #C9B08A',
            borderRight: '1px solid #C9B08A',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              height: '5px',
              background: 'linear-gradient(90deg, #D98A20 0%, #E69A28 50%, #D98A20 100%)',
              borderTop: '1px solid #58180D',
              borderBottom: '1px solid #58180D',
            }}
          />
          <div style={{ padding: '14px 18px' }}>
            <h3
              style={{
                margin: 0,
                fontFamily: "Georgia, 'Times New Roman', serif",
                fontSize: '1.25rem',
                fontWeight: 700,
                color: '#58180D',
              }}
            >
              {entity.name}
            </h3>
            {subtitle && (
              <p style={{ margin: '2px 0 0 0', fontStyle: 'italic', fontSize: '0.82rem', color: '#2D241E' }}>
                {subtitle}
              </p>
            )}
            <svg
              viewBox="0 0 400 4"
              preserveAspectRatio="none"
              style={{ width: '100%', height: '4px', display: 'block', margin: '8px 0' }}
              aria-hidden="true"
            >
              <polygon points="0,0 400,2 0,4" fill="#922610" />
            </svg>
            <p style={{ margin: 0, fontSize: '0.84rem', lineHeight: 1.48, whiteSpace: 'pre-wrap' }}>
              {entity.description || 'Aucune description détaillée disponible.'}
            </p>
          </div>
          <div
            style={{
              height: '5px',
              background: 'linear-gradient(90deg, #D98A20 0%, #E69A28 50%, #D98A20 100%)',
              borderTop: '1px solid #58180D',
              borderBottom: '1px solid #58180D',
            }}
          />
        </div>
      </div>
    </div>
  );
};

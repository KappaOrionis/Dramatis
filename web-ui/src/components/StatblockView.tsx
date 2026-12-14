import React from 'react';
import { Plus, Trash2 } from 'lucide-react';

export interface StatblockEntry {
  name: string;
  description: string;
}

export interface StatblockData {
  size_type_alignment?: string;
  ac_text?: string;
  hp_text?: string;
  speed_text?: string;
  abilities?: {
    str?: number;
    dex?: number;
    con?: number;
    int?: number;
    wis?: number;
    cha?: number;
  };
  saving_throws?: string;
  skills?: string;
  damage_vulnerabilities?: string;
  damage_resistances?: string;
  damage_immunities?: string;
  condition_immunities?: string;
  senses?: string;
  languages?: string;
  challenge?: string;
  traits?: StatblockEntry[];
  actions?: StatblockEntry[];
  reactions?: StatblockEntry[];
  legendary_actions?: StatblockEntry[];
}

interface StatblockViewProps {
  name: string;
  archetype?: string | null;
  bio?: string | null;
  sheetData: Record<string, any>;
  isEditing: boolean;
  onChangeName: (nextName: string) => void;
  onChangeArchetype: (nextArchetype: string) => void;
  onChangeSheetData: (updater: (prev: Record<string, any>) => Record<string, any>) => void;
}

const ABILITY_META: Array<{
  shortKey: 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';
  label: string;
  fullKey: string;
}> = [
  { shortKey: 'str', label: 'FOR', fullKey: 'Force' },
  { shortKey: 'dex', label: 'DEX', fullKey: 'Dextérité' },
  { shortKey: 'con', label: 'CON', fullKey: 'Constitution' },
  { shortKey: 'int', label: 'INT', fullKey: 'Intelligence' },
  { shortKey: 'wis', label: 'SAG', fullKey: 'Sagesse' },
  { shortKey: 'cha', label: 'CHA', fullKey: 'Charisme' },
];

function formatModifier(score: number): string {
  const mod = Math.floor((score - 10) / 2);
  return mod >= 0 ? `+${mod}` : `${mod}`;
}

function TaperedDivider() {
  return (
    <svg
      viewBox="0 0 400 4"
      preserveAspectRatio="none"
      style={{ width: '100%', height: '5px', display: 'block', margin: '10px 0' }}
      aria-hidden="true"
    >
      <polygon points="0,0 400,2 0,4" fill="#922610" />
    </svg>
  );
}

function resolveStatblock(
  archetype: string | null | undefined,
  sheetData: Record<string, any>
): StatblockData {
  const raw: StatblockData = sheetData?.statblock || {};
  const idObj = sheetData?.identity || {};
  const chars = sheetData?.characteristics || {};

  const abilities = {
    str: Number(raw.abilities?.str ?? chars.Force ?? 10) || 10,
    dex: Number(raw.abilities?.dex ?? chars['Dextérité'] ?? 10) || 10,
    con: Number(raw.abilities?.con ?? chars.Constitution ?? 10) || 10,
    int: Number(raw.abilities?.int ?? chars.Intelligence ?? 10) || 10,
    wis: Number(raw.abilities?.wis ?? chars.Sagesse ?? 10) || 10,
    cha: Number(raw.abilities?.cha ?? chars.Charisme ?? 10) || 10,
  };

  const fallbackActions: StatblockEntry[] = Array.isArray(sheetData?.attacks_spells)
    ? sheetData.attacks_spells
        .filter((a: any) => a && a.name)
        .map((a: any) => ({
          name: String(a.name),
          description: [a.attack_dc, a.damage].filter(Boolean).join(' — '),
        }))
    : [];

  return {
    size_type_alignment: raw.size_type_alignment || archetype || 'Créature',
    ac_text:
      raw.ac_text ||
      (idObj.armor_class !== undefined && idObj.armor_class !== '' ? String(idObj.armor_class) : '10'),
    hp_text: raw.hp_text || (idObj.hit_dice ? String(idObj.hit_dice) : '—'),
    speed_text: raw.speed_text || (idObj.speed ? String(idObj.speed) : '9 m'),
    abilities,
    saving_throws: raw.saving_throws || '',
    skills: raw.skills || '',
    damage_vulnerabilities: raw.damage_vulnerabilities || '',
    damage_resistances: raw.damage_resistances || '',
    damage_immunities: raw.damage_immunities || '',
    condition_immunities: raw.condition_immunities || '',
    senses: raw.senses || '',
    languages: raw.languages || '',
    challenge: raw.challenge || '',
    traits: Array.isArray(raw.traits) ? raw.traits : [],
    actions:
      Array.isArray(raw.actions) && raw.actions.length > 0 ? raw.actions : fallbackActions,
    reactions: Array.isArray(raw.reactions) ? raw.reactions : [],
    legendary_actions: Array.isArray(raw.legendary_actions) ? raw.legendary_actions : [],
  };
}

export const StatblockView: React.FC<StatblockViewProps> = ({
  name,
  archetype,
  bio,
  sheetData,
  isEditing,
  onChangeName,
  onChangeArchetype,
  onChangeSheetData,
}) => {
  const sb = resolveStatblock(archetype, sheetData);

  const updateStatblockField = (patch: Partial<StatblockData>) => {
    onChangeSheetData((prev) => ({
      ...prev,
      persona_category: prev.persona_category || 'creature',
      statblock: {
        ...resolveStatblock(archetype, prev),
        ...patch,
      },
    }));
  };

  const updateAbility = (
    shortKey: 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha',
    fullKey: string,
    value: number
  ) => {
    const safeVal = Math.max(1, Math.min(30, value || 1));
    onChangeSheetData((prev) => {
      const curSb = resolveStatblock(archetype, prev);
      return {
        ...prev,
        persona_category: prev.persona_category || 'creature',
        characteristics: {
          ...(prev.characteristics || {}),
          [fullKey]: safeVal,
        },
        statblock: {
          ...curSb,
          abilities: {
            ...(curSb.abilities || {}),
            [shortKey]: safeVal,
          },
        },
      };
    });
  };

  const updateEntryList = (
    listKey: 'traits' | 'actions' | 'reactions' | 'legendary_actions',
    idx: number,
    field: 'name' | 'description',
    val: string
  ) => {
    const curList = [...(sb[listKey] || [])];
    curList[idx] = { ...(curList[idx] || { name: '', description: '' }), [field]: val };
    updateStatblockField({ [listKey]: curList });
  };

  const addEntry = (listKey: 'traits' | 'actions' | 'reactions' | 'legendary_actions') => {
    const curList = [...(sb[listKey] || [])];
    curList.push({ name: 'Nouvelle entrée', description: '' });
    updateStatblockField({ [listKey]: curList });
  };

  const removeEntry = (
    listKey: 'traits' | 'actions' | 'reactions' | 'legendary_actions',
    idx: number
  ) => {
    const curList = [...(sb[listKey] || [])];
    curList.splice(idx, 1);
    updateStatblockField({ [listKey]: curList });
  };

  if (isEditing) {
    const secondaryInputs: Array<{ key: keyof StatblockData; label: string; placeholder: string }> = [
      { key: 'saving_throws', label: 'Jets de sauvegarde', placeholder: 'Dex +5, Con +4' },
      { key: 'skills', label: 'Compétences', placeholder: 'Discrétion +5, Perception +3' },
      { key: 'damage_vulnerabilities', label: 'Vulnérabilités aux dégâts', placeholder: 'contondants' },
      { key: 'damage_resistances', label: 'Résistances aux dégâts', placeholder: 'feu, froid' },
      { key: 'damage_immunities', label: 'Immunités aux dégâts', placeholder: 'poison, psychique' },
      { key: 'condition_immunities', label: 'Immunités aux états', placeholder: 'charmé, empoisonné' },
      { key: 'senses', label: 'Sens', placeholder: 'vision aveugle 18 m, Perception passive 10' },
      { key: 'languages', label: 'Langues', placeholder: 'Commun, ou —' },
      { key: 'challenge', label: 'Facteur de puissance', placeholder: '1/4 (50 PX)' },
    ];

    const listEditors: Array<{
      key: 'traits' | 'actions' | 'reactions' | 'legendary_actions';
      label: string;
    }> = [
      { key: 'traits', label: 'Traits spéciaux' },
      { key: 'actions', label: 'Actions' },
      { key: 'reactions', label: 'Réactions' },
      { key: 'legendary_actions', label: 'Actions légendaires' },
    ];

    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
          background: 'rgba(15, 17, 23, 0.72)',
          border: '1px solid var(--border)',
          borderRadius: '10px',
          padding: '16px',
        }}
      >
        <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1.4fr', gap: '10px' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Nom de la créature / PNJ</span>
            <input
              type="text"
              value={name}
              onChange={(e) => onChangeName(e.target.value)}
              style={{
                padding: '7px 10px',
                borderRadius: '7px',
                background: 'var(--canvas)',
                border: '1px solid var(--border)',
                color: 'var(--text-main)',
                fontSize: '0.9rem',
                fontWeight: 700,
              }}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Taille, type et alignement</span>
            <input
              type="text"
              value={sb.size_type_alignment || ''}
              onChange={(e) => {
                const v = e.target.value;
                onChangeArchetype(v);
                updateStatblockField({ size_type_alignment: v });
              }}
              placeholder="Créature artificielle de taille Très Petite, non-alignée"
              style={{
                padding: '7px 10px',
                borderRadius: '7px',
                background: 'var(--canvas)',
                border: '1px solid var(--border)',
                color: 'var(--text-main)',
                fontSize: '0.84rem',
              }}
            />
          </label>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '10px' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Classe d&apos;armure</span>
            <input
              type="text"
              value={sb.ac_text || ''}
              onChange={(e) => {
                const val = e.target.value;
                const num = parseInt(val, 10);
                onChangeSheetData((prev) => ({
                  ...prev,
                  identity: {
                    ...(prev.identity || {}),
                    ...(Number.isFinite(num) ? { armor_class: num } : {}),
                  },
                  statblock: {
                    ...resolveStatblock(archetype, prev),
                    ac_text: val,
                  },
                }));
              }}
              placeholder="15 (armure naturelle)"
              style={{
                padding: '7px 10px',
                borderRadius: '7px',
                background: 'var(--canvas)',
                border: '1px solid var(--border)',
                color: 'var(--text-main)',
                fontSize: '0.82rem',
              }}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Points de vie</span>
            <input
              type="text"
              value={sb.hp_text || ''}
              onChange={(e) => updateStatblockField({ hp_text: e.target.value })}
              placeholder="10 (4d4)"
              style={{
                padding: '7px 10px',
                borderRadius: '7px',
                background: 'var(--canvas)',
                border: '1px solid var(--border)',
                color: 'var(--text-main)',
                fontSize: '0.82rem',
              }}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Vitesse</span>
            <input
              type="text"
              value={sb.speed_text || ''}
              onChange={(e) => {
                const val = e.target.value;
                onChangeSheetData((prev) => ({
                  ...prev,
                  identity: {
                    ...(prev.identity || {}),
                    speed: val,
                  },
                  statblock: {
                    ...resolveStatblock(archetype, prev),
                    speed_text: val,
                  },
                }));
              }}
              placeholder="9 m, escalade 9 m"
              style={{
                padding: '7px 10px',
                borderRadius: '7px',
                background: 'var(--canvas)',
                border: '1px solid var(--border)',
                color: 'var(--text-main)',
                fontSize: '0.82rem',
              }}
            />
          </label>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, minmax(0, 1fr))', gap: '8px' }}>
          {ABILITY_META.map((ab) => {
            const val = sb.abilities?.[ab.shortKey] ?? 10;
            return (
              <label
                key={ab.shortKey}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '8px',
                  borderRadius: '8px',
                  background: 'rgba(255,255,255,0.03)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--gold)' }}>
                  {ab.label}
                </span>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={val}
                  onChange={(e) => updateAbility(ab.shortKey, ab.fullKey, Number(e.target.value))}
                  style={{
                    width: '100%',
                    textAlign: 'center',
                    padding: '5px',
                    borderRadius: '6px',
                    background: 'var(--canvas)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-main)',
                    fontFamily: 'var(--font-mono)',
                    fontSize: '0.85rem',
                  }}
                />
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                  ({formatModifier(val)})
                </span>
              </label>
            );
          })}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' }}>
          {secondaryInputs.map((item) => (
            <label key={item.key} style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
              <span style={{ fontSize: '0.71rem', color: 'var(--text-muted)' }}>{item.label}</span>
              <input
                type="text"
                value={(sb[item.key] as string) || ''}
                onChange={(e) => updateStatblockField({ [item.key]: e.target.value })}
                placeholder={item.placeholder}
                style={{
                  padding: '6px 9px',
                  borderRadius: '6px',
                  background: 'var(--canvas)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-main)',
                  fontSize: '0.8rem',
                }}
              />
            </label>
          ))}
        </div>

        {listEditors.map((sec) => {
          const entries = sb[sec.key] || [];
          return (
            <div key={sec.key} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--gold)' }}>
                  {sec.label} ({entries.length})
                </span>
                <button
                  type="button"
                  onClick={() => addEntry(sec.key)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '3px 8px',
                    borderRadius: '6px',
                    background: 'rgba(255,255,255,0.05)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-main)',
                    fontSize: '0.72rem',
                    cursor: 'pointer',
                  }}
                >
                  <Plus size={12} /> Ajouter
                </button>
              </div>
              {entries.map((entry, idx) => (
                <div
                  key={`${sec.key}-${idx}`}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '180px 1fr auto',
                    gap: '6px',
                    alignItems: 'start',
                  }}
                >
                  <input
                    type="text"
                    value={entry.name}
                    onChange={(e) => updateEntryList(sec.key, idx, 'name', e.target.value)}
                    placeholder="Nom"
                    style={{
                      padding: '6px 8px',
                      borderRadius: '6px',
                      background: 'var(--canvas)',
                      border: '1px solid var(--border)',
                      color: 'var(--text-main)',
                      fontSize: '0.8rem',
                      fontWeight: 600,
                    }}
                  />
                  <textarea
                    rows={2}
                    value={entry.description}
                    onChange={(e) => updateEntryList(sec.key, idx, 'description', e.target.value)}
                    placeholder="Description..."
                    style={{
                      padding: '6px 8px',
                      borderRadius: '6px',
                      background: 'var(--canvas)',
                      border: '1px solid var(--border)',
                      color: 'var(--text-main)',
                      fontSize: '0.8rem',
                      resize: 'vertical',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => removeEntry(sec.key, idx)}
                    title="Retirer"
                    style={{
                      padding: '6px',
                      borderRadius: '6px',
                      background: 'transparent',
                      border: '1px solid rgba(239, 68, 68, 0.35)',
                      color: '#f87171',
                      cursor: 'pointer',
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          );
        })}

        {/* Description & Background */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px', marginTop: '4px' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span style={{ fontSize: '0.73rem', fontWeight: 700, color: 'var(--gold)' }}>Description</span>
            <textarea
              rows={4}
              value={String(sheetData?.description || '')}
              onChange={(e) =>
                onChangeSheetData((prev) => ({
                  ...prev,
                  description: e.target.value,
                }))
              }
              placeholder="Apparence physique, attitude, comportement, signes distinctifs…"
              style={{
                padding: '7px 9px',
                borderRadius: '6px',
                background: 'var(--canvas)',
                border: '1px solid var(--border)',
                color: 'var(--text-main)',
                fontSize: '0.81rem',
                lineHeight: 1.45,
                resize: 'vertical',
              }}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span style={{ fontSize: '0.73rem', fontWeight: 700, color: 'var(--gold)' }}>Background / Histoire</span>
            <textarea
              rows={4}
              value={String(sheetData?.background || '')}
              onChange={(e) =>
                onChangeSheetData((prev) => ({
                  ...prev,
                  background: e.target.value,
                }))
              }
              placeholder="Origines, passé, rôle dans la campagne, motivations, alliés…"
              style={{
                padding: '7px 9px',
                borderRadius: '6px',
                background: 'var(--canvas)',
                border: '1px solid var(--border)',
                color: 'var(--text-main)',
                fontSize: '0.81rem',
                lineHeight: 1.45,
                resize: 'vertical',
              }}
            />
          </label>
        </div>
      </div>
    );
  }

  const secondaryRows: Array<{ label: string; value?: string }> = [
    { label: 'Jets de sauvegarde', value: sb.saving_throws },
    { label: 'Compétences', value: sb.skills },
    { label: 'Vulnérabilités aux dégâts', value: sb.damage_vulnerabilities },
    { label: 'Résistances aux dégâts', value: sb.damage_resistances },
    { label: 'Immunités aux dégâts', value: sb.damage_immunities },
    { label: 'Immunités aux états', value: sb.condition_immunities },
    { label: 'Sens', value: sb.senses },
    { label: 'Langues', value: sb.languages },
    { label: 'Facteur de puissance', value: sb.challenge },
  ].filter((row) => row.value && row.value.trim().length > 0);

  return (
    <div
      style={{
        background: 'linear-gradient(180deg, #FDF1DC 0%, #F7E5C4 100%)',
        color: '#1E1B18',
        borderRadius: '6px',
        boxShadow: '0 10px 28px rgba(0, 0, 0, 0.45)',
        borderLeft: '1px solid #C9B08A',
        borderRight: '1px solid #C9B08A',
        overflow: 'hidden',
        fontFamily: "'Noto Sans', 'Segoe UI', system-ui, sans-serif",
        fontSize: '0.88rem',
        lineHeight: 1.45,
      }}
    >
      {/* Top Monster Manual Gold/Crimson Ornamental Bar */}
      <div
        style={{
          height: '6px',
          background: 'linear-gradient(90deg, #D98A20 0%, #E69A28 50%, #D98A20 100%)',
          borderTop: '1px solid #58180D',
          borderBottom: '1px solid #58180D',
        }}
      />

      <div
        style={{
          padding: '18px 22px',
          ...(
            (sb.traits?.length || 0) +
              (sb.actions?.length || 0) +
              (sb.legendary_actions?.length || 0) >=
            6
              ? {
                  columnCount: 2,
                  columnGap: '26px',
                  columnRule: '1px solid rgba(146, 38, 16, 0.25)',
                }
              : {}
          ),
        }}
      >
        <div style={{ breakInside: 'avoid' }}>
        {/* Header: Name & Size/Type/Alignment */}
        <div>
          <h2
            style={{
              margin: 0,
              fontFamily: "Georgia, 'Times New Roman', serif",
              fontSize: '1.55rem',
              fontWeight: 700,
              color: '#58180D',
              letterSpacing: '0.02em',
              lineHeight: 1.15,
            }}
          >
            {name}
          </h2>
          {sb.size_type_alignment && (
            <p
              style={{
                margin: '3px 0 0 0',
                fontStyle: 'italic',
                fontSize: '0.85rem',
                color: '#2D241E',
              }}
            >
              {sb.size_type_alignment}
            </p>
          )}
        </div>

        <TaperedDivider />

        {/* Combat Core Block */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', color: '#58180D' }}>
          <div>
            <strong>Classe d&apos;armure </strong>
            <span style={{ color: '#1E1B18' }}>{sb.ac_text || '—'}</span>
          </div>
          <div>
            <strong>Points de vie </strong>
            <span style={{ color: '#1E1B18' }}>{sb.hp_text || '—'}</span>
          </div>
          <div>
            <strong>Vitesse </strong>
            <span style={{ color: '#1E1B18' }}>{sb.speed_text || '—'}</span>
          </div>
        </div>

        <TaperedDivider />

        {/* 6 Ability Scores */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(6, minmax(0, 1fr))',
            textAlign: 'center',
            gap: '6px',
            padding: '2px 0',
          }}
        >
          {ABILITY_META.map((ab) => {
            const score = sb.abilities?.[ab.shortKey] ?? 10;
            return (
              <div key={ab.shortKey} style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                <span
                  style={{
                    fontWeight: 800,
                    fontSize: '0.78rem',
                    color: '#58180D',
                    letterSpacing: '0.04em',
                  }}
                >
                  {ab.label}
                </span>
                <span style={{ fontSize: '0.88rem', color: '#1E1B18', fontWeight: 500 }}>
                  {score} ({formatModifier(score)})
                </span>
              </div>
            );
          })}
        </div>

        <TaperedDivider />

        {/* Secondary Traits */}
        {secondaryRows.length > 0 && (
          <>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', color: '#58180D' }}>
              {secondaryRows.map((row) => (
                <div key={row.label}>
                  <strong>{row.label} </strong>
                  <span style={{ color: '#1E1B18' }}>{row.value}</span>
                </div>
              ))}
            </div>
            <TaperedDivider />
          </>
        )}
        </div>

        {/* Traits */}
        {sb.traits && sb.traits.length > 0 && (
          <div style={{ marginBottom: '12px' }}>
            {sb.traits.map((t, i) => (
              <p key={`trait-${i}`} style={{ margin: '0 0 8px 0', color: '#1E1B18', breakInside: 'avoid' }}>
                <strong style={{ fontStyle: 'italic' }}>{t.name}. </strong>
                {t.description}
              </p>
            ))}
          </div>
        )}

        {/* Actions */}
        {sb.actions && sb.actions.length > 0 && (
          <div style={{ marginTop: '6px' }}>
            <h3
              style={{
                margin: '0 0 8px 0',
                paddingBottom: '2px',
                borderBottom: '1.5px solid #922610',
                fontFamily: "Georgia, 'Times New Roman', serif",
                fontSize: '1.1rem',
                fontWeight: 600,
                color: '#58180D',
                letterSpacing: '0.04em',
                fontVariant: 'small-caps',
                breakAfter: 'avoid',
              }}
            >
              Actions
            </h3>
            <div>
              {sb.actions.map((act, i) => (
                <p key={`act-${i}`} style={{ margin: '0 0 8px 0', color: '#1E1B18', breakInside: 'avoid' }}>
                  <strong style={{ fontStyle: 'italic' }}>{act.name}. </strong>
                  {act.description}
                </p>
              ))}
            </div>
          </div>
        )}

        {/* Reactions */}
        {sb.reactions && sb.reactions.length > 0 && (
          <div style={{ marginTop: '14px' }}>
            <h3
              style={{
                margin: '0 0 8px 0',
                paddingBottom: '2px',
                borderBottom: '1.5px solid #922610',
                fontFamily: "Georgia, 'Times New Roman', serif",
                fontSize: '1.1rem',
                fontWeight: 600,
                color: '#58180D',
                letterSpacing: '0.04em',
                fontVariant: 'small-caps',
                breakAfter: 'avoid',
              }}
            >
              Réactions
            </h3>
            <div>
              {sb.reactions.map((rec, i) => (
                <p key={`rec-${i}`} style={{ margin: '0 0 8px 0', color: '#1E1B18', breakInside: 'avoid' }}>
                  <strong style={{ fontStyle: 'italic' }}>{rec.name}. </strong>
                  {rec.description}
                </p>
              ))}
            </div>
          </div>
        )}

        {/* Legendary Actions */}
        {sb.legendary_actions && sb.legendary_actions.length > 0 && (
          <div style={{ marginTop: '14px' }}>
            <h3
              style={{
                margin: '0 0 8px 0',
                paddingBottom: '2px',
                borderBottom: '1.5px solid #922610',
                fontFamily: "Georgia, 'Times New Roman', serif",
                fontSize: '1.1rem',
                fontWeight: 600,
                color: '#58180D',
                letterSpacing: '0.04em',
                fontVariant: 'small-caps',
                breakAfter: 'avoid',
              }}
            >
              Actions légendaires
            </h3>
            <div>
              {sb.legendary_actions.map((leg, i) => (
                <p key={`leg-${i}`} style={{ margin: '0 0 8px 0', color: '#1E1B18', breakInside: 'avoid' }}>
                  <strong style={{ fontStyle: 'italic' }}>{leg.name}. </strong>
                  {leg.description}
                </p>
              ))}
            </div>
          </div>
        )}

        {/* Description & Background */}
        {(String(sheetData?.description || '').trim() ||
          String(sheetData?.background || '').trim()) && (
          <>
            <TaperedDivider />
            <div style={{ marginTop: '4px' }}>
              <h3
                style={{
                  margin: '0 0 8px 0',
                  paddingBottom: '2px',
                  borderBottom: '1.5px solid #922610',
                  fontFamily: "Georgia, 'Times New Roman', serif",
                  fontSize: '1.1rem',
                  fontWeight: 600,
                  color: '#58180D',
                  letterSpacing: '0.04em',
                  fontVariant: 'small-caps',
                }}
              >
                Description &amp; Background
              </h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {String(sheetData?.description || '').trim() && (
                  <p style={{ margin: 0, color: '#1E1B18', whiteSpace: 'pre-wrap' }}>
                    <strong style={{ fontStyle: 'italic' }}>Description. </strong>
                    {String(sheetData.description).trim()}
                  </p>
                )}
                {String(sheetData?.background || '').trim() && (
                  <p style={{ margin: 0, color: '#1E1B18', whiteSpace: 'pre-wrap' }}>
                    <strong style={{ fontStyle: 'italic' }}>Background. </strong>
                    {String(sheetData.background).trim()}
                  </p>
                )}
              </div>
            </div>
          </>
        )}

        {/* Fallback note when no traits/actions extracted */}
        {(!sb.traits || sb.traits.length === 0) &&
          (!sb.actions || sb.actions.length === 0) &&
          bio && (
            <p style={{ margin: '8px 0 0 0', fontSize: '0.82rem', color: '#4B3E35', fontStyle: 'italic' }}>
              {bio}
            </p>
          )}
      </div>

      {/* Bottom Ornamental Bar */}
      <div
        style={{
          height: '6px',
          background: 'linear-gradient(90deg, #D98A20 0%, #E69A28 50%, #D98A20 100%)',
          borderTop: '1px solid #58180D',
          borderBottom: '1px solid #58180D',
        }}
      />
    </div>
  );
};

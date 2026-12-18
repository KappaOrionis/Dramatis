import React from 'react';

export type ShadowrunVariant = 'pc' | 'npc' | 'contact' | 'creature';

interface ShadowrunSheetViewProps {
  name: string;
  archetype?: string | null;
  bio?: string | null;
  sheetData: Record<string, any>;
  variant: ShadowrunVariant;
  isEditing: boolean;
  onChangeName?: (nextName: string) => void;
  onChangeArchetype?: (nextArchetype: string) => void;
  onChangeSheetData?: (updater: (prev: Record<string, any>) => Record<string, any>) => void;
}

const SR6_ATTR_DEFS: Array<{
  code: string;
  label: string;
  keys: string[];
}> = [
  { code: 'CON', label: 'Constitution', keys: ['Constitution', 'con', 'CON'] },
  { code: 'AGI', label: 'Agilité', keys: ['Agilité', 'Agilite', 'agi', 'AGI', 'dex'] },
  { code: 'RÉA', label: 'Réaction', keys: ['Réaction', 'Reaction', 'rea', 'RÉA', 'REA'] },
  { code: 'FOR', label: 'Force', keys: ['Force', 'for', 'FOR', 'str'] },
  { code: 'VOL', label: 'Volonté', keys: ['Volonté', 'Volonte', 'vol', 'VOL', 'wis'] },
  { code: 'LOG', label: 'Logique', keys: ['Logique', 'log', 'LOG', 'int'] },
  { code: 'INT', label: 'Intuition', keys: ['Intuition', 'intuition', 'INT'] },
  { code: 'CHA', label: 'Charisme', keys: ['Charisme', 'cha', 'CHA'] },
];

const MAGENTA = '#a61c5c';
const MAGENTA_DARK = '#7e1345';
const PAPER_BG = '#f2f0ec';
const PANEL_BG = '#fbfaf8';
const BAND_BG = '#e5e1dc';
const INK = '#18161a';
const INK_MUTED = '#575059';

const HATCH_STYLE: React.CSSProperties = {
  height: '5px',
  width: '100%',
  background: `repeating-linear-gradient(-45deg, ${MAGENTA} 0 2px, transparent 2px 5px)`,
  opacity: 0.9,
};

function readFirstValue(
  sources: Array<Record<string, any> | undefined>,
  keys: string[],
  fallback: string = '—',
  preferNonZero: boolean = false
): string {
  let zeroCandidate: string | null = null;
  for (const src of sources) {
    if (!src || typeof src !== 'object') continue;
    for (const k of keys) {
      const val = src[k];
      if (val === undefined || val === null) continue;
      const str = String(val).trim();
      if (str === '') continue;
      if (preferNonZero && str === '0') {
        if (zeroCandidate === null) zeroCandidate = str;
        continue;
      }
      return str;
    }
  }
  return zeroCandidate ?? fallback;
}

function readNum(
  sources: Array<Record<string, any> | undefined>,
  keys: string[],
  fallback: number
): number {
  const raw = readFirstValue(sources, keys, '', true);
  const parsed = parseInt(raw, 10);
  return Number.isFinite(parsed) && raw !== '' ? parsed : fallback;
}

function cleanMetricToken(val: unknown): string {
  if (val === undefined || val === null) return '';
  const str = String(val).trim();
  if (!str || str === '—' || /^[•·\-–—\s]+$/.test(str)) return '';
  return str;
}

function formatNuyen(raw: string): string {
  const cleaned = String(raw || '')
    .replace(/\b(?:nuyens?)\b/gi, '')
    .replace(/¥/g, '')
    .trim();
  return `${cleaned || '0'} ¥`;
}

function formatEssence(raw: string): string {
  if (!raw || raw === '—') return '6';
  const n = Number(raw);
  if (Number.isFinite(n) && n > 10) {
    return (n / 100).toFixed(2).replace(/\.00$/, '');
  }
  return raw;
}

function formatListItems(arr: unknown): string {
  if (!Array.isArray(arr) || arr.length === 0) return '';
  return arr
    .map((item) => {
      if (typeof item === 'string') return item;
      if (!item || typeof item !== 'object') return '';
      const o = item as Record<string, any>;
      const title = o.name || o.title || '';
      const lvl = o.rank !== undefined && o.rank !== '' ? o.rank : o.rating;
      const dv = cleanMetricToken(o.dv);
      const ar = cleanMetricToken(o.ar);
      const modeAmmo = cleanMetricToken(o.mode_ammo);
      const metaParts = [
        lvl !== undefined && lvl !== '' && lvl !== '—' ? `${lvl}` : '',
        o.specialization && o.specialization !== '—' ? `(${o.specialization})` : '',
        dv ? `VD ${dv}` : '',
        ar ? `IA ${ar}` : '',
        modeAmmo,
        o.grade ? `${o.grade}` : '',
        o.essence_cost && o.essence_cost !== '—' && o.essence_cost !== '0' ? `Ind./Ess. ${o.essence_cost}` : '',
        o.drain ? `Drain ${o.drain}` : '',
        o.notes && o.notes !== '—' ? o.notes : o.description || '',
      ].filter((p) => String(p).trim() !== '');
      if (!title) return metaParts.join(', ');
      return metaParts.length > 0 ? `${title} (${metaParts.join(' • ')})` : String(title);
    })
    .filter(Boolean)
    .join(', ');
}

function asArray(val: unknown): any[] {
  return Array.isArray(val) ? val : [];
}

function categorizeSr6Items(sheetData: Record<string, any>) {
  const weapons: any[] = [...asArray(sheetData.weapons)];
  const augmentations: any[] = [...asArray(sheetData.augmentations)];
  const magicMatrix: any[] = [
    ...asArray(sheetData.magic_matrix),
    ...asArray(sheetData.spells),
    ...asArray(sheetData.powers),
    ...asArray(sheetData.programs),
  ];
  const vehiclesDrones: any[] = [
    ...asArray(sheetData.vehicles),
    ...asArray(sheetData.drones),
  ];
  const equipmentGear: any[] = [
    ...asArray(sheetData.gear),
    ...asArray(sheetData.equipment),
  ];

  for (const item of asArray(sheetData.gear_implants)) {
    if (!item) continue;
    const cat = typeof item === 'object' ? String(item.category || '').toLowerCase() : '';
    const itemName = typeof item === 'object' ? String(item.name || '').toLowerCase() : String(item).toLowerCase();
    if (/arme|weapon/.test(cat)) {
      weapons.push(item);
    } else if (/v[ée]hicule|vehicle|drone|rigger/.test(cat) || /drone|moto|van|voiture|americar|jackrabbit/.test(itemName)) {
      vehiclesDrones.push(item);
    } else if (/pouvoir|power|sort|spell|magie|magic|matrice|matrix|prog|adept/.test(cat) || /cyberdeck|programme|sort|focus/.test(itemName)) {
      magicMatrix.push(item);
    } else if (/cyber|bio|aug|implant/.test(cat)) {
      augmentations.push(item);
    } else {
      equipmentGear.push(item);
    }
  }

  return { weapons, augmentations, magicMatrix, vehiclesDrones, equipmentGear };
}

function SrSectionPanel({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div
      style={{
        background: PANEL_BG,
        border: `1.5px solid ${MAGENTA}`,
        borderRadius: '10px',
        padding: '10px 12px',
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
        boxShadow: '0 2px 6px rgba(0, 0, 0, 0.14)',
      }}
    >
      <div
        style={{
          fontSize: '0.86rem',
          fontWeight: 800,
          letterSpacing: '0.04em',
          textTransform: 'uppercase',
          color: MAGENTA,
          borderBottom: `1px solid rgba(166, 28, 92, 0.25)`,
          paddingBottom: '4px',
        }}
      >
        {title}
      </div>
      {children}
    </div>
  );
}

function SrConditionMonitorGrid({
  title,
  boxCount,
  checkedCount,
  formulaHint,
  onChangeChecked,
}: {
  title: string;
  boxCount: number;
  checkedCount: number;
  formulaHint: string;
  onChangeChecked?: (next: number) => void;
}) {
  const total = Math.max(9, Math.min(18, boxCount));
  const rows = Math.ceil(total / 3);
  const woundPenalty = -Math.floor(checkedCount / 3);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
      <div style={{ fontSize: '0.75rem', fontWeight: 700, color: INK }}>{title}</div>
      <div
        style={{
          border: `1.5px solid ${MAGENTA}`,
          background: '#ffffff',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {Array.from({ length: rows }).map((_, rIdx) => (
          <div key={rIdx} style={{ display: 'flex' }}>
            {[0, 1, 2].map((cIdx) => {
              const boxIdx = rIdx * 3 + cIdx;
              const isInactive = boxIdx >= total;
              const isChecked = !isInactive && boxIdx < checkedCount;
              const isRightCol = cIdx === 2;
              return (
                <button
                  key={cIdx}
                  type="button"
                  disabled={isInactive || !onChangeChecked}
                  onClick={() => {
                    if (!onChangeChecked || isInactive) return;
                    const next = boxIdx + 1 === checkedCount ? boxIdx : boxIdx + 1;
                    onChangeChecked(next);
                  }}
                  title={
                    isInactive
                      ? 'Case verrouillée'
                      : `Case ${boxIdx + 1} (cliquer pour cocher/décocher)`
                  }
                  style={{
                    width: '28px',
                    height: '24px',
                    border: 'none',
                    borderRight: cIdx < 2 ? `1px solid rgba(166, 28, 92, 0.45)` : 'none',
                    borderBottom: rIdx < rows - 1 ? `1px solid rgba(166, 28, 92, 0.45)` : 'none',
                    background: isInactive
                      ? '#d6d2cc'
                      : isChecked
                        ? 'rgba(166, 28, 92, 0.24)'
                        : '#ffffff',
                    color: isChecked ? MAGENTA_DARK : INK_MUTED,
                    fontSize: '0.68rem',
                    fontWeight: 800,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: isRightCol && !isChecked ? 'flex-end' : 'center',
                    paddingRight: isRightCol && !isChecked ? '3px' : 0,
                    cursor: isInactive || !onChangeChecked ? 'default' : 'pointer',
                  }}
                >
                  {isChecked ? '✕' : isRightCol ? `-${rIdx + 1}` : ''}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <div style={{ fontSize: '0.64rem', color: INK_MUTED, textAlign: 'center' }}>
        {formulaHint} {checkedCount > 0 ? `• Malus ${woundPenalty} dés` : ''}
      </div>
    </div>
  );
}

export const ShadowrunSheetView: React.FC<ShadowrunSheetViewProps> = ({
  name,
  archetype,
  bio,
  sheetData,
  variant,
  isEditing,
  onChangeName,
  onChangeArchetype,
  onChangeSheetData,
}) => {
  const chars = (sheetData.characteristics || {}) as Record<string, any>;
  const attrs = (sheetData.attributes || {}) as Record<string, any>;
  const specialAttrs = (sheetData.special_attributes || {}) as Record<string, any>;
  const identity = (sheetData.identity || {}) as Record<string, any>;
  const statblock = (sheetData.statblock || {}) as Record<string, any>;
  const sbAbilities = (statblock.abilities || {}) as Record<string, any>;
  const health = (sheetData.health || {}) as Record<string, any>;
  const monitors = (sheetData.monitors || {}) as Record<string, any>;

  const attrSources = [chars, attrs, specialAttrs, identity, sbAbilities];

  const getAttr = (keys: string[], fallback = '—') =>
    readFirstValue(attrSources, keys, fallback, true);

  const essenceVal = formatEssence(
    readFirstValue([identity, chars, specialAttrs, attrs], ['Essence', 'essence', 'ESS', 'ess'], '6', true)
  );
  const magVal = readFirstValue(
    [chars, specialAttrs, attrs, identity],
    ['Magie', 'Résonance', 'Resonance', 'Magie_Résonance', 'Magie_Resonance', 'mag', 'MAG'],
    '—',
    true
  );
  const atoVal = readFirstValue(
    [chars, specialAttrs, attrs, identity],
    ['Chance', 'Atout', 'edge', 'ATO', 'ato'],
    '2',
    true
  );

  const conNum = readNum(attrSources, ['Constitution', 'con', 'CON'], 3);
  const volNum = readNum(attrSources, ['Volonté', 'Volonte', 'vol', 'VOL', 'wis'], 3);
  const categorized = categorizeSr6Items(sheetData);
  const physMax = 8 + Math.ceil(conNum / 2);
  const stunMax = 8 + Math.ceil(volNum / 2);

  const physDmg = readNum([monitors, health], ['physical_dmg', 'physical'], 0);
  const stunDmg = readNum([monitors, health], ['stun_dmg', 'stun'], 0);

  const sdText =
    statblock.ac_text ||
    readFirstValue([identity], ['defense_rating', 'sd'], `${Math.max(4, conNum + 2)}`);
  const initText =
    readFirstValue([identity], ['initiative'], '') ||
    `${readNum(attrSources, ['Réaction', 'Reaction', 'rea'], 3) + readNum(attrSources, ['Intuition', 'intuition'], 3)} + 1D6`;
  const paText =
    readFirstValue([identity], ['actions'], 'MAJ 1, MIN 2');
  const meText =
    statblock.hp_text ||
    readFirstValue([identity], ['me', 'condition_monitor'], `${physMax}/${stunMax}`);
  const rawMoveText =
    statblock.speed_text ||
    readFirstValue([identity], ['movement', 'speed'], '10/15/+1');
  const moveText =
    !rawMoveText || rawMoveText === '—' || /^non\s*sp[ée]cifi[ée]$/i.test(rawMoveText)
      ? '10/15/+1'
      : rawMoveText;

  const descriptionText = String(sheetData.description || '').trim();
  const backgroundText = String(sheetData.background || bio || '').trim();

  const updateIdentity = (key: string, val: any) => {
    onChangeSheetData?.((prev) => ({
      ...prev,
      identity: { ...(prev.identity || {}), [key]: val },
    }));
  };

  const updateAttribute = (key: string, val: string) => {
    const parsed = val.trim() === '' ? '' : Number.isFinite(Number(val)) ? Number(val) : val;
    onChangeSheetData?.((prev) => ({
      ...prev,
      attributes: { ...(prev.attributes || {}), [key]: parsed },
    }));
  };

  const updateMonitor = (field: 'physical_dmg' | 'stun_dmg', val: number) => {
    onChangeSheetData?.((prev) => ({
      ...prev,
      monitors: { ...(prev.monitors || {}), [field]: val },
    }));
  };

  const inputLightStyle: React.CSSProperties = {
    background: '#ffffff',
    border: '1px solid rgba(166, 28, 92, 0.35)',
    borderRadius: '4px',
    padding: '3px 6px',
    color: INK,
    fontSize: '0.8rem',
    width: '100%',
  };

  // =========================================================================
  // VARIANT 1 : CONTACT SHADOWRUN 6e
  // =========================================================================
  if (variant === 'contact') {
    const loyalty = readFirstValue([identity], ['loyalty', 'loyaute'], '3');
    const connection = readFirstValue([identity], ['connection', 'network', 'reseau'], '3');
    const affiliation = readFirstValue([identity], ['affiliation', 'zone', 'location'], 'Seattle / Ombres');
    const services = readFirstValue([identity], ['services', 'specialty'], 'Renseignements, matériel & introductions');
    const metatype = readFirstValue([identity], ['metatype'], 'Humain');
    const meetingPlaces = readFirstValue([identity], ['meeting_places', 'lieux_rencontre'], '');
    const similarContacts = readFirstValue([identity], ['similar_contacts', 'contacts_similaires'], '');
    const knowledgeSkills = Array.isArray(sheetData.knowledge_skills)
      ? formatListItems(sheetData.knowledge_skills)
      : readFirstValue([identity, sheetData], ['knowledge_skills', 'connaissances'], '');
    const contactSkills = formatListItems(sheetData.skills) || statblock.skills || '';
    const contactWeapons = formatListItems(categorized.weapons);
    const contactGear = formatListItems(categorized.equipmentGear);
    const hasContactStats = SR6_ATTR_DEFS.some((a) => {
      const v = getAttr(a.keys, '');
      return v !== '' && v !== '—' && v !== '0';
    });
    const contactAttrCells = [
      ...SR6_ATTR_DEFS.map((a) => ({ code: a.code, key: a.keys[0], val: getAttr(a.keys, '—') })),
      { code: 'ESS', key: 'essence', val: essenceVal, isEssence: true },
    ];

    return (
      <div
        style={{
          background: PAPER_BG,
          color: INK,
          borderRadius: '8px',
          border: `1.5px solid ${MAGENTA}`,
          padding: '16px 18px',
          fontFamily: 'var(--font-ui)',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
          boxShadow: '0 4px 16px rgba(0, 0, 0, 0.35)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: '180px' }}>
            {isEditing && onChangeName ? (
              <input
                type="text"
                value={name}
                onChange={(e) => onChangeName(e.target.value)}
                style={{ ...inputLightStyle, fontSize: '1.15rem', fontWeight: 800, color: MAGENTA, textTransform: 'uppercase' }}
              />
            ) : (
              <div style={{ fontSize: '1.2rem', fontWeight: 800, color: MAGENTA, textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                {name}
              </div>
            )}
            <div style={{ fontSize: '0.8rem', fontWeight: 600, color: INK_MUTED, marginTop: '2px' }}>
              {archetype || 'Contact'} • {metatype}
            </div>
          </div>

          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <div
              style={{
                background: MAGENTA,
                color: '#ffffff',
                padding: '5px 11px',
                borderRadius: '6px',
                textAlign: 'center',
              }}
            >
              <div style={{ fontSize: '0.62rem', textTransform: 'uppercase', opacity: 0.9 }}>Loyauté</div>
              {isEditing && onChangeSheetData ? (
                <input
                  type="number"
                  min={1}
                  max={6}
                  value={loyalty}
                  onChange={(e) => updateIdentity('loyalty', Number(e.target.value) || 1)}
                  style={{ width: '42px', textAlign: 'center', fontWeight: 800, borderRadius: '4px', border: 'none', color: INK }}
                />
              ) : (
                <div style={{ fontSize: '0.95rem', fontWeight: 800, fontFamily: 'var(--font-mono)' }}>{loyalty}</div>
              )}
            </div>
            <div
              style={{
                background: BAND_BG,
                border: `1px solid ${MAGENTA}`,
                color: INK,
                padding: '5px 11px',
                borderRadius: '6px',
                textAlign: 'center',
              }}
            >
              <div style={{ fontSize: '0.62rem', textTransform: 'uppercase', color: MAGENTA, fontWeight: 700 }}>Réseau</div>
              {isEditing && onChangeSheetData ? (
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={connection}
                  onChange={(e) => updateIdentity('connection', Number(e.target.value) || 1)}
                  style={{ width: '42px', textAlign: 'center', fontWeight: 800, borderRadius: '4px', border: '1px solid #999', color: INK }}
                />
              ) : (
                <div style={{ fontSize: '0.95rem', fontWeight: 800, fontFamily: 'var(--font-mono)' }}>{connection}</div>
              )}
            </div>
          </div>
        </div>

        <div style={HATCH_STYLE} />

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '8px', background: BAND_BG, padding: '8px 12px', borderRadius: '6px', fontSize: '0.82rem' }}>
          <div>
            <strong style={{ color: MAGENTA }}>Métatype : </strong>
            {isEditing && onChangeSheetData ? (
              <input type="text" value={metatype} onChange={(e) => updateIdentity('metatype', e.target.value)} style={inputLightStyle} />
            ) : (
              <span>{metatype}</span>
            )}
          </div>
          <div>
            <strong style={{ color: MAGENTA }}>Affiliation / Secteur : </strong>
            {isEditing && onChangeSheetData ? (
              <input type="text" value={affiliation} onChange={(e) => updateIdentity('affiliation', e.target.value)} style={inputLightStyle} />
            ) : (
              <span>{affiliation}</span>
            )}
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <strong style={{ color: MAGENTA }}>Services &amp; Spécialités : </strong>
            {isEditing && onChangeSheetData ? (
              <input type="text" value={services} onChange={(e) => updateIdentity('services', e.target.value)} style={inputLightStyle} />
            ) : (
              <span>{services}</span>
            )}
          </div>
          {(meetingPlaces || isEditing) && (
            <div>
              <strong style={{ color: MAGENTA }}>Lieux de rencontre : </strong>
              {isEditing && onChangeSheetData ? (
                <input type="text" value={meetingPlaces} onChange={(e) => updateIdentity('meeting_places', e.target.value)} style={inputLightStyle} />
              ) : (
                <span>{meetingPlaces}</span>
              )}
            </div>
          )}
          {(similarContacts || isEditing) && (
            <div>
              <strong style={{ color: MAGENTA }}>Contacts similaires : </strong>
              {isEditing && onChangeSheetData ? (
                <input type="text" value={similarContacts} onChange={(e) => updateIdentity('similar_contacts', e.target.value)} style={inputLightStyle} />
              ) : (
                <span>{similarContacts}</span>
              )}
            </div>
          )}
        </div>

        {(hasContactStats || isEditing) && (
          <div
            style={{
              background: BAND_BG,
              borderRadius: '4px',
              padding: '7px 6px',
              display: 'grid',
              gridTemplateColumns: 'repeat(9, minmax(0, 1fr))',
              gap: '4px',
              textAlign: 'center',
            }}
          >
            {contactAttrCells.map((c) => (
              <div key={c.code} style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                <div style={{ fontSize: '0.68rem', fontWeight: 800, color: MAGENTA }}>{c.code}</div>
                {isEditing && onChangeSheetData ? (
                  <input
                    type="text"
                    value={c.val === '—' ? '' : c.val}
                    onChange={(e) => {
                      if ('isEssence' in c && c.isEssence) updateIdentity('essence', e.target.value);
                      else updateAttribute(c.key, e.target.value);
                    }}
                    style={{ ...inputLightStyle, textAlign: 'center', padding: '2px', fontSize: '0.74rem', fontWeight: 700 }}
                  />
                ) : (
                  <div style={{ fontSize: '0.82rem', fontWeight: 700, color: INK, fontFamily: 'var(--font-mono)' }}>
                    {c.val}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {(contactSkills || knowledgeSkills || contactWeapons || contactGear || isEditing) && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.8rem', lineHeight: 1.45, color: INK }}>
            {contactSkills && (
              <div>
                <strong style={{ color: MAGENTA }}>Compétences : </strong>
                <span>{contactSkills}</span>
              </div>
            )}
            {(knowledgeSkills || isEditing) && (
              <div>
                <strong style={{ color: MAGENTA }}>Connaissances : </strong>
                {isEditing && onChangeSheetData ? (
                  <input type="text" value={knowledgeSkills} onChange={(e) => updateIdentity('knowledge_skills', e.target.value)} style={inputLightStyle} />
                ) : (
                  <span>{knowledgeSkills}</span>
                )}
              </div>
            )}
            {contactWeapons && (
              <div>
                <strong style={{ color: MAGENTA }}>Armes : </strong>
                <span>{contactWeapons}</span>
              </div>
            )}
            {contactGear && (
              <div>
                <strong style={{ color: MAGENTA }}>Équipement : </strong>
                <span>{contactGear}</span>
              </div>
            )}
          </div>
        )}

        {(descriptionText || backgroundText) && (
          <div style={{ fontSize: '0.82rem', lineHeight: 1.48, color: INK, borderTop: '1px solid rgba(24,22,26,0.12)', paddingTop: '8px' }}>
            {descriptionText && (
              <p style={{ margin: '0 0 6px 0', whiteSpace: 'pre-wrap' }}>
                <strong>Profil : </strong>
                {descriptionText}
              </p>
            )}
            {backgroundText && (
              <p style={{ margin: 0, color: INK_MUTED, whiteSpace: 'pre-wrap' }}>
                <strong>Accroches &amp; Notes : </strong>
                {backgroundText}
              </p>
            )}
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // VARIANT 2 & 3 : PNJ / CRÉATURE / ESPRIT SR6 (Style livre p. 83 & p. 225)
  // =========================================================================
  if (variant === 'npc' || variant === 'creature') {
    const isCreature = variant === 'creature';
    const weaponsSummary = formatListItems(categorized.weapons) || formatListItems(statblock.actions);
    const skillsSummary = formatListItems(sheetData.skills) || statblock.skills || '';
    const traitsSummary = formatListItems(sheetData.qualities) || formatListItems(statblock.traits);
    const augSummary = formatListItems(categorized.augmentations);
    const equipSummary = formatListItems(categorized.equipmentGear);
    const magicSummary = formatListItems(categorized.magicMatrix);
    const vehiclesSummary = formatListItems(categorized.vehiclesDrones);
    const metatypeLabel = readFirstValue([identity], ['metatype'], '');
    const profRaw = readFirstValue([identity], ['professionalism', 'professionnalisme'], '');
    const weaknessesText = readFirstValue([identity, sheetData], ['weaknesses', 'faiblesses'], '');

    const attrCells: Array<{
      code: string;
      key: string;
      val: string;
      isSpecial?: boolean;
      isEssence?: boolean;
    }> = [
      ...SR6_ATTR_DEFS.map((a) => ({ code: a.code, key: a.keys[0], val: getAttr(a.keys, '3') })),
      { code: 'ATO', key: 'Chance', val: atoVal, isSpecial: true },
      { code: 'MAG', key: 'Magie', val: magVal, isSpecial: true },
      { code: 'ESS', key: 'essence', val: essenceVal, isEssence: true },
    ];

    return (
      <div
        style={{
          background: PAPER_BG,
          color: INK,
          borderRadius: '8px',
          border: `1.5px solid rgba(166, 28, 92, 0.45)`,
          padding: '16px 18px',
          fontFamily: 'var(--font-ui)',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
          boxShadow: '0 4px 16px rgba(0, 0, 0, 0.35)',
        }}
      >
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '10px', flexWrap: 'wrap' }}>
            {isEditing && onChangeName ? (
              <input
                type="text"
                value={name}
                onChange={(e) => onChangeName(e.target.value)}
                style={{ ...inputLightStyle, fontSize: '1.1rem', fontWeight: 800, color: MAGENTA, textTransform: 'uppercase', maxWidth: '340px' }}
              />
            ) : (
              <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: MAGENTA, textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                {name}
              </h3>
            )}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.78rem', fontWeight: 700, color: MAGENTA_DARK, textTransform: 'uppercase' }}>
                {isCreature
                  ? [metatypeLabel && `Type : ${metatypeLabel}`, archetype || 'Créature / Esprit SR6'].filter(Boolean).join(' • ')
                  : [metatypeLabel && `Métatype : ${metatypeLabel}`, archetype].filter(Boolean).join(' • ') || 'PNJ / Figurant SR6'}
              </span>
              {profRaw && profRaw !== '—' && (
                <span
                  style={{
                    background: MAGENTA,
                    color: '#ffffff',
                    padding: '2px 8px',
                    borderRadius: '999px',
                    fontSize: '0.7rem',
                    fontWeight: 800,
                    fontFamily: 'var(--font-mono)',
                  }}
                >
                  Prof. {profRaw}
                </span>
              )}
            </div>
          </div>
          <div style={{ marginTop: '6px', ...HATCH_STYLE }} />
        </div>

        {/* Bande d'attributs SR6 (11 colonnes sur fond #e5e1dc) */}
        <div
          style={{
            background: BAND_BG,
            borderRadius: '4px',
            padding: '8px 6px',
            display: 'grid',
            gridTemplateColumns: 'repeat(11, minmax(0, 1fr))',
            gap: '4px',
            textAlign: 'center',
          }}
        >
          {attrCells.map((c) => (
            <div key={c.code} style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
              <div style={{ fontSize: '0.7rem', fontWeight: 800, color: MAGENTA, letterSpacing: '0.02em' }}>
                {c.code}
              </div>
              {isEditing && onChangeSheetData ? (
                <input
                  type="text"
                  value={c.val === '—' ? '' : c.val}
                  onChange={(e) => {
                    if (c.isEssence) updateIdentity('essence', e.target.value);
                    else if (c.isSpecial) {
                      onChangeSheetData((prev) => ({
                        ...prev,
                        special_attributes: { ...(prev.special_attributes || {}), [c.key]: e.target.value },
                      }));
                    } else {
                      updateAttribute(c.key, e.target.value);
                    }
                  }}
                  style={{ ...inputLightStyle, textAlign: 'center', padding: '2px', fontSize: '0.76rem', fontWeight: 700 }}
                />
              ) : (
                <div style={{ fontSize: '0.84rem', fontWeight: 700, color: INK, fontFamily: 'var(--font-mono)' }}>
                  {c.val}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Bande secondaire SR6 : SD | I/DI | PA | ME | DÉPLACEMENT */}
        <div
          style={{
            background: BAND_BG,
            borderRadius: '4px',
            borderTop: '1px solid rgba(24,22,26,0.1)',
            padding: '7px 10px',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(105px, 1fr))',
            gap: '8px',
            textAlign: 'center',
          }}
        >
          {[
            { label: 'SD', value: sdText, onEdit: (v: string) => updateIdentity('defense_rating', v) },
            { label: 'I/DI', value: initText, onEdit: (v: string) => updateIdentity('initiative', v) },
            { label: 'PA', value: paText, onEdit: (v: string) => updateIdentity('actions', v) },
            { label: 'ME', value: meText, onEdit: (v: string) => updateIdentity('condition_monitor', v) },
            { label: 'DÉPLACEMENT', value: moveText, onEdit: (v: string) => updateIdentity('movement', v) },
          ].map((col) => (
            <div key={col.label} style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
              <div style={{ fontSize: '0.68rem', fontWeight: 800, color: MAGENTA }}>{col.label}</div>
              {isEditing && onChangeSheetData ? (
                <input
                  type="text"
                  value={col.value}
                  onChange={(e) => col.onEdit(e.target.value)}
                  style={{ ...inputLightStyle, textAlign: 'center', fontSize: '0.75rem' }}
                />
              ) : (
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: INK }}>{col.value}</div>
              )}
            </div>
          ))}
        </div>

        {/* Lignes textuelles officielles SR6 */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '0.81rem', lineHeight: 1.45, color: INK }}>
          {weaponsSummary && (
            <div>
              <strong>Attaque / Armes : </strong>
              <span>{weaponsSummary}</span>
            </div>
          )}
          {skillsSummary && (
            <div>
              <strong>Compétences actives : </strong>
              <span>{skillsSummary}</span>
            </div>
          )}
          {isCreature && (magicSummary || traitsSummary || weaknessesText) && (
            <div
              style={{
                background: 'rgba(166, 28, 92, 0.08)',
                border: `1px solid rgba(166, 28, 92, 0.32)`,
                borderRadius: '6px',
                padding: '7px 10px',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
              }}
            >
              <div style={{ fontSize: '0.72rem', fontWeight: 800, color: MAGENTA, textTransform: 'uppercase' }}>
                Pouvoirs &amp; Faiblesses
              </div>
              {magicSummary && (
                <div>
                  <strong>Pouvoirs : </strong>
                  <span>{magicSummary}</span>
                </div>
              )}
              {traitsSummary && (
                <div>
                  <strong>Traits spéciaux : </strong>
                  <span>{traitsSummary}</span>
                </div>
              )}
              {weaknessesText && weaknessesText !== '—' && (
                <div>
                  <strong>Faiblesses : </strong>
                  <span>{weaknessesText}</span>
                </div>
              )}
            </div>
          )}
          {!isCreature && traitsSummary && (
            <div>
              <strong>Traits / Pouvoirs : </strong>
              <span>{traitsSummary}</span>
            </div>
          )}
          {!isCreature && magicSummary && (
            <div>
              <strong>Magie / Matrice / Pouvoirs : </strong>
              <span>{magicSummary}</span>
            </div>
          )}
          {augSummary && (
            <div>
              <strong>Augmentations : </strong>
              <span>{augSummary}</span>
            </div>
          )}
          {equipSummary && (
            <div>
              <strong>Matériel &amp; Équipement : </strong>
              <span>{equipSummary}</span>
            </div>
          )}
          {vehiclesSummary && (
            <div>
              <strong>Véhicules &amp; Drones : </strong>
              <span>{vehiclesSummary}</span>
            </div>
          )}
          {isEditing && onChangeArchetype && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
              <strong style={{ minWidth: '90px' }}>Archétype :</strong>
              <input
                type="text"
                value={archetype || ''}
                onChange={(e) => onChangeArchetype(e.target.value)}
                style={inputLightStyle}
              />
            </div>
          )}
        </div>

        {(descriptionText || backgroundText) && (
          <div style={{ borderTop: `1px solid rgba(166, 28, 92, 0.25)`, paddingTop: '8px', fontSize: '0.8rem', lineHeight: 1.48 }}>
            {descriptionText && (
              <p style={{ margin: '0 0 6px 0', whiteSpace: 'pre-wrap' }}>
                <strong style={{ color: MAGENTA }}>Description : </strong>
                {descriptionText}
              </p>
            )}
            {backgroundText && (
              <p style={{ margin: 0, color: INK_MUTED, whiteSpace: 'pre-wrap' }}>
                <strong style={{ color: MAGENTA }}>Notes &amp; Historique : </strong>
                {backgroundText}
              </p>
            )}
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // VARIANT 3 : FEUILLE DE PERSONNAGE JOUEUR SR6 (Style officiel p. 321)
  // =========================================================================
  const skillsArr = Array.isArray(sheetData.skills) ? sheetData.skills : [];
  const weaponsArr = categorized.weapons;
  const qualitiesArr = Array.isArray(sheetData.qualities) ? sheetData.qualities : [];
  const contactsArr = Array.isArray(sheetData.contacts_gear) ? sheetData.contacts_gear : [];
  const augArr = categorized.augmentations;
  const magicArr = categorized.magicMatrix;
  const gearArr = categorized.equipmentGear;
  const vehiclesArr = categorized.vehiclesDrones;

  const atoCount = Math.max(1, Math.min(8, parseInt(atoVal, 10) || 2));

  return (
    <div
      style={{
        background: PAPER_BG,
        color: INK,
        borderRadius: '10px',
        border: `1.5px solid ${MAGENTA}`,
        padding: '16px 18px',
        fontFamily: 'var(--font-ui)',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
        boxShadow: '0 6px 20px rgba(0, 0, 0, 0.35)',
      }}
    >
      {/* En-tête SHADOWRUN p. 321 */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', borderBottom: `2px solid ${MAGENTA}`, paddingBottom: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <div
            style={{
              background: INK,
              color: '#ffffff',
              padding: '4px 12px',
              borderRadius: '4px',
              fontFamily: 'var(--font-display)',
              fontWeight: 800,
              fontSize: '1.05rem',
              letterSpacing: '0.1em',
              borderLeft: `4px solid ${MAGENTA}`,
            }}
          >
            SHADOWRUN
          </div>
          <div>
            {isEditing && onChangeName ? (
              <input
                type="text"
                value={name}
                onChange={(e) => onChangeName(e.target.value)}
                style={{ ...inputLightStyle, fontSize: '1rem', fontWeight: 800, color: MAGENTA }}
              />
            ) : (
              <div style={{ fontSize: '1.05rem', fontWeight: 800, color: INK }}>{name}</div>
            )}
            <div style={{ fontSize: '0.76rem', color: INK_MUTED, fontWeight: 600 }}>
              {archetype || 'Shadowrunner'} • {readFirstValue([identity], ['metatype'], 'Humain')}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', fontFamily: 'var(--font-mono)', fontSize: '0.78rem' }}>
          <span style={{ background: BAND_BG, padding: '4px 8px', borderRadius: '5px', fontWeight: 700 }}>
            Karma : {readFirstValue([identity], ['karma'], '0')}
          </span>
          <span style={{ background: BAND_BG, padding: '4px 8px', borderRadius: '5px', fontWeight: 700 }}>
            {formatNuyen(readFirstValue([identity], ['nuyen'], '0'))}
          </span>
        </div>
      </div>

      {/* Grille 2 colonnes p. 321 */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: '12px', alignItems: 'start' }}>
        {/* Colonne Gauche */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <SrSectionPanel title="Données personnelles">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '6px 12px', fontSize: '0.78rem' }}>
              {[
                { label: 'Métatype', val: readFirstValue([identity], ['metatype'], 'Humain') },
                { label: 'Archétype', val: archetype || '—' },
                { label: 'Réputation', val: readFirstValue([identity], ['reputation'], '0') },
                { label: 'Pression', val: readFirstValue([identity], ['heat', 'pression'], '0') },
              ].map((row) => (
                <div key={row.label} style={{ borderBottom: '1px solid rgba(0,0,0,0.08)', paddingBottom: '3px', display: 'flex', justifyContent: 'space-between', gap: '6px' }}>
                  <span style={{ color: INK_MUTED, fontWeight: 600 }}>{row.label}</span>
                  <strong style={{ color: INK }}>{row.val}</strong>
                </div>
              ))}
            </div>
          </SrSectionPanel>

          <SrSectionPanel title="Attributs">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '5px 14px', fontSize: '0.78rem' }}>
              {SR6_ATTR_DEFS.map((a) => (
                <div key={a.code} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(0,0,0,0.07)', paddingBottom: '2px' }}>
                  <span style={{ fontWeight: 700, color: MAGENTA_DARK }}>{a.label}</span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 800, color: INK }}>{getAttr(a.keys, '3')}</span>
                </div>
              ))}
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid rgba(0,0,0,0.07)', paddingBottom: '2px' }}>
                <span style={{ fontWeight: 700, color: MAGENTA_DARK }}>Essence</span>
                <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 800 }}>{essenceVal}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid rgba(0,0,0,0.07)', paddingBottom: '2px' }}>
                <span style={{ fontWeight: 700, color: MAGENTA_DARK }}>Magie / Rés.</span>
                <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 800 }}>{magVal}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid rgba(0,0,0,0.07)', paddingBottom: '2px' }}>
                <span style={{ fontWeight: 700, color: MAGENTA_DARK }}>Atout</span>
                <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 800 }}>{atoVal}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid rgba(0,0,0,0.07)', paddingBottom: '2px' }}>
                <span style={{ fontWeight: 700, color: MAGENTA_DARK }}>Initiative</span>
                <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700 }}>{initText}</span>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '4px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.73rem', fontWeight: 700, color: MAGENTA }}>Points d'Atout :</span>
              {Array.from({ length: atoCount }).map((_, idx) => (
                <span
                  key={idx}
                  aria-hidden="true"
                  style={{
                    width: '15px',
                    height: '15px',
                    display: 'inline-block',
                    background: 'rgba(166, 28, 92, 0.14)',
                    border: `1.5px solid ${MAGENTA}`,
                    clipPath: 'polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%)',
                  }}
                />
              ))}
            </div>
          </SrSectionPanel>

          <SrSectionPanel title="Compétences">
            {skillsArr.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', fontSize: '0.77rem' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 48px 1fr', fontSize: '0.68rem', fontWeight: 800, color: MAGENTA_DARK, borderBottom: '1px solid rgba(0,0,0,0.12)', paddingBottom: '2px' }}>
                  <span>Compétence</span>
                  <span style={{ textAlign: 'center' }}>Rang</span>
                  <span>Spécialisation</span>
                </div>
                {skillsArr.map((sk: any, idx: number) => (
                  <div key={idx} style={{ display: 'grid', gridTemplateColumns: '1fr 48px 1fr', borderBottom: '1px solid rgba(0,0,0,0.06)', padding: '2px 0' }}>
                    <span style={{ fontWeight: 600 }}>{sk.name || '—'}</span>
                    <span style={{ textAlign: 'center', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>{sk.rank ?? sk.rating ?? '—'}</span>
                    <span style={{ color: INK_MUTED }}>{sk.specialization || ''}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ fontSize: '0.76rem', color: INK_MUTED, fontStyle: 'italic' }}>
                Aucune compétence renseignée (modifiable dans « Fiche complète »).
              </div>
            )}
          </SrSectionPanel>

          <SrSectionPanel title="Matériel, IDs & Styles de vie">
            <div style={{ fontSize: '0.77rem', display: 'flex', flexDirection: 'column', gap: '5px' }}>
              <div>
                <strong>Nuyens : </strong>
                <span style={{ fontFamily: 'var(--font-mono)' }}>{formatNuyen(readFirstValue([identity], ['nuyen'], '0'))}</span>
                {' • '}
                <strong>Style de vie : </strong>
                <span>{readFirstValue([identity], ['lifestyle'], 'Intermédiaire')}</span>
              </div>
              {gearArr.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', marginTop: '2px' }}>
                  {gearArr.map((g: any, idx: number) => {
                    const label = typeof g === 'string' ? g : g.name || 'Équipement';
                    const details =
                      typeof g === 'object'
                        ? [
                            g.category && !/^équipement$/i.test(g.category) ? g.category : '',
                            g.essence_cost && g.essence_cost !== '0' && g.essence_cost !== '—' ? `Ind. ${g.essence_cost}` : '',
                            g.notes && g.notes !== '—' ? g.notes : '',
                          ]
                            .filter(Boolean)
                            .join(' • ')
                        : '';
                    return (
                      <div key={idx} style={{ borderBottom: '1px solid rgba(0,0,0,0.06)', paddingBottom: '2px' }}>
                        <strong>{label}</strong>
                        {details ? <span style={{ color: INK_MUTED }}> — {details}</span> : null}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div style={{ fontSize: '0.75rem', color: INK_MUTED, fontStyle: 'italic' }}>
                  Aucun équipement listé.
                </div>
              )}
            </div>
          </SrSectionPanel>

          <SrSectionPanel title="Augmentations (Cyberware / Bioware)">
            {augArr.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', fontSize: '0.77rem' }}>
                {augArr.map((a: any, idx: number) => (
                  <div key={idx} style={{ borderBottom: '1px solid rgba(0,0,0,0.06)', paddingBottom: '2px', display: 'flex', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                    <span>
                      <strong>{typeof a === 'string' ? a : a.name || 'Implant'}</strong>
                      {a?.notes && a.notes !== '—' ? <span style={{ color: INK_MUTED }}> — {a.notes}</span> : null}
                    </span>
                    <span style={{ fontFamily: 'var(--font-mono)', color: MAGENTA_DARK, fontSize: '0.72rem' }}>
                      {[a?.grade, a?.essence_cost && a.essence_cost !== '—' ? `Ess./Ind. ${a.essence_cost}` : ''].filter(Boolean).join(' • ')}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ fontSize: '0.75rem', color: INK_MUTED, fontStyle: 'italic' }}>
                Aucune augmentation installée.
              </div>
            )}
          </SrSectionPanel>
        </div>

        {/* Colonne Droite */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <SrSectionPanel title="Infos de combat clefs">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '6px', background: BAND_BG, padding: '6px 8px', borderRadius: '6px', textAlign: 'center', fontSize: '0.76rem' }}>
              <div>
                <div style={{ fontSize: '0.65rem', fontWeight: 800, color: MAGENTA }}>SD</div>
                <strong style={{ fontFamily: 'var(--font-mono)' }}>{sdText}</strong>
              </div>
              <div>
                <div style={{ fontSize: '0.65rem', fontWeight: 800, color: MAGENTA }}>IA Base</div>
                <strong style={{ fontFamily: 'var(--font-mono)' }}>{readFirstValue([identity], ['attack_rating'], '—')}</strong>
              </div>
              <div>
                <div style={{ fontSize: '0.65rem', fontWeight: 800, color: MAGENTA }}>Dépl.</div>
                <strong style={{ fontFamily: 'var(--font-mono)' }}>{moveText}</strong>
              </div>
            </div>
            {weaponsArr.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.77rem', marginTop: '2px' }}>
                {weaponsArr.map((w: any, idx: number) => {
                  const dv = typeof w === 'object' ? cleanMetricToken(w.dv) : '';
                  const ar = typeof w === 'object' ? cleanMetricToken(w.ar) : '';
                  const modeAmmo = typeof w === 'object' ? cleanMetricToken(w.mode_ammo) : '';
                  const notes = typeof w === 'object' && w.notes && w.notes !== '—' ? w.notes : '';
                  return (
                    <div key={idx} style={{ borderBottom: '1px solid rgba(0,0,0,0.08)', paddingBottom: '3px', display: 'flex', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 700 }}>{typeof w === 'string' ? w : w.name || 'Arme'}</span>
                      <span style={{ fontFamily: 'var(--font-mono)', color: INK_MUTED }}>
                        {typeof w === 'object' ? [dv && `VD ${dv}`, ar && `IA ${ar}`, modeAmmo, notes].filter(Boolean).join(' • ') : ''}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div style={{ fontSize: '0.76rem', color: INK_MUTED, fontStyle: 'italic' }}>
                Aucune arme renseignée.
              </div>
            )}
          </SrSectionPanel>

          <SrSectionPanel title="Magie / Matrice (Sorts, Pouvoirs & Programmes)">
            {magicArr.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', fontSize: '0.77rem' }}>
                {magicArr.map((m: any, idx: number) => (
                  <div key={idx} style={{ borderBottom: '1px solid rgba(0,0,0,0.06)', paddingBottom: '2px' }}>
                    <strong>{typeof m === 'string' ? m : m.name || 'Élément'}</strong>
                    {typeof m === 'object' && (m.category || m.drain || (m.notes && m.notes !== '—')) && (
                      <span style={{ color: INK_MUTED }}>
                        {' — '}
                        {[m.category, m.drain && `Drain ${m.drain}`, m.notes && m.notes !== '—' ? m.notes : ''].filter(Boolean).join(' • ')}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ fontSize: '0.75rem', color: INK_MUTED, fontStyle: 'italic' }}>
                Aucun sort, pouvoir d&apos;adepte ou programme matriciel.
              </div>
            )}
          </SrSectionPanel>

          <SrSectionPanel title="Véhicules & Drones">
            {vehiclesArr.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', fontSize: '0.77rem' }}>
                {vehiclesArr.map((v: any, idx: number) => (
                  <div key={idx} style={{ borderBottom: '1px solid rgba(0,0,0,0.06)', paddingBottom: '2px' }}>
                    <strong>{typeof v === 'string' ? v : v.name || 'Véhicule / Drone'}</strong>
                    {typeof v === 'object' && (v.notes && v.notes !== '—') ? (
                      <span style={{ color: INK_MUTED }}> — {v.notes}</span>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ fontSize: '0.75rem', color: INK_MUTED, fontStyle: 'italic' }}>
                Aucun véhicule ou drone enregistré.
              </div>
            )}
          </SrSectionPanel>

          <SrSectionPanel title="Moniteurs d'état">
            <div style={{ display: 'flex', justifyContent: 'space-around', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap', padding: '4px 0' }}>
              <SrConditionMonitorGrid
                title="Moniteur physique"
                boxCount={physMax}
                checkedCount={physDmg}
                formulaHint={`8 + (CON ${conNum} ÷ 2, arr. sup.) = ${physMax} cases`}
                onChangeChecked={onChangeSheetData ? (n) => updateMonitor('physical_dmg', n) : undefined}
              />
              <SrConditionMonitorGrid
                title="Moniteur étourdissant"
                boxCount={stunMax}
                checkedCount={stunDmg}
                formulaHint={`8 + (VOL ${volNum} ÷ 2, arr. sup.) = ${stunMax} cases`}
                onChangeChecked={onChangeSheetData ? (n) => updateMonitor('stun_dmg', n) : undefined}
              />
            </div>
            <div style={{ fontSize: '0.66rem', color: INK_MUTED, textAlign: 'center' }}>
              Chaque tranche de 3 cases cochées inflige un malus cumulatif de -1 dé aux tests.
            </div>
          </SrSectionPanel>

          <SrSectionPanel title="Traits">
            {qualitiesArr.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', fontSize: '0.77rem' }}>
                {qualitiesArr.map((q: any, idx: number) => (
                  <div key={idx} style={{ borderBottom: '1px solid rgba(0,0,0,0.07)', paddingBottom: '2px', display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                    <span>
                      <strong>{q.name || 'Trait'}</strong>
                      {q.notes ? ` — ${q.notes}` : ''}
                    </span>
                    <span style={{ color: INK_MUTED, fontFamily: 'var(--font-mono)', whiteSpace: 'nowrap' }}>
                      {q.kind || ''} {q.karma_cost ? `(${q.karma_cost} K)` : ''}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ fontSize: '0.76rem', color: INK_MUTED, fontStyle: 'italic' }}>
                Aucun trait renseigné.
              </div>
            )}
          </SrSectionPanel>

          <SrSectionPanel title="Contacts">
            {contactsArr.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', fontSize: '0.77rem' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 90px 1fr', fontSize: '0.68rem', fontWeight: 800, color: MAGENTA_DARK, borderBottom: '1px solid rgba(0,0,0,0.12)', paddingBottom: '2px' }}>
                  <span>Nom</span>
                  <span style={{ textAlign: 'center' }}>Loyauté / Rés.</span>
                  <span>Notes</span>
                </div>
                {contactsArr.map((c: any, idx: number) => (
                  <div key={idx} style={{ display: 'grid', gridTemplateColumns: '1fr 90px 1fr', borderBottom: '1px solid rgba(0,0,0,0.06)', padding: '2px 0' }}>
                    <span style={{ fontWeight: 600 }}>{c.name || '—'}</span>
                    <span style={{ textAlign: 'center', fontFamily: 'var(--font-mono)' }}>{c.rating || '—'}</span>
                    <span style={{ color: INK_MUTED }}>{c.notes || ''}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ fontSize: '0.76rem', color: INK_MUTED, fontStyle: 'italic' }}>
                Aucun contact enregistré.
              </div>
            )}
          </SrSectionPanel>
        </div>
      </div>

      {(descriptionText || backgroundText) && (
        <div style={{ borderTop: `1px solid rgba(166, 28, 92, 0.25)`, paddingTop: '8px', fontSize: '0.8rem', lineHeight: 1.48 }}>
          {descriptionText && (
            <p style={{ margin: '0 0 6px 0', whiteSpace: 'pre-wrap' }}>
              <strong style={{ color: MAGENTA }}>Description : </strong>
              {descriptionText}
            </p>
          )}
          {backgroundText && (
            <p style={{ margin: 0, color: INK_MUTED, whiteSpace: 'pre-wrap' }}>
              <strong style={{ color: MAGENTA }}>Historique : </strong>
              {backgroundText}
            </p>
          )}
        </div>
      )}
    </div>
  );
};

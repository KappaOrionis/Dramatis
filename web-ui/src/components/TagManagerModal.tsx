import React from 'react';
import { RefreshCw, Tag, X } from 'lucide-react';
import {
  type TagDefinition,
  TAG_COLOR_STYLES,
  type UiLocale,
  getTagLabel,
  getTagStyle,
  toEnglishSnakeCase,
  t,
} from '../i18n';

export interface TagManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  uiLocale: UiLocale;
  sourceTagDefinitions: TagDefinition[];
  newTagLabel: string;
  setNewTagLabel: (v: string) => void;
  newTagId: string;
  setNewTagId: (v: string) => void;
  newTagColor: string;
  setNewTagColor: (v: string) => void;
  newTagGmOnly: boolean;
  setNewTagGmOnly: (v: boolean) => void;
  newTagWorkflows: string[];
  setNewTagWorkflows: React.Dispatch<React.SetStateAction<string[]>>;
  tagManagerError: string | null;
  onSaveCustomTag: (e: React.FormEvent) => void;
  onDeleteCustomTag: (tagId: string) => void;
  onReinferSourceTags: () => void;
  isReinferringTags: boolean;
  reinferFeedback: string | null;
}

export const TagManagerModal: React.FC<TagManagerModalProps> = ({
  isOpen,
  onClose,
  uiLocale,
  sourceTagDefinitions,
  newTagLabel,
  setNewTagLabel,
  newTagId,
  setNewTagId,
  newTagColor,
  setNewTagColor,
  newTagGmOnly,
  setNewTagGmOnly,
  newTagWorkflows,
  setNewTagWorkflows,
  tagManagerError,
  onSaveCustomTag,
  onDeleteCustomTag,
  onReinferSourceTags,
  isReinferringTags,
  reinferFeedback,
}) => {
  if (!isOpen) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(5, 7, 11, 0.82)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 85,
        padding: '16px',
      }}
    >
      <div
        style={{
          width: 'min(760px, 95vw)',
          maxHeight: '88vh',
          background: 'var(--surface)',
          border: '1px solid rgba(59, 130, 246, 0.4)',
          borderRadius: '14px',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.85)',
        }}
      >
        <div
          style={{
            padding: '16px 22px',
            borderBottom: '1px solid var(--border-subtle)',
            background: 'var(--surface-container-lowest)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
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
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              onClick={onReinferSourceTags}
              disabled={isReinferringTags}
              title="Recalculer automatiquement les tags FR/EN de toutes les sources (préserve Secret MJ)"
              style={{
                padding: '6px 12px',
                borderRadius: '8px',
                background: 'rgba(212, 175, 55, 0.14)',
                border: '1px solid rgba(212, 175, 55, 0.45)',
                color: 'var(--gold)',
                fontSize: '0.76rem',
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                cursor: isReinferringTags ? 'wait' : 'pointer',
                opacity: isReinferringTags ? 0.65 : 1,
              }}
            >
              <RefreshCw size={13} />
              <span>{isReinferringTags ? 'Ré-inférence…' : 'Ré-inférer les tags'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              style={{
                padding: '6px',
                borderRadius: '8px',
                background: 'var(--surface-elevated)',
                border: '1px solid var(--border)',
                color: 'var(--text-muted)',
              }}
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            padding: '18px 22px',
            display: 'flex',
            flexDirection: 'column',
            gap: '18px',
          }}
        >
          {reinferFeedback && (
            <div
              style={{
                padding: '9px 12px',
                borderRadius: '8px',
                background: 'rgba(16, 185, 129, 0.12)',
                border: '1px solid rgba(16, 185, 129, 0.4)',
                color: '#6ee7b7',
                fontSize: '0.8rem',
              }}
            >
              {reinferFeedback}
            </div>
          )}

          {/* Built-in tags */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div
              style={{
                fontSize: '0.72rem',
                fontFamily: 'var(--font-mono)',
                color: 'var(--text-dim)',
                textTransform: 'uppercase',
                fontWeight: 700,
              }}
            >
              {t(uiLocale, 'builtinTagsTitle')}
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
                gap: '8px',
              }}
            >
              {sourceTagDefinitions
                .filter((d) => d.is_builtin)
                .map((def) => {
                  const st = getTagStyle(def);
                  return (
                    <div
                      key={def.id}
                      style={{
                        padding: '9px 12px',
                        borderRadius: '8px',
                        background: 'var(--surface-elevated)',
                        border: `1px solid ${st.border}`,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '6px',
                        }}
                      >
                        <span style={{ fontSize: '0.84rem', fontWeight: 700, color: st.text }}>
                          {getTagLabel(def, def.id, uiLocale)}
                        </span>
                        <code style={{ fontSize: '0.68rem', color: 'var(--text-dim)' }}>
                          {def.id}
                        </code>
                      </div>
                      <div
                        style={{
                          fontSize: '0.7rem',
                          fontFamily: 'var(--font-mono)',
                          color: 'var(--text-dim)',
                          display: 'flex',
                          justifyContent: 'space-between',
                        }}
                      >
                        <span>{def.target_workflows.join(', ')}</span>
                        {def.gm_only && (
                          <span style={{ color: '#fca5a5' }}>{t(uiLocale, 'gmOnlyBadge')}</span>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>

          {/* Custom user tags */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div
              style={{
                fontSize: '0.72rem',
                fontFamily: 'var(--font-mono)',
                color: 'var(--text-dim)',
                textTransform: 'uppercase',
                fontWeight: 700,
              }}
            >
              {t(uiLocale, 'customTagsTitle')}
            </div>
            {sourceTagDefinitions.filter((d) => !d.is_builtin).length === 0 ? (
              <div
                style={{
                  padding: '12px',
                  borderRadius: '8px',
                  background: 'var(--surface-container-lowest)',
                  border: '1px dashed var(--border)',
                  color: 'var(--text-dim)',
                  fontSize: '0.8rem',
                }}
              >
                {t(uiLocale, 'noCustomTags')}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {sourceTagDefinitions
                  .filter((d) => !d.is_builtin)
                  .map((def) => {
                    const st = getTagStyle(def);
                    return (
                      <div
                        key={def.id}
                        style={{
                          padding: '9px 12px',
                          borderRadius: '8px',
                          background: 'var(--surface-elevated)',
                          border: `1px solid ${st.border}`,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '10px',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '10px',
                            flexWrap: 'wrap',
                          }}
                        >
                          <span style={{ fontWeight: 700, color: st.text, fontSize: '0.86rem' }}>
                            {getTagLabel(def, def.id, uiLocale)}
                          </span>
                          <code style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>
                            {def.id}
                          </code>
                          <span
                            style={{
                              fontSize: '0.72rem',
                              fontFamily: 'var(--font-mono)',
                              color: 'var(--text-dim)',
                            }}
                          >
                            [{def.target_workflows.join(', ')}]
                          </span>
                          {def.gm_only && (
                            <span
                              style={{
                                fontSize: '0.68rem',
                                color: '#fca5a5',
                                border: '1px solid rgba(248, 113, 113, 0.4)',
                                borderRadius: '4px',
                                padding: '1px 5px',
                              }}
                            >
                              {t(uiLocale, 'gmOnlyBadge')}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => onDeleteCustomTag(def.id)}
                          style={{
                            padding: '4px 10px',
                            borderRadius: '6px',
                            background: 'rgba(239, 68, 68, 0.14)',
                            border: '1px solid rgba(239, 68, 68, 0.4)',
                            color: '#fca5a5',
                            fontSize: '0.74rem',
                            fontWeight: 600,
                          }}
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
            onSubmit={onSaveCustomTag}
            style={{
              background: 'var(--surface-container-lowest)',
              border: '1px solid var(--border)',
              borderRadius: '10px',
              padding: '14px 16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--gold)' }}>
              {t(uiLocale, 'createTagTitle')}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '0.72rem',
                    color: 'var(--text-dim)',
                    marginBottom: '4px',
                  }}
                >
                  {t(uiLocale, 'tagDisplayLabel')}
                </label>
                <input
                  type="text"
                  placeholder="Ex: Bestiaire, Artefacts, Rumeurs..."
                  value={newTagLabel}
                  onChange={(e) => setNewTagLabel(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '7px 10px',
                    borderRadius: '6px',
                    background: 'var(--canvas)',
                    border: '1px solid var(--border)',
                    fontSize: '0.82rem',
                  }}
                  required
                />
              </div>
              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '0.72rem',
                    color: 'var(--text-dim)',
                    marginBottom: '4px',
                  }}
                >
                  {t(uiLocale, 'tagTechnicalId')}
                </label>
                <input
                  type="text"
                  placeholder={toEnglishSnakeCase(newTagLabel) || 'bestiary_monsters'}
                  value={newTagId}
                  onChange={(e) => setNewTagId(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '7px 10px',
                    borderRadius: '6px',
                    background: 'var(--canvas)',
                    border: '1px solid var(--border)',
                    fontSize: '0.82rem',
                    fontFamily: 'var(--font-mono)',
                    color: 'var(--cobalt-light)',
                  }}
                />
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '0.74rem', color: 'var(--text-dim)' }}>
                  {t(uiLocale, 'tagColor')} :
                </span>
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
                      boxShadow: newTagColor === colorName ? `0 0 0 2px ${st.border}` : 'none',
                    }}
                    title={colorName}
                  />
                ))}
              </div>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '0.78rem',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                }}
              >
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
                {[
                  'WF-01',
                  'WF-02',
                  'WF-03',
                  'WF-04',
                  'WF-05',
                  'WF-06',
                  'WF-07',
                  'WF-08',
                ].map((wf) => {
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
                        background: active
                          ? 'rgba(59, 130, 246, 0.22)'
                          : 'var(--surface-elevated)',
                        border: `1px solid ${active ? 'rgba(59, 130, 246, 0.5)' : 'var(--border)'}`,
                        color: active ? 'var(--cobalt-light)' : 'var(--text-dim)',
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
                onClick={onClose}
                style={{
                  padding: '7px 14px',
                  borderRadius: '6px',
                  background: 'var(--surface-elevated)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-muted)',
                  fontSize: '0.8rem',
                }}
              >
                {t(uiLocale, 'close')}
              </button>
              <button
                type="submit"
                style={{
                  padding: '7px 16px',
                  borderRadius: '6px',
                  background: 'var(--gold)',
                  color: '#0B0C10',
                  fontWeight: 700,
                  fontSize: '0.8rem',
                }}
              >
                {t(uiLocale, 'createTagSubmit')}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};

export default TagManagerModal;

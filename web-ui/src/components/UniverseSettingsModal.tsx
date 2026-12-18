import React from 'react';
import { AlertTriangle, Settings, Shield, X } from 'lucide-react';

export interface UniverseSettingsForm {
  name: string;
  description: string;
  system_id: string;
  privacy_mode: 'strict_local' | 'hybrid';
}

interface UniverseSettingsModalProps {
  isOpen: boolean;
  form: UniverseSettingsForm;
  setForm: React.Dispatch<React.SetStateAction<UniverseSettingsForm>>;
  originalSystemId: string;
  originalPrivacyMode: 'strict_local' | 'hybrid';
  confirmSystemChange: boolean;
  setConfirmSystemChange: (val: boolean) => void;
  isSaving: boolean;
  feedback: { kind: 'ok' | 'err'; text: string } | null;
  personaeCount: number;
  sourcesCount: number;
  getSystemFamily: (sysId: string) => 'shadowrun' | 'dnd_5e' | 'ars_magica' | 'generic';
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

function sysLabel(id: string): string {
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
}

export const UniverseSettingsModal: React.FC<UniverseSettingsModalProps> = ({
  isOpen,
  form,
  setForm,
  originalSystemId,
  originalPrivacyMode,
  confirmSystemChange,
  setConfirmSystemChange,
  isSaving,
  feedback,
  personaeCount,
  sourcesCount,
  getSystemFamily,
  onClose,
  onSubmit,
}) => {
  if (!isOpen) return null;

  const origFam = getSystemFamily(originalSystemId);
  const nextFam = getSystemFamily(form.system_id);
  const isMajorSystemChange = origFam !== nextFam;
  const isSameFamilyEditionChange =
    !isMajorSystemChange && originalSystemId !== form.system_id;
  const isRelaxingPrivacy =
    originalPrivacyMode === 'strict_local' && form.privacy_mode === 'hybrid';
  const saveBlocked = isSaving || (isMajorSystemChange && !confirmSystemChange);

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
            onClick={onClose}
            aria-label="Fermer"
            style={{ background: 'transparent', border: 'none', color: 'var(--text-dim)', cursor: 'pointer' }}
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={onSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
            <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)' }}>
              Nom de l&apos;univers
            </span>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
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
              value={form.description}
              onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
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
                value={form.system_id}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, system_id: e.target.value }));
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
                value={form.privacy_mode}
                onChange={(e) =>
                  setForm((prev) => ({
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
                  Attention : changement majeur de système ({sysLabel(originalSystemId)} → {sysLabel(form.system_id)})
                </span>
              </div>
              <ul style={{ margin: 0, paddingLeft: '18px', lineHeight: 1.45 }}>
                <li>
                  <strong>{personaeCount} fiche(s) existante(s)</strong> (attributs, compétences, Karma/XP) conserveront leurs données actuelles mais seront affichées et validées avec le nouveau schéma.
                </li>
                <li>
                  <strong>{sourcesCount} document(s) source(s)</strong> : le scanner d&apos;entités (statblocks, archétypes, contacts) et les invites de L&apos;Archiviste basculeront vers les règles de <strong>{sysLabel(form.system_id)}</strong>.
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
                Changement d&apos;édition au sein de la même famille ({sysLabel(originalSystemId)} → {sysLabel(form.system_id)}). Les fiches existantes restent compatibles.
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

          {feedback && (
            <div
              style={{
                fontSize: '0.78rem',
                color: feedback.kind === 'err' ? '#fca5a5' : '#6ee7b7',
              }}
            >
              {feedback.text}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', paddingTop: '4px' }}>
            <button
              type="button"
              onClick={onClose}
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
              {isSaving ? 'Enregistrement…' : 'Enregistrer'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
export default UniverseSettingsModal;

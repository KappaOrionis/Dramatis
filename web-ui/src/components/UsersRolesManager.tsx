import React, { useState, useEffect, useCallback } from 'react';
import {
  Users,
  UserPlus,
  Shield,
  Crown,
  Gamepad2,
  Eye,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Edit2,
  Check,
  X,
} from 'lucide-react';

export type ManagedUserRole = 'gm' | 'co_gm' | 'player' | 'observer';

export interface ManagedUserProfile {
  user_id: string;
  username: string;
  display_name: string;
  avatar_color: string;
  default_role: ManagedUserRole;
  created_at: number;
}

export interface TheaterMemberEntry {
  user: ManagedUserProfile;
  theater_role: ManagedUserRole;
}

export interface UsersRolesManagerProps {
  theaters: Array<{ id: string; name: string }>;
  activeTheaterId?: string;
  activeUserId?: string;
  onUsersChanged?: () => void;
}

const AVATAR_SWATCHES = [
  '#d4af37',
  '#38bdf8',
  '#34d399',
  '#a78bfa',
  '#f472b6',
  '#fb923c',
];

const ROLE_OPTIONS: Array<{
  value: ManagedUserRole;
  label: string;
  shortLabel: string;
  badgeBg: string;
  badgeBorder: string;
  badgeColor: string;
  summary: string;
}> = [
  {
    value: 'gm',
    label: 'Maître de Jeu (MJ)',
    shortLabel: 'Maître de Jeu',
    badgeBg: 'rgba(212, 175, 55, 0.16)',
    badgeBorder: 'rgba(212, 175, 55, 0.5)',
    badgeColor: '#f3d26b',
    summary:
      'Accès intégral au Théâtre, secrets gm_only, table virtuelle + Override, paramètres IA/Providers et gestion des membres.',
  },
  {
    value: 'co_gm',
    label: 'Co-MJ / Assistant Régie',
    shortLabel: 'Co-MJ',
    badgeBg: 'rgba(56, 189, 248, 0.16)',
    badgeBorder: 'rgba(56, 189, 248, 0.45)',
    badgeColor: '#7dd3fc',
    summary:
      'Accès complet au corpus, au Wiki, aux secrets gm_only, à l’Archiviste et à la table virtuelle, sans gestion des comptes globaux.',
  },
  {
    value: 'player',
    label: 'Joueur (PJ)',
    shortLabel: 'Joueur',
    badgeBg: 'rgba(52, 211, 153, 0.16)',
    badgeBorder: 'rgba(52, 211, 153, 0.45)',
    badgeColor: '#6ee7b7',
    summary:
      'Accès filtré par Brouillard de Guerre (AgentContextView), secrets ciblés persona:<id>, édition de ses fiches et historique Archiviste personnel.',
  },
  {
    value: 'observer',
    label: 'Observateur',
    shortLabel: 'Observateur',
    badgeBg: 'rgba(148, 163, 184, 0.16)',
    badgeBorder: 'rgba(148, 163, 184, 0.4)',
    badgeColor: '#cbd5e1',
    summary:
      'Lecture seule publique sous Brouillard de Guerre strict ; aucune création ni modification autorisée.',
  },
];

function getRoleMeta(role: ManagedUserRole) {
  return ROLE_OPTIONS.find((r) => r.value === role) || ROLE_OPTIONS[2];
}

function renderRoleIcon(role: ManagedUserRole, size = 14) {
  switch (role) {
    case 'gm':
      return <Crown size={size} />;
    case 'co_gm':
      return <Shield size={size} />;
    case 'player':
      return <Gamepad2 size={size} />;
    case 'observer':
      return <Eye size={size} />;
  }
}

export const UsersRolesManager: React.FC<UsersRolesManagerProps> = ({
  theaters,
  activeTheaterId,
  activeUserId,
  onUsersChanged,
}) => {
  const [users, setUsers] = useState<ManagedUserProfile[]>([]);
  const [membersByTheater, setMembersByTheater] = useState<Record<string, Record<string, ManagedUserRole>>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Create form state
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [avatarColor, setAvatarColor] = useState<string>(AVATAR_SWATCHES[1]);
  const [defaultRole, setDefaultRole] = useState<ManagedUserRole>('player');
  const [isCreating, setIsCreating] = useState(false);

  // Inline edit state in directory
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editAvatarColor, setEditAvatarColor] = useState(AVATAR_SWATCHES[0]);

  // Busy tracking for updates
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    try {
      const usersRes = await fetch('/api/users');
      if (!usersRes.ok) {
        throw new Error(`HTTP ${usersRes.status} lors du chargement des utilisateurs`);
      }
      const loadedUsers: ManagedUserProfile[] = await usersRes.json();
      setUsers(loadedUsers);

      const memberResults = await Promise.all(
        theaters.map(async (th) => {
          const res = await fetch(`/api/theaters/${encodeURIComponent(th.id)}/members`);
          if (!res.ok) {
            return { theaterId: th.id, map: {} as Record<string, ManagedUserRole> };
          }
          const entries: TheaterMemberEntry[] = await res.json();
          const map: Record<string, ManagedUserRole> = {};
          for (const entry of entries) {
            map[entry.user.user_id] = entry.theater_role;
          }
          return { theaterId: th.id, map };
        })
      );

      const nextMatrix: Record<string, Record<string, ManagedUserRole>> = {};
      for (const item of memberResults) {
        nextMatrix[item.theaterId] = item.map;
      }
      setMembersByTheater(nextMatrix);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      setFeedback({ kind: 'err', text: `Impossible de charger l’annuaire : ${msg}` });
    } finally {
      setIsLoading(false);
    }
  }, [theaters]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = displayName.trim();
    if (!trimmedName) {
      setFeedback({ kind: 'err', text: 'Le nom affiché est requis.' });
      return;
    }

    setIsCreating(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          display_name: trimmedName,
          avatar_color: avatarColor,
          default_role: defaultRole,
        }),
      });
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(errText || `HTTP ${res.status}`);
      }
      const created: ManagedUserProfile = await res.json();
      setDisplayName('');
      setUsername('');
      setDefaultRole('player');
      await loadAll();
      onUsersChanged?.();
      setFeedback({
        kind: 'ok',
        text: `Profil « ${created.display_name} » (@${created.username}) créé avec le rôle par défaut ${getRoleMeta(created.default_role).shortLabel}.`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setFeedback({ kind: 'err', text: `Création impossible : ${msg}` });
    } finally {
      setIsCreating(false);
    }
  };

  const handleUpdateUser = async (
    userId: string,
    patch: { display_name?: string; avatar_color?: string; default_role?: ManagedUserRole }
  ) => {
    setBusyKey(`user:${userId}`);
    setFeedback(null);
    try {
      const res = await fetch(`/api/users/${encodeURIComponent(userId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(errText || `HTTP ${res.status}`);
      }
      const updated: ManagedUserProfile = await res.json();
      setEditingUserId(null);
      await loadAll();
      onUsersChanged?.();
      setFeedback({
        kind: 'ok',
        text: `Profil « ${updated.display_name} » mis à jour.`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setFeedback({ kind: 'err', text: `Mise à jour impossible : ${msg}` });
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteUser = async (user: ManagedUserProfile) => {
    if (user.user_id === 'default_gm') return;
    setBusyKey(`del:${user.user_id}`);
    setFeedback(null);
    try {
      const res = await fetch(`/api/users/${encodeURIComponent(user.user_id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(errText || `HTTP ${res.status}`);
      }
      await loadAll();
      onUsersChanged?.();
      setFeedback({
        kind: 'ok',
        text: `Profil « ${user.display_name} » supprimé.`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setFeedback({ kind: 'err', text: `Suppression impossible : ${msg}` });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSetTheaterRole = async (
    theaterId: string,
    theaterName: string,
    user: ManagedUserProfile,
    role: ManagedUserRole
  ) => {
    const cellKey = `member:${theaterId}:${user.user_id}`;
    setBusyKey(cellKey);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/theaters/${encodeURIComponent(theaterId)}/members/${encodeURIComponent(user.user_id)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role }),
        }
      );
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(errText || `HTTP ${res.status}`);
      }
      setMembersByTheater((prev) => ({
        ...prev,
        [theaterId]: {
          ...(prev[theaterId] || {}),
          [user.user_id]: role,
        },
      }));
      onUsersChanged?.();
      setFeedback({
        kind: 'ok',
        text: `${user.display_name} assigné comme ${getRoleMeta(role).shortLabel} sur « ${theaterName} ».`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setFeedback({ kind: 'err', text: `Attribution impossible : ${msg}` });
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div
      style={{
        flex: 1,
        minHeight: 0,
        overflowY: 'auto',
        padding: '24px 28px',
        display: 'flex',
        flexDirection: 'column',
        gap: '22px',
      }}
    >
      {/* En-tête & bannière de retour */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div>
          <h3
            style={{
              margin: 0,
              fontSize: '1.05rem',
              fontWeight: 700,
              color: 'var(--text-main)',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <Users size={18} style={{ color: 'var(--gold)' }} />
            <span>Gestion des Utilisateurs, Rôles &amp; Tables</span>
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            Créez des profils de Maîtres de Jeu, Co-MJ, Joueurs ou Observateurs et attribuez leurs droits table par table.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span
            style={{
              fontSize: '0.74rem',
              padding: '4px 10px',
              borderRadius: '999px',
              background: 'var(--surface-container-high)',
              border: '1px solid var(--border)',
              color: 'var(--text-muted)',
              fontFamily: 'var(--font-mono)',
            }}
          >
            {users.length} utilisateur(s) • {theaters.length} table(s)
          </span>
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
            background:
              feedback.kind === 'ok'
                ? 'rgba(16, 185, 129, 0.12)'
                : 'rgba(239, 68, 68, 0.12)',
            border:
              feedback.kind === 'ok'
                ? '1px solid rgba(16, 185, 129, 0.4)'
                : '1px solid rgba(239, 68, 68, 0.4)',
            color: feedback.kind === 'ok' ? '#6ee7b7' : '#fca5a5',
            fontSize: '0.82rem',
          }}
        >
          {feedback.kind === 'ok' ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* SECTION 1 : CRÉER UN UTILISATEUR */}
      <section
        style={{
          background: 'var(--surface-container-lowest)',
          border: '1px solid var(--border)',
          borderRadius: '12px',
          padding: '18px 20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <UserPlus size={16} style={{ color: 'var(--gold)' }} />
          <h4 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-main)' }}>
            1. Créer un utilisateur
          </h4>
        </div>

        <form
          onSubmit={handleCreateUser}
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(180px, 1.3fr) minmax(150px, 1fr) minmax(170px, 1fr) auto auto',
            gap: '12px',
            alignItems: 'end',
          }}
        >
          <label style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
            <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)', fontWeight: 600 }}>
              Nom affiché *
            </span>
            <input
              type="text"
              placeholder="Ex : Alice, Marc (MJ)…"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              style={{
                padding: '8px 10px',
                borderRadius: '8px',
                background: 'var(--canvas)',
                border: '1px solid var(--border)',
                color: 'var(--text-main)',
                fontSize: '0.84rem',
              }}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
            <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)', fontWeight: 600 }}>
              Identifiant (optionnel)
            </span>
            <input
              type="text"
              placeholder="Généré si vide"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              style={{
                padding: '8px 10px',
                borderRadius: '8px',
                background: 'var(--canvas)',
                border: '1px solid var(--border)',
                color: 'var(--text-main)',
                fontSize: '0.84rem',
                fontFamily: 'var(--font-mono)',
              }}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
            <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)', fontWeight: 600 }}>
              Rôle par défaut
            </span>
            <select
              value={defaultRole}
              onChange={(e) => setDefaultRole(e.target.value as ManagedUserRole)}
              style={{
                padding: '8px 10px',
                borderRadius: '8px',
                background: 'var(--canvas)',
                border: '1px solid var(--border)',
                color: 'var(--text-main)',
                fontSize: '0.84rem',
              }}
            >
              {ROLE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
            <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)', fontWeight: 600 }}>
              Avatar
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', height: '36px' }}>
              {AVATAR_SWATCHES.map((hex) => {
                const selected = avatarColor === hex;
                return (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setAvatarColor(hex)}
                    title={`Couleur ${hex}`}
                    style={{
                      width: '22px',
                      height: '22px',
                      borderRadius: '999px',
                      background: hex,
                      border: selected ? '2px solid #ffffff' : '1px solid rgba(255,255,255,0.2)',
                      boxShadow: selected ? '0 0 0 2px var(--gold)' : 'none',
                      cursor: 'pointer',
                      padding: 0,
                    }}
                  />
                );
              })}
            </div>
          </div>

          <button
            type="submit"
            disabled={isCreating || !displayName.trim()}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '7px',
              padding: '9px 16px',
              borderRadius: '8px',
              background: displayName.trim() ? 'var(--gold)' : 'var(--surface-container-high)',
              border: 'none',
              color: displayName.trim() ? '#0B0C10' : 'var(--text-dim)',
              fontSize: '0.83rem',
              fontWeight: 700,
              cursor: displayName.trim() ? 'pointer' : 'not-allowed',
              height: '36px',
            }}
          >
            <UserPlus size={14} />
            <span>{isCreating ? 'Création…' : 'Créer le profil'}</span>
          </button>
        </form>
      </section>

      {/* SECTION 2 : ANNUAIRE DES UTILISATEURS */}
      <section
        style={{
          background: 'var(--surface-container-lowest)',
          border: '1px solid var(--border)',
          borderRadius: '12px',
          padding: '18px 20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
          <h4 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-main)' }}>
            2. Annuaire des utilisateurs &amp; rôles globaux par défaut
          </h4>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>
            Le rôle par défaut s’applique sur toute table sans attribution spécifique.
          </span>
        </div>

        {isLoading ? (
          <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text-dim)', fontSize: '0.84rem' }}>
            Chargement des utilisateurs…
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.83rem' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-muted)', textAlign: 'left' }}>
                  <th style={{ padding: '8px 10px', fontWeight: 600 }}>Utilisateur</th>
                  <th style={{ padding: '8px 10px', fontWeight: 600 }}>Identifiant</th>
                  <th style={{ padding: '8px 10px', fontWeight: 600 }}>Rôle par défaut</th>
                  <th style={{ padding: '8px 10px', fontWeight: 600, textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => {
                  const isActive = u.user_id === activeUserId;
                  const isSystem = u.user_id === 'default_gm';
                  const isEditing = editingUserId === u.user_id;
                  const roleMeta = getRoleMeta(u.default_role);
                  return (
                    <tr
                      key={u.user_id}
                      style={{
                        borderBottom: '1px solid var(--border-subtle)',
                        background: isActive ? 'rgba(212, 175, 55, 0.05)' : 'transparent',
                      }}
                    >
                      <td style={{ padding: '10px' }}>
                        {isEditing ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <input
                              type="text"
                              value={editDisplayName}
                              onChange={(e) => setEditDisplayName(e.target.value)}
                              style={{
                                padding: '5px 8px',
                                borderRadius: '6px',
                                background: 'var(--canvas)',
                                border: '1px solid var(--border-gold)',
                                color: 'var(--text-main)',
                                fontSize: '0.82rem',
                              }}
                            />
                            <div style={{ display: 'flex', gap: '4px' }}>
                              {AVATAR_SWATCHES.map((hex) => (
                                <button
                                  key={hex}
                                  type="button"
                                  onClick={() => setEditAvatarColor(hex)}
                                  style={{
                                    width: '16px',
                                    height: '16px',
                                    borderRadius: '999px',
                                    background: hex,
                                    border: editAvatarColor === hex ? '2px solid #fff' : 'none',
                                    cursor: 'pointer',
                                    padding: 0,
                                  }}
                                />
                              ))}
                            </div>
                          </div>
                        ) : (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <span
                              style={{
                                width: '28px',
                                height: '28px',
                                borderRadius: '999px',
                                background: u.avatar_color || '#d4af37',
                                color: '#0B0C10',
                                fontWeight: 800,
                                fontSize: '0.78rem',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                              }}
                            >
                              {(u.display_name || '?').slice(0, 1).toUpperCase()}
                            </span>
                            <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>{u.display_name}</span>
                            {isActive && (
                              <span
                                style={{
                                  fontSize: '0.68rem',
                                  padding: '2px 7px',
                                  borderRadius: '999px',
                                  background: 'rgba(212, 175, 55, 0.16)',
                                  border: '1px solid var(--border-gold)',
                                  color: 'var(--gold)',
                                  fontWeight: 700,
                                }}
                              >
                                Session active
                              </span>
                            )}
                            {isSystem && (
                              <span
                                style={{
                                  fontSize: '0.68rem',
                                  padding: '2px 7px',
                                  borderRadius: '999px',
                                  background: 'var(--surface-container-high)',
                                  border: '1px solid var(--border)',
                                  color: 'var(--text-dim)',
                                }}
                              >
                                Défaut
                              </span>
                            )}
                          </div>
                        )}
                      </td>

                      <td style={{ padding: '10px', fontFamily: 'var(--font-mono)', fontSize: '0.77rem', color: 'var(--text-muted)' }}>
                        @{u.username}
                      </td>

                      <td style={{ padding: '10px' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              color: roleMeta.badgeColor,
                            }}
                          >
                            {renderRoleIcon(u.default_role, 14)}
                          </span>
                          <select
                            value={u.default_role}
                            disabled={busyKey === `user:${u.user_id}`}
                            onChange={(e) =>
                              handleUpdateUser(u.user_id, {
                                default_role: e.target.value as ManagedUserRole,
                              })
                            }
                            style={{
                              padding: '5px 9px',
                              borderRadius: '7px',
                              background: roleMeta.badgeBg,
                              border: `1px solid ${roleMeta.badgeBorder}`,
                              color: roleMeta.badgeColor,
                              fontSize: '0.79rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            {ROLE_OPTIONS.map((opt) => (
                              <option
                                key={opt.value}
                                value={opt.value}
                                style={{ background: '#0f172a', color: '#e2e8f0' }}
                              >
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </td>

                      <td style={{ padding: '10px', textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          {isEditing ? (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateUser(u.user_id, {
                                    display_name: editDisplayName.trim() || u.display_name,
                                    avatar_color: editAvatarColor,
                                  })
                                }
                                title="Valider"
                                style={{
                                  padding: '5px 8px',
                                  borderRadius: '6px',
                                  background: 'rgba(16, 185, 129, 0.16)',
                                  border: '1px solid rgba(16, 185, 129, 0.4)',
                                  color: '#6ee7b7',
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                }}
                              >
                                <Check size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingUserId(null)}
                                title="Annuler"
                                style={{
                                  padding: '5px 8px',
                                  borderRadius: '6px',
                                  background: 'transparent',
                                  border: '1px solid var(--border)',
                                  color: 'var(--text-muted)',
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                }}
                              >
                                <X size={13} />
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingUserId(u.user_id);
                                setEditDisplayName(u.display_name);
                                setEditAvatarColor(u.avatar_color || '#d4af37');
                              }}
                              title="Renommer ou changer l’avatar"
                              style={{
                                padding: '5px 8px',
                                borderRadius: '6px',
                                background: 'transparent',
                                border: '1px solid var(--border)',
                                color: 'var(--text-muted)',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                              }}
                            >
                              <Edit2 size={13} />
                            </button>
                          )}

                          {!isSystem && (
                            <button
                              type="button"
                              disabled={busyKey === `del:${u.user_id}`}
                              onClick={() => handleDeleteUser(u)}
                              title="Supprimer cet utilisateur"
                              style={{
                                padding: '5px 8px',
                                borderRadius: '6px',
                                background: 'transparent',
                                border: '1px solid rgba(239, 68, 68, 0.35)',
                                color: '#f87171',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                              }}
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* SECTION 3 : ATTRIBUTION DES RÔLES PAR TABLE / UNIVERS */}
      <section
        style={{
          background: 'var(--surface-container-lowest)',
          border: '1px solid var(--border)',
          borderRadius: '12px',
          padding: '18px 20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
          <h4 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-main)' }}>
            3. Attribution des rôles par Table / Univers
          </h4>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>
            Un même compte peut être MJ sur une table et Joueur sur une autre.
          </span>
        </div>

        {theaters.length === 0 ? (
          <div style={{ padding: '18px', borderRadius: '8px', border: '1px dashed var(--border)', color: 'var(--text-dim)', fontSize: '0.83rem' }}>
            Aucun univers (.dramatis) détecté pour le moment.
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)', textAlign: 'left' }}>
                  <th style={{ padding: '9px 10px', color: 'var(--text-muted)', fontWeight: 600, minWidth: '180px' }}>
                    Utilisateur
                  </th>
                  {theaters.map((th) => {
                    const isCurrentTheater = th.id === activeTheaterId;
                    return (
                      <th
                        key={th.id}
                        style={{
                          padding: '9px 10px',
                          minWidth: '185px',
                          color: isCurrentTheater ? 'var(--gold)' : 'var(--text-main)',
                          fontWeight: 700,
                          background: isCurrentTheater ? 'rgba(212, 175, 55, 0.06)' : 'transparent',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span>{th.name}</span>
                          {isCurrentTheater && (
                            <span
                              style={{
                                fontSize: '0.66rem',
                                padding: '1px 6px',
                                borderRadius: '999px',
                                background: 'rgba(59, 130, 246, 0.2)',
                                border: '1px solid rgba(59, 130, 246, 0.45)',
                                color: 'var(--cobalt-light)',
                                fontWeight: 700,
                              }}
                            >
                              Actif
                            </span>
                          )}
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.user_id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                    <td style={{ padding: '10px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span
                          style={{
                            width: '22px',
                            height: '22px',
                            borderRadius: '999px',
                            background: u.avatar_color || '#d4af37',
                            color: '#0B0C10',
                            fontWeight: 800,
                            fontSize: '0.7rem',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          {(u.display_name || '?').slice(0, 1).toUpperCase()}
                        </span>
                        <div style={{ display: 'flex', flexDirection: 'column' }}>
                          <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>{u.display_name}</span>
                          <span style={{ fontSize: '0.7rem', fontFamily: 'var(--font-mono)', color: 'var(--text-dim)' }}>
                            @{u.username}
                          </span>
                        </div>
                      </div>
                    </td>

                    {theaters.map((th) => {
                      const assignedRole =
                        membersByTheater[th.id]?.[u.user_id] || u.default_role;
                      const meta = getRoleMeta(assignedRole);
                      const isCurrentTheater = th.id === activeTheaterId;
                      const cellKey = `member:${th.id}:${u.user_id}`;
                      return (
                        <td
                          key={th.id}
                          style={{
                            padding: '10px',
                            background: isCurrentTheater ? 'rgba(212, 175, 55, 0.04)' : 'transparent',
                          }}
                        >
                          <select
                            value={assignedRole}
                            disabled={busyKey === cellKey}
                            onChange={(e) =>
                              handleSetTheaterRole(
                                th.id,
                                th.name,
                                u,
                                e.target.value as ManagedUserRole
                              )
                            }
                            style={{
                              width: '100%',
                              padding: '6px 9px',
                              borderRadius: '7px',
                              background: meta.badgeBg,
                              border: `1px solid ${meta.badgeBorder}`,
                              color: meta.badgeColor,
                              fontSize: '0.79rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            {ROLE_OPTIONS.map((opt) => (
                              <option
                                key={opt.value}
                                value={opt.value}
                                style={{ background: '#0f172a', color: '#e2e8f0' }}
                              >
                                {opt.shortLabel}
                              </option>
                            ))}
                          </select>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* SECTION 4 : LÉGENDE RBAC */}
      <section
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: '12px',
        }}
      >
        {ROLE_OPTIONS.map((role) => (
          <div
            key={role.value}
            style={{
              background: 'var(--surface-container-lowest)',
              border: `1px solid ${role.badgeBorder}`,
              borderRadius: '10px',
              padding: '12px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '7px', color: role.badgeColor, fontWeight: 700, fontSize: '0.82rem' }}>
              {renderRoleIcon(role.value, 15)}
              <span>{role.label}</span>
            </div>
            <p style={{ margin: 0, fontSize: '0.75rem', lineHeight: 1.45, color: 'var(--text-muted)' }}>
              {role.summary}
            </p>
          </div>
        ))}
      </section>
    </div>
  );
};

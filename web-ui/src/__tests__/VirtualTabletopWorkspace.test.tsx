import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  VirtualTabletopWorkspace,
  extractQuickRolls,
  type VttSession,
} from '../components/VirtualTabletopWorkspace';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: true,
      json: async () => [],
    })),
  );
});

describe('VirtualTabletopWorkspace', () => {
  const sampleSessions: VttSession[] = [
    {
      id: 'run-renraku-123',
      title: 'Run chez Renraku',
      scene_title: 'Toits du secteur 4',
      status: 'active',
      participant_ids: ['tech1'],
      created_at: '2026-12-18T12:00:00Z',
      updated_at: '2026-12-18T12:00:00Z',
      events_count: 2,
      initiative_round: 2,
      active_turn_index: 0,
      combatants: [
        {
          id: 'tech1',
          name: 'Technomancien',
          kind: 'pc',
          initiative: 15,
          physical_damage: 2,
          physical_max: 10,
          stun_damage: 1,
          stun_max: 10,
          edge_or_bonus: 2,
          conditions: ['À couvert'],
        },
      ],
      clocks: [
        {
          id: 'clk-1',
          title: 'Alerte Sécurité',
          segments: 6,
          filled: 3,
          color: 'coral',
        },
      ],
    },
  ];

  it('renders sessions list, roster, and Shadowrun pool dice mode by default', () => {
    render(
      <VirtualTabletopWorkspace
        theaterId="Shadowrun.dramatis"
        theaterName="Shadowrun 6e"
        systemId="shadowrun_6e"
        personae={[
          {
            id: 'tech1',
            name: 'Technomancien',
            archetype: 'Technomancien',
            sheet_data: { persona_category: 'pc', attributes: { Logique: 6, Intuition: 5 } },
          },
        ]}
        activeRole="gm"
        sessions={sampleSessions}
        onSessionsChange={vi.fn()}
      />,
    );

    expect(screen.getAllByText('Run chez Renraku').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('Technomancien').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Pool de d6')).toBeTruthy();
  });

  it('switches to Combat & Clocks and AI Copilot tabs cleanly', () => {
    render(
      <VirtualTabletopWorkspace
        theaterId="Shadowrun.dramatis"
        theaterName="Shadowrun 6e"
        systemId="shadowrun_6e"
        personae={[
          {
            id: 'tech1',
            name: 'Technomancien',
            archetype: 'Technomancien',
            sheet_data: { persona_category: 'pc' },
          },
        ]}
        activeRole="gm"
        sessions={sampleSessions}
        onSessionsChange={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Combat/i }));
    expect(screen.getByText(/Initiative — Round 2/i)).toBeTruthy();
    expect(screen.getByText(/Phys : 2\/10/i)).toBeTruthy();
    expect(screen.getByText('Alerte Sécurité')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Copilote$/i }));
    expect(screen.getByRole('button', { name: /^Metteur en Scène$/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Légiste \(Règles\)/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Générer une proposition/i })).toBeTruthy();
  });

  it('opens empty-state CTA and Modifier la table drawer with campaign/session fields', () => {
    const { unmount } = render(
      <VirtualTabletopWorkspace
        theaterId="Shadowrun.dramatis"
        theaterName="Shadowrun 6e"
        systemId="shadowrun_6e"
        personae={[]}
        activeRole="gm"
        sessions={[]}
        onSessionsChange={vi.fn()}
      />,
    );

    expect(screen.queryByText(/dramatis-machina/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Créer ma première Table Virtuelle/i }));
    expect(screen.getByPlaceholderText(/Titre de la table/i)).toBeTruthy();
    expect(screen.getByText(/Campagne \/ Arc/i)).toBeTruthy();
    unmount();

    render(
      <VirtualTabletopWorkspace
        theaterId="Shadowrun.dramatis"
        theaterName="Shadowrun 6e"
        systemId="shadowrun_6e"
        personae={[
          { id: 'tech1', name: 'Technomancien', sheet_data: { persona_category: 'pc' } },
          { id: 'fl1', name: 'Flingueur', sheet_data: { persona_category: 'npc' } },
        ]}
        activeRole="gm"
        sessions={[
          {
            ...sampleSessions[0],
            campaign_name: 'Ombres de Seattle',
            session_number: 3,
          },
        ]}
        onSessionsChange={vi.fn()}
      />,
    );

    expect(screen.getByText(/Campagne : Ombres de Seattle/i)).toBeTruthy();
    expect(screen.getAllByText(/Séance #3/i).length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole('button', { name: /Modifier la table/i }));
    expect(screen.getByPlaceholderText(/Nom de la partie \/ table/i)).toBeTruthy();
    expect(screen.getByLabelText(/Numéro de séance/i)).toBeTruthy();
    expect(screen.getByText(/Personnages Joueurs \(PJ\)/i)).toBeTruthy();
    expect(screen.getByText(/PNJ, Contacts & Créatures/i)).toBeTruthy();
  });

  it('supports Zones tactiques, Carte 2D, @Mention autocomplete, and SR6 characteristics/skills quick rolls', () => {
    const contactRolls = extractQuickRolls(
      {
        id: 'm_johnson',
        name: 'M. Johnson',
        sheet_data: {
          characteristics: { Charisme: 4, Intuition: 4 },
          skills: [{ name: 'Escroquerie', rating: 4 }],
        },
      },
      'shadowrun',
    );
    expect(contactRolls.some((r) => r.label === 'Charisme' && r.value === 4)).toBe(true);
    expect(contactRolls.some((r) => r.label === 'Escroquerie' && r.value === 4)).toBe(true);

    render(
      <VirtualTabletopWorkspace
        theaterId="Shadowrun.dramatis"
        theaterName="Shadowrun 6e"
        systemId="shadowrun_6e"
        personae={[
          { id: 'tech1', name: 'Technomancien', sheet_data: { persona_category: 'pc' } },
          { id: 'm_johnson', name: 'M. Johnson', sheet_data: { persona_category: 'contact' } },
        ]}
        activeRole="gm"
        sessions={sampleSessions}
        onSessionsChange={vi.fn()}
      />,
    );

    const chatInput = screen.getByPlaceholderText(/Parler en tant que MJ/i) as HTMLInputElement;
    fireEvent.change(chatInput, { target: { value: 'Salut @Tech' } });
    const mentionBtn = screen.getByRole('button', { name: '@Technomancien' });
    fireEvent.click(mentionBtn);
    expect(chatInput.value).toBe('Salut @Technomancien ');

    fireEvent.click(screen.getByRole('button', { name: /Zones tactiques/i }));
    expect(screen.getByPlaceholderText(/Nom de la zone/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Carte 2D/i }));
    expect(screen.getByText(/Brouillard de Guerre/i)).toBeTruthy();
  });

  it('contextualizes the right panel with Fiche tab, SR6 Attribute+Skill combo, and collapsible left panel', () => {
    render(
      <VirtualTabletopWorkspace
        theaterId="Shadowrun.dramatis"
        theaterName="Shadowrun 6e"
        systemId="shadowrun_6e"
        personae={[
          {
            id: 'm_johnson',
            name: 'M. Johnson',
            archetype: 'M. Johnson',
            sheet_data: {
              persona_category: 'contact',
              characteristics: { Charisme: 4, Intuition: 4 },
              skills: [{ name: 'Escroquerie', rating: 4 }],
              identity: { metatype: 'Humain', loyalty: 3, connection: 10 },
            },
          },
        ]}
        activeRole="gm"
        sessions={[{ ...sampleSessions[0], participant_ids: ['m_johnson'] }]}
        onSessionsChange={vi.fn()}
      />,
    );

    // Select M. Johnson from actor context dropdown
    const actorSelect = screen.getByLabelText(/Acteur inspecté/i);
    fireEvent.change(actorSelect, { target: { value: 'M. Johnson' } });

    // SR6 Attribute + Skill combo appears in Dice tab
    expect(screen.getByRole('button', { name: /Lancer Charisme \+ Escroquerie \(8d6\)/i })).toBeTruthy();

    // Switch to contextual Fiche tab
    fireEvent.click(screen.getByRole('button', { name: /^Fiche$/i }));
    expect(screen.getByText(/Métatype : Humain/i)).toBeTruthy();
    expect(screen.getByText(/Escroquerie \(4\)/i)).toBeTruthy();

    // Collapse left Sessions & Acteurs panel
    expect(screen.getByText(/Sessions \(1\)/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Afficher ou masquer les sessions/i }));
    expect(screen.queryByText(/Sessions \(1\)/i)).toBeNull();
  });
});

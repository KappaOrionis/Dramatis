import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  VirtualTabletopWorkspace,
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

    expect(screen.getByText('Run chez Renraku')).toBeTruthy();
    expect(screen.getByText('Technomancien')).toBeTruthy();
    expect(screen.getByText('Pool de d6')).toBeTruthy();
  });

  it('opens the new session creation form when clicking Nouvelle Table', () => {
    render(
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

    fireEvent.click(screen.getByRole('button', { name: /Nouvelle Table/i }));
    expect(screen.getByPlaceholderText(/Titre de la table/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Créer la session/i })).toBeTruthy();
  });
});

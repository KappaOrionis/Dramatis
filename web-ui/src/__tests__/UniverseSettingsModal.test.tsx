import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { UniverseSettingsModal, type UniverseSettingsForm } from '../components/UniverseSettingsModal';

afterEach(() => {
  cleanup();
});

const getSystemFamily = (sysId: string) => {
  if (sysId.startsWith('shadowrun')) return 'shadowrun' as const;
  if (sysId.startsWith('dnd')) return 'dnd_5e' as const;
  if (sysId.startsWith('ars_magica')) return 'ars_magica' as const;
  return 'generic' as const;
};

describe('UniverseSettingsModal', () => {
  it('blocks saving on major system change until confirmation checkbox is checked', () => {
    const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault());
    const setForm = vi.fn();
    const setConfirmSystemChange = vi.fn();
    const onClose = vi.fn();

    const baseForm: UniverseSettingsForm = {
      name: 'Shadowrun 6e',
      description: 'Sixième Monde',
      system_id: 'dnd_5e_2014', // switched away from shadowrun_6e
      privacy_mode: 'strict_local',
    };

    const { rerender } = render(
      <UniverseSettingsModal
        isOpen={true}
        form={baseForm}
        setForm={setForm}
        originalSystemId="shadowrun_6e"
        originalPrivacyMode="strict_local"
        confirmSystemChange={false}
        setConfirmSystemChange={setConfirmSystemChange}
        isSaving={false}
        feedback={null}
        personaeCount={4}
        sourcesCount={8}
        getSystemFamily={getSystemFamily}
        onClose={onClose}
        onSubmit={onSubmit}
      />
    );

    const saveBtn = screen.getByRole('button', { name: /Enregistrer/i }) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);

    const checkbox = screen.getByRole('checkbox');
    fireEvent.click(checkbox);
    expect(setConfirmSystemChange).toHaveBeenCalledWith(true);

    rerender(
      <UniverseSettingsModal
        isOpen={true}
        form={baseForm}
        setForm={setForm}
        originalSystemId="shadowrun_6e"
        originalPrivacyMode="strict_local"
        confirmSystemChange={true}
        setConfirmSystemChange={setConfirmSystemChange}
        isSaving={false}
        feedback={null}
        personaeCount={4}
        sourcesCount={8}
        getSystemFamily={getSystemFamily}
        onClose={onClose}
        onSubmit={onSubmit}
      />
    );

    const enabledBtn = screen.getByRole('button', { name: /Enregistrer/i }) as HTMLButtonElement;
    expect(enabledBtn.disabled).toBe(false);
    fireEvent.click(enabledBtn);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});

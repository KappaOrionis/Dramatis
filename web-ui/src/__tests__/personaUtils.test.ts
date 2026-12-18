import { describe, it, expect } from 'vitest';
import { isCreatureOrNpcPersona } from '../utils/personaUtils';

describe('isCreatureOrNpcPersona', () => {
  it('returns false for null/undefined and explicit PC categories', () => {
    expect(isCreatureOrNpcPersona(null)).toBe(false);
    expect(isCreatureOrNpcPersona(undefined)).toBe(false);
    expect(isCreatureOrNpcPersona({ archetype: 'Technomancien', sheet_data: { persona_category: 'pc' } })).toBe(false);
    expect(isCreatureOrNpcPersona({ archetype: 'Magi', sheet_data: { persona_category: 'magus' } })).toBe(false);
    expect(isCreatureOrNpcPersona({ archetype: 'Compagnon', sheet_data: { persona_category: 'companion' } })).toBe(false);
  });

  it('returns true for NPC, Contact, Creature, Grog, and DnD NPC categories', () => {
    expect(isCreatureOrNpcPersona({ sheet_data: { persona_category: 'npc' } })).toBe(true);
    expect(isCreatureOrNpcPersona({ sheet_data: { persona_category: 'contact' } })).toBe(true);
    expect(isCreatureOrNpcPersona({ sheet_data: { persona_category: 'creature' } })).toBe(true);
    expect(isCreatureOrNpcPersona({ sheet_data: { persona_category: 'grog' } })).toBe(true);
    expect(isCreatureOrNpcPersona({ sheet_data: { persona_category: 'dnd_npc' } })).toBe(true);
  });

  it('returns true when an explicit statblock object or creature archetype is present', () => {
    expect(isCreatureOrNpcPersona({ sheet_data: { statblock: { title: 'Barghest' } } })).toBe(true);
    expect(isCreatureOrNpcPersona({ archetype: 'Créature Éveillée' })).toBe(true);
    expect(isCreatureOrNpcPersona({ archetype: 'PNJ Gangster' })).toBe(true);
    expect(isCreatureOrNpcPersona({ archetype: 'Samouraï des rues' })).toBe(false);
  });
});

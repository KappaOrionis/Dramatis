import { describe, it, expect } from 'vitest';
import { TAG_COLOR_STYLES, getTagLabel } from '../i18n';

describe('i18n tags & color palette', () => {
  it('exposes amber and rose styles in TAG_COLOR_STYLES alongside existing colors', () => {
    for (const color of ['gold', 'cobalt', 'emerald', 'violet', 'cyan', 'slate', 'coral', 'amber', 'rose']) {
      expect(TAG_COLOR_STYLES[color]).toBeDefined();
      expect(TAG_COLOR_STYLES[color].dot).toMatch(/^#/);
    }
  });

  it('resolves localized labels for all 9 built-in tags in FR and EN', () => {
    const expectedFr: Record<string, string> = {
      rules: 'Règles',
      house_rules: 'Règles maison',
      background: 'Background',
      characters: 'Personnages',
      bestiary: 'Bestiaire & Créatures',
      scenario: 'Scénario',
      grimoire_gear: 'Grimoire & Équipement',
      sheets_aids: 'Fiches & Aides de jeu',
      gm_secret: 'Secret MJ',
    };
    const expectedEn: Record<string, string> = {
      rules: 'Rules',
      house_rules: 'House Rules',
      background: 'Background',
      characters: 'Characters',
      bestiary: 'Bestiary & Creatures',
      scenario: 'Scenario',
      grimoire_gear: 'Grimoire & Gear',
      sheets_aids: 'Sheets & Handouts',
      gm_secret: 'GM Secret',
    };

    for (const tagId of Object.keys(expectedFr)) {
      expect(getTagLabel(undefined, tagId, 'fr')).toBe(expectedFr[tagId]);
      expect(getTagLabel(undefined, tagId, 'en')).toBe(expectedEn[tagId]);
    }
  });
});

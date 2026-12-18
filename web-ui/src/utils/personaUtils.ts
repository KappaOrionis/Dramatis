export function isCreatureOrNpcPersona(
  persona: { archetype?: string | null; sheet_data?: Record<string, any> } | null | undefined,
  sData?: Record<string, any> | null | undefined
): boolean {
  if (!persona) return false;
  const data = sData ?? persona.sheet_data;
  const cat = data?.persona_category;
  if (cat === 'pc' || cat === 'magus' || cat === 'companion') return false;
  if (cat === 'creature' || cat === 'dnd_npc' || cat === 'grog' || cat === 'npc' || cat === 'contact') return true;
  if (data?.statblock && typeof data.statblock === 'object') return true;
  return /pnj|créature|monstre|bête/i.test(persona.archetype || '');
}

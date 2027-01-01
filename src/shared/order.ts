type Named = { archived: boolean; name: string };
const names = new Intl.Collator('es');

export function byName(a: Named, b: Named) {
  return Number(a.archived) - Number(b.archived) || names.compare(a.name, b.name);
}

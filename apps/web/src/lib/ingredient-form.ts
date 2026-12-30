/** Issue 145: the fields an ingredient cannot be saved without, by label, in the form's order. */
export function missingFields(f: {
  name: string;
  sourceIds: string[];
  packQuantity: number;
}): string[] {
  return [
    ...(f.name.trim() ? [] : ['Name']),
    ...(f.sourceIds.length ? [] : ['Where it is bought']),
    ...(f.packQuantity > 0 ? [] : ['Pack size']),
  ];
}

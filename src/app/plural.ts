/** English count label: plural(1, 'row') → '1 row', plural(3, 'row') → '3 rows'. */
export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

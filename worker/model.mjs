// Responses may identify an alias by its dated model snapshot.
export const model = 'gpt-6.2-sol';

export function matchesRequestedModel(returned, requested) {
  if (returned === requested && typeof returned === 'string') return true;
  if (typeof returned !== 'string' || !returned.startsWith(requested + '-')) return false;
  return /^\d{4}-\d{2}-\d{2}$/.test(returned.slice(requested.length + 1));
}

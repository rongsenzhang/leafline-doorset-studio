// A verbatim substring can still omit the separated smoke suffix. Preserve
// what the Worker returned and hold a clipped rating for human review.
export function guardFireSpan(text, item) {
  if (item.field !== 'fire' || !/^FD[ \t\u00a0-]*\d+$/i.test(item.quote)) return item;
  const suffix = /^[\s-]+S(?![\p{L}\p{N}_])/iu.exec(text.slice(item.end));
  if (!suffix) return item;
  return {
    ...item, context: 'uncertain',
    reviewNote: 'The excerpt continues through “' + item.quote + suffix[0] +
      '”. Check the separated suffix against the original before using this rating.'
  };
}

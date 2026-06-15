export function normalizeText(input: string) {
  return input
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/\u00a0/g, ' ');
}

export function normalizeUrl(input: string) {
  try {
    const u = new URL(input);
    u.hash = '';
    return u.toString();
  } catch {
    return input.trim();
  }
}


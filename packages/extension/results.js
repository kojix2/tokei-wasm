// Keep only the latest completed result, shared by the popup and detail tab.
// Storage failures must not prevent analysis or rendering.
const key = 'tokei:last-result:v1';

export function readResult(storage) {
  try {
    storage ||= globalThis.localStorage;
    const record = JSON.parse(storage.getItem(key));
    const detail = record?.data?.detail;
    if (typeof record?.id !== 'string' || !record.data?.results?.Total ||
        ![detail?.input, detail?.provider, detail?.url, detail?.revision].every(value => typeof value === 'string' && value) ||
        !Array.isArray(record.data.warnings) || !Number.isFinite(Date.parse(record.data.analyzedAt))) return null;
    return record;
  } catch {return null;}
}

export function saveResult(data, storage) {
  try {
    storage ||= globalThis.localStorage;
    const record = {id: crypto.randomUUID(), data};
    storage.setItem(key, JSON.stringify(record));
    return record;
  } catch {return null;}
}

export function recentResult(record, repo, now = Date.now()) {
  if (!record || !repo || !record.data.detail) return false;
  const {input, provider} = record.data.detail;
  const age = now - Date.parse(record.data.analyzedAt);
  // GitHub names are case-insensitive; other hosts can have case-sensitive paths.
  const matches = provider === 'github' ? input.toLowerCase() === repo.toLowerCase() : input === repo;
  return matches && age >= 0 && age < 5 * 60_000;
}

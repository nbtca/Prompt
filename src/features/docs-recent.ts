import fs from 'fs';
import path from 'path';
import { getStateDir, getWritableStateDir } from '../config/paths.js';

const FILE = 'docs-recent.json';
const LIMIT = 5;

export interface RecentDoc {
  path: string;
  title: string;
}

function isRecentDoc(value: unknown): value is RecentDoc {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record['path'] === 'string' && typeof record['title'] === 'string';
}

/** The documents opened most recently, newest first. */
export function loadRecentDocs(): RecentDoc[] {
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(path.join(getStateDir(), FILE), 'utf-8'));
    return Array.isArray(raw) ? raw.filter(isRecentDoc).slice(0, LIMIT) : [];
  } catch {
    return [];
  }
}

export function rememberRecentDoc(doc: RecentDoc): void {
  const next = [doc, ...loadRecentDocs().filter((item) => item.path !== doc.path)].slice(0, LIMIT);
  try {
    fs.writeFileSync(path.join(getWritableStateDir(), FILE), JSON.stringify(next, null, 2));
  } catch {
    // Recent reading is a convenience; a read-only state dir just keeps the list empty.
  }
}

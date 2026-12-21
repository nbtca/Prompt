import { describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  termKey,
  saveWeekOne,
  loadWeekOne,
  saveTimetableCache,
  loadTimetableCache,
  saveCurrentPointer,
  loadCurrentPointer,
  clearScheduleCache,
  cachedTermKeys,
} from './schedule-store.js';

describe('schedule-store', () => {
  it('termKey composes year-semester', () => {
    expect(termKey({ academicYear: '2026', semester: '3' })).toBe('2026-3');
  });
  it('week-one round-trips per term via an injected dir', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sched-'));
    try {
      saveWeekOne('2026-3', '2026-09-07', dir);
      expect(loadWeekOne('2026-3', dir)).toBe('2026-09-07');
      expect(loadWeekOne('2025-1', dir)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it('lists the terms with a cached timetable and skips other files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sched-'));
    try {
      saveTimetableCache('2025-12', {}, dir);
      saveTimetableCache('2026-3', {}, dir);
      writeFileSync(join(dir, 'timetable-bad key.json'), '{}');
      writeFileSync(join(dir, 'current-term.json'), '{}');
      expect(cachedTermKeys(dir).sort()).toEqual(['2025-12', '2026-3']);
      expect(cachedTermKeys(join(dir, 'missing'))).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it('timetable cache round-trips', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sched-'));
    try {
      saveTimetableCache('2026-3', { meetings: [1, 2] }, dir);
      expect(loadTimetableCache('2026-3', dir)).toEqual({ meetings: [1, 2] });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it('rejects path traversal in remote and persisted term keys', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sched-'));
    try {
      expect(() => termKey({ academicYear: '../outside', semester: '3' })).toThrow();
      expect(() => {
        saveTimetableCache('../outside', {}, dir);
      }).toThrow();
      expect(loadTimetableCache('../outside', dir)).toBeNull();
      writeFileSync(
        join(dir, 'current-term.json'),
        JSON.stringify({ termKey: '../outside', weekOneMonday: '2026-09-07' }),
      );
      expect(loadCurrentPointer(dir)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it('current-term pointer round-trips', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sched-'));
    try {
      expect(loadCurrentPointer(dir)).toBeNull();
      saveCurrentPointer('2026-3', '2026-09-07', dir);
      expect(loadCurrentPointer(dir)).toEqual({ termKey: '2026-3', weekOneMonday: '2026-09-07' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects invalid or non-Monday week-one dates', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sched-'));
    try {
      expect(() => {
        saveWeekOne('2026-3', '2026-02-31', dir);
      }).toThrow();
      expect(() => {
        saveWeekOne('2026-3', '2026-09-08', dir);
      }).toThrow();
      writeFileSync(
        join(dir, 'current-term.json'),
        JSON.stringify({ termKey: '2026-3', weekOneMonday: '2026-09-08' }),
      );
      expect(loadCurrentPointer(dir)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('clearScheduleCache removes cached timetables and the current pointer', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sched-'));
    try {
      saveTimetableCache('2026-3', { meetings: [] }, dir);
      saveCurrentPointer('2026-3', '2026-09-07', dir);
      clearScheduleCache(dir);
      expect(loadTimetableCache('2026-3', dir)).toBeNull();
      expect(loadCurrentPointer(dir)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

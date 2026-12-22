import type { DriftArchetype, HealthGrade, MarginPreset } from '@ds4-ai/core';

export interface DriftHistoryEntry {
  id: string;
  timestampIso: string;
  controllerLabel: string;
  preset: MarginPreset;
  leftGrade: HealthGrade;
  rightGrade: HealthGrade;
  leftDriftPct: number;
  rightDriftPct: number;
  leftArchetype: DriftArchetype;
  rightArchetype: DriftArchetype;
  leftDeadzonePct: number;
  rightDeadzonePct: number;
  nvsCommitted: boolean;
}

const STORAGE_KEY = 'ds4_ai_drift_history_v1';
const MAX_ENTRIES = 50;

export function loadDriftHistory(): DriftHistoryEntry[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DriftHistoryEntry[]) : [];
  } catch {
    return [];
  }
}

export function saveDriftHistoryEntry(
  entry: Omit<DriftHistoryEntry, 'id' | 'timestampIso'>
): DriftHistoryEntry[] {
  const existing = loadDriftHistory();
  const next: DriftHistoryEntry = {
    ...entry,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestampIso: new Date().toISOString(),
  };
  const updated = [next, ...existing].slice(0, MAX_ENTRIES);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota errors
  }
  return updated;
}

export function deleteDriftHistoryEntry(id: string): DriftHistoryEntry[] {
  const updated = loadDriftHistory().filter((e) => e.id !== id);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore
  }
  return updated;
}

export function clearDriftHistory(): DriftHistoryEntry[] {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
  return [];
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

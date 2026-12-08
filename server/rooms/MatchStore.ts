import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { GameOverSummary } from '../../shared/types';

const DEFAULT_MATCH_HISTORY_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../data/match-history.json'
);

const MAX_STORED_MATCHES = 200;

/**
 * File-backed JSON store with memory fallback for finished Werewolf Arena match summaries.
 * Safe for cloud read-only / ephemeral container filesystems.
 */
export class MatchStore {
  private readonly filePath: string;
  private memoryRecords: GameOverSummary[] = [];

  constructor(filePath: string = DEFAULT_MATCH_HISTORY_PATH) {
    this.filePath = filePath;
    this.memoryRecords = this.readAllFromFile();
  }

  public saveMatch(summary: GameOverSummary): void {
    const records = this.listMatches().filter((m) => m.gameId !== summary.gameId);
    records.unshift(summary);
    records.sort((a, b) => b.endedAt - a.endedAt);
    const trimmed = records.slice(0, MAX_STORED_MATCHES);
    this.memoryRecords = trimmed;
    this.writeAll(trimmed);
  }

  public listMatches(limit?: number): GameOverSummary[] {
    const records = [...this.memoryRecords].sort((a, b) => b.endedAt - a.endedAt);
    if (limit !== undefined && limit > 0) {
      return records.slice(0, limit);
    }
    return records;
  }

  public getMatch(gameId: string): GameOverSummary | null {
    return this.memoryRecords.find((m) => m.gameId === gameId) ?? null;
  }

  private readAllFromFile(): GameOverSummary[] {
    try {
      if (!fs.existsSync(this.filePath)) {
        return [];
      }
      const raw = fs.readFileSync(this.filePath, 'utf-8').trim();
      if (!raw) {
        return [];
      }
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as GameOverSummary[]) : [];
    } catch (err) {
      console.warn('[MatchStore] Failed reading match history from disk, using memory fallback:', err);
      return [];
    }
  }

  private writeAll(records: GameOverSummary[]): void {
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(this.filePath, JSON.stringify(records, null, 2), 'utf-8');
    } catch (err) {
      console.warn('[MatchStore] Failed writing match history to disk (ephemeral/read-only fs), held in memory only:', err);
    }
  }
}

export const matchStore = new MatchStore();

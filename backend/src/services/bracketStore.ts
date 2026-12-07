/** Managed brackets on disk, so a server restart doesn't forget them. */
import fs from 'fs';
import path from 'path';
import type { BracketSession } from '../types/bracket';

const FILE = () => process.env.BRACKET_SESSIONS_FILE ?? path.join(__dirname, '..', '..', 'data', 'bracket-sessions.json');

export function readSessions(): BracketSession[] {
  try {
    return JSON.parse(fs.readFileSync(FILE(), 'utf8')) as BracketSession[];
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.error('[brackets] could not read the saved brackets:', err instanceof Error ? err.message : err);
    }
    return [];
  }
}

export function writeSessions(sessions: BracketSession[]): void {
  try {
    const file = FILE();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(sessions, null, 2));
    fs.renameSync(`${file}.tmp`, file);
  } catch (err) {
    console.error('[brackets] could not save the brackets:', err instanceof Error ? err.message : err);
  }
}

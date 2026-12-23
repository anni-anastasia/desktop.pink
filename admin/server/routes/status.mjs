// Result of the last build, written by the generator.
import fs from 'node:fs/promises';

export default ({ config }) => [{
  method: 'GET',
  path: '/api/status',
  async handler() {
    try {
      return JSON.parse(await fs.readFile(config.statusFile, 'utf8'));
    } catch {
      return { state: 'unknown' };
    }
  },
}];

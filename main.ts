// Northstar Momentum — sandbox entrypoint (Node 22, standard library only).
// The make.fun sandbox runs offline with env_secrets: false; the only scored
// output is PREDICTED.json, the bind-by-receipt file linking this entry to the
// fresh predicted.gg agent. Live trading runs outside the sandbox via
// node/bot.mjs on the entrant's own machine.
import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const BOT_DIR = process.env.MAKEFUN_BOT_DIR ?? '/bot';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(OUTPUT_DIR, { recursive: true });
try {
  copyFileSync(join(BOT_DIR, 'PREDICTED.json'), join(OUTPUT_DIR, 'PREDICTED.json'));
  console.log('PREDICTED.json copied to output');
} catch (err) {
  console.error(`PREDICTED.json could not be copied from ${BOT_DIR}: ${(err as Error).message}`);
  process.exit(1);
}

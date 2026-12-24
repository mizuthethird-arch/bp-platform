import { writeFileSync } from 'node:fs';
import { readInputs } from './handover-inputs.ts';
import { handover } from './handover.ts';

writeFileSync('docs/handover.md', handover(readInputs()));

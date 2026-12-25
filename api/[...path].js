import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initConfig } from '../src/config/env.js';
import { createAppServer } from '../src/localServer.js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const config = initConfig(projectRoot);

export default createAppServer({ projectRoot, config });

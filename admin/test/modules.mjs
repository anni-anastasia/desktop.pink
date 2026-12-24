// The modules of this project. Strict tests are only for them: modules of an owner must not stop the image build.
import { listModules } from '../../generator/modules.mjs';

const OWN = ['blog', 'books', 'gallery', 'github', 'link', 'music', 'projects', 'snake', 'socials', 'terminal', 'text'];
export const includedModules = async (dir) => (await listModules(dir)).filter((name) => OWN.includes(name));

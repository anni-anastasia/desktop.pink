import { createRoot } from 'react-dom/client';
import '@fontsource/silkscreen/400.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/600.css';
import './style.css';
import { App } from './shell/App';
import { loadPages } from './shell/pages';
import { startRouter } from './router';

startRouter();
loadPages().then((pages) => createRoot(document.getElementById('root')!).render(<App pages={pages} />));

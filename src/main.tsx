import { createRoot } from 'react-dom/client';
import '@fontsource/silkscreen/400.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/600.css';
import './style.css';
import { App } from './App';
import type { Boot } from './types';

const boot = JSON.parse(document.getElementById('boot')!.textContent!) as Boot;
createRoot(document.getElementById('root')!).render(<App boot={boot} />);

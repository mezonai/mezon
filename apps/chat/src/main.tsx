import * as ReactDOM from 'react-dom/client';

import { showSelfXssWarning } from '@mezon/logger';
import { ThemeManager, applySurfaceMaterial } from '@mezon/themes';
import { i18nReady } from '@mezon/translations';
import { applyIconMotion } from '@mezon/ui';
import App from './app/app';

import 'lite-youtube-embed/src/lite-yt-embed.css';
import 'lite-youtube-embed/src/lite-yt-embed.js';
import './styles.scss';

showSelfXssWarning();

ThemeManager.initializeTheme().finally(() => {
	requestAnimationFrame(() => {
		requestAnimationFrame(() => {
			document.documentElement.classList.remove('mz-booting');
		});
	});
});
applySurfaceMaterial();
applyIconMotion();

const root = ReactDOM.createRoot(document.getElementById('root') as HTMLElement);

void i18nReady.then(() => root.render(<App />));

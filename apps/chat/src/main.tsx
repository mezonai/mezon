import * as ReactDOM from 'react-dom/client';

import { showSelfXssWarning } from '@mezon/logger';
import { ThemeManager, applySurfaceMaterial, initSurfaceMaterialContrastSync, initSurfaceMaterialViewportSync } from '@mezon/themes';
import { i18nReady } from '@mezon/translations';
import { applyIconMotion } from '@mezon/ui';
import App from './app/app';

import 'lite-youtube-embed/src/lite-yt-embed.css';
import 'lite-youtube-embed/src/lite-yt-embed.js';
import './styles.scss';

showSelfXssWarning();

ThemeManager.initializeTheme();
applySurfaceMaterial();
initSurfaceMaterialContrastSync();
initSurfaceMaterialViewportSync();
applyIconMotion();

const root = ReactDOM.createRoot(document.getElementById('root') as HTMLElement);

let mounted = false;
const mountApp = () => {
	if (mounted) return;
	mounted = true;
	root.render(<App />);
};
const bootTimer = window.setTimeout(mountApp, 4000);

void i18nReady
	.catch((error) => {
		console.error('Failed to initialize translations:', error);
	})
	.finally(() => {
		window.clearTimeout(bootTimer);
		mountApp();
	});

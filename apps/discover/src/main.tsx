import { showSelfXssWarning } from '@mezon/logger';
import i18n, { i18nReady } from '@mezon/translations';
import { applyIconMotion } from '@mezon/ui';
import { Buffer } from 'buffer';
import * as ReactDOM from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { BrowserRouter } from 'react-router-dom';
import App from './app/app';
import './styles.scss';

showSelfXssWarning();
applyIconMotion();

const globalScope = globalThis as typeof globalThis & { Buffer?: typeof Buffer; global?: typeof globalThis };
globalScope.global = globalScope.global || globalScope;
globalScope.Buffer = Buffer;
if (!(globalThis as { process?: unknown }).process) {
	(globalThis as { process: { env: Record<string, string | undefined> } }).process = { env: {} };
}

const root = ReactDOM.createRoot(document.getElementById('root') as HTMLElement);

let mounted = false;
const mountApp = () => {
	if (mounted) return;
	mounted = true;
	root.render(
		<I18nextProvider i18n={i18n}>
			<BrowserRouter>
				<App />
			</BrowserRouter>
		</I18nextProvider>
	);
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

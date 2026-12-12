import * as ReactDOM from 'react-dom/client';

import { showSelfXssWarning } from '@mezon/logger';
import { i18nReady } from '@mezon/translations';
import { applyIconMotion } from '@mezon/ui';
import App from './app/app';

import './styles.scss';

showSelfXssWarning();
applyIconMotion();

const root = ReactDOM.createRoot(document.getElementById('root') as HTMLElement);
void i18nReady.then(() => root.render(<App />));

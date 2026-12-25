import { MezonIcon, MzIcons20 } from '@mezon/ui';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { isStreamPipSupported, toggleStreamPip, useStreamHasPicture, useStreamPipOpen } from './streamPip';

export function StreamPipControl({ className }: { className: string }) {
	const { t } = useTranslation('channelVoice');
	const open = useStreamPipOpen();
	const hasPicture = useStreamHasPicture();
	const label = t('pip.title');

	const handleToggle = useCallback(() => {
		toggleStreamPip().catch((cause) => console.warn('Stream picture-in-picture was refused:', cause));
	}, []);

	if (!isStreamPipSupported()) return null;

	return (
		<button
			type="button"
			className={`${className} disabled:pointer-events-none disabled:opacity-40 ${open ? 'bg-white/15 text-white' : ''}`}
			title={label}
			aria-label={label}
			aria-pressed={open}
			disabled={!open && !hasPicture}
			onClick={handleToggle}
		>
			<MezonIcon icon={MzIcons20.mzExternalLink} />
		</button>
	);
}

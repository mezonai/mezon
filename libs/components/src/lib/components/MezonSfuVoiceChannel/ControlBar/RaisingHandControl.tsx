import { MezonIcon, MzIcons20, MzIcons24 } from '@mezon/ui';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { SFU_CONTROL_BUTTON_CLASS } from './controlStyles';

export const SfuRaisingHandControl = memo(({ active, onToggle }: { active: boolean; onToggle: () => void }) => {
	const { t } = useTranslation('channelVoice');

	return (
		<button
			type="button"
			title={t(active ? 'lowerHand' : 'raiseHand')}
			aria-label={t(active ? 'lowerHand' : 'raiseHand')}
			aria-pressed={active}
			className={SFU_CONTROL_BUTTON_CLASS}
			onClick={onToggle}
		>
			<MezonIcon icon={MzIcons24.mzHandRaise} className={`max-md:hidden ${active ? 'text-[#efbc39]' : 'text-white'}`} />
			<MezonIcon icon={MzIcons20.mzHandRaise} className={`hidden max-md:block ${active ? 'text-[#efbc39]' : 'text-white'}`} />
		</button>
	);
});

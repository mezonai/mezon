import { MezonIcon, MzIcons20 } from '@mezon/ui';
import { ChannelStreamMode } from 'mezon-js';
import Tooltip from 'rc-tooltip';
import { memo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import SoundSquare from '../../GifsStickersEmojis/SoundSquare';

interface SoundReactionControlProps {
	isGridView?: boolean;
	isShowMember?: boolean;
	showSoundPanel: boolean;
	onVisibleChange: (visible: boolean) => void;
	onSoundSelect: (soundId: string, soundUrl: string) => void;
}

export const SoundReactionControl = memo(({ showSoundPanel, onVisibleChange, onSoundSelect }: SoundReactionControlProps) => {
	const { t } = useTranslation('channelVoice');
	const handleClose = useCallback(() => {
		onVisibleChange(false);
	}, [onVisibleChange]);

	const handleSoundSelect = useCallback(
		(soundId: string, soundUrl: string) => {
			onSoundSelect(soundId, soundUrl);
		},
		[onSoundSelect]
	);

	const iconClassName = 'cursor-pointer text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)]';

	return (
		<Tooltip
			placement="topLeft"
			align={{ offset: [0, -28] }}
			trigger={['click']}
			overlayClassName="w-auto text-theme-primary"
			visible={showSoundPanel}
			onVisibleChange={onVisibleChange}
			overlay={
				<div className="mz-glass-elevated rounded-lg overflow-hidden shadow-xl">
					<SoundSquare mode={ChannelStreamMode.STREAM_MODE_CHANNEL} onClose={handleClose} onSoundSelect={handleSoundSelect} />
				</div>
			}
			destroyTooltipOnHide
		>
			<div title={t('soundboard')}>
				<MezonIcon icon={MzIcons20.mzSoundboard} className={iconClassName} />
			</div>
		</Tooltip>
	);
});

SoundReactionControl.displayName = 'SfuSoundReactionControl';

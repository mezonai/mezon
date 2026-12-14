import { MezonIcon, MzIcons20 } from '@mezon/ui';
import { ChannelStreamMode } from 'mezon-js';
import Tooltip from 'rc-tooltip';
import { memo, useCallback } from 'react';
import SoundSquare from '../../GifsStickersEmojis/SoundSquare';

interface SoundReactionControlProps {
	isGridView?: boolean;
	isShowMember?: boolean;
	showSoundPanel: boolean;
	onVisibleChange: (visible: boolean) => void;
	onSoundSelect: (soundId: string, soundUrl: string) => void;
}

export const SoundReactionControl = memo(({ showSoundPanel, onVisibleChange, onSoundSelect }: SoundReactionControlProps) => {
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
				<div className="mz-glass-elevated w-[min(430px,calc(100vw-24px))] h-[min(500px,calc(100vh-140px))] rounded-xl border border-theme-primary overflow-hidden [box-shadow:var(--mz-shadow-card,0_12px_32px_rgba(0,0,0,0.28))]">
					<SoundSquare mode={ChannelStreamMode.STREAM_MODE_CHANNEL} onClose={handleClose} onSoundSelect={handleSoundSelect} />
				</div>
			}
			destroyTooltipOnHide
		>
			<div>
				<MezonIcon icon={MzIcons20.mzSoundboard} className={iconClassName} />
			</div>
		</Tooltip>
	);
});

SoundReactionControl.displayName = 'SfuSoundReactionControl';

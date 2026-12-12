import { useGifsStickersEmoji } from '@mezon/core';
import { reactionActions, referencesActions } from '@mezon/store';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
import { SubPanelName } from '@mezon/utils';
import { memo, useCallback } from 'react';
import { useDispatch } from 'react-redux';

type ReactionBottomProps = {
	smileButtonRef: React.RefObject<HTMLDivElement>;
	messageIdRefReaction: string;
};

const ReactionBottom = ({ smileButtonRef, messageIdRefReaction }: ReactionBottomProps) => {
	const dispatch = useDispatch();
	const { setSubPanelActive } = useGifsStickersEmoji();
	const handleClickOpenEmojiBottom = useCallback(
		(event: React.MouseEvent<HTMLDivElement>) => {
			setSubPanelActive(SubPanelName.EMOJI_REACTION_BOTTOM);
			event.stopPropagation();
			dispatch(referencesActions.setIdReferenceMessageReaction(messageIdRefReaction));
		},
		[setSubPanelActive, dispatch, messageIdRefReaction]
	);

	const handleHoverSmileButton = useCallback(() => {
		if (smileButtonRef.current) {
			const rect = smileButtonRef.current.getBoundingClientRect();

			dispatch(
				reactionActions.setPositionOfSmileButton({
					top: rect.top,
					right: rect.right,
					left: rect.left,
					bottom: rect.bottom
				})
			);
		}
		setSubPanelActive(SubPanelName.NONE);
	}, [smileButtonRef, dispatch, setSubPanelActive]);

	return (
		<div onMouseEnter={handleHoverSmileButton} onClick={handleClickOpenEmojiBottom} ref={smileButtonRef}>
			<MezonIcon icon={MzIcons20.mzEmoji} className="text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)]" />
		</div>
	);
};

export default memo(ReactionBottom);

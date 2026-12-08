import type { RootState } from '@mezon/store';
import {
	selectBreakoutInvite,
	selectBreakoutPending,
	selectChannelsEntitiesByClanId,
	selectEntitiesChannelsByUser,
	useAppDispatch,
	voiceActions
} from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

export interface BreakoutInviteModalProps {
	clanId: string;
}

export const BreakoutInviteModal: React.FC<BreakoutInviteModalProps> = ({ clanId }) => {
	const { t } = useTranslation('channelVoice');
	const dispatch = useAppDispatch();
	const breakoutInvite = useSelector(selectBreakoutInvite);
	const breakoutPending = useSelector(selectBreakoutPending);
	const clanChannelEntities = useSelector((state: RootState) => selectChannelsEntitiesByClanId(state, clanId));
	const userChannelEntities = useSelector(selectEntitiesChannelsByUser);

	const invite = breakoutInvite?.invite ?? null;

	useEffect(() => {
		if (!invite) {
			return;
		}
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				e.stopPropagation();
				dispatch(voiceActions.dismissBreakoutInvite());
			}
		};
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, [dispatch, invite]);

	if (!breakoutInvite || !invite) {
		return null;
	}

	const resolveVoiceChannelName = (roomId: string): string | null => {
		const fromClan = clanChannelEntities?.[roomId]?.channel_label?.trim();
		if (fromClan) {
			return fromClan;
		}
		const fromUser = userChannelEntities?.[roomId]?.channel_label?.trim();
		if (fromUser) {
			return fromUser;
		}
		return null;
	};

	const handleDismiss = () => {
		dispatch(voiceActions.dismissBreakoutInvite());
	};

	const handleAccept = (selectedRoomId?: string) => {
		void dispatch(
			voiceActions.acceptBreakoutInvite({
				selectedRoomId
			})
		);
	};

	const assignedRoomName = invite.kind === 'Assigned' ? resolveVoiceChannelName(invite.roomId) : null;

	return (
		<div className="fixed inset-0 z-[130] flex items-center justify-center bg-modal-overlay p-4">
			<div
				role="dialog"
				aria-modal="true"
				className="flex w-full max-w-[440px] flex-col gap-3 rounded-xl border-theme-primary bg-theme-setting-primary p-6 text-theme-primary [box-shadow:var(--mz-shadow-card,0_12px_32px_rgba(0,0,0,0.32))]"
				onClick={(e) => e.stopPropagation()}
			>
				<div className="flex items-center gap-2">
					<span className="text-[var(--mz-accent-ink,var(--mz-accent))]">
						<MezonIcon icon={MzIcons20.mzBreakout} />
					</span>
					<h3 className="text-xl font-semibold text-theme-primary-active">{t('breakout.title')}</h3>
				</div>

				<p className="text-sm text-theme-muted">
					{invite.kind === 'Assigned'
						? t('breakout.inviteAssigned')
						: invite.kind === 'Choose'
							? t('breakout.inviteChoose')
							: t('breakout.inviteReturn')}
				</p>

				{assignedRoomName && (
					<div className="flex items-center gap-2 rounded-lg border-theme-primary bg-theme-surface px-3 py-2">
						<span className="text-[var(--mz-accent-ink,var(--mz-accent))]">
							<MezonIcon icon={MzIcons16.mzBreakout} />
						</span>
						<span className="truncate text-sm font-semibold text-theme-primary-active">{assignedRoomName}</span>
					</div>
				)}

				{invite.kind === 'Choose' && invite.roomIds.length > 0 && (
					<div className="flex max-h-[240px] flex-wrap gap-2 overflow-y-auto">
						{invite.roomIds.map((roomId, idx) => {
							const label = resolveVoiceChannelName(roomId) || t('breakout.room', { number: idx + 1 });
							return (
								<button
									key={roomId}
									type="button"
									disabled={breakoutPending}
									onClick={() => handleAccept(roomId)}
									className="rounded-lg border-theme-primary bg-button-secondary px-3.5 py-2 text-sm font-medium text-theme-primary-active transition-colors hover:bg-[var(--mz-accent)] hover:text-[var(--mz-on-accent)] hover:border-transparent disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
								>
									{label}
								</button>
							);
						})}
					</div>
				)}

				<div className="flex items-center justify-end gap-3 pt-2">
					<button
						type="button"
						onClick={handleDismiss}
						className="rounded-lg border-theme-primary bg-button-secondary bg-secondary-button-hover px-3.5 py-2 text-sm font-medium text-theme-primary-active transition-colors cursor-pointer"
					>
						{t('breakout.later')}
					</button>
					{invite.kind !== 'Choose' && (
						<button
							type="button"
							disabled={breakoutPending}
							onClick={() => handleAccept()}
							className="btn-primary btn-primary-hover rounded-lg px-4 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
						>
							{invite.kind === 'Return' ? t('breakout.returnToMain') : t('breakout.join')}
						</button>
					)}
				</div>
			</div>
		</div>
	);
};

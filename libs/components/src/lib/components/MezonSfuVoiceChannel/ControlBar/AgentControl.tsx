import { usePermissionChecker } from '@mezon/core';
import { handleAddAgentToVoice, handleKickAgentFromVoice, selectVoiceInfo, useAppDispatch } from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20, MzIcons24, SpinningIcon } from '@mezon/ui';
import { EPermission } from '@mezon/utils';
import { memo, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { SFU_CONTROL_BUTTON_CLASS } from './controlStyles';

const AGENT_PENDING_TIMEOUT_MS = 30000;

export const useSfuAgentToggle = (isExternalCalling: boolean | undefined, roomId: string | undefined, active: boolean, onAdded?: () => void) => {
	const voiceInfo = useSelector(selectVoiceInfo);
	const dispatch = useAppDispatch();
	const [target, setTarget] = useState<boolean>();
	const loading = target !== undefined && target !== active;

	useEffect(() => {
		if (target === undefined) return;
		if (target === active) {
			setTarget(undefined);
			return;
		}
		const timer = window.setTimeout(() => setTarget(undefined), AGENT_PENDING_TIMEOUT_MS);
		return () => window.clearTimeout(timer);
	}, [active, target]);

	const toggle = useCallback(async () => {
		const channelId = isExternalCalling ? roomId : voiceInfo?.channelId;

		if (!channelId || loading) return;
		const payload = {
			channel_id: isExternalCalling ? '0' : channelId,
			room_name: isExternalCalling ? channelId : '0'
		};

		setTarget(!active);

		try {
			await dispatch(active ? handleKickAgentFromVoice(payload) : handleAddAgentToVoice(payload)).unwrap();
			if (!active) onAdded?.();
		} catch {
			setTarget(undefined);
		}
	}, [active, dispatch, isExternalCalling, loading, onAdded, roomId, voiceInfo?.channelId]);

	return { loading, toggle };
};

interface SfuAgentControlProps {
	isExternalCalling?: boolean;
	active?: boolean;
	loading: boolean;
	onToggle: () => Promise<void>;
	showHint?: boolean;
	onDismissHint?: () => void;
	asMenuItem?: boolean;
}

export const SfuAgentControl = memo(
	({ isExternalCalling, active = false, loading, onToggle, showHint = false, onDismissHint, asMenuItem = false }: SfuAgentControlProps) => {
		const { t } = useTranslation('channelVoice');
		const [hasChannelPermission] = usePermissionChecker([EPermission.manageChannel]);

		if (!hasChannelPermission && !isExternalCalling) return null;

		if (asMenuItem) {
			return (
				<button
					type="button"
					role="menuitem"
					disabled={loading}
					onClick={() => void onToggle()}
					className={`mz-sfu-more-item ${active ? 'mz-sfu-more-item-active' : ''}`}
				>
					{loading ? (
						<SpinningIcon icon={MzIcons20.mzSpinner} className="size-4 [&>svg]:size-4" />
					) : (
						<MezonIcon icon={MzIcons20.mzBot} className="size-4" />
					)}
					<span className="truncate">{t(active ? 'removeAgent' : 'addAgent')}</span>
				</button>
			);
		}

		return (
			<div className="relative">
				<button
					type="button"
					disabled={loading}
					onClick={() => void onToggle()}
					aria-label={t(active ? 'removeAgent' : 'addAgent')}
					title={t(active ? 'removeAgent' : 'addAgent')}
					className={`${SFU_CONTROL_BUTTON_CLASS} ${active ? '!bg-blue-500 hover:!bg-blue-600' : ''} ${loading ? 'cursor-default' : ''}`}
				>
					{loading ? <SpinningIcon icon={MzIcons20.mzSpinner} /> : <AgentIcon />}
				</button>
				{showHint && !active && !loading && <AgentHint onDismiss={onDismissHint} />}
			</div>
		);
	}
);

const AgentHint = ({ onDismiss }: { onDismiss?: () => void }) => {
	const { t } = useTranslation('channelVoice');

	return (
		<div className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 z-20 mb-[calc(14px_+_var(--mz-sfu-recording-row,0px))] w-72 max-md:hidden">
			<div className="mz-glass-elevated pointer-events-auto relative rounded-xl border border-theme-primary bg-theme-setting-primary p-3.5 text-left text-theme-primary [box-shadow:var(--mz-shadow-card,0_8px_24px_rgba(0,0,0,0.28))]">
				<div className="flex items-center gap-2">
					<span className="flex h-5 w-5 shrink-0 items-center justify-center">
						<MezonIcon icon={MzIcons20.mzBot} className="text-[var(--button-theme-primary,#5265ec)]" />
					</span>
					<span className="min-w-0 flex-1 truncate text-sm font-semibold text-theme-primary-active">{t('agentHint.title')}</span>
					<button
						type="button"
						aria-label={t('mediaPermission.close')}
						className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--mz-icon)] bg-item-hover hover:text-[var(--mz-icon-selected)] cursor-pointer"
						onClick={onDismiss}
					>
						<MezonIcon icon={MzIcons16.mzClose} />
					</button>
				</div>
				<p className="mt-2 text-xs text-theme-primary">{t('agentHint.body')}</p>
				<span
					aria-hidden="true"
					className="absolute -bottom-[5px] left-1/2 -translate-x-1/2 h-2 w-2 rotate-45 border-b border-r border-color-primary bg-theme-setting-primary"
				/>
			</div>
		</div>
	);
};

const AgentIcon = () => (
	<>
		<MezonIcon icon={MzIcons24.mzBot} className="text-white max-md:hidden" />
		<MezonIcon icon={MzIcons20.mzBot} className="hidden text-white max-md:block" />
	</>
);

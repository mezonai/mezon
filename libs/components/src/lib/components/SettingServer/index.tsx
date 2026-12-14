import { useRealtimeServer } from '@mezon/core';
import type { RealtimeServerChoice } from '@mezon/transport';
import { REALTIME_SERVER_CHOICES, realtimeServerRegion } from '@mezon/transport';
import { generateE2eId } from '@mezon/utils';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

interface ISettingServerProps {
	menuIsOpen: boolean;
}

export const SettingServer = (_props: ISettingServerProps) => {
	const { t } = useTranslation(['setting']);
	const { choice, region, isConnected, selectServer } = useRealtimeServer();

	const serverList = useMemo(() => {
		return REALTIME_SERVER_CHOICES.map((value: RealtimeServerChoice) => ({
			value,
			title: realtimeServerRegion(value) ?? t('setting:server.auto'),
			description:
				value === 'auto'
					? choice === 'auto' && region
						? t('setting:server.inUse', { region })
						: t('setting:server.autoHint')
					: value === 'us'
						? t('setting:server.unitedStates')
						: t('setting:server.vietnam')
		}));
	}, [t, choice, region]);

	// Not connected means the reconnect wave is working on it — saying nothing would leave a user
	// whose pinned node is down with no clue why the app went quiet.
	const connectionLine = useMemo(() => {
		if (!region) {
			return null;
		}
		return isConnected ? t('setting:server.connectedTo', { region }) : t('setting:server.connectingTo', { region });
	}, [t, region, isConnected]);

	return (
		<div className="w-full min-w-0 flex flex-col text-theme-primary text-sm">
			<h1 className="text-xl font-semibold tracking-tight mb-6 text-theme-primary-active">{t('setting:appSettings.server')}</h1>
			<div className="rounded-xl bg-theme-setting-nav border border-theme-primary p-4">
				<div className="flex flex-col gap-2.5">
					{serverList.map((server) => (
						<div
							key={server.value}
							className={`flex items-center justify-between gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
								choice === server.value
									? 'border-[var(--mz-accent,var(--button-theme-primary))] bg-item-theme'
									: 'border-color-primary bg-theme-setting-primary bg-item-hover'
							}`}
							onClick={() => selectServer(server.value)}
							data-e2e={generateE2eId(`user_setting.server.server_item`)}
						>
							<div className="flex flex-col gap-1 min-w-0">
								<span className="text-theme-primary-active font-medium">{server.title}</span>
								<span className="text-xs text-theme-muted">{server.description}</span>
							</div>
							<span
								className={`w-4 h-4 shrink-0 rounded-full border flex items-center justify-center ${
									choice === server.value ? 'border-[var(--mz-accent,var(--button-theme-primary))]' : 'border-color-primary'
								}`}
							>
								{choice === server.value ? (
									<span className="w-2 h-2 rounded-full bg-[var(--mz-accent,var(--button-theme-primary))]" />
								) : null}
							</span>
						</div>
					))}
				</div>
				{connectionLine ? <p className="mt-4 text-xs text-theme-muted">{connectionLine}</p> : null}
			</div>
			<p className="mt-4 text-xs text-theme-muted">{t('setting:server.footer')}</p>
		</div>
	);
};

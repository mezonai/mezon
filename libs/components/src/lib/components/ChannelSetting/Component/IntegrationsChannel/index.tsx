import { fetchWebhooks, useAppDispatch } from '@mezon/store';
import type { IChannel } from '@mezon/utils';
import { useEffect } from 'react';
import Integrations from '../../../ClanSettings/Integrations';

interface IIntegrationsChannelProps {
	currentChannel?: IChannel;
}

const IntegrationsChannel = ({ currentChannel }: IIntegrationsChannelProps) => {
	const dispatch = useAppDispatch();

	useEffect(() => {
		dispatch(fetchWebhooks({ channelId: currentChannel?.channel_id as string, clanId: currentChannel?.clan_id as string }));
	}, []);

	return (
		<div className="w-full min-w-0 flex flex-col flex-1 text-theme-primary">
			<Integrations isClanSetting={false} />
		</div>
	);
};

export default IntegrationsChannel;

import { useEnsureClanMembersByClan } from '@mezon/core';
import type { EventManagementEntity } from '@mezon/store';
import { selectAllAccount, selectAllTextChannel, selectCurrentClanId } from '@mezon/store';
import { OptionEvent, generateE2eId, isRealClanId } from '@mezon/utils';
import { useMemo } from 'react';
import { useSelector } from 'react-redux';
import ItemEventManagement from '../ModalCreate/itemEventManagement';

type ListEventManagementProps = {
	allEventManagement: EventManagementEntity[];
	openModelUpdate: () => void;
	onUpdateEventId: (id: string) => void;
	onClose: () => void;
};

const ListEventManagement = (props: ListEventManagementProps) => {
	const { allEventManagement, openModelUpdate, onUpdateEventId, onClose } = props;
	const currentClanId = useSelector(selectCurrentClanId);
	const allThreadChannelPrivate = useSelector(selectAllTextChannel);
	const userId = useSelector(selectAllAccount)?.user?.id;

	const visibleEvents = useMemo(() => {
		const allThreadChannelPrivateIds = allThreadChannelPrivate.map((channel) => channel.channel_id);
		return allEventManagement.filter(
			(event) =>
				(!event?.is_external || event.creator_id === userId) &&
				(!event.channel_id || event.channel_id === '0' || allThreadChannelPrivateIds.includes(event.channel_id))
		);
	}, [allEventManagement, allThreadChannelPrivate, userId]);

	const creatorEntries = useMemo(
		() =>
			visibleEvents.map((event) => ({
				clanId: event?.clan_id && isRealClanId(event.clan_id) ? event.clan_id : currentClanId,
				userId: event?.creator_id
			})),
		[visibleEvents, currentClanId]
	);
	useEnsureClanMembersByClan(creatorEntries);

	return visibleEvents.map((event, index) => {
		return (
			<div key={index} data-e2e={generateE2eId('clan_page.modal.create_event.event_management.item')}>
				<ItemEventManagement
					topic={event.title || ''}
					voiceChannel={event.channel_voice_id || ''}
					titleEvent={event.title || ''}
					address={event.address}
					option={event.address ? OptionEvent.OPTION_LOCATION : OptionEvent.OPTION_SPEAKER}
					logoRight={event.logo}
					event={event}
					openModelUpdate={openModelUpdate}
					onEventUpdateId={onUpdateEventId}
					textChannelId={event.channel_id}
					onClose={onClose}
				/>
			</div>
		);
	});
};

export default ListEventManagement;

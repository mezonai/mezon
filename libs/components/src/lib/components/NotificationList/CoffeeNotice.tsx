import {
	listChannelsByUserActions,
	selectChannelById,
	selectChannelByIdAndClanId,
	selectChannelDetailById,
	selectClanById,
	selectDirectById,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { generateE2eId, isRealClanId } from '@mezon/utils';
import { ChannelType } from 'mezon-js';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import type { CoffeeNoticeTarget } from './coffeeNoticeTarget';
import { useCoffeeNoticeJump } from './useCoffeeNoticeJump';

type CoffeeNoticeProps = {
	target: CoffeeNoticeTarget;
};

export const CoffeeNoticeJump = ({ target, onCloseTooltip }: CoffeeNoticeProps & { onCloseTooltip?: () => void }) => {
	const { t } = useTranslation('channelTopbar');
	const handleJump = useCoffeeNoticeJump(target, onCloseTooltip);

	return (
		<button
			className="mz-glass-pill-btn absolute py-1 px-2 bottom-[10px] z-50 right-3 text-[10px] rounded-lg border-theme-primary transition-all duration-300 group-hover:block hidden bg-item-theme"
			onClick={handleJump}
			data-e2e={generateE2eId('chat.channel_message.inbox.for_you.button.jump')}
		>
			{t('tooltips.jump')}
		</button>
	);
};

export const CoffeeNoticePlace = ({ target }: CoffeeNoticeProps) =>
	isRealClanId(target.clanId) ? <ClanPlace target={target} /> : <DirectPlace target={target} />;

const PlaceLabel = ({ parts }: { parts: (string | undefined)[] }) => {
	const label = parts.filter(Boolean).join(' > ');
	if (!label) return null;
	return (
		<span className="text-zinc-400 text-[11px] truncate pr-12" title={label}>
			{label}
		</span>
	);
};

const ClanPlace = ({ target: { clanId, channelId } }: CoffeeNoticeProps) => {
	const dispatch = useAppDispatch();
	const clan = useAppSelector(selectClanById(clanId));
	const loadedChannel = useAppSelector((state) => selectChannelByIdAndClanId(state, clanId, channelId) || selectChannelById(state, channelId));
	const channelDetail = useAppSelector((state) => selectChannelDetailById(state, channelId));
	const channel = loadedChannel || channelDetail;
	const parentId = channel?.parent_id || '0';
	const parent = useAppSelector((state) => selectChannelByIdAndClanId(state, clanId, parentId) || selectChannelById(state, parentId));
	const isDetailNeeded = Boolean(clan) && !loadedChannel && channelDetail === undefined;

	useEffect(() => {
		if (isDetailNeeded) {
			dispatch(listChannelsByUserActions.fetchChannelDetail({ channelId }));
		}
	}, [isDetailNeeded, channelId, dispatch]);

	const isThread = channel?.type === ChannelType.CHANNEL_TYPE_THREAD;
	const channelName = channel?.channel_label && (isThread ? channel.channel_label : `#${channel.channel_label}`);
	return <PlaceLabel parts={[clan?.clan_name, parent?.channel_label && `#${parent.channel_label}`, channelName]} />;
};

const DirectPlace = ({ target: { channelId } }: CoffeeNoticeProps) => {
	const { t } = useTranslation('channelTopbar');
	const direct = useAppSelector((state) => selectDirectById(state, channelId));
	const groupName = direct?.type === ChannelType.CHANNEL_TYPE_GROUP ? direct.channel_label : undefined;
	return <PlaceLabel parts={[groupName || t('directMessage')]} />;
};

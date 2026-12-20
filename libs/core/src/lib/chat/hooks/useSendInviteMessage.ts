import { getStore, selectDirectById, selectOgpData } from '@mezon/store';
import { useMezon } from '@mezon/transport';
import type { IMessageSendPayload } from '@mezon/utils';
import { EBacktickType, EOgpType, processText, sleep } from '@mezon/utils';
import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

export type SendInviteOgpPreview = {
	url: string;
	image?: string;
	index?: number;
	title?: string;
	description?: string;
	type?: string;
	clan_id?: string;
	member_count?: number;
	banner?: string;
	is_community?: boolean;
};

export function useSendInviteMessage() {
	const { t } = useTranslation('linkMessageInvite');
	const { clientRef, sessionRef } = useMezon();
	const client = clientRef.current;

	const sendInviteMessage = React.useCallback(
		async (url: string, channel_id: string, channelMode: number, code?: number, explicitOgpData?: SendInviteOgpPreview | null) => {
			const { links, markdowns } = processText(url);
			const linkInMk: { type: EBacktickType; e?: number; s?: number }[] = [];

			links.forEach((link) => {
				const item = {
					type: EBacktickType.LINK,
					e: link?.e,
					s: link?.s
				};
				linkInMk.push(item);
			});

			const mk = [...markdowns, ...linkInMk];
			const store = getStore();
			const globalOgpData = selectOgpData(store.getState());
			const matchingGlobalOgp =
				explicitOgpData === undefined && globalOgpData?.url && globalOgpData.url.trim() === url.trim() ? globalOgpData : null;
			const ogpData = explicitOgpData ?? matchingGlobalOgp;

			if (ogpData) {
				mk.push({
					description: ogpData?.description?.slice(0, 200) || '',
					image: ogpData?.image || '',
					title: ogpData.type !== EOgpType.image ? ogpData?.title || '' : '',
					s: url.length || 0,
					e: (url.length || 0) + 1,
					type: EBacktickType.OGP_PREVIEW,
					index: ogpData.index ?? 0,
					clanId: ogpData.clan_id,
					url: ogpData.url,
					member_count: ogpData.member_count,
					banner: ogpData.banner,
					is_community: ogpData.is_community
				});
			}

			const content: IMessageSendPayload = {
				t: url,
				mk
			};

			const session = sessionRef.current;
			const client = clientRef.current;

			if (!client || !session || !channel_id) {
				throw new Error('Client is not initialized');
			}

			const foundDM = selectDirectById(store.getState(), channel_id);
			if (!foundDM) {
				await sleep(100);
			}

			await client.sendChannelMessage(
				session,
				'0',
				channel_id,
				channelMode,
				false,
				typeof content === 'object' ? JSON.stringify(content) : content,
				[],
				[],
				[],
				undefined,
				undefined,
				undefined,
				code
			);
		},
		[sessionRef, clientRef, t]
	);

	return useMemo(
		() => ({
			client,
			sendInviteMessage
		}),
		[client, sendInviteMessage]
	);
}

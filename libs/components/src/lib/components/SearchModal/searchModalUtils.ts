import type { DirectEntity } from '@mezon/store';
import type { SearchItemProps } from '@mezon/utils';
import { TypeSearch, normalizeString } from '@mezon/utils';
import { ChannelType } from 'mezon-js';

export type SelfAccountIdentity = {
	id?: string;
	username?: string;
	display_name?: string;
	avatar_url?: string;
};

/**
 * Resolves the target user ID for a 1:1 DM entity. Falls back to matching the
 * signed-in account when socket-created self-DMs arrive without `user_ids`.
 */
export const resolveDmUserId = (itemDM: DirectEntity, currentUser?: SelfAccountIdentity): string | undefined => {
	const ids = (itemDM.user_ids ?? []).filter(Boolean);
	if (ids.length > 0) {
		if (currentUser?.id) {
			return ids.find((uid) => uid !== currentUser.id) ?? ids[0];
		}
		return ids[0];
	}
	if (!currentUser?.id) {
		return undefined;
	}
	if (itemDM.creator_id && itemDM.creator_id !== currentUser.id) {
		return undefined;
	}
	const normalizedLabel = normalizeString(itemDM.channel_label || '').trim();
	if (!normalizedLabel) {
		return undefined;
	}
	const matchesSelf = [currentUser.display_name, currentUser.username]
		.map((name) => normalizeString(name || '').trim())
		.filter(Boolean)
		.some((name) => name === normalizedLabel);
	return matchesSelf ? currentUser.id : undefined;
};

/**
 * Deduplicates Ctrl+K items by `id` and, for 1:1 direct entries, by user ID so
 * a local DM (`id = channel_id`) and a `SearchCtrlK` user hit (`id = user_id`)
 * cannot both appear in the results, always preferring the local DM row.
 */
export const dedupeSearchItems = (items: SearchItemProps[]): SearchItemProps[] => {
	const hasLocalDmForUser = new Set<string>();
	for (const item of items) {
		if (item.typeChat === TypeSearch.Dm_Type && item.type === ChannelType.CHANNEL_TYPE_DM && item.idDM) {
			hasLocalDmForUser.add(item.idDM);
		}
	}

	const seenIds = new Set<string>();
	const seenDmUserIds = new Set<string>();

	return items.filter((item) => {
		const isDirectUserItem = item.typeChat === TypeSearch.Dm_Type && item.type !== ChannelType.CHANNEL_TYPE_GROUP;
		const dmUserId = isDirectUserItem ? item.idDM || (item.type === undefined ? item.id : undefined) : undefined;

		if (dmUserId && item.type !== ChannelType.CHANNEL_TYPE_DM && hasLocalDmForUser.has(dmUserId)) {
			return false;
		}
		if (item.id && seenIds.has(item.id)) {
			return false;
		}
		if (dmUserId && seenDmUserIds.has(dmUserId)) {
			return false;
		}

		if (item.id) {
			seenIds.add(item.id);
		}
		if (dmUserId) {
			seenDmUserIds.add(dmUserId);
		}
		return true;
	});
};

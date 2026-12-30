import { afterAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { DirectEntity } from '@mezon/store';
import type { SearchItemProps } from '@mezon/utils';
import type { ChangeEvent, ReactElement } from 'react';
import SearchModal from './index';
import { dedupeSearchItems, resolveDmUserId } from './searchModalUtils';

type TestInstance = { type: unknown; props: Record<string, unknown> };
type TestRenderer = {
	root: {
		findByType: (type: unknown) => TestInstance;
	};
	update: (element: ReactElement) => void;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void | Promise<void>) => Promise<void>;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

const ChannelType = {
	CHANNEL_TYPE_CHANNEL: 1,
	CHANNEL_TYPE_GROUP: 2,
	CHANNEL_TYPE_DM: 3,
	CHANNEL_TYPE_THREAD: 7
} as const;

const TypeSearch = {
	Dm_Type: 1,
	Channel_Type: 2
} as const;

const EMPTY_OBJ = {};
const EMPTY_ARR: never[] = [];
const mockAccountState = { user: undefined as { id?: string; username?: string; display_name?: string; avatar_url?: string } | undefined };
let mockDirectMessages: DirectEntity[] = [];
let mockCtrlKList: SearchItemProps[] = [];
let mockClanUsersEntities: Record<string, { clan_nick?: string }> = EMPTY_OBJ;
let lastListGroupProps: {
	listItemWithoutRecent: SearchItemProps[];
	normalizeSearchText: string;
} | null = null;

jest.mock('mezon-js', () => ({
	ChannelType: {
		CHANNEL_TYPE_CHANNEL: 1,
		CHANNEL_TYPE_GROUP: 2,
		CHANNEL_TYPE_DM: 3,
		CHANNEL_TYPE_FORUM: 5,
		CHANNEL_TYPE_STREAMING: 6,
		CHANNEL_TYPE_THREAD: 7,
		CHANNEL_TYPE_APP: 8,
		CHANNEL_TYPE_ANNOUNCEMENT: 9,
		CHANNEL_TYPE_MEZON_VOICE: 10
	}
}));

jest.mock('lodash.debounce', () => ({
	__esModule: true,
	default: (fn: (value: string) => void) => fn
}));

jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key })
}));

jest.mock(
	'@mezon/core',
	() => ({
		useAppNavigation: () => ({
			toDmGroupPageFromMainApp: jest.fn((id: string) => `/dm/${id}`),
			toChannelPage: jest.fn((id: string) => `/channel/${id}`),
			navigate: jest.fn()
		}),
		useDirect: () => ({
			createDirectMessageWithUser: jest.fn()
		})
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => ({
		appActions: { setIsShowSettingFooterStatus: jest.fn(), setIsShowCanvas: jest.fn() },
		categoriesActions: { setCtrlKSelectedChannelId: jest.fn(), setCtrlKFocusChannel: jest.fn() },
		channelsActions: { setPreviousChannels: jest.fn() },
		directActions: { openDirectMessage: jest.fn(), joinDirectMessage: jest.fn() },
		listChannelsByUserActions: { updateChannelBadgeCount: jest.fn() },
		messagesActions: { setIsFocused: jest.fn() },
		selectAllAccount: () => mockAccountState,
		selectAllChannelsInAllClans: () => EMPTY_OBJ,
		selectAllCtrlK: () => mockCtrlKList,
		selectAllDirectMessages: () => mockDirectMessages,
		selectChannelMetaEntities: () => EMPTY_OBJ,
		selectClansEntities: () => EMPTY_OBJ,
		selectDmMetaEntities: () => EMPTY_OBJ,
		selectClanMemberPointEntities: () => mockClanUsersEntities,
		selectPreviousChannels: () => EMPTY_ARR,
		useAppDispatch: () => () => Promise.resolve(true),
		useAppSelector: (selector: () => unknown) => selector(),
		userChannelsActions: {
			fetchSearchCtrlK: (payload: unknown) => ({ type: 'allUsersByAddChannel/fetchSearchCtrlK', payload })
		}
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => ({
		InputField: function InputField(_props: { onChange?: (e: ChangeEvent<HTMLInputElement>) => void }) {
			return null;
		}
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => {
		const normalizeString = (str: string) =>
			str?.length
				? str
						.normalize('NFD')
						.replace(/[\u0300-\u036f]/g, '')
						.toUpperCase()
				: '';
		const normalizeSearchString = (str: string) => normalizeString(str).replace(/-/g, ' ').replace(/_/g, ' ').replace(/\+/g, ' ');
		const filterListByName = (listSearch: SearchItemProps[], searchText: string, isSearchByUsername: boolean) => {
			if (!searchText.trim()) return listSearch;
			const searchUpper = normalizeSearchString(isSearchByUsername || searchText.startsWith('#') ? searchText.slice(1) : searchText);
			return listSearch.filter((item) => {
				if (isSearchByUsername && item.typeChat === 2) return false;
				return [item.prioritizeName, item.name, item.displayName, item.searchName]
					.map((v) => (v ? normalizeSearchString(v) : ''))
					.some((v) => v.includes(searchUpper));
			});
		};
		return {
			TypeSearch: { Dm_Type: 1, Channel_Type: 2 },
			createImgproxyUrl: (url: string) => url,
			filterListByName,
			generateE2eId: (id: string) => id,
			isDmOrGroupChannelType: (type?: number | null) => type === 2 || type === 3,
			isRealClanId: (clanId?: string | null) =>
				Boolean(clanId && clanId.trim() !== '' && clanId.trim() !== '0' && !clanId.trim().startsWith('-')),
			normalizeString,
			sortFilteredList: (filteredList: SearchItemProps[]) => [...filteredList]
		};
	},
	{ virtual: true }
);

jest.mock('../../components', () => ({
	ModalLayout: ({ children }: { children: ReactElement }) => children
}));

jest.mock('./ListGroupSeacrhModal', () => ({
	ListGroupSearchModal: (props: { listItemWithoutRecent: SearchItemProps[]; normalizeSearchText: string }) => {
		lastListGroupProps = props;
		return null;
	}
}));

const { InputField: MockInputField } = jest.requireMock<{ InputField: unknown }>('@mezon/ui');

describe('searchModalUtils', () => {
	const currentUser = {
		id: 'u-me',
		username: 'nguyentran',
		display_name: 'Nguyen Tran Nhan',
		avatar_url: 'https://cdn.example/me.png'
	};

	it('resolves DM user IDs across 1:1, 2-element, self-DM, and partial socket payloads', () => {
		expect(resolveDmUserId({ id: 'ch-1', user_ids: ['u-peer'] } as DirectEntity, currentUser)).toBe('u-peer');
		expect(resolveDmUserId({ id: 'ch-2', user_ids: ['u-me', 'u-peer'] } as DirectEntity, currentUser)).toBe('u-peer');
		expect(resolveDmUserId({ id: 'ch-self', user_ids: ['u-me'] } as DirectEntity, currentUser)).toBe('u-me');
		expect(resolveDmUserId({ id: 'ch-self', user_ids: ['u-me', 'u-me'] } as DirectEntity, currentUser)).toBe('u-me');
		expect(resolveDmUserId({ id: 'ch-self', channel_label: 'Nguyen Tran Nhan' } as DirectEntity, currentUser)).toBe('u-me');
		expect(resolveDmUserId({ id: 'ch-self', channel_label: 'nguyentran' } as DirectEntity, currentUser)).toBe('u-me');
		expect(
			resolveDmUserId({ id: 'ch-peer-same-name', creator_id: 'u-other', channel_label: 'Nguyen Tran Nhan' } as DirectEntity, currentUser)
		).toBeUndefined();
		expect(resolveDmUserId({ id: 'ch-other', channel_label: 'Someone Else' } as DirectEntity, currentUser)).toBeUndefined();
	});

	it('deduplicates a local DM and SearchCtrlK user hit regardless of item order', () => {
		const localSelfDm: SearchItemProps = {
			id: 'ch-self',
			idDM: 'u-me',
			name: 'nguyentran',
			prioritizeName: 'Nguyen Tran Nhan',
			typeChat: TypeSearch.Dm_Type,
			type: ChannelType.CHANNEL_TYPE_DM
		};
		const ctrlkSelfUser: SearchItemProps = {
			id: 'u-me',
			idDM: 'u-me',
			name: 'Nguyen Tran Nhan',
			subText: 'nguyentran',
			prioritizeName: 'Nguyen Tran Nhan',
			typeChat: TypeSearch.Dm_Type
		};

		expect(dedupeSearchItems([localSelfDm, ctrlkSelfUser])).toEqual([localSelfDm]);
		expect(dedupeSearchItems([ctrlkSelfUser, localSelfDm])).toEqual([localSelfDm]);
	});

	it('deduplicates multiple local DM items sharing the same idDM and keeps distinct users/groups/channels', () => {
		const localDm1: SearchItemProps = {
			id: 'ch-self-1',
			idDM: 'u-me',
			typeChat: TypeSearch.Dm_Type,
			type: ChannelType.CHANNEL_TYPE_DM
		};
		const localDm2: SearchItemProps = {
			id: 'ch-self-2',
			idDM: 'u-me',
			typeChat: TypeSearch.Dm_Type,
			type: ChannelType.CHANNEL_TYPE_DM
		};
		const secondAccount: SearchItemProps = {
			id: 'u-other',
			idDM: 'u-other',
			name: 'Nguyen Tran Nhan',
			subText: 'nguyentran2',
			typeChat: TypeSearch.Dm_Type
		};
		const group1: SearchItemProps = {
			id: 'grp-1',
			idDM: 'grp-1',
			typeChat: TypeSearch.Dm_Type,
			type: ChannelType.CHANNEL_TYPE_GROUP
		};
		const group2: SearchItemProps = {
			id: 'grp-2',
			idDM: 'grp-2',
			typeChat: TypeSearch.Dm_Type,
			type: ChannelType.CHANNEL_TYPE_GROUP
		};
		const channel1: SearchItemProps = {
			id: 'ch-clan-1',
			typeChat: TypeSearch.Channel_Type,
			type: ChannelType.CHANNEL_TYPE_CHANNEL
		};

		expect(dedupeSearchItems([localDm1, localDm2, secondAccount, group1, group1, group2, channel1, channel1])).toEqual([
			localDm1,
			secondAccount,
			group1,
			group2,
			channel1
		]);
	});
});

describe('SearchModal self-DM deduplication', () => {
	const originalImage = (globalThis as unknown as { Image?: unknown }).Image;

	beforeEach(() => {
		(globalThis as unknown as { Image: unknown }).Image = class {
			src = '';
			decode() {
				return Promise.resolve();
			}
		};
		lastListGroupProps = null;
		mockAccountState.user = {
			id: 'u-me',
			username: 'nguyentran',
			display_name: 'Nguyen Tran Nhan',
			avatar_url: 'https://cdn.example/me.png'
		};
		mockDirectMessages = [];
		mockCtrlKList = [];
		mockClanUsersEntities = EMPTY_OBJ;
	});

	afterAll(() => {
		if (originalImage === undefined) {
			delete (globalThis as unknown as { Image?: unknown }).Image;
		} else {
			(globalThis as unknown as { Image?: unknown }).Image = originalImage;
		}
	});

	it('does not show duplicate self-DM when dmGroupChatList loads after cltrKList without cltrKList changing', async () => {
		const cachedCtrlKList: SearchItemProps[] = [
			{
				channelId: 'u-me',
				idDM: 'u-me',
				id: 'u-me',
				name: 'Nguyen Tran Nhan',
				subText: 'nguyentran',
				icon: '@',
				typeChat: TypeSearch.Dm_Type,
				prioritizeName: 'Nguyen Tran Nhan',
				searchName: 'Nguyen Tran Nhan.nguyentran',
				avatarUser: 'https://cdn.example/me.png'
			}
		];
		mockCtrlKList = cachedCtrlKList;
		mockDirectMessages = [];

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<SearchModal onClose={jest.fn()} />);
		});

		mockDirectMessages = [
			{
				id: 'ch-self',
				channel_id: 'ch-self',
				clan_id: '0',
				type: ChannelType.CHANNEL_TYPE_DM,
				active: 1,
				channel_label: 'Nguyen Tran Nhan',
				usernames: ['nguyentran'],
				display_names: ['Nguyen Tran Nhan'],
				avatars: ['https://cdn.example/me.png'],
				user_ids: ['u-me']
			} as DirectEntity
		];
		// Keep the exact same cltrKList reference to catch stale useMemo dependencies.
		mockCtrlKList = cachedCtrlKList;

		await act(async () => {
			renderer.update(<SearchModal onClose={jest.fn()} />);
		});

		const input = renderer.root.findByType(MockInputField);
		await act(async () => {
			(input.props.onChange as (e: ChangeEvent<HTMLInputElement>) => void)({
				target: { value: 'nguyentran' }
			} as ChangeEvent<HTMLInputElement>);
			await Promise.resolve();
		});

		expect(lastListGroupProps?.listItemWithoutRecent).toHaveLength(1);
		expect(lastListGroupProps?.listItemWithoutRecent[0]?.id).toBe('ch-self');

		await act(async () => {
			renderer.unmount();
		});
	});

	it('deduplicates socket-created self-DM missing channel_id, user_ids, and usernames against SearchCtrlK self user', async () => {
		mockDirectMessages = [
			{
				id: 'ch-self',
				clan_id: '0',
				channel_label: 'Nguyen Tran Nhan',
				type: ChannelType.CHANNEL_TYPE_DM,
				active: 1
			} as DirectEntity
		];
		mockCtrlKList = [
			{
				channelId: 'u-me',
				idDM: 'u-me',
				id: 'u-me',
				name: 'Nguyen Tran Nhan',
				subText: 'nguyentran',
				icon: '@',
				typeChat: TypeSearch.Dm_Type,
				prioritizeName: 'Nguyen Tran Nhan',
				searchName: 'Nguyen Tran Nhan.nguyentran',
				avatarUser: 'https://cdn.example/me.png'
			}
		];

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<SearchModal onClose={jest.fn()} />);
		});

		const input = renderer.root.findByType(MockInputField);
		await act(async () => {
			(input.props.onChange as (e: ChangeEvent<HTMLInputElement>) => void)({
				target: { value: 'nguyentran' }
			} as ChangeEvent<HTMLInputElement>);
			await Promise.resolve();
		});

		expect(lastListGroupProps?.listItemWithoutRecent).toHaveLength(1);
		expect(lastListGroupProps?.listItemWithoutRecent[0]?.id).toBe('ch-self');
		expect(lastListGroupProps?.listItemWithoutRecent[0]?.idDM).toBe('u-me');

		await act(async () => {
			renderer.unmount();
		});
	});

	it('deduplicates @username prefix searches to a single self-DM item', async () => {
		mockDirectMessages = [
			{
				id: 'ch-self',
				channel_id: 'ch-self',
				clan_id: '0',
				type: ChannelType.CHANNEL_TYPE_DM,
				active: 1,
				channel_label: 'Nguyen Tran Nhan',
				usernames: ['nguyentran'],
				display_names: ['Nguyen Tran Nhan'],
				avatars: ['https://cdn.example/me.png'],
				user_ids: ['u-me']
			} as DirectEntity
		];
		mockCtrlKList = [
			{
				channelId: 'u-me',
				idDM: 'u-me',
				id: 'u-me',
				name: 'Nguyen Tran Nhan',
				subText: 'nguyentran',
				icon: '@',
				typeChat: TypeSearch.Dm_Type,
				prioritizeName: 'Nguyen Tran Nhan',
				searchName: 'Nguyen Tran Nhan.nguyentran',
				avatarUser: 'https://cdn.example/me.png'
			}
		];

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<SearchModal onClose={jest.fn()} />);
		});

		const input = renderer.root.findByType(MockInputField);
		await act(async () => {
			(input.props.onChange as (e: ChangeEvent<HTMLInputElement>) => void)({
				target: { value: '@nguyentran' }
			} as ChangeEvent<HTMLInputElement>);
			await Promise.resolve();
		});

		expect(lastListGroupProps?.listItemWithoutRecent).toHaveLength(1);
		expect(lastListGroupProps?.listItemWithoutRecent[0]?.id).toBe('ch-self');

		await act(async () => {
			renderer.unmount();
		});
	});

	it('keeps the SearchCtrlK user hit when the local self-DM is closed (active === 0)', async () => {
		mockDirectMessages = [
			{
				id: 'ch-self',
				channel_id: 'ch-self',
				clan_id: '0',
				type: ChannelType.CHANNEL_TYPE_DM,
				active: 0,
				channel_label: 'Nguyen Tran Nhan',
				usernames: ['nguyentran'],
				display_names: ['Nguyen Tran Nhan'],
				user_ids: ['u-me']
			} as DirectEntity
		];
		mockCtrlKList = [
			{
				channelId: 'u-me',
				idDM: 'u-me',
				id: 'u-me',
				name: 'Nguyen Tran Nhan',
				subText: 'nguyentran',
				icon: '@',
				typeChat: TypeSearch.Dm_Type,
				prioritizeName: 'Nguyen Tran Nhan',
				searchName: 'Nguyen Tran Nhan.nguyentran',
				avatarUser: 'https://cdn.example/me.png'
			}
		];

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<SearchModal onClose={jest.fn()} />);
		});

		const input = renderer.root.findByType(MockInputField);
		await act(async () => {
			(input.props.onChange as (e: ChangeEvent<HTMLInputElement>) => void)({
				target: { value: 'nguyentran' }
			} as ChangeEvent<HTMLInputElement>);
			await Promise.resolve();
		});

		expect(lastListGroupProps?.listItemWithoutRecent).toHaveLength(1);
		expect(lastListGroupProps?.listItemWithoutRecent[0]?.id).toBe('u-me');

		await act(async () => {
			renderer.unmount();
		});
	});

	it('matches a partial socket-created self-DM by clan nickname', async () => {
		mockClanUsersEntities = { 'u-me': { clan_nick: 'MyClanAlias' } };
		mockDirectMessages = [
			{
				id: 'ch-self',
				channel_id: 'ch-self',
				clan_id: '0',
				channel_label: 'Nguyen Tran Nhan',
				type: ChannelType.CHANNEL_TYPE_DM,
				active: 1
			} as DirectEntity
		];

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<SearchModal onClose={jest.fn()} />);
		});

		const input = renderer.root.findByType(MockInputField);
		await act(async () => {
			(input.props.onChange as (e: ChangeEvent<HTMLInputElement>) => void)({
				target: { value: 'MyClanAlias' }
			} as ChangeEvent<HTMLInputElement>);
			await Promise.resolve();
		});

		expect(lastListGroupProps?.listItemWithoutRecent).toHaveLength(1);
		expect(lastListGroupProps?.listItemWithoutRecent[0]?.id).toBe('ch-self');

		await act(async () => {
			renderer.unmount();
		});
	});
});

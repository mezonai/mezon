/** @jest-environment jsdom */
import { describe, expect, it, jest } from '@jest/globals';
import type * as CoreModule from '@mezon/core';
import { useClanGroupDragAndDrop } from '@mezon/core';
import type * as StoreModule from '@mezon/store';
import type { ClanGroupItem } from '@mezon/store';
import { initialSettingState, selectOrderedClansWithGroups, settingActions, settingUserReducer } from '@mezon/store';
import { configureStore } from '@reduxjs/toolkit';
import { fireEvent, render, screen } from '@testing-library/react';
import { useMemo, useState } from 'react';
import { ModalProvider } from 'react-modal-hook';
import type * as ReduxModule from 'react-redux';
import { Provider, useSelector } from 'react-redux';
import PanelClan from '../PanelClan';
import { ClanGroup } from './index';

jest.mock(
	'@mezon/store',
	() => ({
		...jest.requireActual<typeof StoreModule>('../../../../../store/src/lib/app/setting.slice'),
		useAppDispatch: () => jest.requireActual<typeof ReduxModule>('react-redux').useDispatch(),
		useAppSelector: (selector: (state: TestState) => unknown) => jest.requireActual<typeof ReduxModule>('react-redux').useSelector(selector),
		selectBadgeClanById: () => 0,
		selectClanHasUnreadMessage: () => false,
		selectClanView: () => true,
		selectCurrentClanId: () => 'a',
		selectClansEntities: () => mockClanEntities,
		selectDefaultNotificationClanByClanId: () => undefined,
		selectLogoCustom: () => undefined,
		clansActions: {},
		defaultNotificationActions: {}
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/core',
	() => ({
		...jest.requireActual<typeof CoreModule>('../../../../../core/src/lib/chat/hooks/useClanDragAndDrop'),
		useEscapeKeyClose: jest.fn(),
		useOnClickOutside: jest.fn(),
		useIsClanOwner: () => true,
		useMarkAsRead: () => ({}),
		useSettingFooter: () => ({}),
		useChannelMembersActions: () => ({}),
		UserRestrictionZone: () => null
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => ({
		MezonIcon: () => <span />,
		MzIcons16: {},
		MzIcons20: {},
		MzIcons24: {},
		Menu: ({ children }: { children: React.ReactNode }) => children
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		createImgproxyUrl: (url: string) => url,
		generateE2eId: (id: string) => id,
		EUserSettings: {}
	}),
	{ virtual: true }
);

jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, fallback?: string) => fallback || key }) }));
jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }));
jest.mock('../ModalListClans', () => ({
	__esModule: true,
	default: ({ option }: { option: { id: string } }) => <div data-testid={`child-${option.id}`}>{option.id}</div>
}));
jest.mock('../ModalConfirm', () => ({ __esModule: true, default: () => null }));
jest.mock('../PanelChannel', () => ({ createNotificationTypesListTranslated: () => [] }));
jest.mock('../SettingProfile/SettingRightProfile', () => ({ EActiveType: {} }));

const mockClanEntities = {
	a: { id: 'a', clan_id: 'a', clan_name: 'Clan A' },
	b: { id: 'b', clan_id: 'b', clan_name: 'Clan B' },
	c: { id: 'c', clan_id: 'c', clan_name: 'Clan C' }
};
const clans = Object.values(mockClanEntities);
const clanIds = clans.map((clan) => clan.id);

const makeStore = (isExpanded = false) =>
	configureStore({
		reducer: { settingsUser: settingUserReducer },
		preloadedState: {
			settingsUser: {
				...initialSettingState,
				idActive: 'user',
				clanGroupOrder: [
					{ type: 'clan' as const, id: 'a', clanId: 'a' },
					{ type: 'group' as const, id: 'folder', groupId: 'folder' }
				],
				clanGroups: { ids: ['folder'], entities: { folder: { id: 'folder', name: 'My folder', clanIds: ['b', 'c'], isExpanded } } }
			}
		}
	});
type TestState = ReturnType<ReturnType<typeof makeStore>['getState']>;

const Folder = () => {
	const group = useSelector((state: TestState) => state.settingsUser.clanGroups.entities.folder);
	return <ClanGroup group={group} />;
};

describe('clan and folder pin menus', () => {
	it.each([false, true])('pins and unpins a folder through its context menu (expanded: %s)', (isExpanded) => {
		const store = makeStore(isExpanded);
		const { container } = render(
			<Provider store={store}>
				<ModalProvider>
					<Folder />
				</ModalProvider>
			</Provider>
		);
		const openFolderMenu = () => {
			const target = isExpanded ? screen.getByText('My folder') : container.querySelector('.cursor-pointer');
			if (!target) throw new Error('Missing folder header');
			fireEvent.contextMenu(target, { clientX: 50, clientY: 100 });
		};
		openFolderMenu();
		fireEvent.click(screen.getByRole('button', { name: 'Pin Folder' }));
		expect(store.getState().settingsUser.pinnedClanItems).toEqual([{ type: 'group', id: 'folder' }]);
		expect(store.getState().settingsUser.clanGroups.entities.folder?.isExpanded).toBe(isExpanded);
		expect(screen.queryByRole('button', { name: 'Pin Folder' })).toBeNull();

		openFolderMenu();
		fireEvent.click(screen.getByRole('button', { name: 'Unpin Folder' }));
		expect(store.getState().settingsUser.pinnedClanItems).toEqual([]);
	});

	it('toggles an individual clan pin and closes its menu', () => {
		const store = makeStore();
		const onClose = jest.fn();
		render(
			<Provider store={store}>
				<PanelClan
					clan={mockClanEntities.b}
					coords={{ mouseX: 50, mouseY: 100, distanceToBottom: 500 }}
					setShowClanListMenuContext={onClose}
				/>
			</Provider>
		);
		fireEvent.click(screen.getByRole('button', { name: 'Pin Clan' }));
		expect(store.getState().settingsUser.pinnedClanItems).toEqual([{ type: 'clan', id: 'b' }]);
		expect(store.getState().settingsUser.clanGroups.entities.folder?.clanIds).toEqual(['b', 'c']);
		expect(onClose).toHaveBeenCalledTimes(1);
		fireEvent.click(screen.getByRole('button', { name: 'Unpin Clan' }));
		expect(store.getState().settingsUser.pinnedClanItems).toEqual([]);
	});
});

function DragRail() {
	const ordered = useSelector((state: TestState) => selectOrderedClansWithGroups(state, clans));
	const items = useMemo(
		() =>
			ordered
				.filter((item): item is NonNullable<typeof item> => item !== null)
				.map(
					(item): ClanGroupItem => ({
						type: item.type,
						id: item.id,
						clanId: item.type === 'clan' ? item.id : undefined,
						groupId: item.type === 'group' ? item.id : undefined
					})
				),
		[ordered]
	);
	const [, setItems] = useState<ClanGroupItem[]>([]);
	const { handleMouseDown, handleMouseEnter, draggingState } = useClanGroupDragAndDrop(items, setItems, clanIds);
	return (
		<div data-testid="rail" data-dragging={draggingState.isDragging}>
			<div data-testid="from-group-b" onMouseDown={(event) => handleMouseDown(event, 'b', { groupId: 'folder', clanId: 'b' })} />
			{items.map((item, index) => (
				<div key={item.id}>
					<div data-testid={`gap-${index}`} onMouseEnter={() => handleMouseEnter(`gap-${index}`, 0, { top: 0, height: 10 } as DOMRect)} />
					<div
						data-testid={`item-${item.id}`}
						onMouseDown={(event) => handleMouseDown(event, item.id)}
						onMouseEnter={(event) => handleMouseEnter(item.id, event.clientY, { top: 0, height: 40 } as DOMRect)}
					>
						{item.id}
					</div>
				</div>
			))}
		</div>
	);
}

describe('dragging the pinned rail', () => {
	it('keeps the folder when a child is dropped back into its own folder', () => {
		const store = makeStore(true);
		store.dispatch(settingActions.toggleClanPin({ type: 'group', id: 'folder' }));
		render(
			<Provider store={store}>
				<DragRail />
			</Provider>
		);
		fireEvent.mouseDown(screen.getByTestId('from-group-b'), { button: 0, clientX: 10, clientY: 80 });
		fireEvent.mouseMove(window, { clientX: 10, clientY: 20 });
		fireEvent.mouseEnter(screen.getByTestId('item-folder'), { clientY: 20 });
		fireEvent.mouseUp(window);
		expect(store.getState().settingsUser.clanGroups.entities.folder).toMatchObject({ clanIds: ['b', 'c'], isExpanded: true });
		expect(store.getState().settingsUser.pinnedClanItems).toEqual([{ type: 'group', id: 'folder' }]);
	});

	it('drags a pinned child out without duplicating its shortcut or retaining the dissolved folder pin', () => {
		const store = makeStore(true);
		store.dispatch(settingActions.toggleClanPin({ type: 'clan', id: 'b' }));
		store.dispatch(settingActions.toggleClanPin({ type: 'group', id: 'folder' }));
		render(
			<Provider store={store}>
				<DragRail />
			</Provider>
		);
		fireEvent.mouseDown(screen.getByTestId('from-group-b'), { button: 0, clientX: 10, clientY: 80 });
		fireEvent.mouseMove(window, { clientX: 10, clientY: 20 });
		fireEvent.mouseEnter(screen.getByTestId('gap-0'));
		fireEvent.mouseUp(window);
		expect(store.getState().settingsUser.clanGroups.entities.folder).toBeUndefined();
		expect(store.getState().settingsUser.pinnedClanItems).toEqual([{ type: 'clan', id: 'b' }]);
		expect(selectOrderedClansWithGroups(store.getState(), clans).map((item) => item?.id)).toEqual(['b', 'a', 'c']);
	});

	it('reorders a pinned clan before a pinned folder without grouping them or changing the ordinary order', () => {
		const store = makeStore();
		store.dispatch(settingActions.toggleClanPin({ type: 'group', id: 'folder' }));
		store.dispatch(settingActions.toggleClanPin({ type: 'clan', id: 'a' }));
		const originalOrder = store.getState().settingsUser.clanGroupOrder;
		render(
			<Provider store={store}>
				<DragRail />
			</Provider>
		);
		fireEvent.mouseDown(screen.getByTestId('item-a'), { button: 0, clientX: 10, clientY: 80 });
		fireEvent.mouseMove(window, { clientX: 10, clientY: 20 });
		fireEvent.mouseEnter(screen.getByTestId('item-folder'));
		fireEvent.mouseUp(window);
		expect(store.getState().settingsUser.pinnedClanItems).toEqual([
			{ type: 'clan', id: 'a' },
			{ type: 'group', id: 'folder' }
		]);
		expect(store.getState().settingsUser.clanGroupOrder).toEqual(originalOrder);
		expect(store.getState().settingsUser.clanGroups.entities.folder?.clanIds).toEqual(['b', 'c']);
	});

	it('does not start a drag or collapse an expanded folder on right-click', () => {
		const store = makeStore(true);
		render(
			<Provider store={store}>
				<DragRail />
			</Provider>
		);
		fireEvent.mouseDown(screen.getByTestId('item-folder'), { button: 2, clientX: 10, clientY: 80 });
		fireEvent.mouseMove(window, { clientX: 10, clientY: 20 });
		expect(screen.getByTestId('rail').getAttribute('data-dragging')).toBe('false');
		expect(store.getState().settingsUser.clanGroups.entities.folder?.isExpanded).toBe(true);
	});
});

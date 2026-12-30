import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { MessagesEntity } from '@mezon/store';
import type { ReactElement, ReactNode } from 'react';
import { createContext, useCallback, useContext, useId, useMemo, useState } from 'react';
import CalendarEventButton from './CalendarEventButton';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
	findAll: (predicate: (node: TestInstance) => boolean) => TestInstance[];
};

type TestRenderer = {
	root: TestInstance;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (cb: () => void | Promise<void>) => Promise<void>;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

const mockDispatch = jest.fn();
const mockToastSuccess = jest.fn();
const mockToastInfo = jest.fn();
let mockCurrentClanId = 'clan-1';
let mockSavedReminder: Record<string, unknown> | undefined;

const TestModalCtx = createContext<{
	open: (id: string, factory: () => ReactElement | null) => void;
	close: (id: string) => void;
} | null>(null);

function TestModalProvider({ children }: { children: ReactNode }) {
	const [modals, setModals] = useState<Record<string, () => ReactElement | null>>({});
	const open = useCallback((id: string, factory: () => ReactElement | null) => {
		setModals((prev) => ({ ...prev, [id]: factory }));
	}, []);
	const close = useCallback((id: string) => {
		setModals((prev) => {
			const next = { ...prev };
			delete next[id];
			return next;
		});
	}, []);
	const value = useMemo(() => ({ open, close }), [open, close]);
	return (
		<TestModalCtx.Provider value={value}>
			{children}
			{Object.entries(modals).map(([id, factory]) => (
				<div key={id}>{factory()}</div>
			))}
		</TestModalCtx.Provider>
	);
}

jest.mock('react-modal-hook', () => ({
	useModal: (factory: () => ReactElement | null) => {
		const id = useId();
		const ctx = useContext(TestModalCtx);
		return [() => ctx?.open(id, factory), () => ctx?.close(id)];
	}
}));

jest.mock(
	'@mezon/store',
	() => ({
		personalRemindersActions: {
			loadPersonalReminders: (payload: unknown) => ({ type: 'personalReminders/loadPersonalReminders', payload }),
			upsertPersonalReminder: (payload: unknown) => ({ type: 'personalReminders/upsertPersonalReminder', payload }),
			removePersonalReminder: (payload: unknown) => ({ type: 'personalReminders/removePersonalReminder', payload })
		},
		selectAllAccount: () => ({ user: { id: 'user-1', username: 'alice' } }),
		selectCurrentClanId: () => mockCurrentClanId,
		selectPersonalReminderForMessage: () => mockSavedReminder,
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => ({
		MezonIcon: ({ icon }: { icon: string }) => <span data-icon={icon} />,
		MzIcons16: {
			mzCalendar: 'mzCalendar',
			mzCheck: 'mzCheck',
			mzChevronRight: 'mzChevronRight',
			mzClock: 'mzClock',
			mzEdit: 'mzEdit',
			mzTrash: 'mzTrash'
		},
		MzIcons20: { mzBell: 'mzBell' }
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<Record<string, unknown>>('../../../../../utils/src/lib/types/index'),
		...jest.requireActual<Record<string, unknown>>('../../../../../utils/src/lib/utils/clanChannel'),
		...jest.requireActual<Record<string, unknown>>('../../../../../utils/src/lib/utils/calendarIntent'),
		generateE2eId: (id: string) => id
	}),
	{ virtual: true }
);

jest.mock('mezon-js', () => ({ NotificationType: {}, safeJSONParse: JSON.parse }), { virtual: true });
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }));
jest.mock('react-toastify', () => ({
	toast: { success: (...args: unknown[]) => mockToastSuccess(...args), info: (...args: unknown[]) => mockToastInfo(...args) }
}));

jest.mock('../Modal', () => ({
	__esModule: true,
	default: ({ children }: { children: ReactElement }) => <div data-testid="modal-layout">{children}</div>
}));

jest.mock('../ChannelList/EventChannelModal/ModalCreate', () => ({
	__esModule: true,
	default: (props: Record<string, unknown>) => <div data-testid="modal-create" data-prefill={JSON.stringify(props.prefill)} />
}));

jest.mock('../ModalUserProfile/PersonalReminderModal', () => ({
	__esModule: true,
	default: (props: Record<string, unknown>) => (
		<div
			data-testid="personal-reminder-modal"
			data-reminder={props.reminder ? JSON.stringify(props.reminder) : undefined}
			data-draft={props.initialDraft ? JSON.stringify(props.initialDraft) : undefined}
			data-userid={props.userId ? String(props.userId) : undefined}
		/>
	)
}));

const futureStart = Math.floor(Date.now() / 1000) + 3600;
const pastStart = Math.floor(Date.now() / 1000) - 3600;

function makeMessage(overrides: Omit<Partial<MessagesEntity>, 'content'> & { content?: Record<string, unknown> } = {}): MessagesEntity {
	return {
		id: 'msg-1',
		channel_id: 'chan-1',
		clan_id: 'clan-1',
		code: 20,
		content: {
			t: 'Mai 9h họp sprint',
			cal: {
				title: 'Họp sprint',
				start: futureStart,
				end: futureStart + 1800,
				repeat: 2
			}
		},
		...overrides
	} as unknown as MessagesEntity;
}

describe('CalendarEventButton', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		mockCurrentClanId = 'clan-1';
		mockSavedReminder = undefined;
	});

	it('hides pill when cal is missing, invalid, or in the past', async () => {
		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(
				<TestModalProvider>
					<CalendarEventButton message={makeMessage({ content: { t: 'no cal' } })} isDM={false} />
					<CalendarEventButton message={makeMessage({ content: { t: 'past', cal: { title: 'Past', start: pastStart } } })} isDM={false} />
					<CalendarEventButton message={makeMessage({ content: { t: 'bad', cal: { title: '   ', start: futureStart } } })} isDM={false} />
				</TestModalProvider>
			);
		});
		expect(renderer.root.findAll((node) => node.type === 'button')).toHaveLength(0);
		renderer.unmount();
	});

	it('opens ModalCreate with prefill directly on click in Clan channels', async () => {
		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(
				<TestModalProvider>
					<CalendarEventButton message={makeMessage()} isDM={false} />
				</TestModalProvider>
			);
		});

		const button = renderer.root.findAll((node) => node.type === 'button')[0];
		expect(button).toBeDefined();

		await act(async () => {
			(button.props.onClick as (e: { stopPropagation: () => void }) => void)({ stopPropagation: jest.fn() });
		});

		const modalCreate = renderer.root.findAll((node) => node.props['data-testid'] === 'modal-create');
		expect(modalCreate).toHaveLength(1);
		expect(JSON.parse(String(modalCreate[0].props['data-prefill']))).toEqual({
			topic: 'Họp sprint',
			description: 'Mai 9h họp sprint',
			startTimeSeconds: futureStart,
			endTimeSeconds: futureStart + 1800,
			repeatType: 2
		});
		renderer.unmount();
	});

	it('opens pre-filled PersonalReminderModal in create mode on first click in DM, and view mode when already saved', async () => {
		mockCurrentClanId = '0';
		const dmMessage = makeMessage({ clan_id: '0', channel_id: 'dm-1' });

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(
				<TestModalProvider>
					<CalendarEventButton message={dmMessage} isDM={true} />
				</TestModalProvider>
			);
		});

		const button = renderer.root.findAll((node) => node.type === 'button')[0];
		await act(async () => {
			(button.props.onClick as (e: { stopPropagation: () => void }) => void)({ stopPropagation: jest.fn() });
		});

		const createModals = renderer.root.findAll((node) => node.props['data-testid'] === 'personal-reminder-modal');
		expect(createModals).toHaveLength(1);
		expect(createModals[0].props['data-userid']).toBe('user-1');
		expect(JSON.parse(String(createModals[0].props['data-draft']))).toEqual({
			userId: 'user-1',
			title: 'Họp sprint',
			note: 'Mai 9h họp sprint',
			startTimeSeconds: futureStart,
			endTimeSeconds: futureStart + 1800,
			repeatType: 2,
			channelId: 'dm-1',
			messageId: 'msg-1'
		});
		expect(mockDispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'personalReminders/upsertPersonalReminder' }));
		renderer.unmount();

		// When reminder already exists, clicking opens PersonalReminderModal with the saved reminder
		mockSavedReminder = {
			id: 1,
			userId: 'user-1',
			title: 'Họp sprint',
			note: 'Mai 9h họp sprint',
			startTimeSeconds: futureStart,
			channelId: 'dm-1',
			messageId: 'msg-1',
			createdAtSeconds: futureStart - 100
		};
		await act(async () => {
			renderer = create(
				<TestModalProvider>
					<CalendarEventButton message={dmMessage} isDM={true} />
				</TestModalProvider>
			);
		});

		const savedButton = renderer.root.findAll((node) => node.type === 'button')[0];
		const checkIcons = savedButton.findAll((node) => node.props['data-icon'] === 'mzCheck');
		expect(checkIcons).toHaveLength(1);

		await act(async () => {
			(savedButton.props.onClick as (e: { stopPropagation: () => void }) => void)({ stopPropagation: jest.fn() });
		});
		const viewModals = renderer.root.findAll((node) => node.props['data-testid'] === 'personal-reminder-modal');
		expect(viewModals).toHaveLength(1);
		expect(JSON.parse(String(viewModals[0].props['data-reminder']))).toEqual(mockSavedReminder);
		renderer.unmount();
	});
});

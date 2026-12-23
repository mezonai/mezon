import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { PersonalReminder } from '@mezon/store';
import type { ReactElement, ReactNode } from 'react';
import { createContext, useCallback, useContext, useId, useMemo, useState } from 'react';
import PersonalRemindersSection from './PersonalRemindersSection';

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
const mockToastInfo = jest.fn();
let mockReminders: PersonalReminder[] = [];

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
			removePersonalReminder: (payload: unknown) => ({ type: 'personalReminders/removePersonalReminder', payload })
		},
		selectPersonalRemindersByUserId: () => mockReminders,
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => ({
		MezonIcon: ({ icon }: { icon: string }) => <span data-icon={icon} />,
		MzIcons16: { mzBell: 'mzBell', mzChevronRight: 'mzChevronRight', mzClock: 'mzClock', mzCalendar: 'mzCalendar', mzTrash: 'mzTrash' },
		MzIcons20: { mzBell: 'mzBell' }
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<Record<string, unknown>>('../../../../../utils/src/lib/utils/calendarIntent'),
		generateE2eId: (id: string) => id
	}),
	{ virtual: true }
);

jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }));
jest.mock('react-toastify', () => ({ toast: { info: (...args: unknown[]) => mockToastInfo(...args) } }));

jest.mock('../Modal', () => ({
	__esModule: true,
	default: ({ children, onClose }: { children: ReactElement; onClose: () => void }) => (
		<div data-testid="modal-layout" data-onclose="true" onClick={onClose}>
			{children}
		</div>
	)
}));

describe('PersonalRemindersSection and PersonalReminderModal', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		jest.useFakeTimers();
		mockReminders = [];
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('renders nothing when user has no reminders', async () => {
		const modalRef = { current: false };
		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(
				<TestModalProvider>
					<PersonalRemindersSection userId="user-1" modalRef={modalRef} />
				</TestModalProvider>
			);
		});
		expect(renderer.root.findAll((node) => node.props['data-e2e'] === 'short_profile.personal_reminders')).toHaveLength(0);
		renderer.unmount();
	});

	it('renders reminders list, locks modalRef while PersonalReminderModal is open, and deletes with toast.info', async () => {
		const future = Math.floor(Date.now() / 1000) + 7200;
		mockReminders = [
			{
				id: 1,
				userId: 'user-1',
				title: 'Sprint review',
				note: 'Review backlog items',
				startTimeSeconds: future,
				endTimeSeconds: future + 3600,
				repeatType: 2,
				createdAtSeconds: future - 100
			}
		];
		const modalRef = { current: false };
		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(
				<TestModalProvider>
					<PersonalRemindersSection userId="user-1" modalRef={modalRef} />
				</TestModalProvider>
			);
		});

		const row = renderer.root.findAll((node) => node.props['data-e2e'] === 'short_profile.personal_reminders.item')[0];
		expect(row).toBeDefined();

		await act(async () => {
			(row.props.onClick as () => void)();
		});
		expect(modalRef.current).toBe(true);

		const modal = renderer.root.findAll((node) => node.props['data-e2e'] === 'short_profile.modal.personal_reminder');
		expect(modal).toHaveLength(1);

		const deleteBtn = renderer.root.findAll((node) => node.props['data-e2e'] === 'short_profile.modal.personal_reminder.button.delete')[0];
		await act(async () => {
			(deleteBtn.props.onClick as () => void)();
		});

		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'personalReminders/removePersonalReminder',
			payload: { userId: 'user-1', reminderId: 1 }
		});
		expect(mockToastInfo).toHaveBeenCalledWith('calendarEvent.reminderDeletedToast');

		// Flush setTimeout(..., 0) that unlocks modalRef after click/mousedown finishes
		await act(async () => {
			jest.runAllTimers();
		});
		expect(modalRef.current).toBe(false);
		expect(renderer.root.findAll((node) => node.props['data-e2e'] === 'short_profile.modal.personal_reminder')).toHaveLength(0);
		renderer.unmount();
	});
});

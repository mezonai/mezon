import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ERepeatType } from '@mezon/utils';
import type { ReactElement } from 'react';
import ModalCreate from './index';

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

const mockCreateEventManagement = jest.fn();

jest.mock(
	'@mezon/core',
	() => ({
		useEventManagement: () => ({ createEventManagement: mockCreateEventManagement }),
		useEscapeKeyClose: jest.fn()
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => ({
		eventManagementActions: { updateEventManagement: jest.fn() },
		selectAllTextChannel: () => [],
		selectChannelById: () => undefined,
		selectCreatingLoaded: () => 'loaded',
		selectCurrentClanId: () => 'clan-1',
		selectEventById: () => undefined,
		selectTheme: () => 'dark',
		selectVoiceChannelAll: () => [],
		useAppDispatch: () => jest.fn(),
		useAppSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/transport',
	() => ({ handleUploadPublicFile: jest.fn(), useMezon: () => ({ sessionRef: { current: {} }, clientRef: { current: {} } }) }),
	{
		virtual: true
	}
);

jest.mock(
	'@mezon/ui',
	() => ({
		DatePicker: ({ selected }: { selected: Date }) => <div data-testid="date-picker" data-date={selected.getTime()} />,
		TextArea: ({ value, onChange, maxLength }: { value?: string; onChange?: (e: unknown) => void; maxLength?: number }) => (
			<textarea value={value} onChange={onChange} maxLength={maxLength} />
		),
		TimePicker: ({ name, value }: { name: string; value: number }) => <div data-testid={`time-picker-${name}`} data-value={value} />
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<Record<string, unknown>>('../../../../../../../utils/src/lib/types/index'),
		...jest.requireActual<Record<string, unknown>>('../../../../../../../utils/src/lib/utils/calendarIntent'),
		MAX_FILE_SIZE_1MB: 1024 * 1024,
		createImgproxyUrl: (url: string) => url,
		fileTypeImage: ['image/png'],
		generateE2eId: (id: string) => id
	}),
	{ virtual: true }
);

jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }));
jest.mock('react-redux', () => ({ useSelector: (selector: (state: unknown) => unknown) => selector({}) }));

jest.mock('./headerEventCreate', () => ({
	__esModule: true,
	default: () => <div data-testid="header-event-create" />
}));

jest.mock('./locationModal', () => ({
	__esModule: true,
	default: ({
		handleOption,
		setContentSubmit
	}: {
		handleOption: (opt: string) => void;
		setContentSubmit: (fn: (prev: Record<string, unknown>) => Record<string, unknown>) => void;
	}) => (
		<button
			type="button"
			data-testid="pick-location"
			onClick={() => {
				handleOption('Location');
				setContentSubmit((prev) => ({ ...prev, address: 'Room 101' }));
			}}
		/>
	)
}));

jest.mock('./reviewModal', () => ({
	__esModule: true,
	default: ({ contentSubmit }: { contentSubmit: Record<string, unknown> }) => (
		<div data-testid="review-modal" data-submit={JSON.stringify(contentSubmit)} />
	)
}));

jest.mock('../../../ModalValidateFile/ModalOverData', () => ({
	ModalErrorTypeUpload: () => null,
	ModalOverData: () => null
}));

describe('ModalCreate prefill', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		jest.useFakeTimers({ now: new Date(2026, 11, 25, 12) });
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('sanitizes topic, truncates description to 255 chars, skips mount time reset, clamps cross-midnight end, and resets weekend EVERY_WEEKDAY', async () => {
		// 2026-12-26 is Saturday (weekend) at 23:30 local time
		const satLateStart = Math.floor(new Date(2026, 11, 26, 23, 30, 0, 0).getTime() / 1000);
		const sunEarlyEnd = Math.floor(new Date(2026, 11, 27, 0, 30, 0, 0).getTime() / 1000);
		const longDescription = 'X'.repeat(280);

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(
				<ModalCreate
					onClose={jest.fn()}
					onCloseEventModal={jest.fn()}
					clearEventId={jest.fn()}
					prefill={{
						topic: 'sprint/review <urgent>, "team"',
						description: longDescription,
						startTimeSeconds: satLateStart,
						endTimeSeconds: sunEarlyEnd,
						repeatType: ERepeatType.EVERY_WEEKDAY
					}}
				/>
			);
		});

		// Pick location -> Next -> EventInfoModal
		const pickBtn = renderer.root.findAll((node) => node.props['data-testid'] === 'pick-location')[0];
		await act(async () => {
			(pickBtn.props.onClick as () => void)();
		});
		const nextBtn = renderer.root.findAll((node) => node.props['data-e2e'] === 'clan_page.modal.create_event.next')[0];
		await act(async () => {
			(nextBtn.props.onClick as () => void)();
		});

		const topicInput = renderer.root.findAll((node) => node.props['data-e2e'] === 'clan_page.modal.create_event.event_info.input.event_topic')[0];
		expect(topicInput.props.value).toBe('Sprint review urgent team');

		const textarea = renderer.root.findAll((node) => node.type === 'textarea')[0];
		expect(String(textarea.props.value)).toHaveLength(255);

		// countCharacterDescription starts at 0 for 255-char description
		const counterParagraphs = renderer.root.findAll((node) => node.type === 'p' && node.props.children === 0);
		expect(counterParagraphs.length).toBeGreaterThanOrEqual(1);

		// EVERY_WEEKDAY on Saturday is reset to DOES_NOT_REPEAT (1)
		const freqSelect = renderer.root.findAll(
			(node) => node.props['data-e2e'] === 'clan_page.modal.create_event.event_info.input.event_frequency'
		)[0];
		expect(freqSelect.props.value).toBe(ERepeatType.DOES_NOT_REPEAT);

		// Start time preserved at 23:30 (not reset to getDefaultCreateEventTimes), end time clamped on same day to 23:45 (> 23:30)
		const datePicker = renderer.root.findAll((node) => node.props['data-testid'] === 'date-picker')[0];
		const startPicker = renderer.root.findAll((node) => node.props['data-testid'] === 'time-picker-timeStart')[0];
		const endPicker = renderer.root.findAll((node) => node.props['data-testid'] === 'time-picker-timeEnd')[0];
		const satMidnightMs = new Date(2026, 11, 26, 0, 0, 0, 0).getTime();
		expect(datePicker.props['data-date']).toBe(satMidnightMs);
		expect(startPicker.props['data-value']).toBe(satMidnightMs + (23 * 60 + 30) * 60 * 1000);
		expect(endPicker.props['data-value']).toBe(satMidnightMs + (23 * 60 + 45) * 60 * 1000);

		// Advance to Review tab and verify Create button (not Update button) is shown
		const nextToReview = renderer.root.findAll((node) => node.props['data-e2e'] === 'clan_page.modal.create_event.next')[0];
		await act(async () => {
			(nextToReview.props.onClick as () => void)();
		});
		const createBtn = renderer.root.findAll((node) => node.props['data-e2e'] === 'clan_page.modal.create_event.button_create')[0];
		expect(createBtn).toBeDefined();
		expect(renderer.root.findAll((node) => node.props['data-e2e'] === 'clan_page.modal.create_event.button_edit')).toHaveLength(0);

		renderer.unmount();
	});
});

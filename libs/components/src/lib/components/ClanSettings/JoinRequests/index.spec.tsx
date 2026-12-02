import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import JoinRequests from './index';

type NodeProps = {
	type?: string;
	name?: string;
	className?: string;
	children?: unknown;
	checked?: boolean;
	disabled?: boolean;
	onChange?: () => void;
	onSave?: () => Promise<void> | void;
	onReset?: () => void;
	isLoading?: boolean;
	disableSave?: boolean;
};

type TestNode = { props: NodeProps };
type TestRenderer = {
	root: {
		findAllByType: (type: unknown) => TestNode[];
	};
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void | Promise<void>) => Promise<void>;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

let mockClan: Record<string, unknown> | null = null;
let mockIsCommunityEnabled = false;
const mockDispatch = jest.fn<(action: { type?: string }) => unknown>();
const mockUpdateClan = jest.fn((payload: unknown) => ({ type: 'clans/updateClans', payload }));
const mockListJoinPending = jest.fn((payload: unknown) => ({ type: 'clans/listJoinPending', payload }));
const mockReviewJoinPending = jest.fn((payload: unknown) => ({ type: 'clans/reviewJoinPending', payload }));
const mockAddToast = jest.fn((payload: unknown) => ({ type: 'toasts/addToast', payload }));

jest.mock(
	'@mezon/store',
	() => ({
		CLAN_JOIN_MODE_INSTANT: 0,
		CLAN_JOIN_MODE_REQUEST_APPROVAL: 1,
		clansActions: {
			updateClan: (payload: unknown) => mockUpdateClan(payload),
			listJoinPending: (payload: unknown) => mockListJoinPending(payload),
			reviewJoinPending: (payload: unknown) => mockReviewJoinPending(payload)
		},
		selectCurrentClan: () => mockClan,
		selectIsCommunityEnabled: () => mockIsCommunityEnabled,
		toastActions: {
			addToast: (payload: unknown) => mockAddToast(payload)
		},
		useAppDispatch: () => mockDispatch
	}),
	{ virtual: true }
);

jest.mock(
	'react-redux',
	() => ({
		useSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);

const mockT = (k: string) => k;
const mockI18n = { language: 'en' };
jest.mock(
	'react-i18next',
	() => ({
		useTranslation: () => ({ t: mockT, i18n: mockI18n })
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => ({
		MezonIcon: () => null,
		MzIcons48: { mzChannel: 'mzChannel' }
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		createImgproxyUrl: (url: string) => url,
		generateE2eId: (id: string) => id,
		getDateLocale: () => undefined
	}),
	{ virtual: true }
);

jest.mock('../../AvatarImage/AvatarImage', () => ({
	AvatarImage: () => null
}));

const MockModalSaveChanges = (_props: NodeProps) => null;
jest.mock('../ClanSettingOverview/ModalSaveChanges', () => ({
	__esModule: true,
	default: (props: NodeProps) => <MockModalSaveChanges {...props} />
}));

describe('JoinRequests join mode save bar', () => {
	let updateShouldReject = false;

	beforeEach(() => {
		updateShouldReject = false;
		mockIsCommunityEnabled = false;
		mockClan = {
			clan_id: 'clan-1',
			clan_name: 'Test Clan',
			creator_id: 'owner-1',
			logo: 'https://cdn.example/logo.png',
			banner: '',
			welcome_channel_id: '',
			prevent_anonymous: false,
			is_community: false,
			join_mode: 0
		};
		mockDispatch.mockReset();
		mockUpdateClan.mockClear();
		mockListJoinPending.mockClear();
		mockAddToast.mockClear();

		mockDispatch.mockImplementation((action: { type?: string }) => {
			if (action?.type === 'clans/listJoinPending') {
				return { unwrap: () => Promise.resolve({ items: [], cursor: '' }) };
			}
			if (action?.type === 'clans/updateClans') {
				return {
					unwrap: () => (updateShouldReject ? Promise.reject(new Error('save failed')) : Promise.resolve({}))
				};
			}
			return action;
		});
	});

	const renderJoinRequests = async () => {
		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<JoinRequests currentClanId="clan-1" />);
		});
		return renderer;
	};

	it('does not save immediately when selecting a join mode, and shows ModalSaveChanges', async () => {
		const r = await renderJoinRequests();
		const radios = r.root.findAllByType('input');
		expect(radios).toHaveLength(2);
		expect(radios[0].props.checked).toBe(true);
		expect(radios[1].props.checked).toBe(false);
		expect(r.root.findAllByType(MockModalSaveChanges)).toHaveLength(0);

		await act(async () => {
			radios[1].props.onChange?.();
		});

		expect(mockUpdateClan).not.toHaveBeenCalled();
		expect(r.root.findAllByType('input')[1].props.checked).toBe(true);
		expect(r.root.findAllByType(MockModalSaveChanges)).toHaveLength(1);
		r.unmount();
	});

	it('resets join mode and hides ModalSaveChanges when Reset is clicked', async () => {
		const r = await renderJoinRequests();

		await act(async () => {
			r.root.findAllByType('input')[1].props.onChange?.();
		});
		const modal = r.root.findAllByType(MockModalSaveChanges)[0];
		expect(modal).toBeDefined();

		await act(async () => {
			modal.props.onReset?.();
		});

		expect(mockUpdateClan).not.toHaveBeenCalled();
		expect(r.root.findAllByType('input')[0].props.checked).toBe(true);
		expect(r.root.findAllByType(MockModalSaveChanges)).toHaveLength(0);
		r.unmount();
	});

	it('dispatches updateClan and hides ModalSaveChanges when Save Changes succeeds', async () => {
		const r = await renderJoinRequests();

		await act(async () => {
			r.root.findAllByType('input')[1].props.onChange?.();
		});
		const modal = r.root.findAllByType(MockModalSaveChanges)[0];

		await act(async () => {
			await modal.props.onSave?.();
		});

		expect(mockUpdateClan).toHaveBeenCalledTimes(1);
		expect(mockUpdateClan).toHaveBeenCalledWith({
			clan_id: 'clan-1',
			request: {
				banner: '',
				clan_name: 'Test Clan',
				creator_id: 'owner-1',
				logo: 'https://cdn.example/logo.png',
				welcome_channel_id: '0',
				prevent_anonymous: false,
				join_mode: 1
			}
		});
		expect(r.root.findAllByType('input')[1].props.checked).toBe(true);
		expect(r.root.findAllByType(MockModalSaveChanges)).toHaveLength(0);
		r.unmount();
	});

	it('shows error toast and keeps ModalSaveChanges open when Save Changes fails', async () => {
		updateShouldReject = true;
		const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
		const r = await renderJoinRequests();

		await act(async () => {
			r.root.findAllByType('input')[1].props.onChange?.();
		});
		const modal = r.root.findAllByType(MockModalSaveChanges)[0];

		await act(async () => {
			await modal.props.onSave?.();
		});

		expect(mockUpdateClan).toHaveBeenCalledTimes(1);
		expect(mockAddToast).toHaveBeenCalledWith({
			message: 'joinRequests.reviewError',
			type: 'error',
			autoClose: 3000
		});
		expect(r.root.findAllByType('input')[1].props.checked).toBe(true);
		expect(r.root.findAllByType(MockModalSaveChanges)).toHaveLength(1);

		errorSpy.mockRestore();
		r.unmount();
	});

	it('renders community note with mezon-desktop #f0b232 border and text when clan is a community clan', async () => {
		mockClan = { ...mockClan, is_community: true };
		const r = await renderJoinRequests();
		const note = r.root.findAllByType('p').find((node) => node.props.children === 'joinMode.communityNote');
		expect(note).toBeDefined();
		expect(note?.props.className).toContain('border-[#f0b232]');
		expect(note?.props.className).toContain('text-[#f0b232]');
		r.unmount();
	});

	it('renders community note with #f0b232 when community store marks the clan as community', async () => {
		mockIsCommunityEnabled = true;
		const r = await renderJoinRequests();
		const note = r.root.findAllByType('p').find((node) => node.props.children === 'joinMode.communityNote');
		expect(note).toBeDefined();
		expect(note?.props.className).toContain('border-[#f0b232]');
		expect(note?.props.className).toContain('text-[#f0b232]');
		r.unmount();
	});

	it('renders community note as plain secondary text when clan is not a community clan', async () => {
		const r = await renderJoinRequests();
		const note = r.root.findAllByType('p').find((node) => node.props.children === 'joinMode.communityNote');
		expect(note).toBeDefined();
		expect(note?.props.className).toBe('text-xs text-theme-primary');
		r.unmount();
	});
});

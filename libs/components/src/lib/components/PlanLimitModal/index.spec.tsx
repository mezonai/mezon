import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement, ReactNode } from 'react';
import PlanLimitModal from './index';

type Node = {
	props: { children?: ReactNode; onClick?: () => void };
	findAllByType: (type: string) => Node[];
};

type RenderResult = {
	toJSON: () => unknown;
	root: { findAllByType: (type: string) => Node[] };
	update: (element: ReactElement) => void;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (fn: () => void) => void;
	create: (element: ReactElement) => RenderResult;
}>('react-test-renderer');

const mockDispatch = jest.fn();
let mockState = {
	reached: null as 'emoji' | 'sticker' | 'soundFile' | 'channel' | 'message' | null,
	isClanPro: false,
	clanId: 'clan-1',
	creatorId: 'owner-1',
	userId: 'owner-1'
};

jest.mock(
	'@mezon/store',
	() => ({
		planLimitActions: {
			close: () => ({ type: 'planLimit/close' }),
			openBenefit: (plan: 'user' | 'clan') => ({ type: 'planLimit/openBenefit', payload: plan })
		},
		selectPlanLimitReached: () => mockState.reached,
		selectCurrentClanId: () => mockState.clanId,
		selectCurrentClanProPlan: () => mockState.isClanPro,
		selectCurrentClanCreatorId: () => mockState.creatorId,
		selectCurrentUserId: () => mockState.userId,
		useAppDispatch: () => mockDispatch
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		CLAN_CHANNEL_LIMIT_FREE: 500,
		CLAN_CHANNEL_LIMIT_PRO: 1000,
		CLAN_UPLOAD_LIMITS_FREE: { emojis: 100, stickers: 10, sounds: 10, soundSeconds: 10, soundMb: 1 },
		CLAN_UPLOAD_LIMITS_PRO: { emojis: 500, stickers: 100, sounds: 100, soundSeconds: 30, soundMb: 5 },
		MESSAGE_CHAR_LIMIT: 2048,
		MESSAGE_CHAR_LIMIT_PRO: 4096
	}),
	{ virtual: true }
);

jest.mock('react-redux', () => ({
	useSelector: (selector: () => unknown) => selector()
}));

jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key) })
}));

jest.mock(
	'../Modal',
	() =>
		({ children }: { children: ReactNode }) =>
			children
);

const collectText = (rendered: RenderResult, tag: string) => rendered.root.findAllByType(tag).map((n) => String(n.props.children));

const findButton = (rendered: RenderResult, label: string) => rendered.root.findAllByType('button').find((b) => b.props.children === label);

beforeEach(() => {
	mockDispatch.mockClear();
	mockState = { reached: null, isClanPro: false, clanId: 'clan-1', creatorId: 'owner-1', userId: 'owner-1' };
});

describe('PlanLimitModal', () => {
	it('renders nothing when reached is null', () => {
		const r = create(<PlanLimitModal />);
		expect(r.toJSON()).toBeNull();
		r.unmount();
	});

	it('lets clan owner upgrade for clan kinds', () => {
		mockState.reached = 'emoji';
		const r = create(<PlanLimitModal />);
		expect(findButton(r, 'limit.maybeLater')).toBeDefined();
		findButton(r, 'limit.upgrade')?.props.onClick?.();
		expect(mockDispatch).toHaveBeenCalledWith({ type: 'planLimit/openBenefit', payload: 'clan' });
		r.unmount();
	});

	it('tells clan member to ask the owner without an upgrade button', () => {
		mockState.reached = 'sticker';
		mockState.userId = 'member-2';
		const r = create(<PlanLimitModal />);
		expect(collectText(r, 'p')).toContain('limit.askOwner');
		expect(findButton(r, 'limit.upgrade')).toBeUndefined();
		expect(findButton(r, 'close')).toBeDefined();
		r.unmount();
	});

	it('shows Pro limit message with no upgrade button when already Pro', () => {
		mockState.reached = 'channel';
		mockState.isClanPro = true;
		const r = create(<PlanLimitModal />);
		expect(collectText(r, 'p').some((text) => text.startsWith('limit.proReached.channel:'))).toBe(true);
		expect(findButton(r, 'limit.upgrade')).toBeUndefined();
		r.unmount();
	});

	it.each(['soundFile', 'message'] as const)('opens user benefit plan for %s', (kind) => {
		mockState.reached = kind;
		mockState.userId = 'member-2';
		const r = create(<PlanLimitModal />);
		findButton(r, 'limit.upgrade')?.props.onClick?.();
		expect(mockDispatch).toHaveBeenCalledWith({ type: 'planLimit/openBenefit', payload: 'user' });
		r.unmount();
	});

	it('closes when the person leaves the clan', () => {
		mockState.reached = 'emoji';
		let r!: RenderResult;
		act(() => {
			r = create(<PlanLimitModal />);
		});
		mockDispatch.mockClear();
		act(() => r.update(<PlanLimitModal />));
		expect(mockDispatch).not.toHaveBeenCalled();
		mockState.clanId = '0';
		act(() => r.update(<PlanLimitModal />));
		expect(mockDispatch).toHaveBeenCalledWith({ type: 'planLimit/close' });
		r.unmount();
	});
});

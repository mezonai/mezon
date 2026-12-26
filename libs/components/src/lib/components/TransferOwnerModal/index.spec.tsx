import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { UsersClanEntity } from '@mezon/utils';
import type { ReactElement, ReactNode } from 'react';
import TransferOwnerModal from './index';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
};

type TestRenderer = {
	root: {
		findAll: (predicate: (node: TestInstance) => boolean) => TestInstance[];
		findAllByType: (type: unknown) => TestInstance[];
	};
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void | Promise<void>) => Promise<void>;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

const mockDispatch = jest.fn<(action: unknown) => { unwrap: () => Promise<unknown> }>();
const mockTransferClan = jest.fn((payload: unknown) => ({ type: 'clans/transferClan', payload }));
const mockToastSuccess = jest.fn();
const mockToastError = jest.fn();

jest.mock(
	'@mezon/core',
	() => ({
		useAuth: () => ({ userProfile: { user: { id: 'owner-1', username: 'owner' } } })
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => ({
		clansActions: {
			transferClan: (payload: unknown) => mockTransferClan(payload)
		},
		isFailedPreconditionError: (error: { code?: number }) => error.code === 9,
		selectCurrentClanId: () => 'clan-1',
		selectCurrentClanName: () => 'Test Clan',
		selectMemberClanByUserId: () => ({
			id: 'owner-1',
			user: { id: 'owner-1', username: 'owner', display_name: 'Owner' }
		}),
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => ({
		Button: ({ children, onClick }: { children?: ReactNode; onClick?: () => void }) => (
			<button type="button" onClick={onClick}>
				{children}
			</button>
		),
		ButtonLoading: ({ onClick, label, disabled }: { onClick: () => void | Promise<void>; label?: string; disabled?: boolean }) => (
			<button type="button" data-testid="transfer-confirm" disabled={disabled} onClick={onClick}>
				{label}
			</button>
		),
		MezonIcon: () => null,
		Modal: ({ children, showModal }: { children?: ReactNode; showModal?: boolean }) => (showModal ? <div>{children}</div> : null),
		MzIcons16: { mzOwner: 'mzOwner' },
		MzIcons48: { mzOwnerTransfer: 'mzOwnerTransfer' }
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		generateE2eId: (id: string) => id
	}),
	{ virtual: true }
);

jest.mock(
	'react-i18next',
	() => ({
		useTranslation: () => ({ t: (k: string) => k })
	}),
	{ virtual: true }
);

jest.mock(
	'react-toastify',
	() => ({
		toast: {
			success: (...args: unknown[]) => mockToastSuccess(...args),
			error: (...args: unknown[]) => mockToastError(...args)
		}
	}),
	{ virtual: true }
);

jest.mock('../AvatarImage/AvatarImage', () => ({
	AvatarImage: () => null
}));

jest.mock('../ProfileBadges', () => ({
	ProNameBadge: () => null,
	UserAvatarFrame: ({ children }: { children?: unknown }) => children ?? null
}));

const targetMember: UsersClanEntity = {
	id: 'member-2',
	clan_nick: 'Bob Nick',
	user: {
		id: 'member-2',
		username: 'bob',
		display_name: 'Bob'
	}
};

describe('TransferOwnerModal', () => {
	beforeEach(() => {
		mockDispatch.mockReset();
		mockTransferClan.mockClear();
		mockToastSuccess.mockClear();
		mockToastError.mockClear();
	});

	it('disables confirm button and does not dispatch transferClan before checkbox is checked', async () => {
		const onClose = jest.fn();

		let r!: TestRenderer;
		await act(async () => {
			r = create(<TransferOwnerModal onClose={onClose} member={targetMember} />);
		});

		const confirmButton = r.root.findAll((node) => node.type === 'button' && node.props['data-testid'] === 'transfer-confirm')[0];
		expect(confirmButton.props.disabled).toBe(true);

		await act(async () => {
			await (confirmButton.props.onClick as () => Promise<void> | void)();
		});

		expect(mockTransferClan).not.toHaveBeenCalled();
		expect(mockDispatch).not.toHaveBeenCalled();
		expect(mockToastSuccess).not.toHaveBeenCalled();
		expect(mockToastError).not.toHaveBeenCalled();
		expect(onClose).not.toHaveBeenCalled();
		r.unmount();
	});

	it('dispatches transferClan, shows success toast, and calls onClose when transfer succeeds', async () => {
		mockDispatch.mockReturnValue({
			unwrap: () => Promise.resolve({ clanId: 'clan-1', new_clan_owner: 'member-2' })
		});
		const onClose = jest.fn();

		let r!: TestRenderer;
		await act(async () => {
			r = create(<TransferOwnerModal onClose={onClose} member={targetMember} />);
		});

		const checkbox = r.root.findAllByType('input')[0];
		await act(async () => {
			(checkbox.props.onChange as (e: { target: { checked: boolean } }) => void)({ target: { checked: true } });
		});

		const confirmButton = r.root.findAll((node) => node.type === 'button' && node.props['data-testid'] === 'transfer-confirm')[0];
		expect(confirmButton.props.disabled).toBe(false);

		await act(async () => {
			await (confirmButton.props.onClick as () => Promise<void>)();
		});

		expect(mockTransferClan).toHaveBeenCalledWith({ clanId: 'clan-1', new_clan_owner: 'member-2' });
		expect(mockDispatch).toHaveBeenCalledTimes(1);
		expect(mockToastSuccess).toHaveBeenCalledWith('transferredSuccessfully');
		expect(mockToastError).not.toHaveBeenCalled();
		expect(onClose).toHaveBeenCalledTimes(1);
		r.unmount();
	});

	it.each([
		{ error: new Error('PermissionDenied'), message: 'permissions.toast.transferOwnershipFailed' },
		{ error: { code: 9 }, message: 'permissions.toast.transferOwnershipInactiveMember' }
	])('explains the refusal, does not show success toast, and stays open when transferClan rejects: %p', async ({ error, message }) => {
		mockDispatch.mockReturnValue({
			unwrap: () => Promise.reject(error)
		});
		const onClose = jest.fn();

		let r!: TestRenderer;
		await act(async () => {
			r = create(<TransferOwnerModal onClose={onClose} member={targetMember} />);
		});

		const checkbox = r.root.findAllByType('input')[0];
		await act(async () => {
			(checkbox.props.onChange as (e: { target: { checked: boolean } }) => void)({ target: { checked: true } });
		});

		const confirmButton = r.root.findAll((node) => node.type === 'button' && node.props['data-testid'] === 'transfer-confirm')[0];
		await act(async () => {
			await (confirmButton.props.onClick as () => Promise<void>)();
		});

		expect(mockToastError).toHaveBeenCalledWith(message);
		expect(mockToastSuccess).not.toHaveBeenCalled();
		expect(onClose).not.toHaveBeenCalled();
		r.unmount();
	});

	it('shows failure toast and stays open when transferClan resolves with null', async () => {
		mockDispatch.mockReturnValue({
			unwrap: () => Promise.resolve(null)
		});
		const onClose = jest.fn();

		let r!: TestRenderer;
		await act(async () => {
			r = create(<TransferOwnerModal onClose={onClose} member={targetMember} />);
		});

		const checkbox = r.root.findAllByType('input')[0];
		await act(async () => {
			(checkbox.props.onChange as (e: { target: { checked: boolean } }) => void)({ target: { checked: true } });
		});

		const confirmButton = r.root.findAll((node) => node.type === 'button' && node.props['data-testid'] === 'transfer-confirm')[0];
		await act(async () => {
			await (confirmButton.props.onClick as () => Promise<void>)();
		});

		expect(mockToastError).toHaveBeenCalledWith('permissions.toast.transferOwnershipFailed');
		expect(mockToastSuccess).not.toHaveBeenCalled();
		expect(onClose).not.toHaveBeenCalled();
		r.unmount();
	});
});

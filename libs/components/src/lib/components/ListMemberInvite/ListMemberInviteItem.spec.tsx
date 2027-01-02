/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import ListMemberInviteItem from './ListMemberInviteItem';

const mockCreateDirectMessageWithUser = jest.fn<(...args: unknown[]) => Promise<{ channel_id?: string }>>();
const mockSendInviteMessage = jest.fn<(...args: unknown[]) => Promise<void>>();
const mockSendInviteQrMessage = jest.fn<(...args: unknown[]) => Promise<void>>();
const mockDispatch = jest.fn();
const mockToastError = jest.fn();
let mockDirectById: Record<string, unknown> = {};

jest.mock(
	'@mezon/core',
	() => ({
		useDirect: () => ({ createDirectMessageWithUser: mockCreateDirectMessageWithUser }),
		useSendInviteMessage: () => ({ sendInviteMessage: mockSendInviteMessage, sendInviteQrMessage: mockSendInviteQrMessage })
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => ({
		getStore: () => ({
			getState: () => ({})
		}),
		selectAllAccount: () => ({ user: { id: 'me', username: 'me_u', display_name: 'Me', avatar_url: 'me.png' } }),
		selectDirectById: (_state: unknown, id?: string) => (id ? mockDirectById[id] : undefined),
		useAppDispatch: () => mockDispatch,
		userChannelsActions: {
			upsertMany: (payload: unknown) => ({ type: 'userChannels/upsertMany', payload })
		}
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		createImgproxyUrl: (url: string) => url,
		generateE2eId: (id: string) => id
	}),
	{ virtual: true }
);

jest.mock('mezon-js', () => ({
	ChannelStreamMode: { STREAM_MODE_DM: 3, STREAM_MODE_GROUP: 4 },
	ChannelType: { CHANNEL_TYPE_GROUP: 2, CHANNEL_TYPE_DM: 3 }
}));

jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key })
}));

jest.mock('react-toastify', () => ({
	toast: { error: (...args: unknown[]) => mockToastError(...args) }
}));

jest.mock('../AvatarImage/AvatarImage', () => ({
	AvatarImage: () => null
}));

jest.mock('../ProfileBadges', () => ({
	ProNameBadge: () => null,
	UserAvatarFrame: ({ children }: { children?: ReactNode }) => children ?? null
}));

describe('ListMemberInviteItem', () => {
	beforeEach(() => {
		mockCreateDirectMessageWithUser.mockReset();
		mockSendInviteMessage.mockReset();
		mockSendInviteQrMessage.mockReset();
		mockDispatch.mockReset();
		mockToastError.mockReset();
		mockDirectById = {};
	});

	afterEach(() => {
		cleanup();
	});

	it('calls onSend after creating a new DM and sending the invite', async () => {
		mockCreateDirectMessageWithUser.mockResolvedValue({ channel_id: 'dm-new' });
		const onSend = jest.fn();
		const dmGroup = {
			id: 'u-far',
			user_ids: ['u-far'],
			usernames: ['olga'],
			channel_label: 'Olga Far',
			avatars: ['far.png'],
			type: 3
		};

		render(<ListMemberInviteItem url="https://invite" dmGroup={dmGroup as never} onSend={onSend} />);

		await act(async () => {
			fireEvent.click(screen.getByRole('button'));
		});

		expect(mockCreateDirectMessageWithUser).toHaveBeenCalledWith('u-far', 'Olga Far', 'olga', 'far.png');
		expect(mockSendInviteMessage).toHaveBeenCalledWith('https://invite', 'dm-new', 3, undefined, undefined);
		expect(mockDispatch).toHaveBeenCalledWith(
			expect.objectContaining({
				type: 'userChannels/upsertMany'
			})
		);
		expect(onSend).toHaveBeenCalledWith({ ...dmGroup, channel_id: 'dm-new' });
		expect(screen.getByRole('button').textContent).toBe('buttons.sent');
	});

	it('does not call onSend and shows toast error when creating a DM returns no channel_id', async () => {
		mockCreateDirectMessageWithUser.mockResolvedValue({});
		const onSend = jest.fn();
		const dmGroup = {
			id: 'u-far',
			user_ids: ['u-far'],
			usernames: ['olga'],
			channel_label: 'Olga Far',
			avatars: ['far.png'],
			type: 3
		};

		render(<ListMemberInviteItem url="https://invite" dmGroup={dmGroup as never} onSend={onSend} />);

		await act(async () => {
			fireEvent.click(screen.getByRole('button'));
		});

		expect(mockSendInviteMessage).not.toHaveBeenCalled();
		expect(onSend).not.toHaveBeenCalled();
		expect(mockToastError).toHaveBeenCalledWith('share.error');
	});

	it('sends invite on an existing DM and calls onSend with the store DM entity', async () => {
		const existingDm = {
			id: 'dm-1',
			channel_id: 'dm-1',
			user_ids: ['u-peer'],
			type: 3
		};
		mockDirectById['dm-1'] = existingDm;
		const onSend = jest.fn();

		render(<ListMemberInviteItem url="https://invite" dmGroup={existingDm as never} onSend={onSend} />);

		await act(async () => {
			fireEvent.click(screen.getByRole('button'));
		});

		expect(mockCreateDirectMessageWithUser).not.toHaveBeenCalled();
		expect(mockSendInviteMessage).toHaveBeenCalledWith('https://invite', 'dm-1', 3, undefined, undefined);
		expect(onSend).toHaveBeenCalledWith(existingDm);
		expect(screen.getByRole('button').textContent).toBe('buttons.sent');
	});

	it('sends the QR blob with the invite link on an existing DM when inviteQrBlob is provided', async () => {
		const qrBlob = new Blob(['qr'], { type: 'image/png' });
		const inviteQrBlob = jest.fn<() => Promise<Blob | null>>().mockResolvedValue(qrBlob);
		const existingDm = {
			id: 'dm-1',
			channel_id: 'dm-1',
			user_ids: ['u-peer'],
			type: 3
		};
		mockDirectById['dm-1'] = existingDm;
		const onSend = jest.fn();

		render(<ListMemberInviteItem url="https://s.mezon.ai/Room1" dmGroup={existingDm as never} inviteQrBlob={inviteQrBlob} onSend={onSend} />);

		await act(async () => {
			fireEvent.click(screen.getByRole('button'));
		});

		expect(inviteQrBlob).toHaveBeenCalledTimes(1);
		expect(mockSendInviteQrMessage).toHaveBeenCalledWith(qrBlob, 'dm-1', 3, 'https://s.mezon.ai/Room1');
		expect(mockSendInviteMessage).not.toHaveBeenCalled();
		expect(onSend).toHaveBeenCalledWith(existingDm);
		expect(screen.getByRole('button').textContent).toBe('buttons.sent');
	});

	it('sends the QR blob with the invite link after creating a new DM for external calling invites', async () => {
		const qrBlob = new Blob(['qr'], { type: 'image/png' });
		const inviteQrBlob = jest.fn<() => Promise<Blob | null>>().mockResolvedValue(qrBlob);
		mockCreateDirectMessageWithUser.mockResolvedValue({ channel_id: 'dm-new' });
		const onSend = jest.fn();
		const user = {
			id: 'u-far',
			username: 'olga',
			clan_nick: 'Olga Far',
			clan_avatar: 'far.png',
			type: 3
		};

		render(
			<ListMemberInviteItem
				url="https://s.mezon.ai/Room1"
				isExternalCalling
				usersInviteExternal={user as never}
				inviteQrBlob={inviteQrBlob}
				onSend={onSend}
			/>
		);

		await act(async () => {
			fireEvent.click(screen.getByRole('button'));
		});

		expect(mockCreateDirectMessageWithUser).toHaveBeenCalledWith('u-far', 'Olga Far', 'olga', 'far.png');
		expect(mockSendInviteQrMessage).toHaveBeenCalledWith(qrBlob, 'dm-new', 3, 'https://s.mezon.ai/Room1');
		expect(mockSendInviteMessage).not.toHaveBeenCalled();
		expect(onSend).toHaveBeenCalledWith({
			id: 'u-far',
			channel_id: 'dm-new',
			user_ids: ['u-far'],
			type: 3
		});
		expect(screen.getByRole('button').textContent).toBe('buttons.sent');
	});

	it('shows an error toast and does not mark sent when inviteQrBlob resolves null', async () => {
		const inviteQrBlob = jest.fn<() => Promise<Blob | null>>().mockResolvedValue(null);
		const existingDm = {
			id: 'dm-1',
			channel_id: 'dm-1',
			user_ids: ['u-peer'],
			type: 3
		};
		mockDirectById['dm-1'] = existingDm;
		const onSend = jest.fn();

		render(<ListMemberInviteItem url="" dmGroup={existingDm as never} inviteQrBlob={inviteQrBlob} onSend={onSend} />);

		await act(async () => {
			fireEvent.click(screen.getByRole('button'));
		});

		expect(mockSendInviteQrMessage).not.toHaveBeenCalled();
		expect(mockSendInviteMessage).not.toHaveBeenCalled();
		expect(onSend).not.toHaveBeenCalled();
		expect(mockToastError).toHaveBeenCalledWith('share.error');
		expect(screen.getByRole('button').textContent).toBe('buttons.invite');
	});
});

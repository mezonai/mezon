import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type * as ReactTypes from 'react';
import type { ReactElement } from 'react';
import { CreateNewChannelModal } from './CreateChannelModal';

type Node = {
	props: Record<string, unknown>;
};

type RenderResult = {
	root: { findByType: (type: unknown) => Node; findAllByType: (type: string) => Node[] };
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (fn: () => Promise<void> | void) => Promise<void>;
	create: (element: ReactElement) => RenderResult;
}>('react-test-renderer');

const mockDispatch = jest.fn();
const mockNavigate = jest.fn();
const mockToChannelPage = jest.fn((channelId: string, clanId: string) => `/chat/clans/${clanId}/channels/${channelId}`);
const mockCreateRejectedMatch = jest.fn();

jest.mock(
	'@mezon/core',
	() => ({
		useAppNavigation: () => ({ toChannelPage: mockToChannelPage }),
		useEscapeKeyClose: jest.fn()
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => ({
		channelsActions: {
			invalidateCache: (payload: unknown) => ({ type: 'channels/invalidateCache', payload }),
			openCreateNewModalChannel: (payload: unknown) => ({ type: 'channels/openCreateNewModalChannel', payload })
		},
		checkDuplicateChannelInCategoryApi: jest.fn(() => ({ type: 'channels/checkDuplicate' })),
		createNewChannel: Object.assign(
			jest.fn((body: unknown) => ({ type: 'channels/createNewChannel', payload: body })),
			{ rejected: { match: (res: unknown) => mockCreateRejectedMatch(res) } }
		),
		fetchApplications: jest.fn(() => ({ type: 'apps/fetch' })),
		selectCurrentCategory: () => ({ category_id: 'cat-1', category_name: 'General', clan_id: 'clan-1' }),
		selectCurrentClanId: () => 'clan-1',
		selectCurrentClanWelcomeChannelId: () => 'welcome-1',
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => ({
		AlertTitleTextWarning: () => null,
		MezonIcon: () => null,
		MzIcons20: { mzClose: 'close' }
	}),
	{ virtual: true }
);

jest.mock('@reduxjs/toolkit', () => ({ unwrapResult: (res: unknown) => res }));

jest.mock('mezon-js', () => ({
	ChannelType: { CHANNEL_TYPE_CHANNEL: 1, CHANNEL_TYPE_MEZON_VOICE: 4, CHANNEL_TYPE_STREAMING: 5, CHANNEL_TYPE_APP: 6 }
}));

jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-redux', () => ({ useSelector: (selector: () => unknown) => selector() }));
jest.mock('react-router-dom', () => ({ useNavigate: () => mockNavigate }));

const MockNameField = (_props: { onChange: (v: string) => void; onCheckValidate: (v: boolean) => void }) => null;
const MockCreateButton = (_props: { onClickCreate: () => void; onClickCancel: () => void }) => null;

jest.mock('./ChannelLabel', () => ({ ChannelLabelModal: () => null }));
jest.mock('./ChannelNameTextField', () => {
	const React = jest.requireActual<typeof ReactTypes>('react');
	return {
		ChannelNameTextField: React.forwardRef((props: Record<string, unknown>, _ref: unknown) => MockNameField(props as never))
	};
});
jest.mock('./ChannelStatus', () => ({ ChannelStatusModal: () => null }));
jest.mock('./ChannelType', () => ({ ChannelTypeComponent: () => null }));
jest.mock('./CreateChannelButton', () => ({ CreateChannelButton: (props: Record<string, unknown>) => MockCreateButton(props as never) }));

const setupForm = async () => {
	let renderer!: RenderResult;
	const captured = {
		onChange: undefined as undefined | ((v: string) => void),
		onCheckValidate: undefined as undefined | ((v: boolean) => void),
		onClickCreate: undefined as undefined | (() => Promise<void> | void)
	};
	const React = jest.requireActual<typeof ReactTypes>('react');
	const NameFieldSpy = jest.requireMock<{ ChannelNameTextField: unknown }>('./ChannelNameTextField');
	NameFieldSpy.ChannelNameTextField = React.forwardRef(
		(props: { onChange: (v: string) => void; onCheckValidate: (v: boolean) => void }, _ref: unknown) => {
			captured.onChange = props.onChange;
			captured.onCheckValidate = props.onCheckValidate;
			return null;
		}
	);
	const BtnSpy = jest.requireMock<{ CreateChannelButton: typeof MockCreateButton }>('./CreateChannelButton');
	const origBtn = BtnSpy.CreateChannelButton;
	BtnSpy.CreateChannelButton = (props) => {
		captured.onClickCreate = props.onClickCreate;
		return origBtn(props);
	};
	await act(async () => {
		renderer = create(<CreateNewChannelModal />);
	});
	await act(async () => {
		captured.onChange?.('new-room');
		captured.onCheckValidate?.(true);
	});
	return { renderer, captured };
};

beforeEach(() => {
	jest.clearAllMocks();
	mockCreateRejectedMatch.mockReturnValue(false);
});

describe('CreateNewChannelModal', () => {
	it('keeps the dialog, the input and the route when the server refuses', async () => {
		mockCreateRejectedMatch.mockReturnValue(true);
		mockDispatch.mockImplementation((action: unknown) => {
			if ((action as { type?: string }).type === 'channels/checkDuplicate') return Promise.resolve(false);
			if ((action as { type?: string }).type === 'channels/createNewChannel') return Promise.resolve({ payload: { code: 11 } });
			return action;
		});
		const { renderer, captured } = await setupForm();
		await act(async () => {
			await captured.onClickCreate?.();
		});
		expect(mockDispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'channels/invalidateCache' }));
		expect(mockDispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'channels/openCreateNewModalChannel' }));
		expect(mockNavigate).not.toHaveBeenCalled();
		const createNewChannelMock = jest.requireMock<{ createNewChannel: jest.Mock }>('@mezon/store').createNewChannel;
		createNewChannelMock.mockClear();
		await act(async () => {
			await captured.onClickCreate?.();
		});
		expect(createNewChannelMock).toHaveBeenCalledWith(expect.objectContaining({ channel_label: 'new-room' }));
		renderer.unmount();
	});

	it('invalidates cache, navigates, and clears input on success', async () => {
		mockDispatch.mockImplementation((action: unknown) => {
			if ((action as { type?: string }).type === 'channels/checkDuplicate') return Promise.resolve(false);
			if ((action as { type?: string }).type === 'channels/createNewChannel')
				return Promise.resolve({ payload: { channel_id: 'ch-9', type: 1 } });
			return action;
		});
		const { renderer, captured } = await setupForm();
		await act(async () => {
			await captured.onClickCreate?.();
		});
		expect(mockDispatch).toHaveBeenCalledWith({ type: 'channels/invalidateCache', payload: { clanId: 'clan-1' } });
		expect(mockNavigate).toHaveBeenCalledWith('/chat/clans/clan-1/channels/ch-9');
		const createNewChannelMock = jest.requireMock<{ createNewChannel: jest.Mock }>('@mezon/store').createNewChannel;
		createNewChannelMock.mockClear();
		await act(async () => {
			await captured.onClickCreate?.();
		});
		expect(createNewChannelMock).not.toHaveBeenCalled();
		renderer.unmount();
	});
});

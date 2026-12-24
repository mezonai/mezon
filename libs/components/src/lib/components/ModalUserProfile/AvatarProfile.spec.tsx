import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ComponentType, ReactElement } from 'react';
import { AvatarImage } from '../AvatarImage/AvatarImage';
import AvatarProfile from './AvatarProfile';

type ImgElement = { type: string; props: { src?: string } };
type SpanElement = { type: string; props: { 'data-e2e'?: string; 'data-status'?: string } };
type AvatarElement = { props: { className?: string } };
type RenderResult = {
	root: {
		findAllByType: {
			(type: 'img'): ImgElement[];
			(type: 'span'): SpanElement[];
			(type: ComponentType<never>): AvatarElement[];
		};
	};
	unmount: () => void;
};

const { create } = jest.requireActual<{
	create: (element: ReactElement) => RenderResult;
}>('react-test-renderer');

let mockStoreState: { decorations: { frames: Record<string, number | undefined> } } = { decorations: { frames: {} } };
const mockSelectUserDecorationFrame = jest.fn((state: { decorations: { frames: Record<string, number | undefined> } }, userId?: string) =>
	userId ? state.decorations.frames[userId] : undefined
);

jest.mock(
	'@mezon/store',
	() => ({
		channelMembersActions: {},
		selectCurrentClanId: () => 'clan-1',
		selectUserDecorationFrame: (state: { decorations: { frames: Record<string, number | undefined> } }, userId?: string) =>
			mockSelectUserDecorationFrame(state, userId),
		useAppDispatch: () => jest.fn(),
		useAppSelector: (selector: (state: { decorations: { frames: Record<string, number | undefined> } }) => unknown) => selector(mockStoreState),
		userClanProfileActions: {}
	}),
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons16: { mzEdit: 'edit', mzTrash: 'trash' } }), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => {
		const frames = jest.requireActual<Record<string, unknown>>('../../../../../utils/src/lib/utils/avatarFrames');
		return {
			...frames,
			ActivitiesType: { VISUAL_STUDIO_CODE: 1, SPOTIFY: 2, LOL: 3 },
			createImgproxyUrl: (url: string) => url,
			generateE2eId: (id: string) => id
		};
	},
	{ virtual: true }
);
jest.mock('react-redux', () => ({ useSelector: (selector: () => unknown) => selector() }));
jest.mock('../AvatarImage/AvatarImage', () => ({ AvatarImage: () => null }));
jest.mock('../MemberProfile/IconStatus', () => ({
	UserStatusIcon: ({ status }: { status?: string }) => <span data-e2e="mock-user-status-icon" data-status={status} />
}));

const USER_ID = '1775731111020111872';

const renderAvatarProfile = (frameProp?: number, isPro = true) =>
	create(<AvatarProfile avatar="https://cdn/avt.png" username="alice" userToDisplay={null} userID={USER_ID} isPro={isPro} frame={frameProp} />);

const getFrameImages = (rendered: RenderResult) =>
	rendered.root.findAllByType('img').filter((img) => img.props.src?.includes('https://cdn.komu.vn/avatar-decorator/'));

describe('AvatarProfile frame rendering', () => {
	beforeEach(() => {
		mockStoreState = { decorations: { frames: {} } };
		mockSelectUserDecorationFrame.mockClear();
	});

	it('renders no frame image when a Pro user has stored frame -1', () => {
		mockStoreState = { decorations: { frames: { [USER_ID]: -1 } } };
		const r = renderAvatarProfile();
		expect(mockSelectUserDecorationFrame).toHaveBeenCalledWith(mockStoreState, USER_ID);
		expect(getFrameImages(r)).toHaveLength(0);
		r.unmount();
	});

	it('renders no frame image when draft frame prop overrides a stored frame with -1 without calling selector', () => {
		mockStoreState = { decorations: { frames: { [USER_ID]: 5 } } };
		const r = renderAvatarProfile(-1);
		expect(mockSelectUserDecorationFrame).not.toHaveBeenCalled();
		expect(getFrameImages(r)).toHaveLength(0);
		r.unmount();
	});

	it('renders the automatic frame when stored frame is 0 or unfetched', () => {
		mockStoreState = { decorations: { frames: { [USER_ID]: 0 } } };
		const r = renderAvatarProfile();
		const imgs = getFrameImages(r);
		expect(imgs).toHaveLength(1);
		expect(imgs[0].props.src).toBe('https://cdn.komu.vn/avatar-decorator/basic/mascot_2.webp');
		r.unmount();

		mockStoreState = { decorations: { frames: {} } };
		const unfetched = renderAvatarProfile();
		const unfetchedImgs = getFrameImages(unfetched);
		expect(unfetchedImgs).toHaveLength(1);
		expect(unfetchedImgs[0].props.src).toBe('https://cdn.komu.vn/avatar-decorator/basic/mascot_2.webp');
		unfetched.unmount();
	});

	it('renders the chosen frame when stored frame is 5', () => {
		mockStoreState = { decorations: { frames: { [USER_ID]: 5 } } };
		const r = renderAvatarProfile();
		const imgs = getFrameImages(r);
		expect(imgs).toHaveLength(1);
		expect(imgs[0].props.src).toBe('https://cdn.komu.vn/avatar-decorator/basic/tech_1.webp');
		r.unmount();
	});

	it('renders no frame image when the user is not Pro even if frame is 5', () => {
		mockStoreState = { decorations: { frames: { [USER_ID]: 5 } } };
		const r = renderAvatarProfile(undefined, false);
		expect(getFrameImages(r)).toHaveLength(0);
		r.unmount();
	});

	it('drops the 6px avatar ring when a frame is rendered and keeps it without Pro', () => {
		mockStoreState = { decorations: { frames: { [USER_ID]: 5 } } };
		const framed = renderAvatarProfile();
		const framedAvatar = framed.root.findAllByType(AvatarImage as ComponentType<never>);
		expect(framedAvatar).toHaveLength(1);
		expect(framedAvatar[0].props.className).not.toContain('border-[6px]');
		expect(framedAvatar[0].props.className).not.toContain('border-color-avatar');
		framed.unmount();

		const unframed = renderAvatarProfile(undefined, false);
		const unframedAvatar = unframed.root.findAllByType(AvatarImage as ComponentType<never>);
		expect(unframedAvatar).toHaveLength(1);
		expect(unframedAvatar[0].props.className).toContain('border-[6px] border-color-avatar');
		unframed.unmount();
	});
});

describe('AvatarProfile status indicator gating', () => {
	it('hides status indicator when statusOnline is undefined and renders it when provided', () => {
		const hidden = create(<AvatarProfile avatar="https://cdn/avt.png" username="peer" userToDisplay={null} userID={USER_ID} />);
		expect(hidden.root.findAllByType('span').filter((el) => el.props['data-e2e'] === 'mock-user-status-icon')).toHaveLength(0);
		hidden.unmount();

		const visible = create(
			<AvatarProfile avatar="https://cdn/avt.png" username="self" userToDisplay={null} userID={USER_ID} statusOnline={'online' as never} />
		);
		const icons = visible.root.findAllByType('span').filter((el) => el.props['data-e2e'] === 'mock-user-status-icon');
		expect(icons).toHaveLength(1);
		expect(icons[0].props['data-status']).toBe('online');
		visible.unmount();
	});
});

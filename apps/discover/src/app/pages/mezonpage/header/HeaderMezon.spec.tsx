import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement, ReactNode } from 'react';
import { SideBarMezon } from '../sidebar';
import HeaderMezon from './index';

type TestInstance = {
	props: Record<string, unknown>;
	parent: TestInstance | null;
	findByProps: (props: Record<string, unknown>) => TestInstance;
	findAllByProps: (props: Record<string, unknown>) => TestInstance[];
};

type TestRenderer = {
	root: TestInstance;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

let mockPathname = '/';

jest.mock('@mezon/assets', () => ({ mezonLogoOnDark: 'mezon-logo-dark.svg', mezonMarkOnDark: 'mezon-mark-dark.svg' }), { virtual: true });
jest.mock(
	'@mezon/ui',
	() => ({
		Image: ({ src, alt, className }: { src: string; alt: string; className?: string }) => <img src={src} alt={alt} className={className} />,
		MezonIcon: () => <span data-testid="menu-icon" />,
		MzIcons20: { mzClose: 'close', mzMenu: 'menu' }
	}),
	{ virtual: true }
);
jest.mock('@mezon/utils', () => ({ generateE2eId: (id: string) => id }), { virtual: true });
jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key })
}));
jest.mock('react-router-dom', () => ({
	Link: ({ to, onClick, children, ...rest }: { to: string; onClick?: (e: unknown) => void; children: ReactNode; [key: string]: unknown }) => (
		<a href={to} onClick={onClick} {...rest}>
			{children}
		</a>
	),
	useLocation: () => ({ pathname: mockPathname })
}));

let scrollToMock: jest.Mock;

beforeEach(() => {
	mockPathname = '/';
	scrollToMock = jest.fn();
	Object.defineProperty(globalThis, 'window', {
		configurable: true,
		writable: true,
		value: {
			scrollY: 0,
			scrollTo: scrollToMock,
			addEventListener: jest.fn(),
			removeEventListener: jest.fn()
		}
	});
	Object.defineProperty(globalThis, 'localStorage', {
		configurable: true,
		writable: true,
		value: { getItem: () => null }
	});
});

it('keeps Mezon Meet separate from ordinary login in the logged-out header and sidebar', () => {
	process.env.NX_CHAT_APP_REDIRECT_URI = 'https://mezon.ai';
	const props = { sideBarIsOpen: true, toggleSideBar: jest.fn(), scrollToSection: jest.fn() };
	let renderer!: TestRenderer;
	act(() => {
		renderer = create(
			<>
				<HeaderMezon {...props} />
				<SideBarMezon {...props} />
			</>
		);
	});

	expect(renderer.root.findAllByProps({ href: 'https://mezon.ai/meet' })).toHaveLength(2);
	expect(renderer.root.findAllByProps({ href: 'https://mezon.ai/mezon' })).toHaveLength(2);
	renderer.unmount();
});

describe('HeaderMezon mobile logo', () => {
	it('renders circular mark on mobile/tablet and full wordmark on desktop', () => {
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<HeaderMezon sideBarIsOpen={false} toggleSideBar={jest.fn()} scrollToSection={jest.fn()} />);
		});

		const logoLink = renderer.root.findByProps({ 'aria-label': 'header.home' });
		const wrapperClass = String(logoLink.parent?.props.className || '');
		expect(wrapperClass.split(/\s+/)).toContain('flex');
		expect(wrapperClass.split(/\s+/)).not.toContain('hidden');

		const logoImgs = renderer.root.findAllByProps({ alt: 'Mezon' });
		const mobileMark = logoImgs.find((node) => node.props.src === 'mezon-mark-dark.svg');
		const desktopWordmark = logoImgs.find((node) => node.props.src === 'mezon-logo-dark.svg');
		expect(mobileMark).toBeTruthy();
		expect(String(mobileMark?.props.className || '').split(/\s+/)).toContain('lg:hidden');
		expect(desktopWordmark).toBeTruthy();
		expect(String(desktopWordmark?.props.className || '').split(/\s+/)).toEqual(expect.arrayContaining(['hidden', 'lg:block']));
		renderer.unmount();
	});

	it('scrolls to top and closes open sidebar when clicking logo on /', () => {
		const toggleSideBar = jest.fn();
		const preventDefault = jest.fn();
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<HeaderMezon sideBarIsOpen={true} toggleSideBar={toggleSideBar} scrollToSection={jest.fn()} />);
		});

		const logoLink = renderer.root.findByProps({ 'aria-label': 'header.home' });
		act(() => {
			(logoLink.props.onClick as (e: { preventDefault: () => void }) => void)({ preventDefault });
		});

		expect(toggleSideBar).toHaveBeenCalledTimes(1);
		expect(preventDefault).toHaveBeenCalledTimes(1);
		expect(scrollToMock).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
		renderer.unmount();
	});

	it('closes open sidebar without preventing navigation to / on subpages', () => {
		mockPathname = '/about';
		const toggleSideBar = jest.fn();
		const preventDefault = jest.fn();
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<HeaderMezon sideBarIsOpen={true} toggleSideBar={toggleSideBar} scrollToSection={jest.fn()} />);
		});

		const logoLink = renderer.root.findByProps({ 'aria-label': 'header.home' });
		expect(logoLink.props.to).toBe('/');
		act(() => {
			(logoLink.props.onClick as (e: { preventDefault: () => void }) => void)({ preventDefault });
		});

		expect(toggleSideBar).toHaveBeenCalledTimes(1);
		expect(preventDefault).not.toHaveBeenCalled();
		expect(scrollToMock).not.toHaveBeenCalled();
		renderer.unmount();
	});
});

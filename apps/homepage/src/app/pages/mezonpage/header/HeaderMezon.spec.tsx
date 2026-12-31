/** @jest-environment jsdom */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { DesktopDownloadDropdown } from '../DesktopDownloadDropdown';
import Footer from '../footer';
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
let mockLanguage = 'en';

jest.mock('@mezon/assets', () => ({ mezonLogoOnDark: 'mezon-logo-dark.svg', mezonLogoOnLight: 'mezon-logo-light.svg' }), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => ({
		generateE2eId: (id: string) => id,
		getPlatform: () => 'Windows',
		Platform: { IOS: 'iOS', ANDROID: 'Android', MACOS: 'macOS', LINUX: 'Linux', WINDOWS: 'Windows' }
	}),
	{
		virtual: true
	}
);
jest.mock('../../../hooks/useDesktopDownload', () => ({
	useDesktopDownload: () => ({
		downloadUrl: 'https://apps.microsoft.com/detail/9pf25lf1fj17',
		downloadLinks: {
			windows: 'https://apps.microsoft.com/detail/9pf25lf1fj17',
			macos: 'https://apps.apple.com/vn/app/mezon-desktop/id6756601798?mt=12',
			linux: undefined
		},
		onDownloadClick: jest.fn()
	})
}));
jest.mock('react-qr-code', () => () => <svg data-testid="qr-code" />);
jest.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) => (key === 'footer.copyright' ? '© 2024 Mezon. All rights reserved.' : key),
		i18n: { language: mockLanguage }
	})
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
	mockLanguage = 'en';
	scrollToMock = jest.fn();
	window.scrollTo = scrollToMock as unknown as typeof window.scrollTo;
	document.body.style.overflow = '';
	localStorage.clear();
});

it('keeps Mezon Meet separate from ordinary login in the logged-out header and sidebar', () => {
	process.env.NX_CHAT_APP_REDIRECT_URI = 'https://mezon.ai';
	const props = { sideBarIsOpen: true, toggleSideBar: jest.fn() };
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
	it('renders the full light-surface wordmark across all viewports', () => {
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<HeaderMezon sideBarIsOpen={false} toggleSideBar={jest.fn()} />);
		});

		const logoLink = renderer.root.findByProps({ 'aria-label': 'header.home' });
		expect(logoLink.props.className).toBe('mz-hp-logo');

		const logoImgs = renderer.root.findAllByProps({ alt: 'Mezon' });
		expect(logoImgs).toHaveLength(1);
		expect(logoImgs[0].props.src).toBe('mezon-logo-light.svg');
		renderer.unmount();
	});

	it('scrolls to top and closes open sidebar when clicking logo on /', () => {
		const toggleSideBar = jest.fn();
		const preventDefault = jest.fn();
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<HeaderMezon sideBarIsOpen={true} toggleSideBar={toggleSideBar} />);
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
			renderer = create(<HeaderMezon sideBarIsOpen={true} toggleSideBar={toggleSideBar} />);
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

describe('SideBarMezon sheet menu accessibility', () => {
	it('locks body scroll, traps Tab focus inside menu, and closes on Escape', () => {
		process.env.NX_CHAT_APP_REDIRECT_URI = 'https://mezon.ai';
		const toggleSideBar = jest.fn();
		const { unmount } = render(
			<>
				<HeaderMezon sideBarIsOpen={true} toggleSideBar={toggleSideBar} />
				<SideBarMezon sideBarIsOpen={true} toggleSideBar={toggleSideBar} />
			</>
		);

		expect(document.body.style.overflow).toBe('hidden');
		const menu = screen.getByRole('navigation', { name: 'Menu' });
		const links = within(menu).getAllByRole('link');
		expect(document.activeElement).toBe(links[0]);

		fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
		expect(document.activeElement).toBe(links[links.length - 1]);

		fireEvent.keyDown(window, { key: 'Tab' });
		expect(document.activeElement).toBe(links[0]);

		fireEvent.keyDown(window, { key: 'Escape' });
		expect(toggleSideBar).toHaveBeenCalledTimes(1);
		expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Menu' }));

		unmount();
		expect(document.body.style.overflow).toBe('');
	});

	it('preserves header and footer data-e2e markers and renders current copyright year', () => {
		const { container, unmount } = render(
			<>
				<HeaderMezon sideBarIsOpen={false} toggleSideBar={jest.fn()} />
				<Footer downloadUrl="https://apps.microsoft.com/detail/9pf25lf1fj17" />
			</>
		);

		expect(container.querySelector('[data-e2e="homepage.header.container.navigation"]')).not.toBeNull();
		expect(container.querySelector('[data-e2e="homepage.header.link"]')).not.toBeNull();
		expect(container.querySelector('[data-e2e="homepage.header.button.login"]')).not.toBeNull();
		const copyright = container.querySelector('[data-e2e="homepage.footer.text.copyright"]');
		expect(copyright).not.toBeNull();
		expect(copyright?.textContent).toContain(String(new Date().getFullYear()));
		expect(copyright?.textContent).not.toContain('2024');

		unmount();
	});

	it('switches the Menu button icon between hamburger and cross when toggled', () => {
		const toggleSideBar = jest.fn();
		const { rerender, unmount } = render(<HeaderMezon sideBarIsOpen={false} toggleSideBar={toggleSideBar} />);

		const menuBtn = screen.getByRole('button', { name: 'Menu' });
		expect(menuBtn.getAttribute('aria-expanded')).toBe('false');
		expect(menuBtn.querySelector('path')?.getAttribute('d')).toBe('M3 8h18M3 16h18');

		rerender(<HeaderMezon sideBarIsOpen={true} toggleSideBar={toggleSideBar} />);
		expect(menuBtn.getAttribute('aria-expanded')).toBe('true');
		expect(menuBtn.querySelector('path')?.getAttribute('d')).toBe('M6 6l12 12M18 6L6 18');

		unmount();
	});

	it('scrolls to top 0 from both Logo and Home on / and uses instant behavior with reduced motion', () => {
		const originalMatchMedia = window.matchMedia;
		const { unmount } = render(<HeaderMezon sideBarIsOpen={false} toggleSideBar={jest.fn()} />);

		const logoLink = document.querySelector('a.mz-hp-logo') as HTMLElement;
		const homeNavLink = document.querySelector('[data-e2e="homepage.header.link"]') as HTMLElement;

		fireEvent.click(logoLink);
		fireEvent.click(homeNavLink);
		expect(scrollToMock).toHaveBeenNthCalledWith(1, { top: 0, behavior: 'smooth' });
		expect(scrollToMock).toHaveBeenNthCalledWith(2, { top: 0, behavior: 'smooth' });

		window.matchMedia = jest.fn(() => ({ matches: true }) as unknown as MediaQueryList);
		scrollToMock.mockClear();
		fireEvent.click(logoLink);
		fireEvent.click(homeNavLink);
		expect(scrollToMock).toHaveBeenNthCalledWith(1, { top: 0, behavior: 'auto' });
		expect(scrollToMock).toHaveBeenNthCalledWith(2, { top: 0, behavior: 'auto' });

		window.matchMedia = originalMatchMedia;
		unmount();
	});

	it('keeps focus on the active menu link when SideBarMezon re-renders with a new toggleSideBar callback', () => {
		const firstToggle = jest.fn();
		const secondToggle = jest.fn();
		const { rerender, unmount } = render(
			<>
				<HeaderMezon sideBarIsOpen={true} toggleSideBar={firstToggle} />
				<SideBarMezon sideBarIsOpen={true} toggleSideBar={firstToggle} />
			</>
		);

		const menu = screen.getByRole('navigation', { name: 'Menu' });
		const links = within(menu).getAllByRole('link');
		links[3].focus();
		expect(document.activeElement).toBe(links[3]);

		rerender(
			<>
				<HeaderMezon sideBarIsOpen={true} toggleSideBar={secondToggle} />
				<SideBarMezon sideBarIsOpen={true} toggleSideBar={secondToggle} />
			</>
		);
		expect(document.activeElement).toBe(links[3]);

		fireEvent.keyDown(window, { key: 'Escape' });
		expect(secondToggle).toHaveBeenCalledTimes(1);
		expect(firstToggle).not.toHaveBeenCalled();

		unmount();
	});

	it('returns focus to the trigger button when Escape closes DesktopDownloadDropdown', () => {
		const { unmount } = render(
			<DesktopDownloadDropdown
				wrapperClassName="mz-hp-hero-cta"
				buttonClassName="mz-hp-btn mz-hp-btn-onviolet"
				buttonContent={<span>Download</span>}
				menuClassName="mz-hp-hero-dropdown"
				downloadLinks={{
					windows: 'https://apps.microsoft.com/detail/9pf25lf1fj17',
					macos: 'https://apps.apple.com/vn/app/mezon-desktop/id6756601798?mt=12',
					linux: 'https://cdn.komu.vn/release/mezon.deb'
				}}
				onLinuxDownloadClick={jest.fn()}
			/>
		);

		const trigger = screen.getByRole('button', { name: 'Download' });
		fireEvent.click(trigger);
		const firstItem = screen.getByRole('menuitem', { name: 'Windows' });
		firstItem.focus();
		expect(document.activeElement).toBe(firstItem);

		fireEvent.keyDown(window, { key: 'Escape' });
		expect(screen.queryByRole('menu')).toBeNull();
		expect(document.activeElement).toBe(trigger);

		unmount();
	});

	it('blocks single-finger background touchmove while allowing two-finger pinch zoom over open menu', () => {
		const { unmount } = render(<SideBarMezon sideBarIsOpen={true} toggleSideBar={jest.fn()} />);

		const singleTouch = new Event('touchmove', { bubbles: true, cancelable: true });
		Object.defineProperty(singleTouch, 'touches', { value: [{}] });
		document.body.dispatchEvent(singleTouch);
		expect(singleTouch.defaultPrevented).toBe(true);

		const pinchTouch = new Event('touchmove', { bubbles: true, cancelable: true });
		Object.defineProperty(pinchTouch, 'touches', { value: [{}, {}] });
		document.body.dispatchEvent(pinchTouch);
		expect(pinchTouch.defaultPrevented).toBe(false);

		unmount();
	});

	it('adds mz-hp-top-tight only for Cyrillic languages (blr, ru, tt, ukr)', () => {
		for (const lang of ['blr', 'ru', 'tt', 'ukr']) {
			mockLanguage = lang;
			const { container, unmount } = render(<HeaderMezon sideBarIsOpen={false} toggleSideBar={jest.fn()} />);
			expect(container.querySelector('header')?.className).toBe('mz-hp-top mz-hp-top-tight');
			unmount();
		}

		for (const lang of ['en', 'vi']) {
			mockLanguage = lang;
			const { container, unmount } = render(<HeaderMezon sideBarIsOpen={false} toggleSideBar={jest.fn()} />);
			expect(container.querySelector('header')?.className).toBe('mz-hp-top');
			unmount();
		}
	});
});

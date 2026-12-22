/** @jest-environment jsdom */
import { render } from '@testing-library/react';
import { ChannelTyping } from './ChannelTyping';

let mockTypingUsers: Array<{ id: string; typingName: string; timeAt: number }> = [];

jest.mock('@mezon/store', () => ({
	useTypingUsersByChannel: () => mockTypingUsers
}));
jest.mock('@mezon/ui', () => ({
	MezonIcon: () => null,
	MzIcons16: { mzTyping: 'mzTyping' }
}));
jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key })
}));

const setupDom = (paddingBottom: string, scrollHeight: number, clientHeight: number, scrollTop: number) => {
	const root = document.createElement('div');
	root.className = 'mz-chat-island';
	const mainCol = document.createElement('div');
	mainCol.className = 'mz-chat-main-col';
	const stage = document.createElement('div');
	stage.className = 'mz-chat-stage-card';
	const scroller = document.createElement('div');
	scroller.className = 'messages-scroll';
	const wrap = document.createElement('div');
	wrap.className = 'messages-wrap';
	wrap.style.paddingBottom = paddingBottom;
	const dock = document.createElement('div');
	dock.className = 'mz-composer-dock';

	Object.defineProperty(scroller, 'scrollHeight', { configurable: true, value: scrollHeight });
	Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: clientHeight });
	scroller.scrollTop = scrollTop;

	scroller.appendChild(wrap);
	stage.appendChild(scroller);
	mainCol.appendChild(stage);
	mainCol.appendChild(dock);
	root.appendChild(mainCol);
	document.body.appendChild(root);

	return { dock, scroller };
};

beforeEach(() => {
	mockTypingUsers = [];
	document.body.innerHTML = '';
	document.documentElement.removeAttribute('data-mz-material');
});

it('renders empty, single-user, and multi-user typing labels', () => {
	const { container, rerender } = render(<ChannelTyping channelId="ch-1" mode={2} isPublic={true} />);
	expect(container.querySelector('.mz-channel-typing')?.textContent).toBe('');

	mockTypingUsers = [{ id: 'u1', typingName: 'Alice', timeAt: 1 }];
	rerender(<ChannelTyping channelId="ch-1" mode={2} isPublic={true} />);
	expect(container.querySelector('.mz-channel-typing')?.textContent).toBe('AliceisTyping');

	mockTypingUsers = [
		{ id: 'u1', typingName: 'Alice', timeAt: 1 },
		{ id: 'u2', typingName: 'Bob', timeAt: 2 }
	];
	rerender(<ChannelTyping channelId="ch-1" mode={2} isPublic={true} />);
	expect(container.querySelector('.mz-channel-typing')?.textContent).toBe('severalPeopleTyping');
});

it('snaps scrollTop to scrollHeight in Liquid Glass when typing starts near bottom', () => {
	document.documentElement.setAttribute('data-mz-material', 'liquid-glass');
	const { dock, scroller } = setupDom('28px', 1028, 600, 400);

	const { rerender } = render(<ChannelTyping channelId="ch-1" mode={2} isPublic={true} />, { container: dock });
	expect(scroller.scrollTop).toBe(400);

	mockTypingUsers = [{ id: 'u1', typingName: 'Alice', timeAt: 1 }];
	rerender(<ChannelTyping channelId="ch-1" mode={2} isPublic={true} />);
	expect(scroller.scrollTop).toBe(1028);
});

it('does not scroll when the user is scrolled up in Liquid Glass', () => {
	document.documentElement.setAttribute('data-mz-material', 'liquid-glass');
	const { dock, scroller } = setupDom('28px', 1028, 600, 100);

	const { rerender } = render(<ChannelTyping channelId="ch-1" mode={2} isPublic={true} />, { container: dock });
	mockTypingUsers = [{ id: 'u1', typingName: 'Alice', timeAt: 1 }];
	rerender(<ChannelTyping channelId="ch-1" mode={2} isPublic={true} />);
	expect(scroller.scrollTop).toBe(100);
});

it('does not scroll in Standard mode', () => {
	const { dock, scroller } = setupDom('28px', 1028, 600, 400);

	const { rerender } = render(<ChannelTyping channelId="ch-1" mode={2} isPublic={true} />, { container: dock });
	mockTypingUsers = [{ id: 'u1', typingName: 'Alice', timeAt: 1 }];
	rerender(<ChannelTyping channelId="ch-1" mode={2} isPublic={true} />);
	expect(scroller.scrollTop).toBe(400);
});

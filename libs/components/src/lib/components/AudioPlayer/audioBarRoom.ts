const OPEN_CLASS = 'mz-audio-bar-open';

export const setAudioBarRoom = (open: boolean) => {
	const lists = Array.from(document.querySelectorAll('.messages-scroll')).flatMap((scroller) => {
		const end = scroller.querySelector('.mz-messages-bottom-spacer');
		return end ? [{ scroller, end, top: end.getBoundingClientRect().top }] : [];
	});
	document.documentElement.classList.toggle(OPEN_CLASS, open);
	lists.forEach(({ scroller, end, top }) => {
		scroller.scrollTop += end.getBoundingClientRect().top - top;
	});
};

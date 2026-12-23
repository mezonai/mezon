const ATOMIC_ENTITY_SELECTOR = ['MessageEntityMentionName', 'MessageEntityMentionRole', 'MessageEntityHashtag', 'MessageEntityCustomEmoji']
	.map((type) => `[data-entity-type="${type}"]`)
	.concat('[data-copy-text]')
	.join(', ');

let installed = false;

const entityAt = (node: Node): HTMLElement | null => {
	const element = node instanceof Element ? node : node.parentElement;
	const entity = element?.closest<HTMLElement>(ATOMIC_ENTITY_SELECTOR) ?? null;
	return entity && !entity.closest('[contenteditable="true"]') ? entity : null;
};

const expandRangeToEntities = (range: Range) => {
	const startEntity = entityAt(range.startContainer);
	if (startEntity) {
		const rest = document.createRange();
		rest.setStart(range.startContainer, range.startOffset);
		rest.setEndAfter(startEntity);
		if (rest.toString()) {
			range.setStartBefore(startEntity);
		} else {
			range.setStartAfter(startEntity);
		}
	}
	const endEntity = entityAt(range.endContainer);
	if (endEntity) {
		const head = document.createRange();
		head.setStartBefore(endEntity);
		head.setEnd(range.endContainer, range.endOffset);
		if (head.toString()) {
			range.setEndAfter(endEntity);
		} else {
			range.setEndBefore(endEntity);
		}
	}
};

const handleCopy = (event: ClipboardEvent) => {
	const selection = window.getSelection();
	if (!event.clipboardData || !selection?.rangeCount || selection.isCollapsed) {
		return;
	}
	const range = selection.getRangeAt(0).cloneRange();
	if (!entityAt(range.startContainer) && !entityAt(range.endContainer) && !range.cloneContents().querySelector('[data-copy-text]')) {
		return;
	}
	expandRangeToEntities(range);
	if (range.collapsed) {
		return;
	}
	const common = range.commonAncestorContainer;
	const commonElement = common instanceof Element ? common : common.parentElement;
	const holder = document.createElement('div');
	holder.style.cssText = 'position:fixed;left:-100000px;top:0;opacity:0;pointer-events:none;user-select:text;-webkit-user-select:text;';
	holder.style.whiteSpace = commonElement ? getComputedStyle(commonElement).whiteSpace : '';
	holder.append(range.cloneContents());
	document.body.append(holder);
	try {
		holder.querySelectorAll<HTMLElement>('[data-copy-text]').forEach((element) => element.replaceWith(element.dataset.copyText || ''));
		holder.querySelectorAll<HTMLElement>('*').forEach((element) => {
			if (!element.isConnected) {
				return;
			}
			const style = getComputedStyle(element);
			if (style.display === 'none' || style.userSelect === 'none' || element.dataset.ignoreOnPaste) {
				element.remove();
			}
		});
		const html = `<div style="white-space: ${holder.style.whiteSpace || 'normal'}">${holder.innerHTML}</div>`;
		holder.querySelectorAll('img').forEach((image) => image.replaceWith(image.dataset.alt || image.alt || ''));
		event.clipboardData.setData('text/html', html);
		event.clipboardData.setData('text/plain', holder.innerText);
		event.preventDefault();
	} finally {
		holder.remove();
	}
};

export const installMessageCopyHandler = () => {
	if (installed || typeof document === 'undefined') {
		return;
	}
	installed = true;
	document.addEventListener('copy', handleCopy);
};

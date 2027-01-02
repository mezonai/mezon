const ATOMIC_ENTITY_SELECTOR = ['MessageEntityMentionName', 'MessageEntityMentionRole', 'MessageEntityHashtag', 'MessageEntityCustomEmoji']
	.map((type) => `[data-entity-type="${type}"]`)
	.concat('[data-copy-text]')
	.join(', ');
const LIST_MARKER_SELECTOR = '[data-md-prefix] > [data-ignore-on-paste]';
const LIST_TEXT_SELECTOR = `${LIST_MARKER_SELECTOR} ~ div`;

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

const listRowAtTextStart = (node: Node, offset: number): HTMLElement | null => {
	const element = node instanceof Element ? node : node.parentElement;
	const rowText = element?.closest<HTMLElement>(LIST_TEXT_SELECTOR);
	if (!rowText) {
		return null;
	}
	const head = document.createRange();
	head.setStart(rowText, 0);
	head.setEnd(node, offset);
	const content = head.cloneContents();
	content.querySelectorAll('.hidden').forEach((element) => element.remove());
	return content.textContent || content.querySelector('img') ? null : rowText.parentElement;
};

export const readCopyRange = (source: Range): { html: string; text: string } | null => {
	const range = source.cloneRange();
	const endRow = listRowAtTextStart(range.endContainer, range.endOffset);
	if (endRow && !endRow.contains(range.startContainer)) {
		range.setEndBefore(endRow);
	}
	const startMarker = range.startContainer.parentElement?.closest(LIST_MARKER_SELECTOR);
	const startRow = startMarker?.parentElement ?? listRowAtTextStart(range.startContainer, range.startOffset);
	if (startRow) {
		const isMarkerSelected = !!startMarker && range.startOffset < (range.startContainer.textContent?.length ?? 0);
		const afterRow = range.cloneRange();
		afterRow.setStartAfter(startRow);
		if (isMarkerSelected || afterRow.toString().trim()) {
			range.setStartBefore(startRow);
		} else if (startMarker) {
			range.setStartAfter(startMarker);
		}
	}
	if (
		!entityAt(range.startContainer) &&
		!entityAt(range.endContainer) &&
		!range.cloneContents().querySelector(`[data-copy-text], ${LIST_MARKER_SELECTOR}`)
	) {
		return null;
	}
	expandRangeToEntities(range);
	if (range.collapsed) {
		return null;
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
		const listRows = Array.from(holder.querySelectorAll<HTMLElement>(LIST_MARKER_SELECTOR))
			.filter((marker) => marker.textContent || marker.querySelector('input'))
			.map((marker) => marker.parentElement as HTMLElement);
		holder.querySelectorAll<HTMLElement>('*').forEach((element) => {
			if (!element.isConnected) {
				return;
			}
			const style = getComputedStyle(element);
			if (style.display === 'none' || style.userSelect === 'none' || element.dataset.ignoreOnPaste) {
				element.remove();
			}
		});
		listRows.forEach((row) => {
			const marker = document.createElement('span');
			marker.dataset.ignoreOnPaste = 'true';
			marker.style.whiteSpace = 'pre';
			marker.textContent = row.dataset.mdPrefix || '';
			(row.querySelector(':scope > div') ?? row).prepend(marker);
		});
		const html = `<div style="white-space: ${holder.style.whiteSpace || 'normal'}">${holder.innerHTML}</div>`;
		holder.querySelectorAll('img').forEach((image) => image.replaceWith(image.dataset.alt || image.alt || ''));
		return { html, text: holder.innerText };
	} finally {
		holder.remove();
	}
};

const handleCopy = (event: ClipboardEvent) => {
	const selection = window.getSelection();
	if (!event.clipboardData || !selection?.rangeCount || selection.isCollapsed) {
		return;
	}
	const copied = readCopyRange(selection.getRangeAt(0));
	if (!copied) {
		return;
	}
	event.clipboardData.setData('text/html', copied.html);
	event.clipboardData.setData('text/plain', copied.text);
	event.preventDefault();
};

export const installMessageCopyHandler = () => {
	if (installed || typeof document === 'undefined') {
		return;
	}
	installed = true;
	document.addEventListener('copy', handleCopy);
};

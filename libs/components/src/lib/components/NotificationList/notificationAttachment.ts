const IMAGE_EXTENSION = /\.(avif|bmp|gif|heic|heif|jpe?g|png|svg|tiff?|webp)$/i;
const VIDEO_EXTENSION = /\.(3g2|3gp|avi|flv|m4v|m2ts|mkv|mov|mp4|mpeg|mpg|mts|ogv|webm|wmv)$/i;

function normalizedType(filetype: string): string {
	return filetype.split(';', 1)[0].trim().toLowerCase();
}

function hasExtension(value: string, extension: RegExp): boolean {
	const pathname = value.split(/[?#]/, 1)[0];
	return extension.test(pathname);
}

export function isNotificationImageAttachment(filetype = '', filename = '', url = ''): boolean {
	const type = normalizedType(filetype);
	if (type === 'audio' || type.startsWith('audio/')) return false;
	if (type === 'video' || type.startsWith('video/')) return false;

	return (
		type === 'image' ||
		type === 'sticker' ||
		type.startsWith('image/') ||
		type.startsWith('sticker/') ||
		hasExtension(filename, IMAGE_EXTENSION) ||
		hasExtension(url, IMAGE_EXTENSION)
	);
}

export function isNotificationVideoAttachment(filetype = '', filename = '', url = ''): boolean {
	const type = normalizedType(filetype);
	if (type === 'audio' || type.startsWith('audio/')) return false;
	if (type === 'image' || type.startsWith('image/') || type === 'sticker' || type.startsWith('sticker/')) return false;

	return type === 'video' || type.startsWith('video/') || hasExtension(filename, VIDEO_EXTENSION) || hasExtension(url, VIDEO_EXTENSION);
}

export function isNotificationVisualAttachment(filetype = '', filename = '', url = ''): boolean {
	return isNotificationImageAttachment(filetype, filename, url) || isNotificationVideoAttachment(filetype, filename, url);
}

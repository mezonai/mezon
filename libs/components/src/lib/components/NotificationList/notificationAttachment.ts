export function isNotificationVisualAttachment(filetype = '', filename = ''): boolean {
	const type = filetype.toLowerCase();
	if (type === 'audio' || type.startsWith('audio/')) return false;
	return Boolean(
		type.startsWith('sticker') ||
			type.startsWith('image/') ||
			type.startsWith('video/') ||
			filename.match(/\.(jpeg|jpg|png|gif|webp|svg|mp4|mov|webm)$/i)
	);
}

import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';

interface DesktopDownloadLinks {
	windows?: string;
	macos?: string;
	linux?: string;
}

interface DesktopDownloadDropdownProps {
	wrapperClassName: string;
	buttonClassName: string;
	buttonContent: ReactNode;
	menuClassName: string;
	menuTitle?: string;
	downloadLinks: DesktopDownloadLinks;
	onLinuxDownloadClick: (event: ReactMouseEvent<HTMLAnchorElement>) => void;
	onButtonIntercept?: () => boolean;
	onItemClick?: (platform: 'Windows' | 'macOS' | 'Linux', downloadType: string) => void;
}

export const DesktopDownloadDropdown = ({
	wrapperClassName,
	buttonClassName,
	buttonContent,
	menuClassName,
	menuTitle,
	downloadLinks,
	onLinuxDownloadClick,
	onButtonIntercept,
	onItemClick
}: DesktopDownloadDropdownProps) => {
	const [isOpen, setIsOpen] = useState(false);
	const wrapRef = useRef<HTMLDivElement>(null);
	const buttonRef = useRef<HTMLButtonElement>(null);

	useEffect(() => {
		if (!isOpen) return;
		const handleClickOutside = (event: MouseEvent) => {
			if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
				setIsOpen(false);
			}
		};
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				event.preventDefault();
				setIsOpen(false);
				buttonRef.current?.focus();
			}
		};
		document.addEventListener('mousedown', handleClickOutside);
		window.addEventListener('keydown', handleKeyDown);
		return () => {
			document.removeEventListener('mousedown', handleClickOutside);
			window.removeEventListener('keydown', handleKeyDown);
		};
	}, [isOpen]);

	const handleButtonClick = () => {
		if (onButtonIntercept?.()) {
			return;
		}
		setIsOpen((open) => !open);
	};

	return (
		<div className={wrapperClassName} ref={wrapRef}>
			<button ref={buttonRef} type="button" className={buttonClassName} aria-expanded={isOpen} onClick={handleButtonClick}>
				{buttonContent}
			</button>

			{isOpen && (
				<div className={menuClassName} role="menu">
					{menuTitle && <div className="mz-hp-hero-dropdown-title">{menuTitle}</div>}
					<a
						role="menuitem"
						href={downloadLinks.windows}
						target="_blank"
						rel="noopener noreferrer"
						className="mz-hp-hero-dropdown-item"
						onClick={() => {
							onItemClick?.('Windows', 'Microsoft Store');
							setIsOpen(false);
						}}
					>
						<span>Windows</span>
					</a>
					<a
						role="menuitem"
						href={downloadLinks.macos}
						target="_blank"
						rel="noopener noreferrer"
						className="mz-hp-hero-dropdown-item"
						onClick={() => {
							onItemClick?.('macOS', 'App Store');
							setIsOpen(false);
						}}
					>
						<span>macOS</span>
					</a>
					<a
						role="menuitem"
						href={downloadLinks.linux}
						target="_blank"
						rel="noopener noreferrer"
						className="mz-hp-hero-dropdown-item"
						onClick={(event) => {
							onLinuxDownloadClick(event);
							onItemClick?.('Linux', 'DEB Package');
							setIsOpen(false);
						}}
					>
						<span>Linux</span>
					</a>
				</div>
			)}
		</div>
	);
};
